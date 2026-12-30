-- M1 (Phase 1): Additive Meta Marketing & Organic Social asset metadata columns.
-- Reuses existing columns from 0100_portal_schema.sql:
--   ad_provider_connections: provider_account_id, provider_scopes, token_expires_at,
--     reauth_required_at, last_health_check_at
--   publishing_connections: provider_asset_id, provider_asset_name, provider_parent_asset_id,
--     username, provider_scopes, token_expires_at, reauth_required_at, last_health_check_at
--   provider_oauth_sessions & provider_integration_secrets (untouched)
-- Zero DROP/RENAME and zero mutations to existing CHECK constraints.

ALTER TABLE public.ad_provider_connections
  ADD COLUMN IF NOT EXISTS default_page_id TEXT,
  ADD COLUMN IF NOT EXISTS default_instagram_actor_id TEXT,
  ADD COLUMN IF NOT EXISTS default_pixel_id TEXT,
  ADD COLUMN IF NOT EXISTS token_kind TEXT NOT NULL DEFAULT 'user_long_lived',
  ADD COLUMN IF NOT EXISTS asset_metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ad_provider_connections'::regclass
      AND conname = 'ad_provider_connections_token_kind_check'
  ) THEN
    ALTER TABLE public.ad_provider_connections
      ADD CONSTRAINT ad_provider_connections_token_kind_check
      CHECK (token_kind IN ('user_long_lived', 'system_user'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.ad_provider_connections'::regclass
      AND conname = 'ad_provider_connections_asset_metadata_object_check'
  ) THEN
    ALTER TABLE public.ad_provider_connections
      ADD CONSTRAINT ad_provider_connections_asset_metadata_object_check
      CHECK (jsonb_typeof(asset_metadata) = 'object');
  END IF;
END $$;

ALTER TABLE public.publishing_connections
  ADD COLUMN IF NOT EXISTS avatar_url TEXT;

CREATE INDEX IF NOT EXISTS idx_ad_provider_connections_org_provider_expires
  ON public.ad_provider_connections (organization_id, provider, token_expires_at)
  WHERE token_expires_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_publishing_connections_org_provider_expires
  ON public.publishing_connections (organization_id, provider, token_expires_at)
  WHERE token_expires_at IS NOT NULL;
