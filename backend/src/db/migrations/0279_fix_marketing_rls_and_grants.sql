-- Additive fix for RLS policies and least-privilege role GRANTs on the 6 tables
-- introduced in migrations 0275, 0276 and 0277.
-- Uses canonical private.rls_can_access_organization(organization_id) (which reads
-- app.current_role and app.current_orgs set by backend/src/db/client.ts) and adds
-- a tenant-scoped SECURITY DEFINER helper so client org members can toggle their
-- own organization's marketing kill switch without altering action_engine_kill_switches.

-- 1. Fix RLS policies on Phase 2 autonomy governance tables (0275)
DROP POLICY IF EXISTS marketing_autonomy_profiles_org_isolation ON public.marketing_autonomy_profiles;
CREATE POLICY marketing_autonomy_profiles_org_isolation ON public.marketing_autonomy_profiles
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.marketing_autonomy_profiles FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_account_autonomy_overrides_org_isolation ON public.marketing_account_autonomy_overrides;
CREATE POLICY marketing_account_autonomy_overrides_org_isolation ON public.marketing_account_autonomy_overrides
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.marketing_account_autonomy_overrides FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marketing_autonomy_audit_log_org_isolation ON public.marketing_autonomy_audit_log;
CREATE POLICY marketing_autonomy_audit_log_org_isolation ON public.marketing_autonomy_audit_log
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.marketing_autonomy_audit_log FORCE ROW LEVEL SECURITY;

-- 2. Fix RLS policies on Phase 3 organic social metrics tables (0276)
DROP POLICY IF EXISTS social_post_metrics_snapshots_org_isolation ON public.social_post_metrics_snapshots;
CREATE POLICY social_post_metrics_snapshots_org_isolation ON public.social_post_metrics_snapshots
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.social_post_metrics_snapshots FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS social_account_metrics_daily_org_isolation ON public.social_account_metrics_daily;
CREATE POLICY social_account_metrics_daily_org_isolation ON public.social_account_metrics_daily
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.social_account_metrics_daily FORCE ROW LEVEL SECURITY;

-- 3. Fix RLS policy on Phase 4 Meta Ads breakdown insights table (0277)
DROP POLICY IF EXISTS ad_insights_snapshots_org_isolation ON public.ad_insights_snapshots;
CREATE POLICY ad_insights_snapshots_org_isolation ON public.ad_insights_snapshots
  FOR ALL
  USING (private.rls_can_access_organization(organization_id))
  WITH CHECK (private.rls_can_access_organization(organization_id));
ALTER TABLE public.ad_insights_snapshots FORCE ROW LEVEL SECURITY;

-- 4. Explicit least-privilege role GRANTs (idempotent, matches 0260-0273)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yux_api') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      public.marketing_autonomy_profiles,
      public.marketing_account_autonomy_overrides,
      public.marketing_autonomy_audit_log,
      public.social_post_metrics_snapshots,
      public.social_account_metrics_daily,
      public.ad_insights_snapshots
    TO yux_api;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yux_worker') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON
      public.marketing_autonomy_profiles,
      public.marketing_account_autonomy_overrides,
      public.marketing_autonomy_audit_log,
      public.social_post_metrics_snapshots,
      public.social_account_metrics_daily,
      public.ad_insights_snapshots
    TO yux_worker;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yux_runtime') THEN
    GRANT SELECT ON
      public.marketing_autonomy_profiles,
      public.marketing_account_autonomy_overrides,
      public.marketing_autonomy_audit_log,
      public.social_post_metrics_snapshots,
      public.social_account_metrics_daily,
      public.ad_insights_snapshots
    TO yux_runtime;
  END IF;
END $$;

-- 5. Tenant-scoped SECURITY DEFINER helper to toggle organization kill switch
-- safely for both YUX staff and client org admins without modifying
-- action_engine_kill_switches RLS or constraints.
CREATE OR REPLACE FUNCTION private.set_org_marketing_kill_switch_v1(
  target_organization_id UUID,
  target_actor_id UUID,
  target_enabled BOOLEAN,
  target_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_reason TEXT := COALESCE(NULLIF(BTRIM(target_reason), ''), 'Kill switch atualizado pelo cliente');
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'marketing_kill_switch_forbidden' USING ERRCODE = '42501';
  END IF;

  UPDATE public.action_engine_kill_switches
  SET enabled = FALSE,
      deactivated_by = target_actor_id,
      deactivated_at = NOW(),
      deactivation_reason = clean_reason
  WHERE organization_id = target_organization_id
    AND scope = 'organization'
    AND enabled = TRUE;

  IF target_enabled THEN
    INSERT INTO public.action_engine_kill_switches (
      organization_id, scope, enabled, reason, activated_by
    ) VALUES (
      target_organization_id, 'organization', TRUE, clean_reason, target_actor_id
    );
  END IF;
END
$$;

REVOKE ALL ON FUNCTION private.set_org_marketing_kill_switch_v1(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yux_api') THEN
    GRANT EXECUTE ON FUNCTION private.set_org_marketing_kill_switch_v1(UUID, UUID, BOOLEAN, TEXT) TO yux_api;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yux_worker') THEN
    GRANT EXECUTE ON FUNCTION private.set_org_marketing_kill_switch_v1(UUID, UUID, BOOLEAN, TEXT) TO yux_worker;
  END IF;
END $$;
