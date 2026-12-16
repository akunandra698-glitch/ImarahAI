# Architecture

## Core System Architecture
MajraAI follows a Modular Monolith architecture for Phase 1.

```
Citizen -> Frontend (React/Vite) -> Backend (Node.js/Express)
```

## Workflows and Engines

### 1. Verification Engine (NEW)
```
Report Created
      ↓
Evidence Validation
      ↓
Location Validation
      ↓
Duplicate Check
      ↓
Content / Image Integrity Check
      ↓
AI Analysis
      ↓
Verification Score / Flags
      ↓
Risk + Priority
      ↓
Human Verification
      ↓
Verified / Rejected / Needs More Evidence
```

### 2. Incident Intelligence & Smart Routing
```
AI Agent Analysis -> Risk / Priority
      ↓
Incident Intelligence (Clustering)
      ↓
Smart Routing -> Government
```

## Key Components
- **Frontend:** React, TypeScript, Vite, Tailwind CSS.
- **Backend:** Node.js, Express, TypeScript.
- **Database:** SQLite (Prisma ORM).
- **Report Verification Engine:** Validates evidence, time, location, content, duplicates, and AI generation indicators.
- **AI Agent / AI Worker:** Analyzes reports for risk, priority, finding, possible cause, and recommendations.
- **GIS:** Spatial clustering and mapping.
- **CCTV:** Autonomous visual reporting.
