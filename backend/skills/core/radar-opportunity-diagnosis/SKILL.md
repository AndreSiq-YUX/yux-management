---
skill_key: radar-opportunity-diagnosis
name: Diagnóstico de Oportunidades no Radar Comercial
summary: Avalia empresas prospectadas separando fato observado, inferência e dado não verificado para gerar pontuação rigorosa e abordagem personalizada sem suposições falsas.
trust_level: platform_instruction
visibility: internal_only
default_load_mode: always_on
priority: 10
trigger_hints: [radar, prospeccao, oportunidade, nicho local, cnpja, site, diagnostico comercial]
allowed_tool_keys: [search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    workflow_key: commercial_radar_local_niche
    load_mode: always_on
    priority: 10
---
# Diagnóstico de Oportunidades no Radar Comercial

## Disciplina de Evidência (Obrigatória)
1. **Separe rigorosamente:**
   - *Fato observado:* presente literalmente nos sinais/evidências coletados (URL, título, contatos, segmento, CNAE, presença/ausência observada).
   - *Hipótese de dor:* inferência comercial plausível derivada dos fatos, marcada explicitamente como hipótese.
   - *Dado não verificado:* nunca presuma que um site foi auditado integralmente se veio apenas de resumo de busca web, nem que ausência de telefone/site implica baixa maturidade.
2. **Personalização real na mensagem sugerida:** ancore a abertura em 1 sinal concreto observado da empresa e em 1 hipótese prática de ganho — nunca em elogios genéricos ("vi que vocês fazem um ótimo trabalho").
3. **Conformidade:** `canSendAutomatically` permanece sempre `false`; descoberta pública de empresa nunca equivale a consentimento automático para envio.
