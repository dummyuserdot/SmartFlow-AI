# SmartFlow AI — Security Audit

## 1. Threat Surface Reviewed
- **Authentication & Sessions**: `server/auth.ts`, `server/routes.ts:116-322`, `src/lib/api.ts`, `src/pages/LoginPage.tsx`
- **Authorization (RBAC)**: `requireAuth` and `requireRole` middleware on 30+ API routes
- **File Uploads & Media Delivery**: `multer` configuration + `/api/videos/:id/stream`
- **Input Validation & Database Layer**: Parameterized SQLite prepared statements across `server/db.ts` and `server/routes.ts`
- **Dependency Audit**: `bun audit` against `bun.lock` (`328` packages inspected -> **`0` known vulnerabilities**)

## 2. Resolved Security Findings
| Severity | Issue | Location | Fix Applied & Verification |
|---|---|---|---|
| **Critical** | Password reset endpoint returned `demoResetCode` directly in HTTP response without throttling. | `server/routes.ts:210-246` | Removed `demoResetCode` from response, added per-IP throttling (`429`), added admin-authenticated password reset (`PATCH /api/users/:id/password`). Verified via test + live request (`forgotHasDemoCode: false`). |
| **High** | Static predictable `AUTH_SECRET` fallback string when env var unset. | `server/auth.ts:6` | Replaced static literal with `randomBytes(32).toString('hex')` runtime generation; documented empty `AUTH_SECRET=` in `.env.example`. |
| **High** | Unauthenticated `express.static('/uploads')` exposed all uploaded videos publicly. | `server.ts:18` | Removed public static mount; replaced with `requireAuth`-gated, path-confined `GET /api/videos/:id/stream` (`X-Content-Type-Options: nosniff`). Verified `/uploads/*` no longer serves files and unauthenticated `/api/videos/*/stream` returns `401`. |
| **High** | Session Bearer token persisted in `localStorage`. | `src/lib/api.ts:12-31` | Switched to in-memory JavaScript token/user variables (`inMemoryToken`, `inMemoryUser`). |
| **Medium** | Permissive `multer` upload validation and unallowlisted `PUT /api/settings`. | `server/routes.ts:36-65, 1459-1484` | Added strict `ALLOWED_EXT` + `ALLOWED_MIME` checks and `ALLOWED_SETTINGS_KEYS` allowlist (`400` on invalid keys). |
| **Low** | `.env.example` contained literal secret placeholder strings. | `.env.example` | Cleared placeholder secrets to empty env declarations. |

## 3. Verified Security Controls
- **Password Hashing**: `scryptSync` (64-byte key derivation + random 16-byte salt per user) with `timingSafeEqual` signature & hash checks.
- **SQL Injection Resistance**: 100% of queries in `server/routes.ts` and `server/db.ts` use parameterized `?` placeholders.
- **XSS Safety**: Zero `dangerouslySetInnerHTML` or raw HTML string injection across `src/`.
- **RBAC Enforcement**: Verified live and in `server/api.test.ts` — unauthenticated callers receive `401`, and `analyst` accounts receive `403` on `/api/users`, `/api/users/:id/password`, `/api/settings` (`PUT`), `/api/cameras` (`POST`), and `/api/alerts/:id/resolve`.

## 4. Residual Advisory Notes
- **WebSockets (`/ws/traffic`, `/ws/alerts`)**: Broadcast operational telemetry (`traffic_update`, `alert_created`, `alert_resolved`); consider checking `Authorization` or session token on WebSocket upgrade if deployed onto untrusted public networks.
- **Environment Secrets in Deployment**: Set a persistent `AUTH_SECRET` and `GEMINI_API_KEY` in container environment variables (`docker-compose.yml`) so user sessions survive server restarts and Vision AI frame inspection is active.
