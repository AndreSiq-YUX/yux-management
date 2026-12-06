from __future__ import annotations

from dataclasses import dataclass
from typing import Any


MAX_ALWAYS_ON_SKILL_CHARS = 14_000
MAX_SINGLE_SKILL_CHARS = 4_500


def _text(value: Any) -> str:
    return str(value or "").strip()


def _string_list(value: Any) -> list[str]:
    if not isinstance(value, (list, tuple)):
        return []
    return [str(item).strip() for item in value if str(item).strip()]


@dataclass
class ResolvedSkillBundle:
    always_on_platform: list[dict[str, Any]]
    always_on_tenant: list[dict[str, Any]]
    on_demand_catalog: list[dict[str, Any]]
    by_key: dict[str, dict[str, Any]]

    def platform_instructions_block(self) -> str:
        parts: list[str] = []
        remaining = MAX_ALWAYS_ON_SKILL_CHARS
        for skill in self.always_on_platform:
            body = _text(skill.get("instructions_md"))[:MAX_SINGLE_SKILL_CHARS]
            if not body:
                continue
            header = f"### Skill Ativa: {skill.get('name') or skill.get('skill_key')} (`{skill.get('skill_key')}` v{skill.get('version_number', 1)})"
            block = f"{header}\n{body}"
            if len(block) > remaining:
                if not parts and remaining > 200:
                    parts.append(block[:remaining].rstrip())
                break
            parts.append(block)
            remaining -= len(block) + 2
        return "\n\n".join(parts)

    def on_demand_index_block(self) -> str:
        if not self.on_demand_catalog:
            return ""
        lines = [
            "### Skills Especialistas Disponíveis Sob Demanda (use a ferramenta `load_skill` quando o tema surgir):"
        ]
        for skill in self.on_demand_catalog:
            key = _text(skill.get("skill_key"))
            name = _text(skill.get("name")) or key
            summary = _text(skill.get("summary"))[:240]
            triggers = _string_list(skill.get("trigger_hints"))[:8]
            trigger_suffix = f" | Gatilhos: {', '.join(triggers)}" if triggers else ""
            lines.append(f"- `{key}` ({name}): {summary}{trigger_suffix}")
        return "\n".join(lines)

    def tenant_playbooks_block(self) -> str:
        parts: list[str] = []
        remaining = 6_000
        for skill in self.always_on_tenant:
            body = _text(skill.get("instructions_md"))[:3_000]
            if not body:
                continue
            block = f"### Playbook da Conta: {skill.get('name') or skill.get('skill_key')}\n{body}"
            if len(block) > remaining:
                break
            parts.append(block)
            remaining -= len(block) + 2
        return "\n\n".join(parts)

    def load_on_demand(self, skill_key: str) -> dict[str, Any]:
        clean_key = _text(skill_key)
        skill = self.by_key.get(clean_key)
        if not skill:
            return {
                "found": False,
                "skillKey": clean_key,
                "availableSkills": sorted(self.by_key.keys()),
            }
        return {
            "found": True,
            "skillKey": clean_key,
            "name": _text(skill.get("name")) or clean_key,
            "trustLevel": _text(skill.get("trust_level")) or "platform_instruction",
            "versionNumber": int(skill.get("version_number") or 1),
            "instructionsMd": _text(skill.get("instructions_md"))[:MAX_SINGLE_SKILL_CHARS],
            "examplesMd": _text(skill.get("examples_md"))[:1_500],
            "outputGuidelines": _text(skill.get("output_guidelines"))[:1_000],
        }

    def metadata(self) -> dict[str, Any]:
        return {
            "always_on_platform_keys": [str(s.get("skill_key")) for s in self.always_on_platform],
            "always_on_tenant_keys": [str(s.get("skill_key")) for s in self.always_on_tenant],
            "on_demand_keys": [str(s.get("skill_key")) for s in self.on_demand_catalog],
            "version_hashes": {
                str(s.get("skill_key")): str(s.get("content_hash") or "")
                for s in self.by_key.values()
            },
        }


@dataclass
class SkillRuntimeService:
    store: Any

    def resolve(
        self,
        *,
        organization_id: str | None,
        profile_key: str,
        workflow_key: str | None = None,
        module_key: str | None = None,
        channel: str | None = None,
        assistant_id: str | None = None,
        audience: str = "client_user",
    ) -> ResolvedSkillBundle:
        resolver = getattr(self.store, "resolve_skills", None)
        records: list[dict[str, Any]] = []
        if callable(resolver):
            try:
                records = resolver(
                    organization_id=organization_id,
                    profile_key=profile_key,
                    workflow_key=workflow_key,
                    module_key=module_key,
                    channel=channel,
                    assistant_id=assistant_id,
                    audience=audience,
                ) or []
            except Exception:
                records = []

        always_on_platform: list[dict[str, Any]] = []
        always_on_tenant: list[dict[str, Any]] = []
        on_demand_catalog: list[dict[str, Any]] = []
        by_key: dict[str, dict[str, Any]] = {}

        for raw in records:
            if not isinstance(raw, dict):
                continue
            skill_key = _text(raw.get("skill_key"))
            if not skill_key or skill_key in by_key:
                continue
            by_key[skill_key] = raw
            trust = _text(raw.get("trust_level")) or "platform_instruction"
            load_mode = _text(raw.get("load_mode")) or "on_demand"
            if load_mode == "always_on":
                if trust == "platform_instruction":
                    always_on_platform.append(raw)
                else:
                    always_on_tenant.append(raw)
            else:
                on_demand_catalog.append(raw)

        return ResolvedSkillBundle(
            always_on_platform=always_on_platform,
            always_on_tenant=always_on_tenant,
            on_demand_catalog=on_demand_catalog,
            by_key=by_key,
        )
