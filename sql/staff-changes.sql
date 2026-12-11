-- Payroll staff changes reported by clients. Run once, BEFORE deploying the code that uses it.
-- Only adds a table; no existing data is changed or removed.
BEGIN;
CREATE TABLE IF NOT EXISTS staff_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  change_type text NOT NULL,
  employee text NOT NULL,
  effective_on date NOT NULL,
  details text NOT NULL DEFAULT '',
  file_name text,
  file_path text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_staff_changes_user ON staff_changes (user_id, created_at);
COMMIT;
