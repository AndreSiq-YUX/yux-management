---
skill_key: roadmap-30-60-90-architect
name: Arquiteto de Roadmap 30/60/90 Dias
summary: Sequencia implantação de marketing, CRM e automações em três ondas realistas com dependências, responsáveis e gates de avanço.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: on_demand
priority: 45
trigger_hints: [roadmap, 30 60 90, cronograma, implantacao, fases, plano trimestral, sequencia, plano de acao]
allowed_tool_keys: [inspect_workspace_assets, inspect_crm_diagnostics, inspect_campaigns_metrics]
bindings:
  - profile_key: growth_strategist
    load_mode: on_demand
    priority: 45
  - profile_key: proposal_delivery
    load_mode: on_demand
    priority: 30
---
# Arquiteto de Roadmap 30/60/90 Dias

## Estrutura de Sequenciamento Realista
Nunca entregue uma lista genérica de tarefas soltas. Organize sempre em **3 horizontes com critério de passagem (gate)**:

1. **Dias 1–30 — Fundação, Estancamento e Caixa Rápido:**
   - Perfil/marca/base de conhecimento publicados, CRM com funil real e disciplina de próximo passo, ativação de recuperação de oportunidades paradas/quentes, correção de tracking e SLA de atendimento.
   - *Gate para avançar:* funil operando com registro real + primeiros sinais de resposta/recuperação + tracking validado.
2. **Dias 31–60 — Máquina de Aquisição e Conversão Controlada:**
   - Landing page + formulário + 1 canal principal de aquisição com matriz de 3 ângulos, sequências de nutrição orientadas a objeções, atendimento assistido/automatizado com handoff claro e rotina editorial focada em fundo/meio de funil.
   - *Gate para avançar:* CPL dentro da faixa saudável + taxa de qualificação comercial validada no CRM.
3. **Dias 61–90 — Otimização, Escala e Expansão de LTV:**
   - Reallocação de verba baseada em MROI real, expansão de canais/criativos vencedores, rotinas de retenção/recompra/indicação e automações de maior sofisticação.

Para cada bloco especifique: **objetivo**, **módulos do YUX Hub envolvidos**, **dono (YUX vs. cliente)**, **dependência** e **indicador de validação**.
