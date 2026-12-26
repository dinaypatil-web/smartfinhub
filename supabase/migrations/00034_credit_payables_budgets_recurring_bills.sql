-- Migration: 00034_credit_payables_budgets_recurring_bills.sql
-- Description: Adds pay_later account type, separate bill_provisions column on budgets, and recurring_bills registry

-- 1. Non-Card Credit / Pay-Later & Vendor Payables Account Type
ALTER TYPE account_type ADD VALUE IF NOT EXISTS 'pay_later';

-- 2. Separate Debt & Bill Repayment Provisions from Operating Category Budgets
ALTER TABLE budgets
ADD COLUMN IF NOT EXISTS bill_provisions jsonb DEFAULT '{}';

COMMENT ON COLUMN budgets.bill_provisions IS 'Dedicated Debt & Bill Repayment provisions keyed by bill identifier (e.g. cc-stmt-<id>, loan-emi-<id>, recurring-<id>)';

-- 3. Recurring Fixed Bills & Subscriptions Registry
CREATE TABLE IF NOT EXISTS recurring_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title text NOT NULL,
  category_id uuid REFERENCES expense_categories(id) ON DELETE SET NULL,
  category_name text,
  account_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  amount numeric(15, 2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'INR',
  due_day integer NOT NULL CHECK (due_day >= 1 AND due_day <= 31),
  frequency text NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'quarterly', 'yearly')),
  start_month varchar(7),
  is_active boolean NOT NULL DEFAULT true,
  auto_remind boolean NOT NULL DEFAULT true,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recurring_bills_user_id ON recurring_bills(user_id);

ALTER TABLE recurring_bills ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins have full access to recurring_bills" ON recurring_bills;
CREATE POLICY "Admins have full access to recurring_bills" ON recurring_bills
  FOR ALL TO authenticated USING (is_admin(auth.uid()));

DROP POLICY IF EXISTS "Users can manage own recurring_bills" ON recurring_bills;
CREATE POLICY "Users can manage own recurring_bills" ON recurring_bills
  FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
