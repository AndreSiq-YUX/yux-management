---
skill_key: funnel-and-nurture-design
name: Arquitetura de Funil CRM e Nutrição por Objeções
summary: Desenha pipelines aderentes ao ciclo real de compra, critérios objetivos de passagem de etapa e sequências de nutrição orientadas a objeções reais.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: on_demand
priority: 30
trigger_hints: [funil, pipeline, crm, etapa, nutricao, sequencia, email, follow-up, cadencia, automacao, leads parados]
allowed_tool_keys: [inspect_crm_diagnostics, inspect_workspace_assets, search_company_knowledge, search_strategy_doctrine]
bindings:
  - profile_key: growth_strategist
    load_mode: on_demand
    priority: 30
  - profile_key: crm_controller
    load_mode: always_on
    priority: 15
---
# Arquitetura de Funil CRM e Nutrição por Objeções

## Princípios de Design de Funil
1. **Sem funil genérico:** as etapas devem espelhar compromissos verificáveis do comprador naquele setor (ex.: *Novo Lead → Qualificado → Diagnóstico/Visita Agendada → Proposta Apresentada → Negociação → Ganho/Perdido*), nunca estados vagos como "Em andamento".
2. **Critério de saída explícito:** cada etapa precisa de uma evidência objetiva para avançar e de um **SLA máximo de permanência** (após o qual dispara alerta ou tarefa de follow-up).
3. **Regra do Próximo Passo:** nenhuma oportunidade aberta fica sem `next_follow_up_at` ou tarefa vinculada.

## Design de Sequências de Nutrição de Alta Conversão
- **Cada e-mail/toque tem UMA função psicológica e comercial:**
  - *Toque 1 (Imediato):* entrega de valor/contexto + validação do problema principal + CTA de baixa fricção.
  - *Toque 2 (+2 a 3 dias):* quebra da objeção #1 (usando prova concreta, caso ou mecanismo real da oferta).
  - *Toque 3 (+4 a 6 dias):* contraste de custo de inação + convite direto para diagnóstico/próximo passo ou saída limpa.
- **Condições de saída obrigatórias:** sair da sequência automaticamente ao responder, agendar, avançar de etapa, converter ou solicitar opt-out.
- **Antes de criar novo pipeline:** inspecione via `inspect_crm_diagnostics` se já existe pipeline ativo aproveitável para evitar fragmentar o CRM do cliente.
