# SmartFlow AI
### Intelligent Traffic Management, Vehicle Detection, Congestion Prediction & Adaptive Signal Optimization

SmartFlow AI is a full-stack intelligent traffic management platform built as a complete Final Year Project.

## Architecture Overview
- **Live Full-Stack Web Control Center (`server.ts` + `src/`)**: Express REST API, WebSocket streams (`/ws/traffic`, `/ws/alerts`), persistent SQLite relational database (`node:sqlite`), scrypt RBAC authentication, real-time pixel-motion + ByteTrack CV pipeline, Gemini Vision frame inspection (`@google/genai`), chronological ML forecasting (Random Forest, Gradient Boosted Trees, Sequence AR-LSTM), fairness-constrained adaptive signal simulator, Open-Meteo weather correlation, and CSV/PDF reporting.
- **Python AI & CV Reference Modules (`ai_engine/`)**: Ultralytics YOLO detector, ByteTrack/BoT-SORT tracker, virtual line counter, PCU density analyzer, scikit-learn/XGBoost/PyTorch LSTM trainers, and adaptive signal controller.
- **Academic Documentation (`docs/FYP_DOCUMENTATION.md`)**: Complete 24-section thesis documentation with Mermaid diagrams and peer-reviewed references.

## Quick Start (Local Web Control Center)
1. Install Node.js 22+ and install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (optional—defaults work out of the box):
   ```bash
   cp .env.example .env
   ```
3. Run unit tests:
   ```bash
   npx --yes tsx --test src/engine/engine.test.ts
   ```
4. Start the full-stack server on port 3000:
   ```bash
   npm run dev
   ```
5. Open `http://localhost:3000` and sign in using one of the seeded evaluation accounts:
   - **Admin**: `admin@smartflow.ai` / `Admin@SmartFlow2026`
   - **Operator**: `operator@smartflow.ai` / `Operator@2026`
   - **Analyst**: `analyst@smartflow.ai` / `Analyst@2026`
