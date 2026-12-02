BEGIN;
CREATE TABLE bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  nickname text NOT NULL,
  bank_name text NOT NULL DEFAULT '',
  last4 text NOT NULL CHECK (last4 ~ '^[0-9]{4}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_bank_accounts_user_id ON bank_accounts (user_id);

ALTER TABLE bank_statements
  ADD COLUMN service text NOT NULL DEFAULT 'Bookkeeping' CHECK (service IN ('Bookkeeping','Tax','Payroll')),
  ADD COLUMN doc_type text NOT NULL DEFAULT 'Bank statement',
  ADD COLUMN bank_account_id uuid REFERENCES bank_accounts(id) ON DELETE SET NULL,
  ADD COLUMN doc_date date,
  ADD COLUMN doc_status text NOT NULL DEFAULT 'Received' CHECK (doc_status IN ('Received','Processed','Rejected')),
  ADD COLUMN reject_reason text,
  ADD COLUMN reject_note text,
  ADD COLUMN rejected_by uuid REFERENCES neon_auth."user"(id),
  ADD COLUMN rejected_at timestamptz,
  ADD COLUMN replaces_id uuid REFERENCES bank_statements(id) ON DELETE SET NULL;

UPDATE bank_statements
SET doc_date = COALESCE(statement_end_date, (created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date),
    doc_status = CASE WHEN parse_status = 'success' THEN 'Processed' ELSE 'Received' END;
ALTER TABLE bank_statements ALTER COLUMN doc_date SET NOT NULL;
CREATE INDEX idx_bank_statements_replaces_id ON bank_statements (replaces_id);
COMMIT;
