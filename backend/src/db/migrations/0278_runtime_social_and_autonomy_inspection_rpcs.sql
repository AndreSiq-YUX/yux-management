-- Phase 5: Least-privilege read-only inspection RPCs for the Python Agent Harness
-- (yux_runtime). Zero PII and zero secrets/token_references exposed.

CREATE OR REPLACE FUNCTION private.runtime_inspect_social_metrics_v1(
  target_organization_id UUID,
  target_contract_id UUID DEFAULT NULL,
  days_window INTEGER DEFAULT 30
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  safe_days INTEGER := LEAST(90, GREATEST(7, COALESCE(days_window, 30)));
  min_total_posts INTEGER := 10;
  min_posts_per_slot INTEGER := 3;
  total_measured_posts INTEGER := 0;
  accounts_json JSONB;
  kpis_json JSONB;
  top_posts_json JSONB;
  best_slots_json JSONB;
  has_sufficient_sample BOOLEAN := FALSE;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_social_metrics_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'connectionId', pc.id,
      'provider', pc.provider,
      'name', pc.name,
      'username', pc.username,
      'status', pc.status,
      'lastPublishedAt', pc.last_published_at
    ) ORDER BY pc.updated_at DESC
  ), '[]'::JSONB)
    INTO accounts_json
  FROM public.publishing_connections pc
  WHERE pc.organization_id = target_organization_id
    AND pc.provider IN ('meta_facebook', 'meta_instagram')
    AND (target_contract_id IS NULL OR pc.contract_id = target_contract_id);

  SELECT jsonb_build_object(
    'days', safe_days,
    'views', COALESCE(SUM(d.views), 0),
    'reach', COALESCE(SUM(d.reach), 0),
    'accountsEngaged', COALESCE(SUM(d.accounts_engaged), 0),
    'totalInteractions', COALESCE(SUM(d.total_interactions), 0),
    'followers', COALESCE(MAX(d.follower_count), 0),
    'followsDelta', COALESCE(SUM(d.follows_delta), 0)
  )
    INTO kpis_json
  FROM public.social_account_metrics_daily d
  WHERE d.organization_id = target_organization_id
    AND (target_contract_id IS NULL OR d.contract_id = target_contract_id)
    AND d.metric_date >= CURRENT_DATE - (safe_days - 1);

  SELECT COALESCE(jsonb_agg(row_json), '[]'::JSONB)
    INTO top_posts_json
  FROM (
    SELECT jsonb_build_object(
      'provider', s.provider,
      'title', COALESCE(c.title, 'Post publicado'),
      'socialFormat', COALESCE(c.social_format, 'feed_image'),
      'views', s.views,
      'reach', s.reach,
      'likes', s.likes,
      'comments', s.comments,
      'shares', s.shares,
      'saved', s.saved,
      'engagementRate', s.engagement_rate
    ) AS row_json
    FROM (
      SELECT DISTINCT ON (external_post_id) *
      FROM public.social_post_metrics_snapshots
      WHERE organization_id = target_organization_id
        AND (target_contract_id IS NULL OR contract_id = target_contract_id)
        AND snapshot_at >= NOW() - make_interval(days => safe_days)
      ORDER BY external_post_id, snapshot_at DESC
    ) s
    LEFT JOIN public.content_items c ON c.id = s.content_item_id
    ORDER BY s.total_interactions DESC
    LIMIT 10
  ) ranked;

  SELECT COUNT(DISTINCT s.external_post_id)::INT
    INTO total_measured_posts
  FROM public.social_post_metrics_snapshots s
  WHERE s.organization_id = target_organization_id
    AND (target_contract_id IS NULL OR s.contract_id = target_contract_id)
    AND s.snapshot_at >= NOW() - make_interval(days => safe_days);

  IF total_measured_posts >= min_total_posts THEN
    SELECT COALESCE(jsonb_agg(slot_json), '[]'::JSONB)
      INTO best_slots_json
    FROM (
      WITH latest_snapshots AS (
        SELECT DISTINCT ON (s.external_post_id)
               s.external_post_id, s.calendar_item_id, s.engagement_rate
        FROM public.social_post_metrics_snapshots s
        WHERE s.organization_id = target_organization_id
          AND (target_contract_id IS NULL OR s.contract_id = target_contract_id)
          AND s.snapshot_at >= NOW() - make_interval(days => safe_days)
        ORDER BY s.external_post_id, s.snapshot_at DESC
      )
      SELECT jsonb_build_object(
        'dayOfWeek', EXTRACT(DOW FROM e.starts_at)::INT,
        'hourOfDay', EXTRACT(HOUR FROM e.starts_at)::INT,
        'avgEngagementRate', ROUND(COALESCE(AVG(ls.engagement_rate), 0)::NUMERIC, 2),
        'postCount', COUNT(DISTINCT ls.external_post_id)
      ) AS slot_json
      FROM latest_snapshots ls
      JOIN public.editorial_calendar_items e ON e.id = ls.calendar_item_id
      GROUP BY 1, 2
      HAVING COUNT(DISTINCT ls.external_post_id) >= min_posts_per_slot
      ORDER BY AVG(ls.engagement_rate) DESC, COUNT(DISTINCT ls.external_post_id) DESC
      LIMIT 6
    ) slots;
  ELSE
    best_slots_json := '[]'::JSONB;
  END IF;

  has_sufficient_sample := (total_measured_posts >= min_total_posts) AND (jsonb_array_length(best_slots_json) > 0);

  RETURN jsonb_build_object(
    'organizationId', target_organization_id,
    'connectedProfiles', accounts_json,
    'kpis', kpis_json,
    'topPosts', top_posts_json,
    'bestSlots', best_slots_json,
    'bestSlotsMeta', jsonb_build_object(
      'totalMeasuredPosts', total_measured_posts,
      'minTotalPostsRequired', min_total_posts,
      'minPostsPerSlotRequired', min_posts_per_slot,
      'hasSufficientSample', has_sufficient_sample
    )
  );
END
$$;

CREATE OR REPLACE FUNCTION private.runtime_inspect_marketing_autonomy_policy_v1(
  target_organization_id UUID,
  target_contract_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  profile_row RECORD;
  kill_active BOOLEAN := FALSE;
  overrides_json JSONB;
  meta_ads_accounts_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_marketing_autonomy_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.action_engine_kill_switches
    WHERE enabled = TRUE
      AND (expires_at IS NULL OR expires_at > NOW())
      AND ((scope = 'global' AND organization_id IS NULL) OR (scope = 'organization' AND organization_id = target_organization_id))
  ) INTO kill_active;

  SELECT autonomy_preset, capability_matrix, financial_guardrails,
         editorial_guardrails, brand_guardrails, circuit_breakers
    INTO profile_row
  FROM public.marketing_autonomy_profiles
  WHERE organization_id = target_organization_id
    AND (target_contract_id IS NULL OR contract_id = target_contract_id)
  ORDER BY updated_at DESC
  LIMIT 1;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'accountKind', o.account_kind,
      'connectionId', o.connection_id,
      'paused', o.paused,
      'autonomyPresetCap', o.autonomy_preset_cap
    )
  ), '[]'::JSONB)
    INTO overrides_json
  FROM public.marketing_account_autonomy_overrides o
  WHERE o.organization_id = target_organization_id
    AND (target_contract_id IS NULL OR o.contract_id = target_contract_id);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'connectionId', c.id,
      'name', c.name,
      'status', c.status,
      'externalAccountId', c.provider_account_id,
      'defaultPixelId', c.default_pixel_id,
      'defaultPageId', c.default_page_id
    )
  ), '[]'::JSONB)
    INTO meta_ads_accounts_json
  FROM public.ad_provider_connections c
  WHERE c.organization_id = target_organization_id
    AND c.provider = 'meta'
    AND (target_contract_id IS NULL OR c.contract_id = target_contract_id);

  RETURN jsonb_build_object(
    'organizationId', target_organization_id,
    'organizationKillSwitchActive', kill_active,
    'autonomyPreset', COALESCE(profile_row.autonomy_preset, 'L2'),
    'capabilityMatrix', COALESCE(profile_row.capability_matrix, '{}'::JSONB),
    'financialGuardrails', COALESCE(profile_row.financial_guardrails, '{}'::JSONB),
    'editorialGuardrails', COALESCE(profile_row.editorial_guardrails, '{}'::JSONB),
    'brandGuardrails', COALESCE(profile_row.brand_guardrails, '{}'::JSONB),
    'circuitBreakers', COALESCE(profile_row.circuit_breakers, '{}'::JSONB),
    'accountOverrides', overrides_json,
    'connectedMetaAdsAccounts', meta_ads_accounts_json
  );
END
$$;

REVOKE ALL ON FUNCTION private.runtime_inspect_social_metrics_v1(UUID, UUID, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_inspect_marketing_autonomy_policy_v1(UUID, UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION private.runtime_inspect_social_metrics_v1(UUID, UUID, INTEGER) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_inspect_marketing_autonomy_policy_v1(UUID, UUID) TO yux_api, yux_worker, yux_runtime;
