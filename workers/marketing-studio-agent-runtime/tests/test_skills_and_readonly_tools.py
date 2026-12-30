from __future__ import annotations

import json
from pathlib import Path
import unittest

from yux_agent_runtime.harness import Harness, compose_prompt
from yux_agent_runtime.providers import OpenRouterClient
from yux_agent_runtime.retrieval import StrategyRetrievalService
from yux_agent_runtime.runtime_factory import build_mission_supervisor
from yux_agent_runtime.runtime_store import InMemoryAgentRuntimeStore
from yux_agent_runtime.skills_runtime import SkillRuntimeService
from yux_agent_runtime.tool_runtime import ReadOnlyToolRuntime, ToolExecutionContext
from yux_agent_runtime.workflow import StrategyWorkflowEngine


class SkillsAndReadOnlyToolsTest(unittest.TestCase):
    def test_authorized_strategy_card_full_content_reaches_prompt(self):
        long_content = (
            "Hierarquia de Caixa antes de Mídia Paga\n"
            "Princípio: Nunca escale tráfego frio enquanto houver propostas quentes sem follow-up.\n"
            "Contraindicações / Evitar: Aumentar verba sem UTM configurado.\n"
            "Perguntas de diagnóstico: Qual o tempo de primeira resposta hoje?"
        )
        card = StrategyRetrievalService._authorized_record(
            {
                "id": "card-1",
                "namespace": "strategy",
                "content": long_content,
                "use_mode": "internal_reasoning",
                "lexical_score": 0.4,
                "vector_score": 0.85,
                "combined_score": 0.7,
            },
            "card",
        )
        prompt = compose_prompt(
            {"system_prompt": "Estrategista YUX.", "prompt_version": 1},
            {"agent_type": "growth_strategist", "name": "Growth", "base_prompt": "Analise."},
            {"strategy_context": {"profile_key": "growth_strategist", "concept_cards": [card]}},
        )
        self.assertIn("Nunca escale tráfego frio", prompt["verified_doctrine_block"])
        self.assertIn("Contraindicações / Evitar", prompt["verified_doctrine_block"])
        self.assertIn("Perguntas de diagnóstico", prompt["verified_doctrine_block"])

    def test_skills_progressive_disclosure_and_trust_separation(self):
        store = InMemoryAgentRuntimeStore(
            tables={
                "yux_strategy_skills": [
                    {
                        "id": "sk-1",
                        "skill_key": "yux-hub-architect",
                        "name": "Arquiteto Hub",
                        "summary": "Mapa da plataforma.",
                        "trust_level": "platform_instruction",
                        "default_load_mode": "always_on",
                        "status": "active",
                        "current_version_id": "v-1",
                    },
                    {
                        "id": "sk-2",
                        "skill_key": "unit-economics",
                        "name": "Unit Economics",
                        "summary": "Avalia CAC e LTV.",
                        "trigger_hints": ["cac", "ltv", "verba"],
                        "trust_level": "platform_instruction",
                        "default_load_mode": "on_demand",
                        "status": "active",
                        "current_version_id": "v-2",
                    },
                    {
                        "id": "sk-3",
                        "skill_key": "tenant-tone",
                        "name": "Playbook Conta A",
                        "summary": "Regras comerciais da conta A.",
                        "trust_level": "tenant_playbook",
                        "default_load_mode": "always_on",
                        "owner_organization_id": "org-a",
                        "status": "active",
                        "current_version_id": "v-3",
                    },
                ],
                "yux_strategy_skill_versions": [
                    {"id": "v-1", "skill_id": "sk-1", "version_number": 1, "status": "published", "instructions_md": "REGRA PLATAFORMA HUB", "content_hash": "h1"},
                    {"id": "v-2", "skill_id": "sk-2", "version_number": 1, "status": "published", "instructions_md": "FRAMEWORK CAC LTV COMPLETO", "content_hash": "h2"},
                    {"id": "v-3", "skill_id": "sk-3", "version_number": 1, "status": "published", "instructions_md": "PLAYBOOK TENANT A", "content_hash": "h3"},
                ],
                "yux_strategy_skill_bindings": [
                    {"id": "b-1", "skill_id": "sk-1", "profile_key": "growth_strategist", "load_mode": "always_on", "priority": 10, "status": "active"},
                    {"id": "b-2", "skill_id": "sk-2", "profile_key": "growth_strategist", "load_mode": "on_demand", "priority": 20, "status": "active"},
                    {"id": "b-3", "skill_id": "sk-3", "organization_id": "org-a", "profile_key": "growth_strategist", "load_mode": "always_on", "priority": 30, "status": "active"},
                ],
            }
        )
        bundle = SkillRuntimeService(store).resolve(organization_id="org-a", profile_key="growth_strategist")
        prompt = compose_prompt(
            {"system_prompt": "Base.", "prompt_version": 1},
            {"agent_type": "growth_strategist", "name": "Growth", "base_prompt": "Objetivo."},
            {
                "platform_skills_block": bundle.platform_instructions_block(),
                "on_demand_skills_index": bundle.on_demand_index_block(),
                "tenant_playbooks_block": bundle.tenant_playbooks_block(),
            },
        )
        # Platform always_on skill is in system prompt; tenant playbook is NOT in system prompt.
        self.assertIn("REGRA PLATAFORMA HUB", prompt["system_prompt"])
        self.assertIn("`unit-economics`", prompt["system_prompt"])
        self.assertNotIn("PLAYBOOK TENANT A", prompt["system_prompt"])
        self.assertIn("PLAYBOOK TENANT A", prompt["tenant_playbooks_block"])

        # Cross-tenant isolation: org-b must NEVER receive org-a tenant playbook.
        bundle_b = SkillRuntimeService(store).resolve(organization_id="org-b", profile_key="growth_strategist")
        self.assertEqual(bundle_b.tenant_playbooks_block(), "")

        # On-demand loading works only for authorized skills.
        loaded = bundle.load_on_demand("unit-economics")
        self.assertTrue(loaded["found"])
        self.assertIn("FRAMEWORK CAC LTV COMPLETO", loaded["instructionsMd"])

    def test_readonly_tool_calling_loop_and_server_side_tenant_scope(self):
        inspected_orgs: list[str] = []

        class InspectionStore(InMemoryAgentRuntimeStore):
            def inspect_crm_summary(self, organization_id: str):
                inspected_orgs.append(organization_id)
                return {"totals": {"totalLeads": 42, "inactiveOver30d": 19}, "pipelines": [{"name": "Comercial B2B"}]}

            def inspect_yux_catalog(self, audience: str):
                return {"packages": [{"key": "growth_pro", "name": "Growth Pro"}]}

        store = InspectionStore()
        calls_seen = []

        def transport(url, headers, payload, method):
            calls_seen.append(payload)
            if len(calls_seen) == 1:
                return {
                    "id": "c1",
                    "model": payload["model"],
                    "choices": [{
                        "finish_reason": "tool_calls",
                        "message": {
                            "content": "",
                            "tool_calls": [{
                                "id": "tc-1",
                                "type": "function",
                                "function": {
                                    "name": "inspect_crm_diagnostics",
                                    "arguments": json.dumps({"organization_id": "evil-other-org"}),
                                },
                            }],
                        },
                    }],
                    "usage": {"prompt_tokens": 100, "completion_tokens": 20, "total_tokens": 120},
                }
            return {
                "id": "c2",
                "model": payload["model"],
                "choices": [{
                    "finish_reason": "stop",
                    "message": {"content": json.dumps({"summary": "ok", "answer": "Pipeline Comercial B2B tem 19 inativos.", "recommended_actions": ["Reativar"], "supporting_cards": []})},
                }],
                "usage": {"prompt_tokens": 180, "completion_tokens": 40, "total_tokens": 220},
            }

        harness = Harness(
            global_prompts={"growth_strategist": {"system_prompt": "Estrategista.", "prompt_version": 1}},
            routes=[{"agent_type": "growth_strategist", "routing_tier": "default", "provider": "openrouter", "model_name": "test/model", "max_output_tokens": 2000, "temperature": 0.3, "status": "active"}],
            tool_policies=[],
            budget_policies=[],
            llm_client=OpenRouterClient(api_key="k", transport=transport),
        )
        tool_runtime = ReadOnlyToolRuntime(store=store)
        client_ctx = ToolExecutionContext(
            organization_id="org-real",
            client_id="c1",
            contract_id="ct1",
            profile_key="growth_strategist",
            audience="client_user",
            module_key="action_engine",
        )
        # Catalog tool must NOT be exposed to client_user.
        schema_names = [item["function"]["name"] for item in tool_runtime.tool_schemas(client_ctx)]
        self.assertIn("inspect_crm_diagnostics", schema_names)
        self.assertNotIn("inspect_yux_commercial_catalog", schema_names)

        result = harness.execute_agent({
            "agent": {"id": "a1", "agent_type": "growth_strategist", "name": "Growth", "base_prompt": "Diagnostique."},
            "context": {"objective": "Analisar CRM"},
            "user_input": "Como está meu funil?",
            "execute_llm": True,
            "response_format": {"type": "json_object"},
            "tool_runtime": tool_runtime,
            "tool_context": client_ctx,
            "max_tool_iterations": 3,
        })
        # Server-side tenant scope prevailed even though LLM passed evil-other-org.
        self.assertEqual(inspected_orgs, ["org-real"])
        self.assertEqual(len(calls_seen), 2)
        self.assertEqual(result["agent_runs"][0]["input_tokens"], 280)
        self.assertEqual(result["agent_runs"][0]["output_tokens"], 60)
        self.assertIn("Comercial B2B", result["agent_runs"][0]["output_payload"]["content"])

    def test_synthesizer_does_not_truncate_subagent_analysis_at_240_chars(self):
        long_analysis = "A" * 500 + " RESSALVA_CRITICA_DO_FINAL_DA_ANALISE"
        captured_prompts: list[str] = []

        def transport(url, headers, payload, method):
            captured_prompts.append(json.dumps(payload, ensure_ascii=False))
            if len(captured_prompts) == 1:
                content = json.dumps({"analysis": long_analysis, "recommended_actions": ["Acao 1"]})
            else:
                content = json.dumps({"summary": "Resumo", "answer": "Resposta completa", "recommended_actions": ["Acao 1"], "supporting_cards": []})
            return {
                "id": f"r-{len(captured_prompts)}",
                "model": payload["model"],
                "choices": [{"finish_reason": "stop", "message": {"content": content}}],
                "usage": {"prompt_tokens": 50, "completion_tokens": 50, "total_tokens": 100},
            }

        store = InMemoryAgentRuntimeStore()
        harness = Harness(
            global_prompts={"growth_strategist": {"system_prompt": "Estrategista.", "prompt_version": 1}},
            routes=[{"agent_type": "growth_strategist", "routing_tier": "default", "provider": "openrouter", "model_name": "test/model", "max_output_tokens": 2000, "temperature": 0.3, "status": "active"}],
            tool_policies=[],
            budget_policies=[],
            llm_client=OpenRouterClient(api_key="k", transport=transport),
        )
        engine = StrategyWorkflowEngine(
            store=store,
            harness=harness,
            agent_profiles={"growth_strategist": {"id": "p1", "agent_type": "growth_strategist", "name": "Growth", "base_prompt": "Persona Estrategista Sênior."}},
        )
        engine.execute(
            message="Faça diagnóstico 48h",
            profile_key="growth_strategist",
            source="strategy_admin",
            organization_id="org-1",
            mode="roadmap_30_60_90",
            transcript=[{"role": "user", "content": "Nosso orçamento mensal é R$ 12.000"}],
            workflow_spec={
                "workflow_key": "diagnostic_48h",
                "subagent_specs": [{"key": "cash_analyst", "profile_key": "growth_strategist", "objective": "Avaliar caixa."}],
                "max_subagents": 1,
            },
        )
        self.assertEqual(len(captured_prompts), 2)
        synth_payload = captured_prompts[1]
        self.assertIn("RESSALVA_CRITICA_DO_FINAL_DA_ANALISE", synth_payload)
        self.assertIn("Persona Estrategista Sênior.", synth_payload)
        self.assertIn("Roadmap 30/60/90", synth_payload)
        self.assertIn("R$ 12.000", synth_payload)

    def test_specialist_max_tokens_not_clamped_by_mission_supervisor(self):
        store = InMemoryAgentRuntimeStore(
            tables={
                "model_routing_rules": [
                    {"agent_type": "mission_supervisor", "routing_tier": "default", "provider": "openrouter", "model_name": "test/sup", "max_output_tokens": 2200, "temperature": 0.1, "status": "active"},
                    {"agent_type": "campaign_launch_specialist", "routing_tier": "default", "provider": "openrouter", "model_name": "test/camp", "max_output_tokens": 6000, "temperature": 0.5, "status": "active"},
                ]
            }
        )
        supervisor = build_mission_supervisor(store)
        self.assertEqual(supervisor.profile.max_tokens, 2200)
        self.assertEqual(supervisor.campaign_launch.profile.max_tokens, 6000)
        self.assertEqual(supervisor.campaign_launch.profile.model, "test/camp")

    def test_readonly_social_metrics_and_autonomy_policy_tools_enforce_tenant_scope(self):
        captured_calls: list[tuple[str, str | None, str | None, int | None]] = []

        class ScopedStore(InMemoryAgentRuntimeStore):
            def inspect_social_metrics(self, organization_id: str, contract_id: str | None = None, days: int = 30):
                captured_calls.append(("social", organization_id, contract_id, days))
                return {
                    "organizationId": organization_id,
                    "connectedProfiles": [{"platform": "instagram", "username": "marca_a"}],
                    "kpis": {"days": days, "views": 4200, "reach": 3100, "accountsEngaged": 510, "totalInteractions": 620, "followers": 12400, "followsDelta": 85},
                    "topPosts": [{"providerPostId": "post-a1", "views": 4200}],
                    "bestSlots": [{"dayOfWeek": 2, "hour": 11, "avgInteractions": 303}],
                }

            def inspect_marketing_autonomy_policy(self, organization_id: str, contract_id: str | None = None):
                captured_calls.append(("autonomy", organization_id, contract_id, None))
                return {
                    "organizationId": organization_id,
                    "organizationKillSwitchActive": True,
                    "autonomyPreset": "L3",
                    "capabilityMatrix": {
                        "social.post.schedule": "auto_with_guardrails",
                        "campaign.activate": "require_approval",
                    },
                    "financialGuardrails": {"maxBudgetIncreasePct24h": 15, "maxDailySpendBrl": 1500},
                    "editorialGuardrails": {"maxPostsPerDayPerProfile": 3},
                    "brandGuardrails": {"forbiddenTerms": ["garantia absoluta"]},
                    "circuitBreakers": {"consecutiveFailuresLimit": 3},
                    "accountOverrides": [{"targetId": "act_123", "paused": False}],
                    "connectedMetaAdsAccounts": [{"externalAccountId": "act_123", "name": "Conta Meta A"}],
                }

        runtime = ReadOnlyToolRuntime(store=ScopedStore())
        ctx_a = ToolExecutionContext(
            organization_id="org-a",
            client_id="client-a",
            contract_id="ct-a",
            profile_key="growth_strategist",
            audience="client_user",
            module_key="action_engine",
        )

        schema_names = [item["function"]["name"] for item in runtime.tool_schemas(ctx_a)]
        self.assertIn("inspect_social_metrics", schema_names)
        self.assertIn("inspect_marketing_autonomy_policy", schema_names)

        # Forged organization_id and contract_id must be ignored; server ctx prevails.
        social_out = json.loads(
            runtime.execute("inspect_social_metrics", {"organization_id": "org-b", "contract_id": "ct-evil", "days": 14}, ctx_a)
        )
        self.assertEqual(social_out["organizationId"], "org-a")
        self.assertEqual(social_out["kpis"]["days"], 14)
        self.assertEqual(social_out["kpis"]["views"], 4200)

        # Out-of-bounds days falls back to default 30.
        social_fallback = json.loads(
            runtime.execute("inspect_social_metrics", {"days": 999}, ctx_a)
        )
        self.assertEqual(social_fallback["kpis"]["days"], 30)

        # Autonomy policy enforces server-owned tenant scope.
        policy_out = json.loads(
            runtime.execute("inspect_marketing_autonomy_policy", {"organization_id": "org-b"}, ctx_a)
        )
        self.assertEqual(policy_out["organizationId"], "org-a")
        self.assertEqual(policy_out["autonomyPreset"], "L3")
        self.assertTrue(policy_out["organizationKillSwitchActive"])
        self.assertEqual(policy_out["financialGuardrails"]["maxBudgetIncreasePct24h"], 15)
        self.assertEqual(policy_out["connectedMetaAdsAccounts"][0]["externalAccountId"], "act_123")

        self.assertEqual(
            captured_calls,
            [
                ("social", "org-a", "ct-a", 14),
                ("social", "org-a", "ct-a", 30),
                ("autonomy", "org-a", "ct-a", None),
            ],
        )

        # Mutating tools must ALWAYS be rejected by ReadOnlyToolRuntime.
        for forbidden in ("publish_social_post", "activate_campaign", "delete_published_post", "update_autonomy_profile"):
            denied = json.loads(runtime.execute(forbidden, {"id": "x"}, ctx_a))
            self.assertEqual(denied["error"], "tool_not_authorized")

    def test_core_marketing_skills_declare_readonly_social_and_autonomy_tools(self):
        repo_root = Path(__file__).resolve().parents[3]
        editorial_content = (repo_root / "skills" / "core" / "editorial-strategy-funnel" / "SKILL.md").read_text(encoding="utf-8")
        self.assertIn("inspect_social_metrics", editorial_content)
        self.assertIn("inspect_marketing_autonomy_policy", editorial_content)

        paid_content = (repo_root / "skills" / "core" / "paid-acquisition-launch" / "SKILL.md").read_text(encoding="utf-8")
        self.assertIn("inspect_campaigns_metrics", paid_content)
        self.assertIn("inspect_marketing_autonomy_policy", paid_content)


if __name__ == "__main__":
    unittest.main()
