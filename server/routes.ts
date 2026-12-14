import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import multer from 'multer';
import { db, hashPassword } from './db';
import {
  type AuthedRequest,
  createSessionToken,
  logAudit,
  requireAuth,
  requireRole,
  verifyPassword,
} from './auth';
import { fetchCurrentWeather } from './weather';
import { analyzeTrafficFrameWithGemini } from './vision';
import { runTrafficPrediction } from '../src/engine/mlPredictor';
import {
  DEFAULT_SIGNAL_CONFIG,
  recommendAdaptiveSignalTiming,
  runSignalComparisonSimulation,
} from '../src/engine/signalOptimizer';
import type { ApproachInput, MLModelType, TrafficObservationRow, UserRole } from '../src/engine/types';

export interface BroadcastHub {
  broadcastTraffic: (payload: unknown) => void;
  broadcastAlert: (payload: unknown) => void;
  getClientCount: () => number;
}

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const ALLOWED_EXT = new Set(['.mp4', '.webm', '.mov', '.avi', '.jpg', '.jpeg', '.png']);
const ALLOWED_MIME = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-msvideo',
  'image/jpeg',
  'image/png',
]);
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeName = `${Date.now()}-${randomBytes(6).toString('hex')}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_EXT.has(ext) || !ALLOWED_MIME.has(mime)) {
      cb(new Error('Unsupported file format or MIME type. Allowed: MP4, WebM, MOV, AVI, JPG, PNG.'));
      return;
    }
    cb(null, true);
  },
});

// Simple login rate limiter per IP
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

function createDedupAlert(params: {
  cameraId: string | null;
  roadId: string | null;
  category: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  details: string;
  isDemo?: number;
  hub?: BroadcastHub;
}) {
  const dedupKey = `${params.cameraId || 'sys'}:${params.category}`;
  const recent = db
    .prepare(
      `SELECT id FROM alerts WHERE dedup_key = ? AND is_resolved = 0 AND datetime(created_at) >= datetime('now', '-5 minutes')`
    )
    .get(dedupKey) as { id: number } | undefined;
  if (recent) return null;

  const nowIso = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO alerts (camera_id, road_id, category, severity, title, details, is_read, is_resolved, dedup_key, is_demo, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?)`
    )
    .run(
      params.cameraId,
      params.roadId,
      params.category,
      params.severity,
      params.title,
      params.details,
      dedupKey,
      params.isDemo ?? 0,
      nowIso
    );

  const created = db.prepare('SELECT * FROM alerts WHERE id = ?').get(info.lastInsertRowid);
  params.hub?.broadcastAlert({ type: 'alert_created', alert: created });
  return created;
}

export function createApiRouter(hub: BroadcastHub): Router {
  const router = Router();

  // ======================== AUTHENTICATION ========================
  router.post('/auth/login', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const record = loginAttempts.get(ip);
    if (record && record.resetAt > now && record.count >= 15) {
      res.status(429).json({ error: 'Too many login attempts. Please wait a minute.' });
      return;
    }

    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const userRow = db
      .prepare('SELECT id, email, full_name, password_hash, role, is_active FROM users WHERE lower(email) = lower(?)')
      .get(email.trim()) as
      | { id: number; email: string; full_name: string; password_hash: string; role: UserRole; is_active: number }
      | undefined;

    if (!userRow || !verifyPassword(password, userRow.password_hash)) {
      const nextCount = record && record.resetAt > now ? record.count + 1 : 1;
      loginAttempts.set(ip, { count: nextCount, resetAt: now + 60_000 });
      logAudit(email.trim(), 'LOGIN_FAILED', '/api/auth/login', 'denied', 'Invalid email or password');
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!userRow.is_active) {
      res.status(403).json({ error: 'Account is disabled. Contact an administrator.' });
      return;
    }

    db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(new Date().toISOString(), userRow.id);
    const user = {
      id: userRow.id,
      email: userRow.email,
      fullName: userRow.full_name,
      role: userRow.role,
      isActive: Boolean(userRow.is_active),
    };
    const session = createSessionToken(user, req.headers['user-agent']);
    logAudit(user.email, 'LOGIN_SUCCESS', '/api/auth/login', 'success', `Signed in as ${user.role}`, user.id);

    res.json({ token: session.token, expiresAt: session.expiresAt, user });
  });

  router.post('/auth/register', (req, res) => {
    const regSetting = db.prepare("SELECT value FROM system_settings WHERE key = 'registration_enabled'").get() as
      | { value: string }
      | undefined;
    if (regSetting?.value !== 'true') {
      res.status(403).json({ error: 'Self-registration is currently disabled by the administrator.' });
      return;
    }

    const { email, fullName, password } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof fullName !== 'string' ||
      typeof password !== 'string' ||
      !email.includes('@') ||
      fullName.trim().length < 2 ||
      password.length < 8
    ) {
      res.status(400).json({ error: 'Valid email, full name, and password (min 8 chars) are required.' });
      return;
    }

    const exists = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email.trim());
    if (exists) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const info = db
      .prepare('INSERT INTO users (email, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(email.trim().toLowerCase(), fullName.trim(), hashPassword(password), 'analyst', nowIso);

    const user = {
      id: Number(info.lastInsertRowid),
      email: email.trim().toLowerCase(),
      fullName: fullName.trim(),
      role: 'analyst' as UserRole,
      isActive: true,
    };
    const session = createSessionToken(user, req.headers['user-agent']);
    logAudit(user.email, 'REGISTER_ACCOUNT', '/api/auth/register', 'success', 'Registered new analyst account', user.id);

    res.status(201).json({ token: session.token, expiresAt: session.expiresAt, user });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const record = loginAttempts.get(`reset:${ip}`);
    if (record && record.resetAt > now && record.count >= 10) {
      res.status(429).json({ error: 'Too many password reset requests. Please wait a minute.' });
      return;
    }
    loginAttempts.set(`reset:${ip}`, {
      count: record && record.resetAt > now ? record.count + 1 : 1,
      resetAt: now + 60_000,
    });

    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.includes('@')) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    const user = db.prepare('SELECT id, email FROM users WHERE lower(email) = lower(?)').get(email.trim()) as
      | { id: number; email: string }
      | undefined;

    if (user) {
      const resetCode = randomBytes(4).toString('hex').toUpperCase();
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
      db.prepare('INSERT INTO password_resets (user_id, reset_code, expires_at) VALUES (?, ?, ?)').run(
        user.id,
        resetCode,
        expiresAt
      );
      logAudit(user.email, 'PASSWORD_RESET_REQUEST', '/api/auth/forgot-password', 'success', 'Issued server-side password reset verification request', user.id);
    }

    res.json({
      message: 'If that account exists, a password reset request has been logged. Contact your administrator or configured mail provider for your verification code.',
    });
  });

  router.post('/auth/reset-password', (req, res) => {
    const { email, resetCode, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof resetCode !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 8
    ) {
      res.status(400).json({ error: 'Email, reset code, and new password (min 8 chars) are required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT pr.id as pr_id, pr.expires_at, pr.used_at, u.id as user_id, u.email
         FROM password_resets pr
         JOIN users u ON u.id = pr.user_id
         WHERE lower(u.email) = lower(?) AND pr.reset_code = ?
         ORDER BY pr.id DESC LIMIT 1`
      )
      .get(email.trim(), resetCode.trim().toUpperCase()) as
      | { pr_id: number; expires_at: string; used_at: string | null; user_id: number; email: string }
      | undefined;

    if (!row || row.used_at || new Date(row.expires_at).getTime() < Date.now()) {
      res.status(400).json({ error: 'Invalid or expired reset verification code.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), row.user_id);
    db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').run(new Date().toISOString(), row.pr_id);
    logAudit(row.email, 'PASSWORD_RESET_COMPLETE', '/api/auth/reset-password', 'success', 'Password updated via reset code', row.user_id);

    res.json({ message: 'Password updated successfully. You may now sign in.' });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const sessions = db
      .prepare('SELECT id, user_agent, created_at, expires_at FROM sessions WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at DESC')
      .all(req.user!.id);
    res.json({ user: req.user, currentSessionId: req.sessionId, sessions });
  });

  router.post('/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.sessionId) {
      db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').run(new Date().toISOString(), req.sessionId);
    }
    logAudit(req.user!.email, 'LOGOUT', '/api/auth/logout', 'success', 'User signed out', req.user!.id);
    res.json({ ok: true });
  });

  router.post('/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'Current password and new password (min 8 chars) are required.' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user!.id) as { password_hash: string };
    if (!verifyPassword(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), req.user!.id);
    logAudit(req.user!.email, 'CHANGE_PASSWORD', '/api/auth/change-password', 'success', 'Updated account password', req.user!.id);
    res.json({ ok: true });
  });

  router.delete('/auth/sessions/:id', requireAuth, (req: AuthedRequest, res) => {
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND user_id = ?').run(
      new Date().toISOString(),
      req.params.id,
      req.user!.id
    );
    res.json({ ok: true });
  });

  // ======================== DASHBOARD ========================
  router.get('/dashboard/overview', requireAuth, async (_req, res) => {
    const totalCounts = (db.prepare('SELECT COUNT(*) as c FROM vehicle_count_events').get() as { c: number }).c;
    const totalDetections = (db.prepare('SELECT COUNT(*) as c FROM vehicle_detection_events').get() as { c: number }).c;
    const activeCameras = (db.prepare("SELECT COUNT(*) as c FROM cameras WHERE status = 'active' AND enabled = 1").get() as { c: number }).c;
    const totalCameras = (db.prepare('SELECT COUNT(*) as c FROM cameras').get() as { c: number }).c;
    const activeAlerts = (db.prepare('SELECT COUNT(*) as c FROM alerts WHERE is_resolved = 0').get() as { c: number }).c;
    const congestedRoads = (
      db
        .prepare(
          `SELECT COUNT(DISTINCT road_id) as c FROM congestion_events WHERE is_active = 1 AND severity IN ('Heavy', 'Severe')`
        )
        .get() as { c: number }
    ).c;

    const latestStats = db
      .prepare(
        `SELECT ROUND(AVG(density_pct), 1) as avg_density,
                ROUND(AVG(avg_speed_kmh), 1) as avg_speed,
                ROUND(AVG(processing_fps), 1) as avg_fps,
                ROUND(AVG(queue_length_m), 1) as avg_queue
         FROM (
           SELECT road_id, density_pct, avg_speed_kmh, processing_fps, queue_length_m,
                  ROW_NUMBER() OVER (PARTITION BY road_id ORDER BY recorded_at DESC) as rn
           FROM traffic_measurements
         ) WHERE rn = 1`
      )
      .get() as { avg_density: number | null; avg_speed: number | null; avg_fps: number | null; avg_queue: number | null };

    const recWait = db
      .prepare(
        `SELECT ROUND(AVG(avg_wait_s), 1) as avg_wait FROM (
           SELECT road_id, avg_wait_s, ROW_NUMBER() OVER (PARTITION BY road_id ORDER BY created_at DESC) as rn
           FROM signal_recommendations
         ) WHERE rn = 1`
      )
      .get() as { avg_wait: number | null };

    const estimatedWaitSeconds =
      recWait?.avg_wait ??
      (latestStats?.avg_density ? Number((14 + latestStats.avg_density * 0.62).toFixed(1)) : 0);

    const weather = await fetchCurrentWeather();

    res.json({
      kpis: {
        totalVehiclesDetected: totalCounts + totalDetections,
        uniqueCountEvents: totalCounts,
        activeCameras,
        totalCameras,
        avgTrafficDensityPct: latestStats?.avg_density ?? 0,
        congestedRoads,
        activeAlerts,
        avgVehicleSpeedKmh: latestStats?.avg_speed ?? 0,
        avgWaitingTimeSeconds: estimatedWaitSeconds,
        systemProcessingFps: latestStats?.avg_fps ?? 0,
      },
      weather,
    });
  });

  router.get('/dashboard/traffic-summary', requireAuth, (_req, res) => {
    // 1. Vehicle count over time (last 24 intervals aggregated across roads)
    const timeSeries = db
      .prepare(
        `SELECT strftime('%H:%M', recorded_at) as timeLabel,
                recorded_at as timestamp,
                SUM(vehicle_count) as vehicleCount,
                ROUND(AVG(density_pct), 1) as avgDensity,
                ROUND(AVG(avg_speed_kmh), 1) as avgSpeed
         FROM traffic_measurements
         GROUP BY recorded_at
         ORDER BY recorded_at DESC
         LIMIT 28`
      )
      .all()
      .reverse();

    // 2. Traffic density comparison by road (latest measurement per road)
    const roadDensity = db
      .prepare(
        `SELECT r.id as roadId, r.name as roadName, m.vehicle_count as vehicleCount,
                m.density_pct as densityPct, m.density_level as densityLevel,
                m.congestion_severity as congestionSeverity, m.avg_speed_kmh as avgSpeedKmh,
                m.queue_length_m as queueLengthMeters, m.is_demo as isDemo
         FROM roads r
         LEFT JOIN traffic_measurements m ON m.id = (
           SELECT id FROM traffic_measurements m2 WHERE m2.road_id = r.id ORDER BY m2.recorded_at DESC LIMIT 1
         )`
      )
      .all();

    // 3. Vehicle category distribution
    const categoryDistribution = db
      .prepare(
        `SELECT vehicle_class as vehicleClass, COUNT(*) as count
         FROM (
           SELECT vehicle_class FROM vehicle_count_events
           UNION ALL
           SELECT vehicle_class FROM vehicle_detection_events
         )
         GROUP BY vehicle_class
         ORDER BY count DESC`
      )
      .all();

    // 4. Hourly traffic trends
    const hourlyTrends = db
      .prepare(
        `SELECT strftime('%H:00', recorded_at) as hourLabel,
                ROUND(AVG(vehicle_count), 1) as avgVolume,
                ROUND(AVG(density_pct), 1) as avgDensity
         FROM traffic_measurements
         GROUP BY strftime('%H', recorded_at)
         ORDER BY hourLabel ASC`
      )
      .all();

    // 5. Recent congestion events
    const congestionEvents = db
      .prepare(
        `SELECT c.*, r.name as road_name
         FROM congestion_events c
         JOIN roads r ON r.id = c.road_id
         ORDER BY c.started_at DESC LIMIT 12`
      )
      .all();

    // 6. Cameras & active alerts
    const cameras = db
      .prepare(
        `SELECT cam.*, r.name as road_name
         FROM cameras cam
         JOIN roads r ON r.id = cam.road_id
         ORDER BY cam.id ASC`
      )
      .all();

    const recentAlerts = db.prepare('SELECT * FROM alerts ORDER BY created_at DESC LIMIT 8').all();

    res.json({
      timeSeries,
      roadDensity,
      categoryDistribution,
      hourlyTrends,
      congestionEvents,
      cameras,
      recentAlerts,
    });
  });

  // ======================== CAMERAS & ROADS ========================
  router.get('/roads', requireAuth, (_req, res) => {
    const roads = db.prepare('SELECT * FROM roads ORDER BY id ASC').all();
    res.json({ roads });
  });

  router.post('/roads', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { id, name, corridor, lanes, speedLimitKmh, lat, lng, priorityWeight } = req.body ?? {};
    if (!name || !corridor) {
      res.status(400).json({ error: 'Road name and corridor are required.' });
      return;
    }
    const roadId = typeof id === 'string' && id.trim() ? id.trim() : `road-${randomBytes(3).toString('hex')}`;
    const existingRoad = db.prepare('SELECT id FROM roads WHERE id = ?').get(roadId);
    if (existingRoad) {
      res.status(409).json({ error: `Road ID '${roadId}' already exists.` });
      return;
    }
    db.prepare(
      'INSERT INTO roads (id, name, corridor, lanes, speed_limit_kmh, lat, lng, priority_weight, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      roadId,
      String(name),
      String(corridor),
      Number(lanes || 3),
      Number(speedLimitKmh || 50),
      Number(lat || 37.7749),
      Number(lng || -122.4194),
      Number(priorityWeight || 1.0),
      new Date().toISOString()
    );
    logAudit(req.user!.email, 'CREATE_ROAD', roadId, 'success', `Created road ${name}`, req.user!.id);
    res.status(201).json({ road: db.prepare('SELECT * FROM roads WHERE id = ?').get(roadId) });
  });

  router.get('/cameras', requireAuth, (_req, res) => {
    const cameras = db
      .prepare(
        `SELECT c.*, r.name as road_name
         FROM cameras c
         JOIN roads r ON r.id = c.road_id
         ORDER BY c.created_at ASC`
      )
      .all();
    res.json({ cameras });
  });

  router.post('/cameras', requireAuth, requireRole(['admin', 'operator']), (req: AuthedRequest, res) => {
    const { name, roadId, location, sourceType, sourceUrl, lat, lng, countingLineJson } = req.body ?? {};
    if (!name || !roadId || !location || !sourceType || !sourceUrl) {
      res.status(400).json({ error: 'Name, road, location, source type, and source URL are required.' });
      return;
    }
    const camId = `cam-${randomBytes(3).toString('hex')}`;
    const nowIso = new Date().toISOString();
    // Honest connection rule: external RTSP streams are marked offline until probed/connected
    const status = sourceType === 'rtsp_stream' ? 'offline' : 'idle';
    const errorMessage =
      sourceType === 'rtsp_stream'
        ? 'RTSP hardware endpoint configured; stream handshake pending verification.'
        : null;
    const defaultLine =
      countingLineJson ||
      JSON.stringify([
        { id: 'line-1', label: 'Counting Line 1', x1: 0.1, y1: 0.56, x2: 0.9, y2: 0.56, entryDirection: 'southbound', laneId: 'lane-1' },
      ]);

    db.prepare(
      `INSERT INTO cameras (id, name, road_id, location, source_type, source_url, status, enabled, lat, lng, counting_line_json, fps, last_connected_at, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 0, ?, ?, ?)`
    ).run(
      camId,
      String(name),
      String(roadId),
      String(location),
      String(sourceType),
      String(sourceUrl),
      status,
      Number(lat || 37.775),
      Number(lng || -122.418),
      typeof defaultLine === 'string' ? defaultLine : JSON.stringify(defaultLine),
      status === 'idle' ? nowIso : null,
      errorMessage,
      nowIso
    );

    logAudit(req.user!.email, 'CREATE_CAMERA', camId, 'success', `Added camera ${name} (${sourceType})`, req.user!.id);
    const created = db.prepare('SELECT * FROM cameras WHERE id = ?').get(camId);
    res.status(201).json({ camera: created });
  });

  router.put('/cameras/:id', requireAuth, requireRole(['admin', 'operator']), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT * FROM cameras WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Camera not found.' });
      return;
    }
    const { name, roadId, location, sourceType, sourceUrl, enabled, lat, lng, countingLineJson, status } = req.body ?? {};
    const nextEnabled = enabled !== undefined ? (enabled ? 1 : 0) : Number(existing.enabled);
    const nextStatus =
      nextEnabled === 0
        ? 'offline'
        : status || (sourceType === 'rtsp_stream' ? 'offline' : existing.status);

    db.prepare(
      `UPDATE cameras
       SET name = ?, road_id = ?, location = ?, source_type = ?, source_url = ?, enabled = ?, status = ?, lat = ?, lng = ?, counting_line_json = ?
       WHERE id = ?`
    ).run(
      String(name ?? existing.name),
      String(roadId ?? existing.road_id),
      String(location ?? existing.location),
      String(sourceType ?? existing.source_type),
      String(sourceUrl ?? existing.source_url),
      nextEnabled,
      String(nextStatus),
      lat !== undefined ? Number(lat) : Number(existing.lat),
      lng !== undefined ? Number(lng) : Number(existing.lng),
      countingLineJson !== undefined
        ? typeof countingLineJson === 'string'
          ? countingLineJson
          : JSON.stringify(countingLineJson)
        : String(existing.counting_line_json),
      req.params.id
    );

    logAudit(req.user!.email, 'UPDATE_CAMERA', req.params.id, 'success', 'Updated camera configuration', req.user!.id);
    res.json({ camera: db.prepare('SELECT * FROM cameras WHERE id = ?').get(req.params.id) });
  });

  router.delete('/cameras/:id', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const existing = db.prepare('SELECT name FROM cameras WHERE id = ?').get(req.params.id) as { name: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Camera not found.' });
      return;
    }
    db.prepare('DELETE FROM cameras WHERE id = ?').run(req.params.id);
    logAudit(req.user!.email, 'DELETE_CAMERA', req.params.id, 'success', `Removed camera ${existing.name}`, req.user!.id);
    res.json({ ok: true });
  });

  // ======================== VIDEO UPLOAD & CV INGEST ========================
  router.get('/videos', requireAuth, (_req, res) => {
    const jobs = db
      .prepare(
        `SELECT v.*, c.name as camera_name
         FROM video_jobs v
         LEFT JOIN cameras c ON c.id = v.camera_id
         ORDER BY v.created_at DESC`
      )
      .all();
    res.json({ videos: jobs });
  });

  router.post(
    '/videos/upload',
    requireAuth,
    requireRole(['admin', 'operator']),
    (req: AuthedRequest, res) => {
      upload.single('file')(req, res, (err) => {
        if (err) {
          res.status(400).json({ error: err.message || 'Upload validation failed.' });
          return;
        }
        if (!req.file) {
          res.status(400).json({ error: 'No video or frame file was provided.' });
          return;
        }

        const jobId = `job-${randomBytes(4).toString('hex')}`;
        const cameraId = typeof req.body?.cameraId === 'string' && req.body.cameraId ? req.body.cameraId : null;
        const nowIso = new Date().toISOString();

        db.prepare(
          `INSERT INTO video_jobs (id, camera_id, filename, original_name, file_size, mime_type, source_type, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'uploaded_video', 'uploaded', ?, ?)`
        ).run(
          jobId,
          cameraId,
          req.file.filename,
          req.file.originalname,
          req.file.size,
          req.file.mimetype,
          req.user!.id,
          nowIso
        );

        logAudit(
          req.user!.email,
          'UPLOAD_VIDEO',
          jobId,
          'success',
          `Uploaded ${req.file.originalname} (${Math.round(req.file.size / 1024)} KB)`,
          req.user!.id
        );

        const job = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(jobId);
        res.status(201).json({
          video: job,
          fileUrl: `/api/videos/${jobId}/stream`,
        });
      });
    }
  );

  router.get('/videos/:id/stream', requireAuth, (req, res) => {
    const job = db.prepare('SELECT filename, mime_type FROM video_jobs WHERE id = ?').get(req.params.id) as
      | { filename: string; mime_type: string }
      | undefined;
    if (!job) {
      res.status(404).json({ error: 'Video job not found.' });
      return;
    }
    const safeFilename = path.basename(job.filename);
    const resolvedPath = path.resolve(uploadsDir, safeFilename);
    if (!resolvedPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: 'Uploaded video file not found.' });
      return;
    }
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', job.mime_type || 'application/octet-stream');
    res.sendFile(resolvedPath);
  });

  router.post('/videos/:id/process', requireAuth, requireRole(['admin', 'operator']), (req: AuthedRequest, res) => {
    const job = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Video job not found.' });
      return;
    }
    const { status, framesProcessed, totalFrames, avgFps, detectionsCount, uniqueTracks } = req.body ?? {};
    const validStatuses = new Set(['uploaded', 'processing', 'completed', 'failed']);
    const nextStatus = typeof status === 'string' && validStatuses.has(status) ? status : 'processing';
    db.prepare(
      `UPDATE video_jobs
       SET status = ?, frames_processed = ?, total_frames = ?, avg_fps = ?, detections_count = ?, unique_tracks = ?,
           completed_at = CASE WHEN ? = 'completed' THEN ? ELSE completed_at END
       WHERE id = ?`
    ).run(
      nextStatus,
      Math.max(0, Number(framesProcessed || 0)),
      Math.max(0, Number(totalFrames || 0)),
      Math.max(0, Number(avgFps || 0)),
      Math.max(0, Number(detectionsCount || 0)),
      Math.max(0, Number(uniqueTracks || 0)),
      nextStatus,
      new Date().toISOString(),
      req.params.id
    );
    res.json({ video: db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(req.params.id) });
  });

  router.get('/videos/:id/status', requireAuth, (req, res) => {
    const job = db.prepare('SELECT * FROM video_jobs WHERE id = ?').get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'Video job not found.' });
      return;
    }
    res.json({ video: job });
  });

  // Ingest real CV detection, tracking, counting, density & risk events from active video processor
  router.post('/cv/ingest', requireAuth, requireRole(['admin', 'operator']), (req: AuthedRequest, res) => {
    const {
      cameraId,
      videoJobId,
      isDemo,
      detections,
      countEvents,
      densitySummary,
      riskEvents,
      processingFps,
    } = req.body ?? {};

    const cam = db.prepare('SELECT id, road_id FROM cameras WHERE id = ?').get(cameraId) as
      | { id: string; road_id: string }
      | undefined;
    if (!cam) {
      res.status(404).json({ error: 'Camera not found for CV ingestion.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const demoFlag = isDemo ? 1 : 0;

    db.exec('BEGIN');
    try {
      if (Array.isArray(detections)) {
        const stmt = db.prepare(
          `INSERT INTO vehicle_detection_events (camera_id, video_job_id, vehicle_class, confidence, track_id, bbox_json, lane_id, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const d of detections.slice(0, 30)) {
          stmt.run(
            cam.id,
            videoJobId || null,
            String(d.vehicleClass || 'car'),
            Number(d.confidence || 0.75),
            Number(d.trackId || 0),
            JSON.stringify(d.bbox || {}),
            String(d.laneId || 'lane-1'),
            demoFlag,
            nowIso
          );
        }
      }

      if (Array.isArray(countEvents)) {
        const stmt = db.prepare(
          `INSERT INTO vehicle_count_events (camera_id, road_id, track_id, line_id, lane_id, vehicle_class, direction, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const c of countEvents) {
          stmt.run(
            cam.id,
            cam.road_id,
            Number(c.trackId || 0),
            String(c.lineId || 'line-1'),
            String(c.laneId || 'lane-1'),
            String(c.vehicleClass || 'car'),
            String(c.direction || 'entry'),
            demoFlag,
            nowIso
          );
        }
      }

      if (densitySummary) {
        db.prepare(
          `INSERT INTO traffic_measurements (camera_id, road_id, vehicle_count, pcu_load, density_pct, density_level, congestion_severity, avg_speed_kmh, queue_length_m, flow_rate_vph, processing_fps, is_demo, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          cam.id,
          cam.road_id,
          Number(densitySummary.vehicleCount || 0),
          Number(densitySummary.pcuLoad || 0),
          Number(densitySummary.occupancyPct || 0),
          String(densitySummary.densityLevel || 'Low Traffic'),
          String(densitySummary.congestionSeverity || 'Normal'),
          Number(densitySummary.avgSpeedKmh || 40),
          Number(densitySummary.queueLengthMeters || 0),
          Number(densitySummary.flowRateVehPerHour || 0),
          Number(processingFps || 0),
          demoFlag,
          nowIso
        );

        db.prepare('UPDATE cameras SET fps = ?, last_connected_at = ?, status = ? WHERE id = ?').run(
          Number(processingFps || 0),
          nowIso,
          'active',
          cam.id
        );

        if (densitySummary.congestionSeverity === 'Heavy' || densitySummary.congestionSeverity === 'Severe') {
          const activeCong = db
            .prepare('SELECT id FROM congestion_events WHERE road_id = ? AND is_active = 1')
            .get(cam.road_id) as { id: number } | undefined;
          if (!activeCong) {
            db.prepare(
              `INSERT INTO congestion_events (camera_id, road_id, severity, vehicle_count, avg_speed_kmh, queue_length_m, duration_minutes, started_at, is_active, is_demo)
               VALUES (?, ?, ?, ?, ?, ?, 1, ?, 1, ?)`
            ).run(
              cam.id,
              cam.road_id,
              densitySummary.congestionSeverity,
              Number(densitySummary.vehicleCount || 0),
              Number(densitySummary.avgSpeedKmh || 0),
              Number(densitySummary.queueLengthMeters || 0),
              nowIso,
              demoFlag
            );
          }
          createDedupAlert({
            cameraId: cam.id,
            roadId: cam.road_id,
            category: densitySummary.congestionSeverity === 'Severe' ? 'Severe Congestion' : 'Heavy Traffic',
            severity: densitySummary.congestionSeverity === 'Severe' ? 'critical' : 'warning',
            title: `${densitySummary.congestionSeverity} Traffic Detected (${cam.id.toUpperCase()})`,
            details: `Density ${densitySummary.occupancyPct}%, avg speed ${densitySummary.avgSpeedKmh} km/h, queue ${densitySummary.queueLengthMeters}m.`,
            isDemo: demoFlag,
            hub,
          });
        }
      }

      if (Array.isArray(riskEvents)) {
        const stmt = db.prepare(
          `INSERT INTO risk_events (camera_id, road_id, track_id, indicator_type, risk_score, risk_level, evidence, calibrated_speed, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        for (const r of riskEvents.slice(0, 10)) {
          stmt.run(
            cam.id,
            cam.road_id,
            Number(r.trackId || 0),
            String(r.indicatorType),
            Number(r.riskScore || 50),
            String(r.riskLevel || 'Medium'),
            String(r.evidence || ''),
            r.calibratedSpeedAvailable ? 1 : 0,
            demoFlag,
            nowIso
          );
          if (r.riskLevel === 'High' || r.riskLevel === 'Critical') {
            createDedupAlert({
              cameraId: cam.id,
              roadId: cam.road_id,
              category: 'High-Risk Indicator',
              severity: r.riskLevel === 'Critical' ? 'critical' : 'warning',
              title: `${r.riskLevel} Risk Indicator: ${String(r.indicatorType).replace(/_/g, ' ')}`,
              details: String(r.evidence),
              isDemo: demoFlag,
              hub,
            });
          }
        }
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      res.status(500).json({ error: (err as Error).message });
      return;
    }

    hub.broadcastTraffic({
      type: 'traffic_update',
      cameraId: cam.id,
      roadId: cam.road_id,
      densitySummary,
      processingFps,
      timestamp: nowIso,
    });

    res.json({ ok: true });
  });

  // Server-side Gemini Vision frame analysis endpoint
  router.post('/cv/analyze-frame', requireAuth, requireRole(['admin', 'operator']), async (req: AuthedRequest, res) => {
    const { imageDataUrl, mimeType, cameraId } = req.body ?? {};
    if (typeof imageDataUrl !== 'string' || !imageDataUrl) {
      res.status(400).json({ error: 'Base64 frame imageDataUrl is required.' });
      return;
    }
    let validCameraId: string | null = null;
    if (typeof cameraId === 'string' && cameraId.trim()) {
      const camExists = db.prepare('SELECT id FROM cameras WHERE id = ?').get(cameraId.trim()) as { id: string } | undefined;
      if (!camExists) {
        res.status(404).json({ error: `Camera '${cameraId}' not found.` });
        return;
      }
      validCameraId = camExists.id;
    }
    try {
      const result = await analyzeTrafficFrameWithGemini(imageDataUrl, mimeType || 'image/jpeg');
      if (validCameraId && Array.isArray(result.vehicles)) {
        const nowIso = new Date().toISOString();
        const stmt = db.prepare(
          `INSERT INTO vehicle_detection_events (camera_id, vehicle_class, confidence, track_id, bbox_json, lane_id, is_demo, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
        );
        result.vehicles.forEach((v, idx) => {
          stmt.run(
            validCameraId,
            v.vehicleClass || 'car',
            Number(v.confidence || 0.8),
            9000 + idx,
            JSON.stringify(v.bbox || {}),
            v.laneHint || 'lane-1',
            nowIso
          );
        });
      }
      logAudit(req.user!.email, 'VISION_AI_FRAME', String(validCameraId || 'upload'), 'success', `Detected ${result.vehicles?.length ?? 0} vehicles via Gemini Vision`, req.user!.id);
      res.json(result);
    } catch (err) {
      const message = (err as Error).message || 'Vision analysis failed.';
      res.status(502).json({ error: message });
    }
  });

  // ======================== TRAFFIC, DETECTIONS & RISK ========================
  router.get('/traffic/live', requireAuth, (_req, res) => {
    const live = db
      .prepare(
        `SELECT m.*, r.name as road_name, c.name as camera_name, c.source_type, c.status as camera_status
         FROM traffic_measurements m
         JOIN roads r ON r.id = m.road_id
         JOIN cameras c ON c.id = m.camera_id
         WHERE m.id IN (SELECT MAX(id) FROM traffic_measurements GROUP BY camera_id)
         ORDER BY m.camera_id ASC`
      )
      .all();
    res.json({ live });
  });

  router.get('/traffic/density', requireAuth, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT m.*, r.name as road_name, r.lanes
         FROM traffic_measurements m
         JOIN roads r ON r.id = m.road_id
         ORDER BY m.recorded_at DESC LIMIT 80`
      )
      .all();
    res.json({ measurements: rows });
  });

  router.get('/weather/history', requireAuth, (_req, res) => {
    const observations = db
      .prepare('SELECT * FROM weather_observations ORDER BY recorded_at DESC LIMIT 24')
      .all();
    res.json({ observations });
  });

  router.get('/traffic/counts', requireAuth, (req, res) => {
    const { cameraId, vehicleClass, limit } = req.query;
    const lim = Math.min(500, Number(limit || 120));
    const clauses: string[] = [];
    const params: Array<string | number> = [];

    if (typeof cameraId === 'string' && cameraId && cameraId !== 'all') {
      clauses.push('e.camera_id = ?');
      params.push(cameraId);
    }
    if (typeof vehicleClass === 'string' && vehicleClass && vehicleClass !== 'all') {
      clauses.push('e.vehicle_class = ?');
      params.push(vehicleClass);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(lim);

    const events = db
      .prepare(
        `SELECT e.*, c.name as camera_name, r.name as road_name
         FROM vehicle_count_events e
         JOIN cameras c ON c.id = e.camera_id
         JOIN roads r ON r.id = e.road_id
         ${where}
         ORDER BY e.created_at DESC LIMIT ?`
      )
      .all(...params);

    const detections = db
      .prepare(
        `SELECT d.*, c.name as camera_name
         FROM vehicle_detection_events d
         JOIN cameras c ON c.id = d.camera_id
         ORDER BY d.created_at DESC LIMIT 120`
      )
      .all();

    res.json({ countEvents: events, detections });
  });

  router.get('/risk/events', requireAuth, (_req, res) => {
    const events = db
      .prepare(
        `SELECT re.*, c.name as camera_name, r.name as road_name
         FROM risk_events re
         JOIN cameras c ON c.id = re.camera_id
         JOIN roads r ON r.id = re.road_id
         ORDER BY re.created_at DESC LIMIT 100`
      )
      .all();
    res.json({ riskEvents: events });
  });

  // ======================== ML PREDICTIONS ========================
  router.post('/predictions/run', requireAuth, requireRole(['admin', 'operator', 'analyst']), (req: AuthedRequest, res) => {
    const { roadId, horizonMinutes, modelType } = req.body ?? {};
    const targetRoad = typeof roadId === 'string' && roadId ? roadId : 'all';
    const horizon = ([5, 15, 30].includes(Number(horizonMinutes)) ? Number(horizonMinutes) : 15) as 5 | 15 | 30;
    const selectedModel = (['random_forest', 'xgboost', 'lstm_sequence'].includes(String(modelType))
      ? String(modelType)
      : 'xgboost') as MLModelType;

    const rawRows = (
      targetRoad === 'all'
        ? db
            .prepare(
              `SELECT bucket as timestamp,
                      SUM(road_vol) as vehicleCount,
                      AVG(road_speed) as avgSpeedKmh,
                      AVG(road_density) as densityPct,
                      AVG(road_queue) as queueLengthMeters
               FROM (
                 SELECT strftime('%Y-%m-%dT%H:', recorded_at) || printf('%02d', (CAST(strftime('%M', recorded_at) AS INTEGER) / 15) * 15) || ':00.000Z' as bucket,
                        road_id,
                        AVG(vehicle_count) as road_vol,
                        AVG(avg_speed_kmh) as road_speed,
                        AVG(density_pct) as road_density,
                        AVG(queue_length_m) as road_queue
                 FROM traffic_measurements
                 GROUP BY bucket, road_id
               )
               GROUP BY bucket
               HAVING COUNT(DISTINCT road_id) >= 3
               ORDER BY bucket ASC`
            )
            .all()
        : db
            .prepare(
              `SELECT recorded_at as timestamp,
                      vehicle_count as vehicleCount,
                      avg_speed_kmh as avgSpeedKmh,
                      density_pct as densityPct,
                      queue_length_m as queueLengthMeters
               FROM traffic_measurements
               WHERE road_id = ?
               ORDER BY recorded_at ASC`
            )
            .all(targetRoad)
    ) as unknown as TrafficObservationRow[];

    const result = runTrafficPrediction(rawRows, horizon, selectedModel);
    const activeEval = result.evaluations.find((e) => e.modelType === selectedModel) || result.evaluations[0];
    const finalForecast = result.forecasts[result.forecasts.length - 1];

    if (finalForecast) {
      db.prepare(
        `INSERT INTO prediction_results (road_id, model_type, horizon_minutes, mae, rmse, r2, predicted_volume, predicted_density_pct, congestion_probability, data_status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        targetRoad,
        selectedModel,
        horizon,
        activeEval?.mae ?? 0,
        activeEval?.rmse ?? 0,
        activeEval?.r2 ?? 0,
        finalForecast.predictedVolume,
        finalForecast.predictedDensityPct,
        finalForecast.congestionProbability,
        result.dataStatus,
        new Date().toISOString()
      );
    }

    logAudit(req.user!.email, 'RUN_ML_PREDICTION', targetRoad, 'success', `Ran ${selectedModel} for ${horizon}m horizon`, req.user!.id);
    res.json(result);
  });

  router.get('/predictions/history', requireAuth, (_req, res) => {
    const history = db.prepare('SELECT * FROM prediction_results ORDER BY created_at DESC LIMIT 30').all();
    res.json({ history });
  });

  // ======================== ADAPTIVE SIGNAL OPTIMIZATION ========================
  router.get('/signals/recommendations', requireAuth, (_req, res) => {
    const latestRoads = db
      .prepare(
        `SELECT r.id as roadId, r.name as roadName, r.priority_weight as priorityWeight,
                COALESCE(m.vehicle_count, 15) as waitingVehicles,
                COALESCE(m.queue_length_m, 30) as queueLengthMeters,
                COALESCE(m.density_pct, 25) as densityPct
         FROM roads r
         LEFT JOIN traffic_measurements m ON m.id = (
           SELECT id FROM traffic_measurements m2 WHERE m2.road_id = r.id ORDER BY m2.recorded_at DESC LIMIT 1
         )
         ORDER BY r.id ASC`
      )
      .all() as Array<{
        roadId: string;
        roadName: string;
        priorityWeight: number;
        waitingVehicles: number;
        queueLengthMeters: number;
        densityPct: number;
      }>;

    const approaches: ApproachInput[] = latestRoads.map((r, idx) => ({
      ...r,
      avgWaitSeconds: Math.round(18 + r.densityPct * 0.65 + (idx === 1 ? 14 : 0)),
    }));

    const recommendation = recommendAdaptiveSignalTiming(approaches, DEFAULT_SIGNAL_CONFIG);
    const history = db.prepare('SELECT * FROM signal_simulations ORDER BY created_at DESC LIMIT 10').all();
    res.json({ approaches, ...recommendation, simulationHistory: history });
  });

  router.post('/signals/simulate', requireAuth, requireRole(['admin', 'operator', 'analyst']), (req: AuthedRequest, res) => {
    const { approaches, durationMinutes, config } = req.body ?? {};
    if (!Array.isArray(approaches) || approaches.length < 2) {
      res.status(400).json({ error: 'At least 2 intersection approaches are required for simulation.' });
      return;
    }
    for (const app of approaches) {
      if (
        !app ||
        typeof app.roadId !== 'string' ||
        !Number.isFinite(Number(app.waitingVehicles)) ||
        !Number.isFinite(Number(app.avgWaitSeconds)) ||
        Number(app.waitingVehicles) < 0 ||
        Number(app.avgWaitSeconds) < 0
      ) {
        res.status(400).json({ error: 'Approach demand values must be valid non-negative numbers.' });
        return;
      }
    }

    const mergedConfig = { ...DEFAULT_SIGNAL_CONFIG, ...(config || {}) };
    const rec = recommendAdaptiveSignalTiming(approaches, mergedConfig);
    const sim = runSignalComparisonSimulation(approaches, Number(durationMinutes || 15), mergedConfig);
    const nowIso = new Date().toISOString();

    const insertRec = db.prepare(
      `INSERT INTO signal_recommendations (road_id, waiting_vehicles, queue_length_m, density_pct, avg_wait_s, recommended_green_s, fixed_baseline_s, fairness_boost, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    rec.recommendations.forEach((r, idx) => {
      const app = approaches[idx];
      insertRec.run(
        r.roadId,
        Number(app.waitingVehicles),
        Number(app.queueLengthMeters),
        Number(app.densityPct),
        Number(app.avgWaitSeconds),
        r.recommendedGreenSeconds,
        r.fixedBaselineGreenSeconds,
        r.fairnessBoostApplied ? 1 : 0,
        r.reason,
        nowIso
      );
    });

    db.prepare(
      `INSERT INTO signal_simulations (duration_minutes, fixed_avg_wait_s, adaptive_avg_wait_s, fixed_avg_queue, adaptive_avg_queue, wait_reduction_pct, throughput_gain_pct, payload_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      sim.durationMinutes,
      sim.fixedTime.avgWaitSeconds,
      sim.adaptive.avgWaitSeconds,
      sim.fixedTime.avgQueueLength,
      sim.adaptive.avgQueueLength,
      sim.improvements.waitReductionPct,
      sim.improvements.throughputGainPct,
      JSON.stringify(sim),
      nowIso
    );

    logAudit(req.user!.email, 'RUN_SIGNAL_SIMULATION', 'intersection', 'success', `Simulated ${sim.durationMinutes}m Fixed vs Adaptive (${sim.improvements.waitReductionPct}% wait reduction)`, req.user!.id);
    res.json({ recommendation: rec, simulation: sim });
  });

  // ======================== ALERTS ========================
  router.get('/alerts', requireAuth, (req, res) => {
    const { severity, status, category, search } = req.query;
    const clauses: string[] = [];
    const params: string[] = [];

    if (typeof severity === 'string' && severity !== 'all') {
      clauses.push('severity = ?');
      params.push(severity);
    }
    if (status === 'open') {
      clauses.push('is_resolved = 0');
    } else if (status === 'resolved') {
      clauses.push('is_resolved = 1');
    }
    if (typeof category === 'string' && category !== 'all') {
      clauses.push('category = ?');
      params.push(category);
    }
    if (typeof search === 'string' && search.trim()) {
      clauses.push('(title LIKE ? OR details LIKE ?)');
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const alerts = db.prepare(`SELECT * FROM alerts ${where} ORDER BY created_at DESC LIMIT 200`).all(...params);
    res.json({ alerts });
  });

  router.patch('/alerts/:id/read', requireAuth, (req, res) => {
    db.prepare('UPDATE alerts SET is_read = 1 WHERE id = ?').run(req.params.id);
    res.json({ alert: db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id) });
  });

  router.patch('/alerts/:id/resolve', requireAuth, requireRole(['admin', 'operator']), (req: AuthedRequest, res) => {
    const nowIso = new Date().toISOString();
    db.prepare('UPDATE alerts SET is_resolved = 1, is_read = 1, resolved_by = ?, resolved_at = ? WHERE id = ?').run(
      req.user!.id,
      nowIso,
      req.params.id
    );
    const updated = db.prepare('SELECT * FROM alerts WHERE id = ?').get(req.params.id);
    hub.broadcastAlert({ type: 'alert_resolved', alert: updated });
    logAudit(req.user!.email, 'RESOLVE_ALERT', String(req.params.id), 'success', 'Resolved traffic alert', req.user!.id);
    res.json({ alert: updated });
  });

  // ======================== REPORTS & EXPORT ========================
  router.get('/reports/traffic', requireAuth, (req, res) => {
    const { roadId, severity, startDate, endDate } = req.query;
    const clauses: string[] = [];
    const params: string[] = [];

    if (typeof roadId === 'string' && roadId !== 'all') {
      clauses.push('m.road_id = ?');
      params.push(roadId);
    }
    if (typeof severity === 'string' && severity !== 'all') {
      clauses.push('m.congestion_severity = ?');
      params.push(severity);
    }
    if (typeof startDate === 'string' && startDate) {
      clauses.push('date(m.recorded_at) >= date(?)');
      params.push(startDate);
    }
    if (typeof endDate === 'string' && endDate) {
      clauses.push('date(m.recorded_at) <= date(?)');
      params.push(endDate);
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT m.*, r.name as road_name, c.name as camera_name
         FROM traffic_measurements m
         JOIN roads r ON r.id = m.road_id
         JOIN cameras c ON c.id = m.camera_id
         ${where}
         ORDER BY m.recorded_at DESC
         LIMIT 300`
      )
      .all(...params);

    const summary = db
      .prepare(
        `SELECT COUNT(*) as totalRecords,
                ROUND(AVG(m.vehicle_count), 1) as avgVehicleCount,
                ROUND(AVG(m.density_pct), 1) as avgDensityPct,
                ROUND(AVG(m.avg_speed_kmh), 1) as avgSpeedKmh,
                ROUND(MAX(m.queue_length_m), 1) as maxQueueMeters
         FROM traffic_measurements m
         ${where}`
      )
      .get(...params);

    res.json({ records: rows, summary });
  });

  router.get('/reports/export', requireAuth, (req, res) => {
    const { roadId, severity } = req.query;
    const clauses: string[] = [];
    const params: string[] = [];
    if (typeof roadId === 'string' && roadId !== 'all') {
      clauses.push('m.road_id = ?');
      params.push(roadId);
    }
    if (typeof severity === 'string' && severity !== 'all') {
      clauses.push('m.congestion_severity = ?');
      params.push(severity);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT m.recorded_at, r.name as road_name, c.name as camera_name, m.vehicle_count, m.pcu_load,
                m.density_pct, m.density_level, m.congestion_severity, m.avg_speed_kmh, m.queue_length_m,
                m.flow_rate_vph, m.is_demo
         FROM traffic_measurements m
         JOIN roads r ON r.id = m.road_id
         JOIN cameras c ON c.id = m.camera_id
         ${where}
         ORDER BY m.recorded_at DESC LIMIT 500`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const headers = [
      'recorded_at',
      'road_name',
      'camera_name',
      'vehicle_count',
      'pcu_load',
      'density_pct',
      'density_level',
      'congestion_severity',
      'avg_speed_kmh',
      'queue_length_m',
      'flow_rate_vph',
      'is_demo',
    ];
    const escapeCsv = (val: unknown) => {
      const str = String(val ?? '');
      return `"${str.replace(/"/g, '""')}"`;
    };
    const csvLines = [
      headers.join(','),
      ...rows.map((r) => headers.map((h) => escapeCsv(r[h])).join(',')),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="smartflow-traffic-report-${Date.now()}.csv"`);
    res.send(csvLines.join('\n'));
  });

  // ======================== USERS, SETTINGS & SYSTEM HEALTH ========================
  router.get('/users', requireAuth, requireRole(['admin']), (_req, res) => {
    const users = db
      .prepare('SELECT id, email, full_name, role, is_active, created_at, last_login_at FROM users ORDER BY id ASC')
      .all();
    res.json({ users });
  });

  router.post('/users', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { email, fullName, password, role } = req.body ?? {};
    if (!email || !fullName || !password || password.length < 8) {
      res.status(400).json({ error: 'Valid email, full name, and password (min 8 chars) required.' });
      return;
    }
    const validRole = ['admin', 'operator', 'analyst'].includes(role) ? role : 'analyst';
    const exists = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(String(email).trim());
    if (exists) {
      res.status(409).json({ error: 'Email already exists.' });
      return;
    }
    const info = db
      .prepare('INSERT INTO users (email, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
      .run(String(email).trim().toLowerCase(), String(fullName).trim(), hashPassword(password), validRole, new Date().toISOString());

    logAudit(req.user!.email, 'CREATE_USER', String(email), 'success', `Created user with role ${validRole}`, req.user!.id);
    res.status(201).json({
      user: db
        .prepare('SELECT id, email, full_name, role, is_active, created_at FROM users WHERE id = ?')
        .get(info.lastInsertRowid),
    });
  });

  router.patch('/users/:id', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { role, isActive } = req.body ?? {};
    const existing = db.prepare('SELECT id, email, role, is_active FROM users WHERE id = ?').get(req.params.id) as
      | { id: number; email: string; role: string; is_active: number }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const nextRole = role && ['admin', 'operator', 'analyst'].includes(role) ? role : existing.role;
    const nextActive = isActive !== undefined ? (isActive ? 1 : 0) : existing.is_active;
    db.prepare('UPDATE users SET role = ?, is_active = ? WHERE id = ?').run(nextRole, nextActive, req.params.id);
    logAudit(req.user!.email, 'UPDATE_USER', existing.email, 'success', `Role=${nextRole}, active=${nextActive}`, req.user!.id);
    res.json({
      user: db
        .prepare('SELECT id, email, full_name, role, is_active, created_at, last_login_at FROM users WHERE id = ?')
        .get(req.params.id),
    });
  });

  router.patch('/users/:id/password', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const { newPassword } = req.body ?? {};
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ error: 'New password (min 8 characters) is required.' });
      return;
    }
    const existing = db.prepare('SELECT id, email FROM users WHERE id = ?').get(req.params.id) as
      | { id: number; email: string }
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), existing.id);
    logAudit(req.user!.email, 'ADMIN_RESET_PASSWORD', existing.email, 'success', 'Administrator updated user password', req.user!.id);
    res.json({ ok: true });
  });

  router.get('/settings', requireAuth, (_req, res) => {
    const rows = db.prepare('SELECT key, value, updated_at FROM system_settings').all() as Array<{
      key: string;
      value: string;
      updated_at: string;
    }>;
    const settings: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        settings[r.key] = JSON.parse(r.value);
      } catch {
        settings[r.key] = r.value;
      }
    }
    res.json({ settings });
  });

  const ALLOWED_SETTINGS_KEYS = new Set([
    'registration_enabled',
    'confidence_threshold',
    'supported_classes',
    'density_thresholds',
    'weather_city',
    'weather_lat',
    'weather_lon',
  ]);

  router.put('/settings', requireAuth, requireRole(['admin']), (req: AuthedRequest, res) => {
    const entries = Object.entries(req.body ?? {}).filter(([key]) => ALLOWED_SETTINGS_KEYS.has(key));
    if (entries.length === 0) {
      res.status(400).json({ error: 'No valid configuration keys supplied.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const stmt = db.prepare(
      'INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    for (const [key, value] of entries) {
      stmt.run(key, typeof value === 'string' ? value : JSON.stringify(value), nowIso);
    }
    logAudit(req.user!.email, 'UPDATE_SETTINGS', 'system_settings', 'success', `Updated keys: ${entries.map((e) => e[0]).join(', ')}`, req.user!.id);
    res.json({ ok: true });
  });

  router.get('/system/health', requireAuth, (_req, res) => {
    const mem = process.memoryUsage();
    const tableCounts = {
      users: (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c,
      cameras: (db.prepare('SELECT COUNT(*) as c FROM cameras').get() as { c: number }).c,
      measurements: (db.prepare('SELECT COUNT(*) as c FROM traffic_measurements').get() as { c: number }).c,
      detections: (db.prepare('SELECT COUNT(*) as c FROM vehicle_detection_events').get() as { c: number }).c,
      countEvents: (db.prepare('SELECT COUNT(*) as c FROM vehicle_count_events').get() as { c: number }).c,
      alerts: (db.prepare('SELECT COUNT(*) as c FROM alerts').get() as { c: number }).c,
      predictions: (db.prepare('SELECT COUNT(*) as c FROM prediction_results').get() as { c: number }).c,
    };
    const logs = db.prepare('SELECT * FROM system_logs ORDER BY created_at DESC LIMIT 40').all();

    res.json({
      uptimeSeconds: Math.round(process.uptime()),
      nodeVersion: process.version,
      memoryMb: {
        rss: Math.round(mem.rss / 1024 / 1024),
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      },
      websocketClients: hub.getClientCount(),
      tableCounts,
      logs,
    });
  });

  return router;
}
