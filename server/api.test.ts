import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import express from 'express';

const testDbPath = path.join(os.tmpdir(), `smartflow-api-test-${process.pid}-${Date.now()}.db`);
process.env.SMARTFLOW_DB_PATH = testDbPath;

const { initDatabase, db } = await import('./db');
const { verifyPassword, createSessionToken, verifySessionToken } = await import('./auth');
const { createApiRouter } = await import('./routes');

initDatabase();

const app = express();
app.use(express.json());
app.use(
  '/api',
  createApiRouter({
    broadcastTraffic: () => {},
    broadcastAlert: () => {},
    getClientCount: () => 0,
  })
);

let server: http.Server;
let baseUrl: string;

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}/api`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
  db.close();
  for (const suffix of ['', '-wal', '-shm']) {
    const file = `${testDbPath}${suffix}`;
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
});

test('Database seeds scrypt-hashed users and validates session tokens', () => {
  const admin = db
    .prepare("SELECT id, email, full_name, password_hash, role, is_active FROM users WHERE email = 'admin@smartflow.ai'")
    .get() as {
    id: number;
    email: string;
    full_name: string;
    password_hash: string;
    role: 'admin';
    is_active: number;
  };
  assert.ok(admin);
  assert.ok(admin.password_hash.includes(':'));
  assert.notEqual(admin.password_hash, 'Admin@SmartFlow2026');
  assert.equal(verifyPassword('Admin@SmartFlow2026', admin.password_hash), true);
  assert.equal(verifyPassword('wrong-password', admin.password_hash), false);

  const session = createSessionToken({
    id: admin.id,
    email: admin.email,
    fullName: admin.full_name,
    role: admin.role,
    isActive: Boolean(admin.is_active),
  });
  const verified = verifySessionToken(session.token);
  assert.ok(verified);
  assert.equal(verified?.user.email, 'admin@smartflow.ai');
});

test('Password reset endpoint never leaks verification codes in HTTP response', async () => {
  const res = await fetch(`${baseUrl}/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@smartflow.ai' }),
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal('demoResetCode' in body, false);
  assert.equal('resetCode' in body, false);
  assert.equal(typeof body.message, 'string');
});

test('Unauthenticated requests are blocked on protected routes and video streams', async () => {
  const ov = await fetch(`${baseUrl}/dashboard/overview`);
  assert.equal(ov.status, 401);

  const stream = await fetch(`${baseUrl}/videos/nonexistent/stream`);
  assert.equal(stream.status, 401);
});

test('RBAC blocks analyst mutations while enforcing allowlisted settings and input validation', async () => {
  const analystLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'analyst@smartflow.ai', password: 'Analyst@2026' }),
  });
  assert.equal(analystLogin.status, 200);
  const { token: analystToken } = (await analystLogin.json()) as { token: string };

  const adminUsersAttempt = await fetch(`${baseUrl}/users`, {
    headers: { Authorization: `Bearer ${analystToken}` },
  });
  assert.equal(adminUsersAttempt.status, 403);

  const settingsAttempt = await fetch(`${baseUrl}/settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${analystToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence_threshold: 0.55 }),
  });
  assert.equal(settingsAttempt.status, 403);

  const adminLogin = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@smartflow.ai', password: 'Admin@SmartFlow2026' }),
  });
  assert.equal(adminLogin.status, 200);
  const { token: adminToken } = (await adminLogin.json()) as { token: string };

  const badSettingsKey = await fetch(`${baseUrl}/settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ unauthorized_key: 'evil' }),
  });
  assert.equal(badSettingsKey.status, 400);

  const goodSettingsKey = await fetch(`${baseUrl}/settings`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ confidence_threshold: 0.5 }),
  });
  assert.equal(goodSettingsKey.status, 200);

  const dupRoad = await fetch(`${baseUrl}/roads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: 'road-a', name: 'Duplicate Road', corridor: 'North' }),
  });
  assert.equal(dupRoad.status, 409);

  const missingCamVision = await fetch(`${baseUrl}/cv/analyze-frame`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQ', cameraId: 'cam-does-not-exist' }),
  });
  assert.equal(missingCamVision.status, 404);
});
