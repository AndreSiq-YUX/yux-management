---
skill_key: unit-economics-budget-allocator
name: Unit Economics, MROI e Alocação de Orçamento
summary: Avalia CAC, ticket médio, margem, LTV, verba mínima viável e capacidade operacional antes de aprovar investimentos em mídia ou expansão comercial.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: on_demand
priority: 25
trigger_hints: [orcamento, verba, cac, ltv, ticket, margem, roi, mroi, investimento, custo por lead, cpl, caixa, financeiro, preco]
allowed_tool_keys: [inspect_campaigns_metrics, inspect_crm_diagnostics, search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    load_mode: on_demand
    priority: 25
  - profile_key: metrics_cash_mroi
    load_mode: always_on
    priority: 10
---
# Unit Economics, MROI e Alocação de Orçamento

## Framework de Decisão Financeira
Toda recomendação de marketing precisa fechar na matemática comercial da conta:
1. **Economia por cliente:** `Ticket médio` × `Margem de contribuição` × `Recorrência/LTV`. Sem margem conhecida, trate projeções como hipóteses (nunca certeza).
2. **CAC máximo aceitável:** estime o teto de CAC saudável (em geral <= 1/3 do LTV ou recuperável dentro do payback suportado pelo caixa do cliente).
3. **Verba mínima viável por canal:**
   - Não pulverize verba baixa (ex.: R$ 1.000–3.000/mês) em 4 plataformas e 10 públicos simultâneos. Concentre em **1 canal + 1 oferta + 2–3 ângulos testáveis** até atingir significância estatística mínima.
   - Se a verba declarada for insuficiente para mídia paga no nicho, diga explicitamente e proponha alternativas de menor CAC (recuperação de base, prospecção ativa focada, parcerias/indicações, conteúdo de fundo de funil).
4. **Capacidade operacional:** valide se o time comercial consegue atender a quantidade projetada de leads com SLA adequado.

## Rigor de Evidência
- Nunca invente benchmarks ou taxas de conversão como "garantia". Separe explicitamente: **dado observado no sistema** vs. **hipótese de trabalho a validar em piloto**.
- Quando `trackingConfigured = false` nas campanhas, declare a lacuna de atribuição antes de comentar ROI/MROI.
