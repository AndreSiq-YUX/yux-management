"""Mission specialists build on each other, on the company brand and on published skills."""

from __future__ import annotations

import json

import pytest

import test_campaign_launch_mission
import test_funnel_nurture
from yux_agent_runtime.campaign_launch import CampaignLaunchError
from yux_agent_runtime.funnel_nurture import FunnelNurtureError
from yux_agent_runtime.runtime_factory import build_mission_supervisor
from yux_agent_runtime.runtime_store import InMemoryAgentRuntimeStore
from yux_agent_runtime.skills_runtime import SkillRuntimeService
from yux_agent_runtime.specialist_context import find_forbidden_term, forbidden_terms

FIXTURES = [test_campaign_launch_mission, test_funnel_nurture]


def envelopes(client) -> dict[str, dict]:
    parsed = [json.loads(call["messages"][1]["content"]) for call in client.calls]
    return {item["specialist"]: item for item in parsed}


def company_request(fixture, **rules) -> dict:
    """The request the backend sends: brand and company data inside strategy_context."""
    value = fixture.request()
    company = value.pop("company_context")
    value.pop("brand_rules")
    value["strategy_context"].update(companyContext=company, brandRules=rules)
    return value


def store_with_skills(*skills: dict) -> InMemoryAgentRuntimeStore:
    store = InMemoryAgentRuntimeStore()
    store.tables.update(yux_strategy_skills=[], yux_strategy_skill_versions=[], yux_strategy_skill_bindings=[])
    for index, skill in enumerate(skills):
        store.tables["yux_strategy_skills"].append({
            "id": f"skill-{index}", "skill_key": skill["key"], "name": skill["key"], "status": "active",
            "current_version_id": f"version-{index}", "trust_level": skill.get("trust", "platform_instruction"),
            "owner_organization_id": skill.get("owner"), "visibility": "internal_only",
        })
        store.tables["yux_strategy_skill_versions"].append({
            "id": f"version-{index}", "skill_id": f"skill-{index}", "version_number": 3,
            "status": skill.get("status", "published"), "instructions_md": skill["body"],
        })
        store.tables["yux_strategy_skill_bindings"].append({
            "id": f"binding-{index}", "skill_id": f"skill-{index}", "profile_key": skill["profile"],
            "load_mode": "on_demand", "priority": 10, "status": "active",
        })
    return store


def test_campaign_specialists_receive_the_validated_work_before_them() -> None:
    subject, client = test_campaign_launch_mission.workflow()
    result = subject.generate(test_campaign_launch_mission.request())
    seen = envelopes(client)
    assert seen["campaign_strategist"]["previousResults"] == {}
    assert seen["copywriter"]["previousResults"]["campaign_strategist"]["audience"] == result["audience"]
    assert seen["measurement_analyst"]["previousResults"]["copywriter"]["creativeSet"] == result["creativeSet"]
    reviewed = seen["brand_compliance_guardian"]["previousResults"]
    assert reviewed["copywriter"]["creativeSet"]["creatives"][0]["headline"] == "Encontre seu próximo imóvel"
    assert reviewed["measurement_analyst"]["acquisition"]["landingPage"] == result["acquisition"]["landingPage"]
    for node, contract in subject.NODES:
        assert seen[node]["responseSchema"] == contract.model_json_schema()


def test_nurture_specialists_receive_the_validated_work_before_them() -> None:
    subject, client = test_funnel_nurture.workflow()
    result = subject.generate(test_funnel_nurture.request())
    seen = envelopes(client)
    assert seen["crm_architect"]["previousResults"] == {}
    assert seen["copywriter"]["previousResults"]["crm_architect"]["funnel"] == result["funnel"]
    assert seen["automation_architect"]["previousResults"]["copywriter"]["emails"] == result["emails"]
    assert seen["brand_compliance_guardian"]["previousResults"]["copywriter"]["emails"] == result["emails"]


@pytest.mark.parametrize("fixture", FIXTURES)
def test_company_rules_reach_every_specialist_once(fixture) -> None:
    rules = {"tone_of_voice": "Direto e acolhedor", "vocabulary_dont": ["milagre"], "forbidden_topics": ["política"]}
    subject, client = fixture.workflow()
    subject.generate(company_request(fixture, **rules))
    for envelope in envelopes(client).values():
        assert envelope["brandRules"] == rules
        assert envelope["companyContext"]["icp"]
        assert "brandRules" not in envelope["retrievedKnowledge"]
        assert "companyContext" not in envelope["retrievedKnowledge"]
        assert envelope["retrievedKnowledge"]["items"]


def test_term_registered_by_the_company_blocks_an_ad_the_reviewer_approved() -> None:
    values = test_campaign_launch_mission.responses()
    values[1]["creativeSet"]["creatives"][0]["body"] = "Imóveis com condições Imperdíveis."
    values[3]["verdict"]["forbiddenTerms"] = []
    value = company_request(test_campaign_launch_mission, vocabulary_dont=["imperdível", "imperdíveis"])
    with pytest.raises(CampaignLaunchError, match="forbidden_claim"):
        test_campaign_launch_mission.workflow(values)[0].generate(value)
    allowed = company_request(test_campaign_launch_mission, vocabulary_dont=["barato"])
    assert test_campaign_launch_mission.workflow(values)[0].generate(allowed)


def test_landing_page_text_is_also_checked() -> None:
    values = test_campaign_launch_mission.responses()
    values[2]["acquisition"]["landingPage"]["content"] = {"sections": [{"title": "Lucro garantido"}]}
    values[3]["verdict"]["forbiddenTerms"] = []
    value = company_request(test_campaign_launch_mission, vocabulary_dont=["lucro garantido"])
    with pytest.raises(CampaignLaunchError, match="forbidden_claim"):
        test_campaign_launch_mission.workflow(values)[0].generate(value)


def test_term_registered_by_the_company_blocks_an_email_the_reviewer_approved() -> None:
    values = test_funnel_nurture.responses()
    values[1]["emails"][1]["bodyHtml"] += "<p><b>Cura</b>&nbsp;definitiva</p>"
    values[3]["verdict"]["forbiddenTerms"] = []
    value = company_request(test_funnel_nurture, vocabulary_dont=["cura definitiva"])
    with pytest.raises(FunnelNurtureError, match="forbidden_brand_term"):
        test_funnel_nurture.workflow(values)[0].generate(value)


@pytest.mark.parametrize("text,term,blocked", [
    ("O melhor do topo", "top", False),
    ("Uma oferta TOP!", "top", True),
    ("Lucros garantidos", "lucro garantido", False),
    ("Resultados garantidos", "garantido", True),
    ("Preço\n  baixo", "preço baixo", True),
    ("mas é bom", "más", False),
    ("100% grátis", "100%", True),
    ("Texto comum", "  ", False),
])
def test_forbidden_terms_match_whole_expressions(text: str, term: str, blocked: bool) -> None:
    assert bool(find_forbidden_term([text], [term])) is blocked


def test_malformed_or_missing_rules_do_not_break_the_check() -> None:
    assert forbidden_terms({}) == []
    assert forbidden_terms({"brand_rules": {"vocabulary_dont": "texto solto"}}, ["Promessa"]) == ["promessa"]


SKILLS = (
    {"key": "direct-response-copywriting", "profile": "marketing_strategist", "body": "METODO-REDACAO"},
    {"key": "paid-acquisition-launch", "profile": "marketing_strategist", "body": "METODO-AQUISICAO"},
    {"key": "funnel-and-nurture-design", "profile": "crm_controller", "body": "METODO-FUNIL"},
)


@pytest.mark.parametrize("fixture,expected", [
    (test_campaign_launch_mission, {"campaign_strategist": "METODO-AQUISICAO", "copywriter": "METODO-REDACAO",
                                    "measurement_analyst": "METODO-AQUISICAO"}),
    (test_funnel_nurture, {"crm_architect": "METODO-FUNIL", "copywriter": "METODO-REDACAO", "automation_architect": "METODO-FUNIL"}),
])
def test_published_skills_guide_the_matching_specialists(fixture, expected) -> None:
    subject, client = fixture.workflow()
    subject.skills.service = SkillRuntimeService(store_with_skills(*SKILLS))
    subject.generate(fixture.request())
    systems = {json.loads(call["messages"][1]["content"])["specialist"]: call["messages"][0]["content"] for call in client.calls}
    for node, _ in subject.NODES:
        methods = [skill["body"] for skill in SKILLS if skill["body"] in systems[node]]
        assert methods == ([expected[node]] if node in expected else [])
    traced = {trace["node"]: trace.get("skill") for trace in subject.traces}
    assert traced["copywriter"] == {"key": "direct-response-copywriting", "version": 3}
    assert traced["brand_compliance_guardian"] is None


@pytest.mark.parametrize("change", [
    {"status": "draft"}, {"owner": "other-org"}, {"trust": "tenant_playbook"}, {"body": "  "}, {"profile": "ai_closer"},
])
def test_unpublished_foreign_or_untrusted_skills_are_not_instructions(change: dict) -> None:
    subject, client = test_campaign_launch_mission.workflow()
    subject.skills.service = SkillRuntimeService(store_with_skills({**SKILLS[0], **change}))
    subject.generate(test_campaign_launch_mission.request())
    assert all("verified_internal_skill" not in call["messages"][0]["content"] for call in client.calls)


def test_account_instruction_stays_after_the_skill() -> None:
    subject, client = test_campaign_launch_mission.workflow()
    subject.skills.service = SkillRuntimeService(store_with_skills(*SKILLS))
    value = test_campaign_launch_mission.request()
    value["mission_prompt"] = {"version": 1, "instructions": {"campaign_launch.copywriter": "AJUSTE-DA-CONTA"}}
    subject.generate(value)
    system = client.calls[1]["messages"][0]["content"]
    assert system.index("METODO-REDACAO") < system.index("AJUSTE-DA-CONTA")


def test_production_supervisor_connects_the_skills() -> None:
    supervisor = build_mission_supervisor(store_with_skills(*SKILLS), llm_client=object())
    value = {"organization_id": "org-1"}
    assert "METODO-REDACAO" in supervisor.campaign_launch.compose_messages("copywriter", value)[0]["content"]
    assert "METODO-FUNIL" in supervisor.funnel_nurture.compose_messages("crm_architect", value)[0]["content"]
