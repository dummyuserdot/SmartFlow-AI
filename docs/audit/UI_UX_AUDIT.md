# SmartFlow AI — UI / UX Audit

## 1. Visual Design & Information Architecture
- **Theme System**: Supports dark operations command-center theme (`#111827` surface cards, deep slate background, cyan/blue telemetry highlights) and a light mode toggle persisted in UI state (`Layout.tsx` + `LoginPage.tsx`).
- **Navigation Grouping**: Left sidebar cleanly groups 15 views into 4 operational domains (*Operations*, *AI & Analytics*, *Optimization & Safety*, *Administration*) with live unresolved alert badge count and WebSocket connection indicator (`Stream Connected` / `Reconnecting`).
- **Typography & Numeric Legibility**: Uses monospace `tabular-nums` across KPI values, frame rates, coordinates, wait times, and queue metrics so live-updating counters do not shift layout alignment.

## 2. Scientific Honesty & UX Transparency
- **Source Labeling**: Every camera card and table row distinguishes `Demo Feed` / `Demo Seed`, `Simulated Feed`, `Uploaded Video` / `Live CV`, and `RTSP Hardware` (`LiveMonitoringPage`, `CamerasPage`, `DetectionsPage`, `ReportsPage`).
- **Hardware Offline State**: Unreachable RTSP streams render an explicit disconnected state card (`WifiOff` icon + explanatory message) rather than looping mock footage.
- **Advisory Guardrails**: `RiskAnalysisPage` and `SignalOptimizationPage` include explicit banners reminding operators that pixel-space braking proxies and adaptive signal plans operate strictly in advisory/simulation mode.
- **Insufficient Data Handling**: `PredictionPage` renders an explicit warning banner when fewer than 24 chronological observations exist rather than showing fabricated accuracy scores.

## 3. Accessibility & Interaction Audit
- **ARIA & Landmarks**: All inputs/selects have associated `<label>` or `aria-label` attributes; interactive SVG map nodes (`TrafficMapPage`) include `tabIndex={0}`, `role="button"`, `aria-label`, and `Enter` keyboard support. Fixed duplicate `nav[aria-label="Primary navigation"]` and `Close navigation menu` elements in `Layout.tsx`.
- **Error Feedback**: Added `role="alert"` error banners across `VideoProcessingPage`, `DetectionsPage`, `SystemHealthPage`, `ReportsPage`, `AnalyticsPage`, `UsersPage`, `RiskAnalysisPage`, `SignalOptimizationPage`, `TrafficMapPage`, `AlertsPage`, `PredictionPage`, and `ProfileSettingsPage` so network/permission errors never fail silently.
- **Password Reset UX**: Removed misleading client-side auto-fill reset code expectation in `LoginPage.tsx`; administrators now have an inline **Reset Password** control in `UsersPage.tsx`.
- **Touch Target Sizing**: Bumped small controls (`View All`, `5 min` / `15 min` / `30 min`, `Reset Password`, `Disable`, `Revoke`, `Sign Out`) to `>= 32px` height; verified `0` buttons `< 28px` in Chromium (`375px` viewport).

## 4. Remaining Minor UX Considerations
- Because session Bearer tokens are kept exclusively in JavaScript memory (`src/lib/api.ts`) for security against XSS storage theft, refreshing the full browser tab requires signing back in (acceptable tradeoff for a control-center console without HTTP-only cookie session migration).
- Data tables with 6–8 columns (`DetectionsPage`, `ReportsPage`, `SystemHealthPage`, `UsersPage`) use horizontal table scrolling inside rounded card wrappers (`overflow-x-auto`) on narrow mobile phones to preserve tabular column alignment.
