-- Non-destructive migration for PostgreSQL / PostGIS (imarahai_db)
-- Adds handling & dispatch management columns safely with defaults for existing Report rows.
-- Safe to run multiple times (idempotent).

ALTER TABLE "Report"
  ADD COLUMN IF NOT EXISTS handling_status TEXT NOT NULL DEFAULT 'UNASSIGNED',
  ADD COLUMN IF NOT EXISTS assigned_unit TEXT,
  ADD COLUMN IF NOT EXISTS handling_notes TEXT,
  ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS after_image_url TEXT,
  ADD COLUMN IF NOT EXISTS handling_history TEXT;

CREATE INDEX IF NOT EXISTS idx_report_handling_status ON "Report" (handling_status);
CREATE INDEX IF NOT EXISTS idx_report_status_handling ON "Report" (status, handling_status);
