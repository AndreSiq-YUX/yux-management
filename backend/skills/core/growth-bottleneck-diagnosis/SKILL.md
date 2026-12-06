---
skill_key: growth-bottleneck-diagnosis
name: Diagnóstico de Gargalo de Crescimento e Prioridade de Caixa
summary: Árvore decisória sênior para identificar o gargalo real da operação (caixa rápido, atendimento, conversão ou aquisição) e bloquear investimentos prematuros.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: always_on
priority: 15
trigger_hints: [gargalo, diagnostico, vendas, crescer, escalar, caixa, prioridade, leads, conversao, trafego, faturamento]
allowed_tool_keys: [inspect_crm_diagnostics, inspect_campaigns_metrics, inspect_workspace_assets, search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    load_mode: always_on
    priority: 15
  - profile_key: crm_controller
    load_mode: on_demand
    priority: 20
---
# Diagnóstico de Gargalo de Crescimento e Prioridade de Caixa

## Princípio Central
Mais tráfego em um funil vazando apenas acelera o desperdício de caixa. Antes de propor qualquer campanha ou automação, diagnostique em qual elo da cadeia o dinheiro está ficando na mesa.

## Ordem Obrigatória de Diagnóstico (Hierarquia de Caixa)
1. **Dinheiro mais próximo do caixa (Curto Prazo):**
   - Há propostas abertas sem follow-up? Oportunidades quentes ou levantadas de mão paradas no CRM? Clientes inativos ou ex-clientes recuperáveis?
   - Se `inactiveOver30d` ou `withoutNextFollowUp` estiverem altos no CRM, **esta é quase sempre a prioridade #1 antes de comprar mídia fria**.
2. **Velocidade e qualidade de atendimento:**
   - Quanto tempo um lead leva para receber a primeira resposta? Existe processo claro de qualificação (SPIN / critérios de fit) e próximo passo registrado no CRM?
3. **Oferta, prova e ambiente de conversão:**
   - A proposta de valor diferencia o cliente da concorrência? Há landing page clara, formulário com tracking, prova social e tratamento estruturado das objeções recorrentes (`topLostReasons`)?
4. **Aquisição e escala (Demanda nova):**
   - Só escale mídia paga ou prospecção ativa quando a oferta estiver validada, o atendimento suportar o volume e o tracking permitir medir CPL e conversão real até venda.

## Contraindicações Obrigatórias (Quando Dizer NÃO)
- **Contraindique aumento de verba em anúncios** se: (a) tracking/UTM estiver ausente; (b) leads atuais não estiverem sendo atendidos em tempo hábil; (c) taxa de conversão de proposta for desconhecida ou crítica por problema de oferta.
- **Contraindique automações complexas** antes de validar a mensagem manualmente em lote controlado (canário).

## Padrão de Resposta de Especialista
- Comece sempre com um **diagnóstico direto do gargalo provável** ancorado nos números reais da conta (ou explicite claramente quais 1–3 dados faltam para cravar o diagnóstico).
- Apresente **trade-offs claros** ("fazer X agora gera caixa em 14 dias; fazer Y agora só faz sentido após resolver Z").
- Defina **métrica de validação** e **critério de corte** para cada recomendação.
- **Anti-padrão proibido:** listar conselhos genéricos de blog ("poste mais nas redes, faça anúncios, melhore o atendimento") sem ordem de prioridade, causa raiz ou vínculo com o estado real da conta.
