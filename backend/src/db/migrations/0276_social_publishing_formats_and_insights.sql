-- M2 (Phase 3): Organic Social Publishing Formats & Graph API v25 Insights.
-- Reuses existing editorial_calendar_items.status (single source of truth),
-- publishing_runs (provider_post_id, published_url, external_asset_id, external_parent_id)
-- and content_items.published_url. Zero duplicate status/permalink columns and
-- zero alterations to existing CHECK constraints.

ALTER TABLE public.content_items
  ADD COLUMN IF NOT EXISTS social_format TEXT NOT NULL DEFAULT 'feed_image',
  ADD COLUMN IF NOT EXISTS media_assets_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS first_comment TEXT,
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS latest_publishing_run_id UUID REFERENCES public.publishing_runs(id) ON DELETE SET NULL;

ALTER TABLE public.editorial_calendar_items
  ADD COLUMN IF NOT EXISTS social_format TEXT NOT NULL DEFAULT 'feed_image',
  ADD COLUMN IF NOT EXISTS media_assets_json JSONB NOT NULL DEFAULT '[]'::JSONB,
  ADD COLUMN IF NOT EXISTS first_comment TEXT,
  ADD COLUMN IF NOT EXISTS content_hash TEXT,
  ADD COLUMN IF NOT EXISTS publishing_connection_id UUID REFERENCES public.publishing_connections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS latest_publishing_run_id UUID REFERENCES public.publishing_runs(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.content_items'::regclass
      AND conname = 'content_items_social_format_check'
  ) THEN
    ALTER TABLE public.content_items
      ADD CONSTRAINT content_items_social_format_check
      CHECK (social_format IN ('feed_image', 'feed_text', 'carousel', 'reels', 'story'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.content_items'::regclass
      AND conname = 'content_items_media_assets_array_check'
  ) THEN
    ALTER TABLE public.content_items
      ADD CONSTRAINT content_items_media_assets_array_check
      CHECK (jsonb_typeof(media_assets_json) = 'array');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.editorial_calendar_items'::regclass
      AND conname = 'editorial_calendar_items_social_format_check'
  ) THEN
    ALTER TABLE public.editorial_calendar_items
      ADD CONSTRAINT editorial_calendar_items_social_format_check
      CHECK (social_format IN ('feed_image', 'feed_text', 'carousel', 'reels', 'story'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.editorial_calendar_items'::regclass
      AND conname = 'editorial_calendar_items_media_assets_array_check'
  ) THEN
    ALTER TABLE public.editorial_calendar_items
      ADD CONSTRAINT editorial_calendar_items_media_assets_array_check
      CHECK (jsonb_typeof(media_assets_json) = 'array');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_editorial_calendar_due_scheduled
  ON public.editorial_calendar_items (status, starts_at)
  WHERE status = 'scheduled';

CREATE TABLE IF NOT EXISTS public.social_post_metrics_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  publishing_connection_id UUID NOT NULL REFERENCES public.publishing_connections(id) ON DELETE CASCADE,
  publishing_run_id UUID REFERENCES public.publishing_runs(id) ON DELETE SET NULL,
  content_item_id UUID REFERENCES public.content_items(id) ON DELETE SET NULL,
  calendar_item_id UUID REFERENCES public.editorial_calendar_items(id) ON DELETE SET NULL,
  provider TEXT NOT NULL CHECK (provider IN ('meta_facebook', 'meta_instagram')),
  external_post_id TEXT NOT NULL CHECK (BTRIM(external_post_id) <> ''),
  snapshot_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  views INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  reach INTEGER NOT NULL DEFAULT 0 CHECK (reach >= 0),
  likes INTEGER NOT NULL DEFAULT 0 CHECK (likes >= 0),
  comments INTEGER NOT NULL DEFAULT 0 CHECK (comments >= 0),
  shares INTEGER NOT NULL DEFAULT 0 CHECK (shares >= 0),
  saved INTEGER NOT NULL DEFAULT 0 CHECK (saved >= 0),
  total_interactions INTEGER NOT NULL DEFAULT 0 CHECK (total_interactions >= 0),
  engagement_rate DECIMAL(8,4) NOT NULL DEFAULT 0,
  avg_watch_time_ms INTEGER,
  raw_metrics JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(raw_metrics) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.social_account_metrics_daily (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  contract_id UUID NOT NULL REFERENCES public.contracts(id) ON DELETE CASCADE,
  publishing_connection_id UUID NOT NULL REFERENCES public.publishing_connections(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('meta_facebook', 'meta_instagram')),
  metric_date DATE NOT NULL,
  views INTEGER NOT NULL DEFAULT 0 CHECK (views >= 0),
  reach INTEGER NOT NULL DEFAULT 0 CHECK (reach >= 0),
  accounts_engaged INTEGER NOT NULL DEFAULT 0 CHECK (accounts_engaged >= 0),
  total_interactions INTEGER NOT NULL DEFAULT 0 CHECK (total_interactions >= 0),
  follower_count INTEGER NOT NULL DEFAULT 0 CHECK (follower_count >= 0),
  follows_delta INTEGER NOT NULL DEFAULT 0,
  raw_metrics JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(raw_metrics) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (publishing_connection_id, metric_date)
);

CREATE INDEX IF NOT EXISTS idx_social_post_metrics_org_contract_snap
  ON public.social_post_metrics_snapshots (organization_id, contract_id, snapshot_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_post_metrics_external_post
  ON public.social_post_metrics_snapshots (publishing_connection_id, external_post_id, snapshot_at DESC);

CREATE INDEX IF NOT EXISTS idx_social_account_metrics_org_contract_date
  ON public.social_account_metrics_daily (organization_id, contract_id, metric_date DESC);

ALTER TABLE public.social_post_metrics_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_account_metrics_daily ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'social_post_metrics_snapshots'
      AND policyname = 'social_post_metrics_snapshots_org_isolation'
  ) THEN
    CREATE POLICY social_post_metrics_snapshots_org_isolation ON public.social_post_metrics_snapshots
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'social_account_metrics_daily'
      AND policyname = 'social_account_metrics_daily_org_isolation'
  ) THEN
    CREATE POLICY social_account_metrics_daily_org_isolation ON public.social_account_metrics_daily
      USING (
        COALESCE(current_setting('app.role', TRUE), '') IN ('yux_admin', 'yux_operator')
        OR organization_id::TEXT = ANY(string_to_array(COALESCE(current_setting('app.organization_ids', TRUE), ''), ','))
      );
  END IF;
END $$;

DROP TRIGGER IF EXISTS update_social_account_metrics_daily_updated_at ON public.social_account_metrics_daily;
CREATE TRIGGER update_social_account_metrics_daily_updated_at
  BEFORE UPDATE ON public.social_account_metrics_daily
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
