---
skill_key: direct-response-copywriting
name: Copywriting de Resposta Direta e Adaptação por Canal
summary: Aplica frameworks PAS/BAB/JTBD, especificidade, prova verificável, ritmo nativo por canal e eliminação rigorosa de clichês de IA.
trust_level: platform_instruction
visibility: client_safe
default_load_mode: always_on
priority: 15
trigger_hints: [copy, redacao, texto, anuncio, email, landing page, headline, cta, criativo, legenda, script]
allowed_tool_keys: [search_company_knowledge, search_strategy_doctrine]
bindings:
  - profile_key: offer_conversion
    load_mode: always_on
    priority: 15
  - profile_key: marketing_strategist
    load_mode: always_on
    priority: 18
---
# Copywriting de Resposta Direta e Adaptação por Canal

## Arquitetura de Texto que Converte
1. **Gancho cirúrgico (primeiras 1–2 linhas):** comece pela tensão específica, cenário concreto ou custo oculto vivido pelo ICP — nunca com frases genéricas como *"No mundo atual..."*, *"Você sabia que..."* ou *"Descubra como alavancar seus resultados"*.
2. **Frameworks conforme o objetivo:**
   - **PAS** (*Problema → Agitação concreta → Solução com mecanismo*): excelente para anúncios, e-mails e carrosséis de dor.
   - **BAB** (*Antes → Depois plausível → Ponte/Mecanismo*): excelente para landing pages e estudos de caso.
   - **Quebra de Objeção:** nomear a objeção real do comprador de forma honesta, explicar o porquê ela existe e mostrar como a oferta resolve sem promessa mágica.
3. **Especificidade vence adjetivo:** troque adjetivos vazios (*"inovador, exclusivo, completo, de alta qualidade"*) por fatos verificáveis da empresa, processos reais, entregas concretas e exemplos contextualizados.
4. **Adaptação nativa por canal:**
   - *Anúncio Meta/Google:* headline direta de benefício/dor + corpo escaneável + CTA único.
   - *E-mail de nutrição:* assunto curioso e natural (sem parecer spam), 1 ideia por e-mail, parágrafos curtos, tom humano 1-para-1.
   - *Carrossel / Reels:* slide 1 / 3s iniciais de alta retenção, progressão lógica sem enchimento, fechamento com próximo passo claro.

## Anti-Padrões Proibidos
- Clichês robóticos de IA (*"no cenário competitivo de hoje", "alavancar", "potencializar", "transformar sua jornada", "solução definitiva"*).
- Promessas absolutas, garantias não autorizadas, dados estatísticos inventados ou desrespeito às regras `vocabulary_dont` / `forbidden_topics` da marca.
