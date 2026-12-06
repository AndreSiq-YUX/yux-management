-- Wave 1: Hybrid Skills architecture (DB-versioned + Git-seeded Markdown templates)
-- for all YUX Hub agents + least-privilege read-only inspection RPCs for the Harness.

ALTER TABLE public.yux_strategy_skills
  ADD COLUMN IF NOT EXISTS summary TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS trigger_hints TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  ADD COLUMN IF NOT EXISTS trust_level TEXT NOT NULL DEFAULT 'platform_instruction',
  ADD COLUMN IF NOT EXISTS default_load_mode TEXT NOT NULL DEFAULT 'on_demand',
  ADD COLUMN IF NOT EXISTS source_origin TEXT NOT NULL DEFAULT 'admin_ui',
  ADD COLUMN IF NOT EXISTS owner_organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS current_version_id UUID,
  ADD COLUMN IF NOT EXISTS allowed_tool_keys TEXT[] NOT NULL DEFAULT '{}'::TEXT[];

ALTER TABLE public.yux_strategy_skills DROP CONSTRAINT IF EXISTS yux_strategy_skills_trust_level_check;
ALTER TABLE public.yux_strategy_skills
  ADD CONSTRAINT yux_strategy_skills_trust_level_check
  CHECK (trust_level IN ('platform_instruction', 'tenant_playbook'));

ALTER TABLE public.yux_strategy_skills DROP CONSTRAINT IF EXISTS yux_strategy_skills_default_load_mode_check;
ALTER TABLE public.yux_strategy_skills
  ADD CONSTRAINT yux_strategy_skills_default_load_mode_check
  CHECK (default_load_mode IN ('always_on', 'on_demand'));

ALTER TABLE public.yux_strategy_skills DROP CONSTRAINT IF EXISTS yux_strategy_skills_source_origin_check;
ALTER TABLE public.yux_strategy_skills
  ADD CONSTRAINT yux_strategy_skills_source_origin_check
  CHECK (source_origin IN ('git_seed', 'admin_ui'));

ALTER TABLE public.yux_strategy_skills DROP CONSTRAINT IF EXISTS yux_strategy_skills_trust_owner_check;
ALTER TABLE public.yux_strategy_skills
  ADD CONSTRAINT yux_strategy_skills_trust_owner_check
  CHECK (trust_level <> 'platform_instruction' OR owner_organization_id IS NULL);

CREATE TABLE IF NOT EXISTS public.yux_strategy_skill_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id UUID NOT NULL REFERENCES public.yux_strategy_skills(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  summary TEXT NOT NULL DEFAULT '',
  trigger_hints TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  instructions_md TEXT NOT NULL CHECK (BTRIM(instructions_md) <> ''),
  examples_md TEXT NOT NULL DEFAULT '',
  output_guidelines TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL CHECK (BTRIM(content_hash) <> ''),
  change_note TEXT NOT NULL DEFAULT '',
  source_origin TEXT NOT NULL DEFAULT 'admin_ui' CHECK (source_origin IN ('git_seed', 'admin_ui')),
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (skill_id, version_number)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'yux_strategy_skills_current_version_id_fkey'
  ) THEN
    ALTER TABLE public.yux_strategy_skills
      ADD CONSTRAINT yux_strategy_skills_current_version_id_fkey
      FOREIGN KEY (current_version_id) REFERENCES public.yux_strategy_skill_versions(id) ON DELETE SET NULL;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS public.yux_strategy_skill_bindings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  skill_id UUID NOT NULL REFERENCES public.yux_strategy_skills(id) ON DELETE CASCADE,
  organization_id UUID REFERENCES public.organizations(id) ON DELETE CASCADE,
  blueprint_key TEXT,
  profile_key TEXT,
  workflow_key TEXT,
  module_key TEXT,
  channel TEXT,
  assistant_id UUID REFERENCES public.ai_assistants(id) ON DELETE CASCADE,
  load_mode TEXT NOT NULL DEFAULT 'on_demand' CHECK (load_mode IN ('always_on', 'on_demand')),
  priority INTEGER NOT NULL DEFAULT 100,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  config JSONB NOT NULL DEFAULT '{}'::JSONB CHECK (jsonb_typeof(config) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yux_skill_versions_skill_status
  ON public.yux_strategy_skill_versions(skill_id, status, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_yux_skill_bindings_lookup
  ON public.yux_strategy_skill_bindings(status, profile_key, workflow_key, module_key, channel, organization_id, priority);
CREATE INDEX IF NOT EXISTS idx_yux_skill_bindings_skill
  ON public.yux_strategy_skill_bindings(skill_id, status);

CREATE OR REPLACE FUNCTION private.prevent_published_skill_version_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status = 'published' THEN
    RAISE EXCEPTION 'published_skill_version_immutable' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'published' THEN
    IF NEW.status = 'archived'
       AND NEW.summary IS NOT DISTINCT FROM OLD.summary
       AND NEW.trigger_hints IS NOT DISTINCT FROM OLD.trigger_hints
       AND NEW.instructions_md IS NOT DISTINCT FROM OLD.instructions_md
       AND NEW.examples_md IS NOT DISTINCT FROM OLD.examples_md
       AND NEW.output_guidelines IS NOT DISTINCT FROM OLD.output_guidelines
       AND NEW.content_hash IS NOT DISTINCT FROM OLD.content_hash THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'published_skill_version_immutable' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS protect_published_skill_versions ON public.yux_strategy_skill_versions;
CREATE TRIGGER protect_published_skill_versions
  BEFORE UPDATE OR DELETE ON public.yux_strategy_skill_versions
  FOR EACH ROW EXECUTE FUNCTION private.prevent_published_skill_version_mutation();

DROP TRIGGER IF EXISTS update_yux_strategy_skill_versions_updated_at ON public.yux_strategy_skill_versions;
CREATE TRIGGER update_yux_strategy_skill_versions_updated_at
  BEFORE UPDATE ON public.yux_strategy_skill_versions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS update_yux_strategy_skill_bindings_updated_at ON public.yux_strategy_skill_bindings;
CREATE TRIGGER update_yux_strategy_skill_bindings_updated_at
  BEFORE UPDATE ON public.yux_strategy_skill_bindings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Backfill initial published version for existing seeded yux_strategy_skills rows.
WITH initial_versions AS (
  INSERT INTO public.yux_strategy_skill_versions (
    skill_id, version_number, status, summary, trigger_hints, instructions_md,
    content_hash, change_note, source_origin, published_at
  )
  SELECT
    s.id,
    1,
    'published',
    COALESCE(NULLIF(BTRIM(s.summary), ''), s.description),
    s.trigger_hints,
    BTRIM(
      '# ' || s.name || E'\n\n' ||
      COALESCE(s.description, '') || E'\n\n' ||
      CASE WHEN cardinality(s.global_rules) > 0
        THEN E'## Regras Globais\n- ' || array_to_string(s.global_rules, E'\n- ') || E'\n'
        ELSE '' END ||
      CASE WHEN jsonb_array_length(s.decision_rules) > 0
        THEN E'\n## Regras de Decisão\n- ' || array_to_string(private.jsonb_text_array(s.decision_rules), E'\n- ')
        ELSE '' END
    ),
    encode(public.digest(
      s.skill_key || ':' || COALESCE(s.description, '') || ':' || array_to_string(s.global_rules, '|'),
      'sha256'
    ), 'hex'),
    'Initial backfill from legacy yux_strategy_skills seed',
    'git_seed',
    NOW()
  FROM public.yux_strategy_skills s
  WHERE s.current_version_id IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.yux_strategy_skill_versions v WHERE v.skill_id = s.id AND v.version_number = 1
    )
  RETURNING id, skill_id, summary
)
UPDATE public.yux_strategy_skills s
SET current_version_id = iv.id,
    summary = CASE WHEN BTRIM(s.summary) = '' THEN iv.summary ELSE s.summary END,
    source_origin = 'git_seed'
FROM initial_versions iv
WHERE s.id = iv.skill_id;

-- Row Level Security for Skills tables
ALTER TABLE public.yux_strategy_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yux_strategy_skills FORCE ROW LEVEL SECURITY;
ALTER TABLE public.yux_strategy_skill_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yux_strategy_skill_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.yux_strategy_skill_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.yux_strategy_skill_bindings FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS yux_strategy_skills_read ON public.yux_strategy_skills;
CREATE POLICY yux_strategy_skills_read ON public.yux_strategy_skills
  FOR SELECT USING (
    private.rls_is_internal()
    OR owner_organization_id IS NULL
    OR private.rls_can_access_organization(owner_organization_id)
  );

DROP POLICY IF EXISTS yux_strategy_skills_write ON public.yux_strategy_skills;
CREATE POLICY yux_strategy_skills_write ON public.yux_strategy_skills
  FOR ALL USING (
    (trust_level = 'platform_instruction' AND private.rls_is_platform_admin())
    OR (
      trust_level = 'tenant_playbook'
      AND (
        private.rls_is_internal()
        OR (
          owner_organization_id IS NOT NULL
          AND private.rls_can_access_organization(owner_organization_id)
          AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
        )
      )
    )
  )
  WITH CHECK (
    (trust_level = 'platform_instruction' AND owner_organization_id IS NULL AND private.rls_is_platform_admin())
    OR (
      trust_level = 'tenant_playbook'
      AND (
        private.rls_is_internal()
        OR (
          owner_organization_id IS NOT NULL
          AND private.rls_can_access_organization(owner_organization_id)
          AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
        )
      )
    )
  );

DROP POLICY IF EXISTS yux_strategy_skill_versions_read ON public.yux_strategy_skill_versions;
CREATE POLICY yux_strategy_skill_versions_read ON public.yux_strategy_skill_versions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.yux_strategy_skills s
      WHERE s.id = skill_id
        AND (private.rls_is_internal() OR s.owner_organization_id IS NULL OR private.rls_can_access_organization(s.owner_organization_id))
    )
  );

DROP POLICY IF EXISTS yux_strategy_skill_versions_write ON public.yux_strategy_skill_versions;
CREATE POLICY yux_strategy_skill_versions_write ON public.yux_strategy_skill_versions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.yux_strategy_skills s
      WHERE s.id = skill_id
        AND (
          (s.trust_level = 'platform_instruction' AND private.rls_is_platform_admin())
          OR (
            s.trust_level = 'tenant_playbook'
            AND (
              private.rls_is_internal()
              OR (
                s.owner_organization_id IS NOT NULL
                AND private.rls_can_access_organization(s.owner_organization_id)
                AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
              )
            )
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.yux_strategy_skills s
      WHERE s.id = skill_id
        AND (
          (s.trust_level = 'platform_instruction' AND private.rls_is_platform_admin())
          OR (
            s.trust_level = 'tenant_playbook'
            AND (
              private.rls_is_internal()
              OR (
                s.owner_organization_id IS NOT NULL
                AND private.rls_can_access_organization(s.owner_organization_id)
                AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
              )
            )
          )
        )
    )
  );

DROP POLICY IF EXISTS yux_strategy_skill_bindings_read ON public.yux_strategy_skill_bindings;
CREATE POLICY yux_strategy_skill_bindings_read ON public.yux_strategy_skill_bindings
  FOR SELECT USING (
    private.rls_is_internal()
    OR organization_id IS NULL
    OR private.rls_can_access_organization(organization_id)
  );

DROP POLICY IF EXISTS yux_strategy_skill_bindings_write ON public.yux_strategy_skill_bindings;
CREATE POLICY yux_strategy_skill_bindings_write ON public.yux_strategy_skill_bindings
  FOR ALL USING (
    private.rls_is_platform_admin()
    OR (
      organization_id IS NOT NULL
      AND private.rls_can_access_organization(organization_id)
      AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
      AND EXISTS (
        SELECT 1 FROM public.yux_strategy_skills s
        WHERE s.id = skill_id AND s.trust_level = 'tenant_playbook'
      )
    )
  )
  WITH CHECK (
    private.rls_is_platform_admin()
    OR (
      organization_id IS NOT NULL
      AND private.rls_can_access_organization(organization_id)
      AND COALESCE(current_setting('app.current_role', TRUE), '') = 'client_admin'
      AND EXISTS (
        SELECT 1 FROM public.yux_strategy_skills s
        WHERE s.id = skill_id AND s.trust_level = 'tenant_playbook'
      )
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.yux_strategy_skills, public.yux_strategy_skill_versions, public.yux_strategy_skill_bindings TO yux_api, yux_worker;
GRANT SELECT ON public.yux_strategy_skills, public.yux_strategy_skill_sections, public.yux_strategy_agent_profile_skills, public.yux_strategy_skill_versions, public.yux_strategy_skill_bindings TO yux_runtime;

-- =============================================================================
-- Runtime Skill Resolver RPC (SECURITY DEFINER, strictly read-only & scoped)
-- =============================================================================
CREATE OR REPLACE FUNCTION private.runtime_resolve_skills_v1(
  target_organization_id UUID,
  target_profile_key TEXT,
  target_workflow_key TEXT DEFAULT NULL,
  target_module_key TEXT DEFAULT NULL,
  target_channel TEXT DEFAULT NULL,
  target_assistant_id UUID DEFAULT NULL,
  target_audience TEXT DEFAULT 'client_user'
)
RETURNS TABLE (
  skill_id UUID,
  skill_key TEXT,
  name TEXT,
  summary TEXT,
  trigger_hints TEXT[],
  trust_level TEXT,
  load_mode TEXT,
  priority INTEGER,
  version_id UUID,
  version_number INTEGER,
  content_hash TEXT,
  instructions_md TEXT,
  examples_md TEXT,
  output_guidelines TEXT,
  allowed_tool_keys TEXT[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker') THEN
    RAISE EXCEPTION 'runtime_skill_resolver_forbidden' USING ERRCODE = '42501';
  END IF;
  IF target_organization_id IS NOT NULL AND NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_skill_scope_forbidden' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH explicit_bindings AS (
    SELECT
      s.id AS skill_id,
      s.skill_key,
      s.name,
      COALESCE(NULLIF(BTRIM(v.summary), ''), NULLIF(BTRIM(s.summary), ''), s.description) AS summary,
      CASE WHEN cardinality(v.trigger_hints) > 0 THEN v.trigger_hints ELSE s.trigger_hints END AS trigger_hints,
      s.trust_level,
      b.load_mode,
      b.priority,
      v.id AS version_id,
      v.version_number,
      v.content_hash,
      v.instructions_md,
      v.examples_md,
      v.output_guidelines,
      s.allowed_tool_keys,
      (
        (CASE WHEN b.organization_id IS NOT NULL THEN 8 ELSE 0 END) +
        (CASE WHEN b.assistant_id IS NOT NULL THEN 4 ELSE 0 END) +
        (CASE WHEN b.workflow_key IS NOT NULL THEN 2 ELSE 0 END) +
        (CASE WHEN b.channel IS NOT NULL THEN 1 ELSE 0 END)
      ) AS specificity
    FROM public.yux_strategy_skill_bindings b
    JOIN public.yux_strategy_skills s ON s.id = b.skill_id
    JOIN public.yux_strategy_skill_versions v ON v.id = s.current_version_id AND v.status = 'published'
    WHERE b.status = 'active'
      AND s.status = 'active'
      AND (s.owner_organization_id IS NULL OR s.owner_organization_id = target_organization_id)
      AND (b.organization_id IS NULL OR b.organization_id = target_organization_id)
      AND (b.profile_key IS NULL OR b.profile_key = target_profile_key)
      AND (b.workflow_key IS NULL OR b.workflow_key = target_workflow_key)
      AND (b.module_key IS NULL OR b.module_key = target_module_key)
      AND (b.channel IS NULL OR b.channel = target_channel)
      AND (b.assistant_id IS NULL OR b.assistant_id = target_assistant_id)
  ), legacy_profile_bindings AS (
    SELECT
      s.id AS skill_id,
      s.skill_key,
      s.name,
      COALESCE(NULLIF(BTRIM(v.summary), ''), NULLIF(BTRIM(s.summary), ''), s.description) AS summary,
      CASE WHEN cardinality(v.trigger_hints) > 0 THEN v.trigger_hints ELSE s.trigger_hints END AS trigger_hints,
      s.trust_level,
      s.default_load_mode AS load_mode,
      ps.priority,
      v.id AS version_id,
      v.version_number,
      v.content_hash,
      v.instructions_md,
      v.examples_md,
      v.output_guidelines,
      s.allowed_tool_keys,
      0 AS specificity
    FROM public.yux_strategy_agent_profile_skills ps
    JOIN public.yux_strategy_agent_profiles p ON p.id = ps.profile_id AND p.profile_key = target_profile_key AND p.status = 'active'
    JOIN public.yux_strategy_skills s ON s.id = ps.skill_id AND s.status = 'active'
    JOIN public.yux_strategy_skill_versions v ON v.id = s.current_version_id AND v.status = 'published'
    WHERE (s.owner_organization_id IS NULL OR s.owner_organization_id = target_organization_id)
      AND NOT EXISTS (SELECT 1 FROM explicit_bindings eb WHERE eb.skill_id = s.id)
  ), combined AS (
    SELECT * FROM explicit_bindings
    UNION ALL
    SELECT * FROM legacy_profile_bindings
  ), dedup AS (
    SELECT DISTINCT ON (c.skill_id)
      c.skill_id, c.skill_key, c.name, c.summary, c.trigger_hints, c.trust_level,
      c.load_mode, c.priority, c.version_id, c.version_number, c.content_hash,
      c.instructions_md, c.examples_md, c.output_guidelines, c.allowed_tool_keys
    FROM combined c
    ORDER BY c.skill_id, c.specificity DESC, c.priority ASC
  )
  SELECT * FROM dedup
  ORDER BY (dedup.load_mode = 'always_on') DESC, dedup.priority ASC, dedup.skill_key ASC
  LIMIT 30;
END
$$;

-- =============================================================================
-- Least-Privilege Read-Only Inspection RPCs for Harness Tool Calling (Zero PII)
-- =============================================================================

CREATE OR REPLACE FUNCTION private.runtime_inspect_crm_summary_v1(
  target_organization_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  pipelines_json JSONB;
  totals_json JSONB;
  sources_json JSONB;
  lost_reasons_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_crm_inspection_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(pipeline_obj ORDER BY pipeline_obj->>'name'), '[]'::JSONB)
    INTO pipelines_json
  FROM (
    SELECT jsonb_build_object(
      'id', p.id,
      'name', p.name,
      'isDefault', p.is_default,
      'stages', COALESCE((
        SELECT jsonb_agg(
          jsonb_build_object(
            'name', st.name,
            'key', st.key,
            'isWon', st.is_won,
            'isLost', st.is_lost,
            'leadCount', (
              SELECT COUNT(*)::INT FROM public.leads l
              WHERE l.organization_id = target_organization_id
                AND l.is_demo = FALSE
                AND l.stage_id = st.id
            ),
            'totalValueBrl', (
              SELECT COALESCE(SUM(l.value), 0)::NUMERIC(15,2) FROM public.leads l
              WHERE l.organization_id = target_organization_id
                AND l.is_demo = FALSE
                AND l.stage_id = st.id
            )
          ) ORDER BY st.order_index, st.name
        )
        FROM public.crm_pipeline_stages st
        WHERE st.pipeline_id = p.id AND st.is_active = TRUE
      ), '[]'::JSONB)
    ) AS pipeline_obj
    FROM public.crm_pipelines p
    WHERE p.organization_id = target_organization_id
      AND p.is_active = TRUE
      AND p.is_demo = FALSE
    ORDER BY p.is_default DESC, p.name
    LIMIT 10
  ) sub;

  SELECT jsonb_build_object(
    'totalLeads', COUNT(*) FILTER (WHERE is_demo = FALSE)::INT,
    'inactiveOver30d', COUNT(*) FILTER (WHERE is_demo = FALSE AND COALESCE(last_activity_at, updated_at, created_at) < NOW() - INTERVAL '30 days')::INT,
    'withoutNextFollowUp', COUNT(*) FILTER (WHERE is_demo = FALSE AND next_follow_up_at IS NULL AND stage NOT IN ('WON', 'LOST'))::INT,
    'hotLeads', COUNT(*) FILTER (WHERE is_demo = FALSE AND lead_temperature = 'hot')::INT,
    'openPipelineValueBrl', COALESCE(SUM(value) FILTER (WHERE is_demo = FALSE AND stage NOT IN ('WON', 'LOST')), 0)::NUMERIC(15,2),
    'wonValueBrl', COALESCE(SUM(value) FILTER (WHERE is_demo = FALSE AND stage = 'WON'), 0)::NUMERIC(15,2)
  )
    INTO totals_json
  FROM public.leads
  WHERE organization_id = target_organization_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('source', src, 'count', cnt) ORDER BY cnt DESC), '[]'::JSONB)
    INTO sources_json
  FROM (
    SELECT COALESCE(NULLIF(BTRIM(source), ''), 'Desconhecida') AS src, COUNT(*)::INT AS cnt
    FROM public.leads
    WHERE organization_id = target_organization_id AND is_demo = FALSE
    GROUP BY 1
    ORDER BY cnt DESC
    LIMIT 8
  ) s;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('reason', reason, 'count', cnt) ORDER BY cnt DESC), '[]'::JSONB)
    INTO lost_reasons_json
  FROM (
    SELECT BTRIM(lost_reason) AS reason, COUNT(*)::INT AS cnt
    FROM public.leads
    WHERE organization_id = target_organization_id
      AND is_demo = FALSE
      AND NULLIF(BTRIM(COALESCE(lost_reason, '')), '') IS NOT NULL
    GROUP BY 1
    ORDER BY cnt DESC
    LIMIT 8
  ) r;

  RETURN jsonb_build_object(
    'totals', COALESCE(totals_json, '{}'::JSONB),
    'pipelines', pipelines_json,
    'topSources', sources_json,
    'topLostReasons', lost_reasons_json
  );
END
$$;

CREATE OR REPLACE FUNCTION private.runtime_inspect_campaigns_v1(
  target_organization_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  campaigns_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_campaigns_inspection_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(row_obj ORDER BY row_obj->>'lifecycleStatus', row_obj->>'name'), '[]'::JSONB)
    INTO campaigns_json
  FROM (
    SELECT jsonb_build_object(
      'id', c.id,
      'name', c.name,
      'provider', c.provider,
      'objective', c.objective,
      'lifecycleStatus', c.lifecycle_status,
      'dailyBudgetBrl', c.daily_budget,
      'totalBudgetBrl', c.total_budget,
      'spentBrl', c.spent,
      'impressions', c.impressions,
      'clicks', c.clicks,
      'leads', c.leads,
      'cplBrl', c.cpl,
      'attributedRevenueBrl', c.attributed_revenue,
      'trackingConfigured', (c.utm_source IS NOT NULL AND c.utm_medium IS NOT NULL AND c.utm_campaign IS NOT NULL),
      'crmPerformanceStatus', c.crm_performance_status
    ) AS row_obj
    FROM public.campaigns c
    WHERE c.organization_id = target_organization_id
      AND c.lifecycle_status <> 'archived'
    ORDER BY (c.lifecycle_status = 'active') DESC, c.updated_at DESC
    LIMIT 15
  ) sub;

  RETURN jsonb_build_object(
    'count', jsonb_array_length(campaigns_json),
    'campaigns', campaigns_json
  );
END
$$;

CREATE OR REPLACE FUNCTION private.runtime_inspect_workspace_assets_v1(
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
  modules_json JSONB;
  channels_json JSONB;
  ad_providers_json JSONB;
  assets_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_workspace_inspection_forbidden' USING ERRCODE = '42501';
  END IF;

  IF target_contract_id IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(cm.module_key ORDER BY cm.module_key), '[]'::JSONB)
      INTO modules_json
    FROM public.contract_modules cm
    JOIN public.contracts ct ON ct.id = cm.contract_id
    JOIN public.organizations org ON org.client_id = ct.client_id
    WHERE org.id = target_organization_id
      AND cm.contract_id = target_contract_id
      AND cm.enabled = TRUE;
  ELSE
    modules_json := '[]'::JSONB;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('channel', channel, 'active', is_active) ORDER BY channel), '[]'::JSONB)
    INTO channels_json
  FROM public.channel_connections
  WHERE organization_id = target_organization_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('provider', provider, 'status', status) ORDER BY provider), '[]'::JSONB)
    INTO ad_providers_json
  FROM public.ad_provider_connections
  WHERE organization_id = target_organization_id;

  assets_json := jsonb_build_object(
    'landingPages', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'status', status, 'visits', visits, 'leads', leads) ORDER BY updated_at DESC)
      FROM (SELECT name, status, visits, leads, updated_at FROM public.landing_pages WHERE organization_id = target_organization_id AND status <> 'archived' ORDER BY updated_at DESC LIMIT 8) lp
    ), '[]'::JSONB),
    'leadFormsCount', (
      SELECT COUNT(*)::INT
      FROM public.landing_page_forms f
      JOIN public.landing_pages lp ON lp.id = f.landing_page_id
      WHERE lp.organization_id = target_organization_id
    ),
    'emailTemplatesCount', (
      SELECT COUNT(*)::INT FROM public.email_templates
      WHERE organization_id = target_organization_id AND status <> 'archived'
    ),
    'crmSequences', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'active', is_active) ORDER BY name)
      FROM (SELECT name, is_active FROM public.crm_sequences WHERE organization_id = target_organization_id ORDER BY updated_at DESC LIMIT 8) seq
    ), '[]'::JSONB),
    'automationFlows', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('name', name, 'status', status, 'enabled', is_enabled) ORDER BY name)
      FROM (SELECT name, status, is_enabled FROM public.automation_flows WHERE organization_id = target_organization_id AND status <> 'archived' ORDER BY updated_at DESC LIMIT 10) af
    ), '[]'::JSONB),
    'recentStudioContent', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('title', title, 'type', content_type, 'channel', channel, 'status', status) ORDER BY updated_at DESC)
      FROM (SELECT title, content_type, channel, status, updated_at FROM public.content_items WHERE organization_id = target_organization_id AND status <> 'archived' ORDER BY updated_at DESC LIMIT 8) ci
    ), '[]'::JSONB)
  );

  RETURN jsonb_build_object(
    'enabledModules', modules_json,
    'channelConnections', channels_json,
    'adProviderConnections', ad_providers_json,
    'assets', assets_json
  );
END
$$;

CREATE OR REPLACE FUNCTION private.runtime_read_strategy_passage_v1(
  target_organization_id UUID,
  target_profile_key TEXT,
  target_audience TEXT,
  target_card_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  result_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_organization_id IS NULL
     OR NOT private.rls_can_access_organization(target_organization_id) THEN
    RAISE EXCEPTION 'runtime_strategy_passage_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT jsonb_build_object(
    'cardId', card.id,
    'concept', card.concept,
    'category', card.category,
    'renderedContent', private.strategy_card_rendered_content(
      card.concept, card.category, card.problem_solved, card.trigger_signals,
      card.diagnosis_questions, card.decision_rules, card.anti_patterns,
      card.recommended_actions, card.metadata
    ),
    'evidence', COALESCE(card.metadata->'evidence', card.metadata->'structured'->'evidence', '[]'::JSONB),
    'sourceChunk', CASE WHEN chunk.id IS NOT NULL THEN jsonb_build_object(
      'sectionKey', chunk.section_key,
      'chunkText', LEFT(chunk.chunk_text, 3500)
    ) ELSE NULL END
  )
    INTO result_json
  FROM public.yux_strategy_concept_cards card
  JOIN public.yux_strategy_pack_releases release ON release.id = card.pack_release_id
  JOIN public.yux_strategy_packs pack ON pack.id = release.pack_id AND pack.current_release_id = release.id AND pack.status = 'published'
  LEFT JOIN public.yux_strategy_source_chunks chunk ON chunk.id = card.source_chunk_id
  WHERE card.id = target_card_id
    AND card.human_review_status = 'approved'
    AND (pack.owner_organization_id IS NULL OR pack.owner_organization_id = target_organization_id)
    AND (cardinality(release.allowed_agent_profile_keys) = 0 OR target_profile_key = ANY(release.allowed_agent_profile_keys))
    AND NOT target_profile_key = ANY(release.blocked_agent_profile_keys)
    AND (cardinality(card.allowed_agent_profile_keys) = 0 OR target_profile_key = ANY(card.allowed_agent_profile_keys))
    AND (target_audience = 'internal_operator' OR release.visibility = 'client_safe')
  LIMIT 1;

  RETURN COALESCE(result_json, jsonb_build_object('found', FALSE));
END
$$;

CREATE OR REPLACE FUNCTION private.runtime_inspect_yux_catalog_v1(
  target_audience TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  packages_json JSONB;
BEGIN
  IF COALESCE(current_setting('app.service_role', TRUE), '') NOT IN ('runtime', 'api', 'worker')
     OR target_audience <> 'internal_operator' THEN
    RAISE EXCEPTION 'runtime_yux_catalog_forbidden' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'key', p.key,
      'name', p.name,
      'description', p.description,
      'modules', COALESCE((
        SELECT jsonb_agg(pm.module_key ORDER BY pm.module_key)
        FROM public.package_modules pm
        WHERE pm.package_id = p.id
      ), '[]'::JSONB)
    ) ORDER BY p.name
  ), '[]'::JSONB)
    INTO packages_json
  FROM public.packages p
  WHERE p.key NOT ILIKE '%internal%' AND p.name NOT ILIKE '%Crescimento YUX%';

  RETURN jsonb_build_object('packages', packages_json);
END
$$;

REVOKE ALL ON FUNCTION private.prevent_published_skill_version_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_resolve_skills_v1(UUID, TEXT, TEXT, TEXT, TEXT, UUID, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_inspect_crm_summary_v1(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_inspect_campaigns_v1(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_inspect_workspace_assets_v1(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_read_strategy_passage_v1(UUID, TEXT, TEXT, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.runtime_inspect_yux_catalog_v1(TEXT) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION private.runtime_resolve_skills_v1(UUID, TEXT, TEXT, TEXT, TEXT, UUID, TEXT) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_inspect_crm_summary_v1(UUID) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_inspect_campaigns_v1(UUID) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_inspect_workspace_assets_v1(UUID, UUID) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_read_strategy_passage_v1(UUID, TEXT, TEXT, UUID) TO yux_api, yux_worker, yux_runtime;
GRANT EXECUTE ON FUNCTION private.runtime_inspect_yux_catalog_v1(TEXT) TO yux_api, yux_worker, yux_runtime;
