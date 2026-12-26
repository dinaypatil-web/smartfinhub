-- Add creditor security classification (secured / unsecured) and collateral details to accounts
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS creditor_type TEXT CHECK (creditor_type IN ('secured', 'unsecured')),
  ADD COLUMN IF NOT EXISTS collateral_details TEXT;

COMMENT ON COLUMN public.accounts.creditor_type IS 'Whether a loan or pay_later creditor is secured or unsecured';
COMMENT ON COLUMN public.accounts.collateral_details IS 'Description of pledged security/collateral for secured creditors and loans';
