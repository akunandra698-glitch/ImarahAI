# TEST_PLAN.md

## Scope
- Frontend (React, Vite)
- Backend API (Express, Prisma)
- Database (PostgreSQL)
- AI Worker (Node.js)
- E2E Workflows (Citizen, Government, Admin)
- Security & Authorization
- Smart Incident Clustering & Queueing
- External integrations (GIS, CCTV, AI)

## Features
- Report Submission (Citizen)
- Location & Evidence Upload
- Tracking Code
- Government Dashboard
- Incident Clustering (AI)
- AI Analysis (Risk, Priority, Recommendations)
- Routing (Smart Queue)
- User Authentication & Authorization
- Audit Logs
- Real-time/Notification interactions

## Test Levels
1. **Unit Tests**:
   - Report validation
   - Clustering logic
   - Priority and Routing logic
   - Status transitions
2. **API Tests**:
   - Endpoint validations (200, 201, 400, 401, 403, 404, 500)
   - Input valid/invalid data handling
   - Authorization/Role checks
3. **E2E Tests**:
   - Citizen reporting workflow
   - Government assignment and resolving workflow
   - Admin access workflow
4. **Security Tests**:
   - IDOR prevention
   - File upload validation (types, size)
   - Prompt injection resistance for AI
   - Auth expiry and session reuse
5. **Database Tests**:
   - Cascading deletes
   - Constrains, orphan records
   - Data transition logic

## Test Data
- Citizen: `citizen@example.test`
- Government Officer: `officer@example.test`, `officer2@example.test` (different jurisdiction)
- Admin: `admin@example.test`
- Various report scenarios (valid, empty, large file, invalid file, concurrent identical submissions)

## Automation Status
- Unit Tests: Vitest (Frontend & Backend)
- API Tests: Vitest + Supertest
- E2E Tests: Playwright

*Initial status: Planning & Setup.*
