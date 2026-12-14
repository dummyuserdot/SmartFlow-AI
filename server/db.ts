import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync } from 'node:crypto';
import path from 'node:path';
import { DEFAULT_DENSITY_THRESHOLDS } from '../src/engine/density';

const dbPath = process.env.SMARTFLOW_DB_PATH || path.resolve(process.cwd(), 'smartflow.db');
export const db = new DatabaseSync(dbPath);

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function initDatabase(): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'analyst')),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      reset_code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS roads (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      corridor TEXT NOT NULL,
      lanes INTEGER NOT NULL DEFAULT 3,
      speed_limit_kmh INTEGER NOT NULL DEFAULT 50,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      priority_weight REAL NOT NULL DEFAULT 1.0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cameras (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      road_id TEXT NOT NULL,
      location TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('demo_video', 'uploaded_video', 'simulated_feed', 'rtsp_stream')),
      source_url TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('active', 'idle', 'offline', 'error')),
      enabled INTEGER NOT NULL DEFAULT 1,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      counting_line_json TEXT NOT NULL,
      fps REAL NOT NULL DEFAULT 0,
      last_connected_at TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (road_id) REFERENCES roads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS video_jobs (
      id TEXT PRIMARY KEY,
      camera_id TEXT,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      source_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('uploaded', 'processing', 'completed', 'failed')),
      frames_processed INTEGER NOT NULL DEFAULT 0,
      total_frames INTEGER NOT NULL DEFAULT 0,
      avg_fps REAL NOT NULL DEFAULT 0,
      detections_count INTEGER NOT NULL DEFAULT 0,
      unique_tracks INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS vehicle_detection_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      video_job_id TEXT,
      vehicle_class TEXT NOT NULL,
      confidence REAL NOT NULL,
      track_id INTEGER NOT NULL,
      bbox_json TEXT NOT NULL,
      lane_id TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vehicle_tracking_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      track_id INTEGER NOT NULL,
      vehicle_class TEXT NOT NULL,
      direction TEXT NOT NULL,
      lane_id TEXT NOT NULL,
      frames_tracked INTEGER NOT NULL,
      avg_confidence REAL NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      started_at TEXT NOT NULL,
      ended_at TEXT NOT NULL,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vehicle_count_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      road_id TEXT NOT NULL,
      track_id INTEGER NOT NULL,
      line_id TEXT NOT NULL,
      lane_id TEXT NOT NULL,
      vehicle_class TEXT NOT NULL,
      direction TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE,
      FOREIGN KEY (road_id) REFERENCES roads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS traffic_measurements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      road_id TEXT NOT NULL,
      vehicle_count INTEGER NOT NULL,
      pcu_load REAL NOT NULL,
      density_pct REAL NOT NULL,
      density_level TEXT NOT NULL,
      congestion_severity TEXT NOT NULL,
      avg_speed_kmh REAL NOT NULL,
      queue_length_m REAL NOT NULL,
      flow_rate_vph INTEGER NOT NULL,
      processing_fps REAL NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE,
      FOREIGN KEY (road_id) REFERENCES roads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS congestion_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      road_id TEXT NOT NULL,
      severity TEXT NOT NULL,
      vehicle_count INTEGER NOT NULL,
      avg_speed_kmh REAL NOT NULL,
      queue_length_m REAL NOT NULL,
      duration_minutes INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      ended_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE,
      FOREIGN KEY (road_id) REFERENCES roads(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS prediction_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      road_id TEXT NOT NULL,
      model_type TEXT NOT NULL,
      horizon_minutes INTEGER NOT NULL,
      mae REAL NOT NULL,
      rmse REAL NOT NULL,
      r2 REAL NOT NULL,
      predicted_volume INTEGER NOT NULL,
      predicted_density_pct REAL NOT NULL,
      congestion_probability REAL NOT NULL,
      data_status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT NOT NULL,
      road_id TEXT NOT NULL,
      track_id INTEGER NOT NULL,
      indicator_type TEXT NOT NULL,
      risk_score INTEGER NOT NULL,
      risk_level TEXT NOT NULL,
      evidence TEXT NOT NULL,
      calibrated_speed INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (camera_id) REFERENCES cameras(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS signal_recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      road_id TEXT NOT NULL,
      waiting_vehicles INTEGER NOT NULL,
      queue_length_m REAL NOT NULL,
      density_pct REAL NOT NULL,
      avg_wait_s REAL NOT NULL,
      recommended_green_s INTEGER NOT NULL,
      fixed_baseline_s INTEGER NOT NULL,
      fairness_boost INTEGER NOT NULL DEFAULT 0,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signal_simulations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      duration_minutes INTEGER NOT NULL,
      fixed_avg_wait_s REAL NOT NULL,
      adaptive_avg_wait_s REAL NOT NULL,
      fixed_avg_queue REAL NOT NULL,
      adaptive_avg_queue REAL NOT NULL,
      wait_reduction_pct REAL NOT NULL,
      throughput_gain_pct REAL NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      camera_id TEXT,
      road_id TEXT,
      category TEXT NOT NULL,
      severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      is_resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by INTEGER,
      resolved_at TEXT,
      dedup_key TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weather_observations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      city TEXT NOT NULL,
      temperature_c REAL,
      rain_mm REAL,
      visibility_km REAL,
      condition_label TEXT NOT NULL,
      wind_kmh REAL,
      is_available INTEGER NOT NULL DEFAULT 1,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      actor_email TEXT NOT NULL,
      action TEXT NOT NULL,
      resource TEXT NOT NULL,
      status TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_measurements_road_time ON traffic_measurements(road_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_detections_cam_time ON vehicle_detection_events(camera_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_counts_road_time ON vehicle_count_events(road_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(is_resolved, severity, created_at);
  `);

  seedInitialData();
}

function seedInitialData(): void {
  const nowIso = new Date().toISOString();

  const roleCount = (db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number }).c;
  if (roleCount === 0) {
    const insertRole = db.prepare('INSERT INTO roles (name, description) VALUES (?, ?)');
    insertRole.run('admin', 'Full system administration, user/camera management, threshold configuration');
    insertRole.run('operator', 'Video processing, live monitoring, alert resolution, signal simulation');
    insertRole.run('analyst', 'Read-only access to dashboards, analytics, predictions, and report exports');
  }

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount === 0) {
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@smartflow.ai';
    const adminPass = process.env.ADMIN_PASSWORD || 'Admin@SmartFlow2026';
    const insertUser = db.prepare(
      'INSERT INTO users (email, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    );
    insertUser.run(adminEmail, 'System Administrator', hashPassword(adminPass), 'admin', nowIso);
    insertUser.run('operator@smartflow.ai', 'Traffic Operations Lead', hashPassword('Operator@2026'), 'operator', nowIso);
    insertUser.run('analyst@smartflow.ai', 'Mobility Data Analyst', hashPassword('Analyst@2026'), 'analyst', nowIso);
  }

  const settingsCount = (db.prepare('SELECT COUNT(*) as c FROM system_settings').get() as { c: number }).c;
  if (settingsCount === 0) {
    const setStmt = db.prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)');
    setStmt.run('registration_enabled', 'true', nowIso);
    setStmt.run('confidence_threshold', '0.45', nowIso);
    setStmt.run('supported_classes', JSON.stringify(['car', 'motorcycle', 'bus', 'truck', 'bicycle']), nowIso);
    setStmt.run('density_thresholds', JSON.stringify(DEFAULT_DENSITY_THRESHOLDS), nowIso);
    setStmt.run('weather_city', process.env.WEATHER_CITY || 'San Francisco', nowIso);
    setStmt.run('weather_lat', process.env.WEATHER_LAT || '37.7749', nowIso);
    setStmt.run('weather_lon', process.env.WEATHER_LON || '-122.4194', nowIso);
  }

  const roadCount = (db.prepare('SELECT COUNT(*) as c FROM roads').get() as { c: number }).c;
  if (roadCount === 0) {
    const insertRoad = db.prepare(
      'INSERT INTO roads (id, name, corridor, lanes, speed_limit_kmh, lat, lng, priority_weight, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insertRoad.run('road-a', 'Market St Northbound (Road A)', 'Central Civic Corridor', 3, 50, 37.7765, -122.4175, 1.15, nowIso);
    insertRoad.run('road-b', 'Howard St Eastbound (Road B)', 'Crosstown Connector', 2, 45, 37.7742, -122.4148, 1.0, nowIso);
    insertRoad.run('road-c', 'Van Ness Ave Southbound (Road C)', 'Transit Arterial', 3, 55, 37.7751, -122.4202, 1.1, nowIso);
    insertRoad.run('road-d', 'I-80 Ramp Approach (Road D)', 'Expressway Feeder', 4, 65, 37.7728, -122.4184, 1.2, nowIso);
  }

  const camCount = (db.prepare('SELECT COUNT(*) as c FROM cameras').get() as { c: number }).c;
  if (camCount === 0) {
    const insertCam = db.prepare(
      `INSERT INTO cameras (id, name, road_id, location, source_type, source_url, status, enabled, lat, lng, counting_line_json, fps, last_connected_at, error_message, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const defaultLine = JSON.stringify([
      { id: 'line-north', label: 'Primary Stop Bar Line', x1: 0.1, y1: 0.56, x2: 0.9, y2: 0.56, entryDirection: 'southbound', laneId: 'lane-1' },
    ]);
    insertCam.run(
      'cam-01',
      'CAM-01 · Civic Junction North',
      'road-a',
      'Market St & 8th St',
      'demo_video',
      '/src/assets/images/cam_intersection_north_1797226411779.jpg',
      'active',
      1,
      37.7765,
      -122.4175,
      defaultLine,
      24.0,
      nowIso,
      null,
      nowIso
    );
    insertCam.run(
      'cam-02',
      'CAM-02 · Expressway Feeder',
      'road-d',
      'I-80 Westbound Approach',
      'simulated_feed',
      '/src/assets/images/cam_highway_express_1797226412686.jpg',
      'active',
      1,
      37.7728,
      -122.4184,
      defaultLine,
      28.5,
      nowIso,
      null,
      nowIso
    );
    insertCam.run(
      'cam-03',
      'CAM-03 · Downtown Avenue',
      'road-c',
      'Van Ness & Broadway',
      'demo_video',
      '/src/assets/images/cam_downtown_avenue_1797226411563.jpg',
      'active',
      1,
      37.7751,
      -122.4202,
      defaultLine,
      22.0,
      nowIso,
      null,
      nowIso
    );
    insertCam.run(
      'cam-04',
      'CAM-04 · Howard RTSP External',
      'road-b',
      'Howard St & 7th St',
      'rtsp_stream',
      'rtsp://192.168.10.44:554/stream1',
      'offline',
      1,
      37.7742,
      -122.4148,
      defaultLine,
      0,
      null,
      'RTSP hardware camera unreachable on local network (honest disconnected state)',
      nowIso
    );
  }

  const measCount = (db.prepare('SELECT COUNT(*) as c FROM traffic_measurements').get() as { c: number }).c;
  if (measCount === 0) {
    // Seed 96 chronological 15-min intervals (24 hours) per road for genuine ML time-series splits
    const insertMeas = db.prepare(
      `INSERT INTO traffic_measurements (camera_id, road_id, vehicle_count, pcu_load, density_pct, density_level, congestion_severity, avg_speed_kmh, queue_length_m, flow_rate_vph, processing_fps, is_demo, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
    );
    const insertCount = db.prepare(
      `INSERT INTO vehicle_count_events (camera_id, road_id, track_id, line_id, lane_id, vehicle_class, direction, is_demo, created_at)
       VALUES (?, ?, ?, 'line-north', ?, ?, ?, 1, ?)`
    );
    const roads = [
      { roadId: 'road-a', camId: 'cam-01', baseVol: 48, peakAmp: 28, speedBase: 44 },
      { roadId: 'road-b', camId: 'cam-04', baseVol: 20, peakAmp: 11, speedBase: 48 },
      { roadId: 'road-c', camId: 'cam-03', baseVol: 36, peakAmp: 20, speedBase: 46 },
      { roadId: 'road-d', camId: 'cam-02', baseVol: 58, peakAmp: 30, speedBase: 54 },
    ];
    const nowMs = Date.now();
    const classes = ['car', 'car', 'car', 'motorcycle', 'bus', 'truck', 'bicycle'];

    db.exec('BEGIN');
    try {
      for (let i = 95; i >= 0; i--) {
        const ts = new Date(nowMs - i * 15 * 60 * 1000);
        const hour = ts.getUTCHours() + ts.getUTCMinutes() / 60;
        // Morning + evening bimodal traffic curve
        const morningPeak = Math.exp(-((hour - 8.5) ** 2) / 6);
        const eveningPeak = Math.exp(-((hour - 17.5) ** 2) / 7);
        const diurnal = 0.45 + 0.65 * Math.max(morningPeak, eveningPeak);

        for (const r of roads) {
          const wave = Math.sin(i * 0.45 + r.baseVol) * 3;
          const vehCount = Math.max(6, Math.round(r.baseVol * diurnal + r.peakAmp * Math.max(morningPeak, eveningPeak) * 0.4 + wave));
          const densityPct = Number(Math.min(94, Math.max(10, (vehCount / 92) * 100)).toFixed(1));
          const avgSpeed = Number(Math.max(8, r.speedBase * (1 - densityPct / 128)).toFixed(1));
          const queueLen = Number((vehCount * 2.15).toFixed(1));
          const pcu = Number((vehCount * 1.18).toFixed(1));
          const densityLevel =
            densityPct > 75 ? 'Critical Congestion' : densityPct > 50 ? 'High Traffic' : densityPct > 25 ? 'Medium Traffic' : 'Low Traffic';
          const severity =
            densityPct > 75 ? 'Severe' : densityPct > 52 ? 'Heavy' : densityPct > 30 ? 'Slow' : 'Normal';

          insertMeas.run(
            r.camId,
            r.roadId,
            vehCount,
            pcu,
            densityPct,
            densityLevel,
            severity,
            avgSpeed,
            queueLen,
            vehCount * 16,
            r.camId === 'cam-04' ? 0 : 24.5,
            ts.toISOString()
          );
        }

        // Seed representative count events for the most recent 24 intervals
        if (i < 24) {
          for (let k = 0; k < 4; k++) {
            const r = roads[k % roads.length];
            const vClass = classes[(i + k) % classes.length];
            insertCount.run(
              r.camId,
              r.roadId,
              100 + i * 10 + k,
              `lane-${(k % 3) + 1}`,
              vClass,
              k % 2 === 0 ? 'entry' : 'exit',
              ts.toISOString()
            );
          }
        }
      }

      // Seed representative detections, congestion events, risk events, alerts, and logs
      const insertDet = db.prepare(
        `INSERT INTO vehicle_detection_events (camera_id, vehicle_class, confidence, track_id, bbox_json, lane_id, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`
      );
      for (let d = 0; d < 18; d++) {
        const cam = d % 3 === 0 ? 'cam-01' : d % 3 === 1 ? 'cam-02' : 'cam-03';
        const cls = classes[d % classes.length];
        insertDet.run(
          cam,
          cls,
          Number((0.76 + (d % 5) * 0.04).toFixed(2)),
          400 + d,
          JSON.stringify({ x: 0.15 + (d % 4) * 0.18, y: 0.35 + (d % 3) * 0.15, width: 0.11, height: 0.13 }),
          `lane-${(d % 3) + 1}`,
          new Date(nowMs - d * 120000).toISOString()
        );
      }

      db.prepare(
        `INSERT INTO congestion_events (camera_id, road_id, severity, vehicle_count, avg_speed_kmh, queue_length_m, duration_minutes, started_at, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`
      ).run('cam-02', 'road-d', 'Heavy', 74, 17.4, 159.1, 22, new Date(nowMs - 22 * 60000).toISOString());

      db.prepare(
        `INSERT INTO congestion_events (camera_id, road_id, severity, vehicle_count, avg_speed_kmh, queue_length_m, duration_minutes, started_at, is_active, is_demo)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`
      ).run('cam-01', 'road-a', 'Slow', 54, 24.8, 116.1, 14, new Date(nowMs - 14 * 60000).toISOString());

      db.prepare(
        `INSERT INTO risk_events (camera_id, road_id, track_id, indicator_type, risk_score, risk_level, evidence, calibrated_speed, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`
      ).run(
        'cam-01',
        'road-a',
        412,
        'sudden_braking_proxy',
        68,
        'High',
        'Normalized displacement speed dropped 74% over 0.40s approaching stop bar (uncalibrated pixel-space proxy).',
        new Date(nowMs - 9 * 60000).toISOString()
      );

      db.prepare(
        `INSERT INTO risk_events (camera_id, road_id, track_id, indicator_type, risk_score, risk_level, evidence, calibrated_speed, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`
      ).run(
        'cam-02',
        'road-d',
        429,
        'unsafe_proximity_ttc',
        54,
        'Medium',
        'Converging trajectory gap narrowed to 8.4 frames between tracked vehicles #429 and #430.',
        new Date(nowMs - 18 * 60000).toISOString()
      );

      const insertAlert = db.prepare(
        `INSERT INTO alerts (camera_id, road_id, category, severity, title, details, is_read, is_resolved, dedup_key, is_demo, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, 1, ?)`
      );
      insertAlert.run(
        'cam-02',
        'road-d',
        'Heavy Traffic',
        'warning',
        'Heavy Queue Density on I-80 Ramp Approach',
        'Occupancy reached 80.4% with average speed dropping to 17.4 km/h (demo historical seed).',
        'cam-02:Heavy Traffic',
        new Date(nowMs - 15 * 60000).toISOString()
      );
      insertAlert.run(
        'cam-04',
        'road-b',
        'Camera Offline',
        'critical',
        'CAM-04 RTSP Stream Unreachable',
        'rtsp://192.168.10.44:554/stream1 timed out during health probe.',
        'cam-04:Camera Offline',
        new Date(nowMs - 30 * 60000).toISOString()
      );
      insertAlert.run(
        'cam-01',
        'road-a',
        'High-Risk Indicator',
        'warning',
        'Sudden Braking Proxy Detected on Market St',
        'Tracked vehicle #412 showed 74% deceleration proxy near crosswalk.',
        'cam-01:High-Risk Indicator',
        new Date(nowMs - 9 * 60000).toISOString()
      );

      db.prepare(
        `INSERT INTO system_logs (actor_email, action, resource, status, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run('system@smartflow.ai', 'INIT_DATABASE', 'sqlite', 'success', 'Initialized SmartFlow AI schema and tagged demo seed baseline.', nowIso);

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
