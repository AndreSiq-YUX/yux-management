-- M3 (Phase 4): Meta Ads Hierarchy Extensions & Multi-Level Insights Breakdown.
-- Strictly reuses existing relational hierarchy from 0100_portal_schema.sql:
--   campaigns -> campaign_ad_sets (targeting, daily_budget, external_id)
--             -> campaign_ads (external_id)
--             -> campaign_creatives (ad_id)
--   campaign_metric_snapshots (canonical campaign-level snapshot table)
--   ad_provider_mutation_runs (idempotency & hash-pinned mutation log)
-- Zero DROP/RENAME and zero mutations to existing CHECK constraints.

ALTER TABLE public.campaign_ad_sets
  ADD COLUMN IF NOT EXISTS promoted_object_json JSONB NOT NULL DEFAULT '{}'::JSONB;

ALTER TABLE public.campaign_ads
  ADD COLUMN IF NOT EXISTS review_feedback JSONB NOT NULL DEFAULT '{}'::JSONB;

ALTER TABLE public.campaign_creatives
  ADD COLUMN IF NOT EXISTS meta_image_hash TEXT,
  ADD COLUMN IF NOT EXISTS meta_video_id TEXT,
  ADD COLUMN IF NOT EXISTS advantage_plus_creative BOOLEAN NOT NULL DEFAULT FALSE;

-- ad_provider_mutation_runs already defines requested_by, approved_by,
-- external_account_id, external_ad_set_id, external_ad_id, started_at, completed_at
-- in 0100_portal_schema.sql (and mission_id, action_run_id, request_hash,
-- provider_reference, approved_subject_hash in 0141_campaign_mission_artifacts.sql).

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.campaign_ad_sets'::regclass
      AND conname = 'campaign_ad_sets_promoted_object_object_check'
  ) THEN
    ALTER TABLE public.campaign_ad_sets
      ADD CONSTRAINT campaign_ad_sets_promoted_object_object_check
      CHECK (jsonb_typeof(promoted_object_json) = 'object');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.campaign_ads'::regclass
      AND conname = 'campaign_ads_review_feedback_object_check'
  ) THEN
    ALTER TABLE public.campaign_ads
      ADD CONSTRAINT campaign_ads_review_feedback_object_check
      CHECK (jsonb_typeof(review_feedback) = 'object');
  END IF;
END $$;

-- Complementary multi-period / multi-level breakdown table.
-- Campaign-level canonical summaries remain in public.campaign_metric_snapshots.
CREATE TABLE IF NOT EXISTS public.ad_insights_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  provider_connection_id UUID REFERENCES public.ad_provider_connections(id) ON DELETE SET NULL,
  campaign_id UUID REFERENCES public.campaigns(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'meta' CHECK (provider IN ('meta', 'google')),
  level TEXT NOT NULL CHECK (level IN ('account', 'adset', 'ad')),
  external_object_id TEXT NOT NULL CHECK (BTRIM(external_object_id) <> ''),
  object_name TEXT,
  date_start DATE NOT NULL,
  date_stop DATE NOT NULL,
  spend DECIMAL(15,2) NOT NULL DEFAULT 0,
  impressions INTEGER NOT NULL DEFAULT 0 CHECK (impressions >= 0),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  leads INTEGER NOT NULL DEFAULT 0 CHECK (leads >= 0),
  ctr DECIMAL(8,4) NOT NULL DEFAULT 0,
  cpc DECIMAL(15,4) NOT NULL DEFAULT 0,
  cpm DECIMAL(15,4) NOT NULL DEFAULT 0,
  frequency DECIMAL(8,4) NOT NULL DEFAULT 0,
  purchase_roas DECIMAL(10,4) NOT NULL DEFAULT 0,
  metrics_json JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(metrics_json) = 'object'),
  synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider, level, external_object_id, date_start, date_stop)
);

CREATE INDEX IF NOT EXISTS idx_ad_insights_snapshots_org_contract_dates
  ON public.ad_insights_snapshots (organization_id, contract_id, level, date_start DESC, date_stop DESC);

ALTER TABLE public.ad_insights_snapshots ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'ad_insights_snapshots'
      AND policyname = 'ad_insights_snapshots_org_isolation'
  ) THEN
    CREATE POLICY ad_insights_snapshots_org_isolation ON public.ad_insights_snapshots
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;
END $$;
