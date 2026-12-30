-- M4 (Phase 2): Granular Marketing & Social AI Agent Autonomy Governance.
-- Built strictly on top of existing Action Engine tables without altering
-- action_engine_kill_switches, action_capability_policies or action_autonomy_grants.
-- Multi-tenant RLS enforced by organization_id.

CREATE TABLE IF NOT EXISTS public.marketing_autonomy_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  autonomy_preset TEXT NOT NULL DEFAULT 'L2'
    CHECK (autonomy_preset IN ('L0', 'L1', 'L2', 'L3', 'L4')),
  capability_matrix JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(capability_matrix) = 'object'),
  financial_guardrails JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(financial_guardrails) = 'object'),
  editorial_guardrails JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(editorial_guardrails) = 'object'),
  brand_guardrails JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(brand_guardrails) = 'object'),
  circuit_breakers JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(circuit_breakers) = 'object'),
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (contract_id)
);

CREATE TABLE IF NOT EXISTS public.marketing_account_autonomy_overrides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  account_kind TEXT NOT NULL CHECK (account_kind IN ('ads', 'publishing')),
  connection_id UUID NOT NULL,
  paused BOOLEAN NOT NULL DEFAULT FALSE,
  pause_reason TEXT,
  paused_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  paused_at TIMESTAMPTZ,
  autonomy_preset_cap TEXT
    CHECK (autonomy_preset_cap IS NULL OR autonomy_preset_cap IN ('L0', 'L1', 'L2', 'L3', 'L4')),
  capability_overrides JSONB NOT NULL DEFAULT '{}'::JSONB
    CHECK (jsonb_typeof(capability_overrides) = 'object'),
  updated_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (contract_id, account_kind, connection_id)
);

CREATE TABLE IF NOT EXISTS public.marketing_autonomy_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (BTRIM(event_type) <> ''),
  target_scope TEXT NOT NULL CHECK (target_scope IN ('organization', 'contract', 'account', 'capability')),
  target_id TEXT,
  before_state JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(before_state) = 'object'),
  after_state JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(after_state) = 'object'),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marketing_autonomy_profiles_org
  ON public.marketing_autonomy_profiles (organization_id, contract_id);

CREATE INDEX IF NOT EXISTS idx_marketing_account_overrides_org_conn
  ON public.marketing_account_autonomy_overrides (organization_id, contract_id, account_kind, connection_id);

CREATE INDEX IF NOT EXISTS idx_marketing_autonomy_audit_org_created
  ON public.marketing_autonomy_audit_log (organization_id, contract_id, created_at DESC);

ALTER TABLE public.marketing_autonomy_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_account_autonomy_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_autonomy_audit_log ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'marketing_autonomy_profiles'
      AND policyname = 'marketing_autonomy_profiles_org_isolation'
  ) THEN
    CREATE POLICY marketing_autonomy_profiles_org_isolation ON public.marketing_autonomy_profiles
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'marketing_account_autonomy_overrides'
      AND policyname = 'marketing_account_autonomy_overrides_org_isolation'
  ) THEN
    CREATE POLICY marketing_account_autonomy_overrides_org_isolation ON public.marketing_account_autonomy_overrides
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'marketing_autonomy_audit_log'
      AND policyname = 'marketing_autonomy_audit_log_org_isolation'
  ) THEN
    CREATE POLICY marketing_autonomy_audit_log_org_isolation ON public.marketing_autonomy_audit_log
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;
END $$;

DROP TRIGGER IF EXISTS update_marketing_autonomy_profiles_updated_at ON public.marketing_autonomy_profiles;
CREATE TRIGGER update_marketing_autonomy_profiles_updated_at
  BEFORE UPDATE ON public.marketing_autonomy_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_marketing_account_autonomy_overrides_updated_at ON public.marketing_account_autonomy_overrides;
CREATE TRIGGER update_marketing_account_autonomy_overrides_updated_at
  BEFORE UPDATE ON public.marketing_account_autonomy_overrides
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
