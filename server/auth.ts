import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db';
import type { UserRole } from '../src/engine/types';

const AUTH_SECRET = process.env.AUTH_SECRET || randomBytes(32).toString('hex');

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionId?: string;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return timingSafeEqual(derived, storedBuf);
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function createSessionToken(user: AuthUser, userAgent?: string): { token: string; sessionId: string; expiresAt: string } {
  const sessionId = randomBytes(16).toString('hex');
  const rawSecret = randomBytes(24).toString('hex');
  const payload = `${sessionId}.${user.id}.${rawSecret}`;
  const sig = createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  const token = `${payload}.${sig}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  db.prepare(
    'INSERT INTO sessions (id, user_id, token_hash, user_agent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(sessionId, user.id, hashToken(token), userAgent || 'unknown', now.toISOString(), expires.toISOString());

  return { token, sessionId, expiresAt: expires.toISOString() };
}

export function verifySessionToken(token: string): { user: AuthUser; sessionId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [sessionId, userIdStr, rawSecret, sig] = parts;
  const payload = `${sessionId}.${userIdStr}.${rawSecret}`;
  const expectedSig = createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  if (sig.length !== expectedSig.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) {
    return null;
  }

  const row = db
    .prepare(
      `SELECT s.id as session_id, s.expires_at, s.revoked_at, u.id, u.email, u.full_name, u.role, u.is_active
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.token_hash = ?`
    )
    .get(sessionId, hashToken(token)) as
    | {
        session_id: string;
        expires_at: string;
        revoked_at: string | null;
        id: number;
        email: string;
        full_name: string;
        role: UserRole;
        is_active: number;
      }
    | undefined;

  if (!row) return null;
  if (row.revoked_at || !row.is_active) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) return null;

  return {
    sessionId: row.session_id,
    user: {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role,
      isActive: Boolean(row.is_active),
    },
  };
}

export function logAudit(
  actorEmail: string,
  action: string,
  resource: string,
  status: 'success' | 'denied' | 'error',
  details: string,
  userId?: number
): void {
  db.prepare(
    'INSERT INTO system_logs (user_id, actor_email, action, resource, status, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId ?? null, actorEmail, action, resource, status, details, new Date().toISOString());
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.user = verified.user;
  req.sessionId = verified.sessionId;
  next();
}

export function requireRole(allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      logAudit(
        req.user.email,
        'RBAC_DENIED',
        req.originalUrl,
        'denied',
        `Role '${req.user.role}' attempted restricted action requiring ${allowedRoles.join('/')}`,
        req.user.id
      );
      res.status(403).json({
        error: `Insufficient permissions. Requires ${allowedRoles.join(' or ')} role.`,
      });
      return;
    }
    next();
  };
}
