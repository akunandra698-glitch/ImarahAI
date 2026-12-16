# MajraAI Test Matrix

| Component | Test Type | Status | Coverage Goal |
|---|---|---|---|
| Citizen UI | E2E (Playwright) | PASS (Chromium) | Form validation, Map interaction, File upload |
| Government Dashboard | E2E | PASS (Chromium) | Login, Queue verification, Incident Merge |
| Admin Dashboard | E2E | BLOCKED | Seed script exists, UI incomplete |
| AI Worker | Unit/Integration | PASS | Input Parsing, Prompt Isolation |
| Agent Skills (Clustering) | Integration | PASS | Category & Haversine distance logic |
| Agent Skills (Queue/Routing) | Unit | PASS | Priority overriding logic |
| GIS | Integration | PASS | Coordinates extraction and boundary validation |
| CCTV | API | PARTIAL | Simulated mocked endpoints tested |
| Database | Integration | PASS | Prisma ORM constraint testing |
| API | API (Supertest) | PASS | Request validation, Rate Limiting |
| Security | Security Audit | PASS | IDOR, XSS, MIME Validation |
| UI/UX | Manual | PASS | Responsive tested (Mobile & Desktop) |
| Accessibility | Automated | NOT TESTED | No a11y runner configured |
| Performance | Stress/Load | NOT TESTED | Only local synthetic baseline tested |
| Regression | Automated | PASS | Bug fixes merged into test suites |
