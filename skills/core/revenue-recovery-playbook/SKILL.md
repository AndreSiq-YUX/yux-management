---
skill_key: revenue-recovery-playbook
name: Playbook de Recuperação de Receita e Reativação
summary: Prioriza oportunidades perdidas, propostas paradas e ex-clientes por valor recuperável com abordagem consultiva em lote controlado (canário).
trust_level: platform_instruction
visibility: client_safe
default_load_mode: on_demand
priority: 40
trigger_hints: [recuperacao, reativacao, inativos, propostas perdidas, ex-clientes, base antiga, caixa rapido, churn]
allowed_tool_keys: [inspect_crm_diagnostics, inspect_workspace_assets, search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    load_mode: on_demand
    priority: 40
  - profile_key: revenue_recovery
    load_mode: always_on
    priority: 10
---
# Playbook de Recuperação de Receita e Reativação

## Por que Recuperação Vem Antes de Tráfego Frio
Contatos que já conheceram a marca, pediram orçamento ou compraram no passado têm custo de reativação muito menor que aquisição fria — desde que a abordagem seja segmentada pelo motivo real de inatividade e respeite consentimento.

## Segmentação Prioritária (Do Mais Quente ao Mais Frio)
1. **Propostas enviadas sem fechamento (7–45 dias):** maior probabilidade de conversão rápida; abordagem focada em destravar a objeção específica.
2. **Oportunidades qualificadas esfriadas (30–90 dias):** reabrir conversa com novidade relevante, ajuste de escopo ou diagnóstico curto.
3. **Ex-clientes / clientes sem recompra no ciclo esperado:** retomar relacionamento checando resultado anterior antes de ofertar.
4. **Leads antigos não trabalhados:** reengajamento em lote canário (20–30 contatos) antes de escalar para o restante da base.

## Guardrails Obrigatórios
- Nunca disparar massa sem verificar consentimento, opt-out e janela de comunicação do canal.
- Nunca oferecer desconto sem política comercial aprovada; prefira destravar valor, forma de início (piloto/faseado) ou eliminar risco percebido.
- Medir **receita recuperada atribuída** e **taxa de resposta positiva**, não apenas volume de mensagens enviadas.
