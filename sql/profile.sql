-- Client profile page. Run once, BEFORE deploying the code that uses it.
-- Only adds tables and columns; no existing data is changed or removed.
BEGIN;
CREATE TABLE IF NOT EXISTS client_profiles (
  user_id uuid PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  old_ssm_number text,
  incorporated_on date,
  business_nature text,
  msic_code text,
  paid_up_capital numeric(18,2),
  employer_no text,
  epf_no text,
  socso_no text,
  sst_no text,
  einvoice_start date,
  business_address text,
  website text,
  login_phone text,
  assigned_to uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  client_since date
);

CREATE TABLE IF NOT EXISTS client_services (
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  service text NOT NULL CHECK (service IN ('Bookkeeping','Tax','Payroll','ESG')),
  plan text NOT NULL DEFAULT 'Monthly' CHECK (plan IN ('Monthly','Yearly')),
  fee numeric(12,2),
  active boolean NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, service)
);

CREATE TABLE IF NOT EXISTS profile_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  changed_by uuid REFERENCES neon_auth."user"(id) ON DELETE SET NULL,
  section text NOT NULL,
  summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_profile_changes_user ON profile_changes (user_id, created_at DESC);

ALTER TABLE onboarding_owners
  ADD COLUMN IF NOT EXISTS role text,
  ADD COLUMN IF NOT EXISTS id_number text,
  ADD COLUMN IF NOT EXISTS appointed_on date;

ALTER TABLE bank_accounts
  ADD COLUMN IF NOT EXISTS account_name text NOT NULL DEFAULT '';
COMMIT;
