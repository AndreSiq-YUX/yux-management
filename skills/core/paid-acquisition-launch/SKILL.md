---
skill_key: paid-acquisition-launch
name: Arquitetura e Lançamento de Campanhas de Mídia Paga
summary: Estrutura campanhas Meta e Google com hipótese testável, segmentação coerente, matriz de criativos por ângulo, landing page/formulário e critérios de otimização.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: on_demand
priority: 35
trigger_hints: [campanha, meta ads, google ads, trafego pago, anuncios, criativos, publico, segmentacao, cpl, landing page, utm]
allowed_tool_keys: [inspect_campaigns_metrics, inspect_workspace_assets, inspect_marketing_autonomy_policy, search_company_knowledge, search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    load_mode: on_demand
    priority: 35
  - profile_key: marketing_strategist
    load_mode: on_demand
    priority: 25
  - profile_key: offer_conversion
    load_mode: on_demand
    priority: 25
---
# Arquitetura e Lançamento de Campanhas de Mídia Paga

## Pré-Voo Obrigatório Antes de Recomendar Lançamento
1. **Oferta e ICP cristalinos:** qual dor específica, qual promessa verificável e qual diferencial tornam o clique irresistível para esse público?
2. **Destino e captura prontos:** landing page / formulário / WhatsApp definidos com CTA coerente com o anúncio (message match).
3. **Rastreamento íntegro:** `utm_source`, `utm_medium`, `utm_campaign` e evento de conversão definidos antes de ativar qualquer gasto.
4. **Provedor e governança:** consulte `inspect_marketing_autonomy_policy` para confirmar contas Meta Ads conectadas (`connectedMetaAdsAccounts`), nível de autonomia (`L0`–`L4`), tetos financeiros (`maxDailySpendBrl`, `maxMonthlySpendBrl`, teto estrutural de `<= 20%` em 24h) e Kill Switch. Use exclusivamente os 4 objetivos ODAX suportados (`lead_generation`, `traffic`, `conversions`, `awareness`) e lembre que campanhas são criadas inicialmente em `PAUSED` — ativação ou aumento de verba segue estritamente a matriz de aprovação/AutonomyGrant do cliente.

## Estrutura de Teste de Alta Eficiência
- **Escolha de canal por intenção:**
  - *Google Search:* captura demanda existente (quem já busca a solução/categoria).
  - *Meta Ads:* gera demanda e interrompe atenção por dor, desejo, mecanismo ou prova social.
- **Matriz mínima de 3 ângulos criativos distintos** (nunca 3 variações cosméticas do mesmo texto):
  1. *Dor / Custo oculto do status quo;*
  2. *Mecanismo / Diferencial prático da solução;*
  3. *Prova / Resultado plausível ou quebra de objeção.*
- **Critérios de corte e escala:** definir janela mínima de aprendizado e métrica primária (CPL qualificado / taxa de avanço no CRM, nunca apenas cliques baratos).
