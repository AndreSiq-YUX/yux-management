from __future__ import annotations

from dataclasses import dataclass, field
import json
from typing import Any

from .skills_runtime import ResolvedSkillBundle


MAX_TOOL_OUTPUT_CHARS = 6_000


@dataclass(frozen=True)
class ToolExecutionContext:
    """Server-owned identity scope. Never populated from LLM tool arguments."""

    organization_id: str | None
    client_id: str | None
    contract_id: str | None
    profile_key: str
    audience: str
    module_key: str
    workflow_key: str | None = None
    channel: str | None = None
    assistant_id: str | None = None


@dataclass
class ReadOnlyToolRuntime:
    """Strictly read-only inspection tools for the Harness.

    No tool here can mutate database records, send external messages, activate
    campaigns, spend budget or read secrets/PII. Tenant scope is injected
    exclusively from ``ToolExecutionContext``.
    """

    store: Any
    retrieval_service: Any | None = None
    customer_context_service: Any | None = None
    skill_bundle: ResolvedSkillBundle | None = None
    enabled_tools: tuple[str, ...] = (
        "load_skill",
        "inspect_crm_diagnostics",
        "inspect_campaigns_metrics",
        "inspect_workspace_assets",
        "inspect_social_metrics",
        "inspect_marketing_autonomy_policy",
        "search_strategy_doctrine",
        "read_strategy_source_passage",
        "search_company_knowledge",
        "inspect_yux_commercial_catalog",
    )
    executed_calls: list[dict[str, Any]] = field(default_factory=list)

    def tool_schemas(self, ctx: ToolExecutionContext) -> list[dict[str, Any]]:
        schemas: list[dict[str, Any]] = []
        allowed = set(self.enabled_tools)

        if "load_skill" in allowed and self.skill_bundle and self.skill_bundle.on_demand_catalog:
            available_keys = [str(item.get("skill_key")) for item in self.skill_bundle.on_demand_catalog if item.get("skill_key")]
            schemas.append({
                "type": "function",
                "function": {
                    "name": "load_skill",
                    "description": "Carrega as instruções detalhadas, árvore decisória e anti-padrões de uma skill especialista sob demanda.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "skill_key": {
                                "type": "string",
                                "enum": available_keys,
                                "description": "Chave exata da skill listada no índice de skills disponíveis.",
                            }
                        },
                        "required": ["skill_key"],
                        "additionalProperties": False,
                    },
                },
            })

        if "inspect_crm_diagnostics" in allowed and ctx.organization_id and callable(getattr(self.store, "inspect_crm_summary", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_crm_diagnostics",
                    "description": "Consulta o diagnóstico vivo do CRM da conta atual: nomes de pipelines, estágios, volume e valor por estágio, leads inativos >30d, sem follow-up, origens e motivos de perda agregados (sem PII).",
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            })

        if "inspect_campaigns_metrics" in allowed and ctx.organization_id and callable(getattr(self.store, "inspect_campaigns", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_campaigns_metrics",
                    "description": "Consulta as campanhas da conta atual com nome, provedor, status, orçamento, gasto, cliques, leads, CPL e status de tracking UTM.",
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            })

        if "inspect_workspace_assets" in allowed and ctx.organization_id and callable(getattr(self.store, "inspect_workspace_assets", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_workspace_assets",
                    "description": "Consulta módulos habilitados no contrato, conexões de canais/anúncios, landing pages, formulários, templates de e-mail, sequências, automações e conteúdos recentes do Marketing Studio.",
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            })

        if "inspect_social_metrics" in allowed and ctx.organization_id and callable(getattr(self.store, "inspect_social_metrics", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_social_metrics",
                    "description": "Consulta métricas orgânicas v25 (visualizações, alcance, engajamento, salvamentos, seguidores), perfis Facebook/Instagram conectados, ranking de posts e melhores dias/horários da conta (somente leitura, sem PII).",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "days": {
                                "type": "integer",
                                "minimum": 7,
                                "maximum": 90,
                                "description": "Janela de análise em dias (7 a 90; padrão 30).",
                            }
                        },
                        "additionalProperties": False,
                    },
                },
            })

        if "inspect_marketing_autonomy_policy" in allowed and ctx.organization_id and callable(getattr(self.store, "inspect_marketing_autonomy_policy", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_marketing_autonomy_policy",
                    "description": "Consulta o nível de autonomia autorizado pelo cliente (L0 a L4), matriz granular de permissões (orgânico e Meta Ads), tetos financeiros/editoriais, brand guardrails, Kill Switch e contas Meta Ads conectadas.",
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            })

        if "search_strategy_doctrine" in allowed and self.retrieval_service is not None:
            schemas.append({
                "type": "function",
                "function": {
                    "name": "search_strategy_doctrine",
                    "description": "Pesquisa cards estratégicos completos (princípios, perguntas de diagnóstico, contraindicações e regras de decisão) na base estratégica publicada da YUX.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "query": {"type": "string", "description": "Consulta estratégica específica em português."}
                        },
                        "required": ["query"],
                        "additionalProperties": False,
                    },
                },
            })

        if "read_strategy_source_passage" in allowed and ctx.organization_id and callable(getattr(self.store, "read_strategy_passage", None)):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "read_strategy_source_passage",
                    "description": "Lê o card completo, evidências literais e trecho original do documento-fonte para aprofundar um card estratégico específico pelo seu UUID.",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "card_id": {"type": "string", "description": "UUID do card estratégico já recuperado."}
                        },
                        "required": ["card_id"],
                        "additionalProperties": False,
                    },
                },
            })

        if "search_company_knowledge" in allowed and self.customer_context_service is not None and ctx.organization_id:
            schemas.append({
                "type": "function",
                "function": {
                    "name": "search_company_knowledge",
                    "description": "Pesquisa fatos curados e documentos publicados da empresa/conta atual (ofertas, FAQ, processos, diferenciais, políticas).",
                    "parameters": {
                        "type": "object",
                        "properties": {
                            "query": {"type": "string", "description": "Tema ou pergunta sobre a empresa atual."}
                        },
                        "required": ["query"],
                        "additionalProperties": False,
                    },
                },
            })

        if (
            "inspect_yux_commercial_catalog" in allowed
            and ctx.audience == "internal_operator"
            and callable(getattr(self.store, "inspect_yux_catalog", None))
        ):
            schemas.append({
                "type": "function",
                "function": {
                    "name": "inspect_yux_commercial_catalog",
                    "description": "Consulta o catálogo comercial vendável de pacotes e módulos da YUX (uso exclusivo interno de pré-venda).",
                    "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                },
            })

        return schemas

    def execute(self, name: str, raw_arguments: Any, ctx: ToolExecutionContext) -> str:
        args = _parse_args(raw_arguments)
        allowed_names = {item["function"]["name"] for item in self.tool_schemas(ctx)}
        if name not in allowed_names:
            result: dict[str, Any] = {"error": "tool_not_authorized", "tool": name}
        else:
            try:
                result = self._dispatch(name, args, ctx)
            except Exception as error:
                result = {"error": "tool_execution_failed", "tool": name, "reason": str(error)[:200]}

        serialized = json.dumps(result, ensure_ascii=False, sort_keys=True)
        if len(serialized) > MAX_TOOL_OUTPUT_CHARS:
            serialized = serialized[:MAX_TOOL_OUTPUT_CHARS] + "...(truncated)"
        self.executed_calls.append({
            "tool": name,
            "arguments": {k: str(v)[:120] for k, v in args.items()},
            "output_chars": len(serialized),
            "ok": "error" not in result,
        })
        return serialized

    def _dispatch(self, name: str, args: dict[str, Any], ctx: ToolExecutionContext) -> dict[str, Any]:
        if name == "load_skill":
            if not self.skill_bundle:
                return {"found": False}
            return self.skill_bundle.load_on_demand(str(args.get("skill_key") or ""))

        if name == "inspect_crm_diagnostics":
            return self.store.inspect_crm_summary(ctx.organization_id)

        if name == "inspect_campaigns_metrics":
            return self.store.inspect_campaigns(ctx.organization_id)

        if name == "inspect_workspace_assets":
            return self.store.inspect_workspace_assets(ctx.organization_id, ctx.contract_id)

        if name == "inspect_social_metrics":
            raw_days = args.get("days")
            days = int(raw_days) if isinstance(raw_days, int) and 7 <= raw_days <= 90 else 30
            return self.store.inspect_social_metrics(ctx.organization_id, ctx.contract_id, days)

        if name == "inspect_marketing_autonomy_policy":
            return self.store.inspect_marketing_autonomy_policy(ctx.organization_id, ctx.contract_id)

        if name == "search_strategy_doctrine":
            query = str(args.get("query") or "").strip()[:500]
            if not query:
                return {"cards": []}
            retrieved = self.retrieval_service.retrieve_strategy_context(
                profile_key=ctx.profile_key,
                organization_id=ctx.organization_id,
                client_id=ctx.client_id,
                intent=None,
                stage=None,
                query=query,
                max_cards=6,
                max_chunks=0,
                include_images=False,
                portal_safe=ctx.audience != "internal_operator",
                approved_only=ctx.workflow_key == "mission_intake_conversation",
                contract_id=ctx.contract_id,
                audience=ctx.audience,
                module_key=ctx.module_key,
                workflow_key=ctx.workflow_key,
                channel=ctx.channel,
                max_context_chars=8_000,
            )
            return {
                "cards": [
                    {
                        "id": card.get("id"),
                        "title": card.get("title") or card.get("concept"),
                        "content": card.get("content") or "",
                        "score": card.get("score") or {},
                    }
                    for card in retrieved.get("cards") or []
                ]
            }

        if name == "read_strategy_source_passage":
            card_id = str(args.get("card_id") or "").strip()
            if not card_id:
                return {"found": False}
            return self.store.read_strategy_passage(
                ctx.organization_id, ctx.profile_key, ctx.audience, card_id
            )

        if name == "search_company_knowledge":
            query = str(args.get("query") or "").strip()[:500]
            if not query:
                return {"chunks": []}
            company = self.customer_context_service.retrieve(
                organization_id=ctx.organization_id,
                contract_id=ctx.contract_id,
                profile_key=ctx.profile_key,
                query=query,
                assistant_id=ctx.assistant_id,
                external=ctx.audience == "external_contact",
                audience=ctx.audience,
            )
            return {
                "chunks": [
                    {
                        "id": item.get("id"),
                        "section": item.get("section_key"),
                        "content": item.get("content") or item.get("chunk_text") or "",
                    }
                    for item in company.get("company_chunks") or []
                ]
            }

        if name == "inspect_yux_commercial_catalog":
            if ctx.audience != "internal_operator":
                return {"error": "forbidden_for_audience"}
            return self.store.inspect_yux_catalog(ctx.audience)

        return {"error": "unknown_tool", "tool": name}


def _parse_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError:
            return {}
    return {}
