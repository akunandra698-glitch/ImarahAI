# MajraAI 🌊

Platform berbasis AI Agent untuk membantu memantau, menganalisis, mengklasifikasikan, menentukan risiko, menentukan prioritas, dan mengarahkan laporan gangguan drainase perkotaan.

## Tech Stack
* **Frontend:** React, TypeScript, Vite, Tailwind CSS
* **Backend:** Node.js, Express, TypeScript
* **Database:** PostgreSQL + PostGIS
* **AI Processing:** AI Worker terpisah

## Architecture
Modular Monolith architecture for Phase 1. 
Detailed documentation can be found in the `docs/` directory.

## Getting Started
(Draft)
1. Setup Database using Docker: `docker-compose up -d`
2. Run Backend: `cd backend && npm run dev`
3. Run Frontend: `cd frontend && npm run dev`


## Project Structure

```text
ImarahAI/
├── frontend/                     # React + TypeScript + Vite web application
├── backend/                      # Express + Prisma API & database schema (backend/prisma/)
├── ai-worker/                    # Autonomous AI worker & YOLO adapter
├── AI/                           # Inference scripts (AI/models/) & datasets
├── SYSTEM/                       # Configuration (docker-compose.yml) & scripts
├── TESTING/                      # QA & verification reports (TESTING/reports/)
├── tests/                        # Playwright E2E tests & fixtures
├── DOCUMENTATION/                # Core project documentation & index
├── docs/                         # Detailed technical & QA docs
├── FINAL_REPORT/                 # Repository organization report
└── FINAL_PROJECT_DOCUMENTATION/  # Final academic documentation bundle
```
