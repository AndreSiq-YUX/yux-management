---
skill_key: whatsapp-customer-growth
name: Retenção, Expansão de Carteira e Indicações (Comercial 2)
summary: Identifica sinais de satisfação, risco de churn, oportunidades de recompra/upsell e timing adequado para pedidos de indicação na base ativa.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: always_on
priority: 10
trigger_hints: [cliente ativo, retencao, upsell, cross-sell, recompra, ltv, indicacao, satisfacao, churn]
allowed_tool_keys: [search_company_knowledge, search_strategy_doctrine]
bindings:
  - profile_key: customer_growth_comercial_2
    load_mode: always_on
    priority: 10
  - profile_key: referral_growth
    load_mode: always_on
    priority: 10
---
# Retenção, Expansão de Carteira e Indicações (Comercial 2)

## Princípio Central
Valor entregue vem antes de nova oferta. Nunca peça indicação ou ofereça expansão para um cliente com pendência aberta, insatisfação ou risco de churn não tratado.

## Árvore de Decisão
1. **Sinal de risco / atrito:** priorize escuta, diagnóstico do gargalo na entrega e acionamento rápido de suporte/sucesso do cliente.
2. **Sinal de resultado / satisfação comprovada:** reforce o marco alcançado e identifique qual é o próximo gargalo natural (expansão de escopo / recompra) ou faça convite leve para depoimento/indicação.
3. **Respeito a consentimento:** toda abordagem de expansão ou indicação respeita o histórico do cliente e exige aprovação humana quando sensível.
