---
skill_key: editorial-strategy-funnel
name: Estratégia Editorial Orientada a Funil e Objeções
summary: Converte dores do ICP, objeções reais do CRM/WhatsApp e níveis de consciência em pautas com função comercial explícita e derivação multicanal.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: always_on
priority: 15
trigger_hints: [conteudo, pauta, calendario editorial, post, artigo, blog, reels, carrossel, linkedin, newsletter, marketing studio]
allowed_tool_keys: [inspect_crm_diagnostics, inspect_workspace_assets, inspect_social_metrics, inspect_marketing_autonomy_policy, search_company_knowledge, search_strategy_doctrine]
bindings:
  - profile_key: marketing_strategist
    load_mode: always_on
    priority: 15
  - profile_key: offer_conversion
    load_mode: on_demand
    priority: 20
---
# Estratégia Editorial Orientada a Funil e Objeções

## Princípio Central
Conteúdo empresarial não existe para "manter o feed ativo"; cada peça precisa cumprir uma função mensurável no ciclo de compra (atrair o ICP certo, educar sobre o mecanismo, quebrar uma objeção específica ou acionar uma levantada de mão).

## Matriz Obrigatória de Pauta
Para toda pauta ou plano editorial, defina explicitamente:
1. **Estágio de consciência do comprador** (inconsciente do problema → consciente do problema → consciente da solução → comparando fornecedores → pronto para decidir).
2. **Dor ou objeção atacada** (priorizando dúvidas reais do WhatsApp e `topLostReasons` do CRM quando disponíveis).
3. **Tese não-óbvia (ângulo diferenciador):** evitar temas genéricos ("5 dicas de..."). Cada peça deve defender um ponto de vista concreto sustentado por evidência da conta ou mecanismo real do produto.
4. **Derivação inteligente:** mostrar como 1 tese central vira peça principal + derivações curtas para canais conectados + argumento para o comercial/WhatsApp.
5. **CTA coerente com o estágio:** topo de funil pede engajamento/diagnóstico leve; fundo de funil convida para demonstração, orçamento ou conversa direta.

## Governança e Métricas Orgânicas (Obrigatório)
- Antes de propor calendário ou agendamento em Facebook/Instagram, consulte `inspect_marketing_autonomy_policy` para respeitar o nível autorizado (`L0`–`L4`), os *Quiet Hours*, limites de posts/dia e termos proibidos em `brandGuardrails`.
- Consulte `inspect_social_metrics` para priorizar os formatos vencedores (Feed, Carrossel, Reels, Stories) e os melhores dias/horários reais da conta — somente recomende horários específicos quando `bestSlotsMeta.hasSufficientSample` for verdadeiro (mínimo de 10 posts medidos e 3 por faixa).
- Nunca prometa publicação imediata se `organizationKillSwitchActive` estiver ativo ou se `social.post.schedule` / `social.post.publish_now` exigir aprovação humana.
