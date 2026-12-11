-- Client reviews, unrecognised transactions, onboarding invites and client work. Run once, after profile.sql and BEFORE deploying the code that uses it.
-- Only adds tables; no existing data is changed or removed.
BEGIN;
CREATE TABLE IF NOT EXISTS client_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  service text NOT NULL CHECK (service IN ('Bookkeeping','Tax','Payroll')),
  file_name text NOT NULL,
  storage_path text NOT NULL,
  message text NOT NULL DEFAULT '',
  due_on date,
  status text NOT NULL DEFAULT 'Waiting' CHECK (status IN ('Waiting','Accepted','Rejected')),
  comment text NOT NULL DEFAULT '',
  sent_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  replaces_id uuid REFERENCES client_reviews(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_client_reviews_user ON client_reviews (user_id, status);

CREATE TABLE IF NOT EXISTS query_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  bank_label text NOT NULL,
  statement_month date NOT NULL,
  due_on date,
  sent_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS query_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES query_batches(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  position int NOT NULL,
  txn_date date NOT NULL,
  description text NOT NULL,
  amount numeric(14,2) NOT NULL,
  admin_note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'Open' CHECK (status IN ('Open','Answered','Accepted','Ask again')),
  category text NOT NULL DEFAULT '',
  client_note text NOT NULL DEFAULT '',
  receipt_path text,
  receipt_name text,
  question text NOT NULL DEFAULT '',
  answered_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_query_lines_user ON query_lines (user_id, status);
CREATE INDEX IF NOT EXISTS idx_query_lines_batch ON query_lines (batch_id);

CREATE TABLE IF NOT EXISTS client_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  company_name text NOT NULL,
  contact_name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  services text[] NOT NULL DEFAULT '{}',
  assigned_to uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  fee numeric(12,2),
  invited_at timestamptz NOT NULL DEFAULT now(),
  applied_user_id uuid REFERENCES neon_auth."user"(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS work_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('books','filing','payroll','statutory')),
  period date,
  title text NOT NULL DEFAULT '',
  due_on date,
  status text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  files jsonb NOT NULL DEFAULT '[]',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_work_items_user ON work_items (user_id, kind);
-- Bookkeeping, payroll and statutory rows are one per month.
CREATE UNIQUE INDEX IF NOT EXISTS uq_work_items_month ON work_items (user_id, kind, period) WHERE kind <> 'filing';
COMMIT;
