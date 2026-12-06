import { describe, expect, it } from 'vitest'
import { loadCoreSkillsFromDisk, parseSkillMarkdown, resolveCoreSkillsDir } from '../src/modules/strategy-engine/skills-sync.js'
import { assertSkillWriteAccess, computeSkillVersionHash, SkillAccessError } from '../src/modules/strategy-engine/skills.js'
import { buildStrategyCardEmbeddingText, strategyCardEmbeddingHash } from '../src/modules/strategy-engine/reembed.js'

describe('Hybrid Core Skills & Composite Card Embeddings', () => {
  it('loads and parses all 15 core skills from skills/core/*/SKILL.md cleanly', () => {
    const dir = resolveCoreSkillsDir()
    const skills = loadCoreSkillsFromDisk(dir)
    expect(skills.length).toBeGreaterThanOrEqual(15)

    const keys = new Set(skills.map((s) => s.skill_key))
    for (const expectedKey of [
      'yux-hub-architect',
      'growth-bottleneck-diagnosis',
      'unit-economics-budget-allocator',
      'funnel-and-nurture-design',
      'paid-acquisition-launch',
      'revenue-recovery-playbook',
      'consultative-presales-diagnosis',
      'roadmap-30-60-90-architect',
      'editorial-strategy-funnel',
      'direct-response-copywriting',
      'whatsapp-sdr-spin',
      'whatsapp-closer-objections',
      'whatsapp-support-triage',
      'whatsapp-customer-growth',
      'radar-opportunity-diagnosis',
    ]) {
      expect(keys.has(expectedKey)).toBe(true)
    }

    for (const skill of skills) {
      expect(skill.summary.length).toBeGreaterThan(10)
      expect(skill.instructions_md.length).toBeGreaterThan(80)
      expect(skill.content_hash).toMatch(/^[a-f0-9]{64}$/)
      expect(skill.bindings.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('rejects malformed SKILL.md without frontmatter or body', () => {
    expect(() => parseSkillMarkdown('no frontmatter here', 'bad.md')).toThrow('invalid_skill_frontmatter')
    expect(() => parseSkillMarkdown('---\nskill_key: demo\nname: Demo\nsummary: Test\n---\n   \n', 'empty.md')).toThrow('empty_skill_body')
  })

  it('enforces yux_admin-only write boundary for platform_instruction skills', () => {
    expect(() => assertSkillWriteAccess({ userId: 'u1', role: 'yux_operator' }, 'platform_instruction', null)).toThrow(SkillAccessError)
    expect(() => assertSkillWriteAccess({ userId: 'u2', role: 'client_admin' }, 'platform_instruction', null)).toThrow(SkillAccessError)
    expect(() => assertSkillWriteAccess({ userId: 'u3', role: 'yux_admin' }, 'platform_instruction', '00000000-0000-4000-8000-000000000001')).toThrow(SkillAccessError)
    expect(() => assertSkillWriteAccess({ userId: 'u3', role: 'yux_admin' }, 'platform_instruction', null)).not.toThrow()
    expect(() => assertSkillWriteAccess({ userId: 'u1', role: 'yux_operator' }, 'tenant_playbook', null)).not.toThrow()
  })

  it('computes deterministic SHA-256 hashes for skill versions and composite strategy card embeddings', () => {
    const h1 = computeSkillVersionHash({
      skillKey: 'demo',
      summary: 'Resumo',
      triggerHints: ['cac', 'ltv'],
      instructionsMd: '# Instrucao',
    })
    const h2 = computeSkillVersionHash({
      skillKey: 'demo',
      summary: 'Resumo',
      triggerHints: ['cac', 'ltv'],
      instructionsMd: '# Instrucao',
    })
    expect(h1).toBe(h2)
    expect(h1).toMatch(/^[a-f0-9]{64}$/)

    const text = buildStrategyCardEmbeddingText({
      title: 'Diagnostico antes do canal',
      problem: 'Desperdicio de verba em midia sem oferta clara',
      principle: 'Validar gargalo principal antes de escalar anuncios',
      applicability: ['PME B2B', 'Servicos consultivos'],
      triggerSignals: ['cpl alto', 'baixa conversao'],
      decisionRules: ['Se funil nao converte, nao dobrar midia'],
      antiPatterns: ['Impulsionar post sem destino'],
      recommendedActions: ['Auditar LP e CRM antes da campanha'],
    })
    expect(text).toContain('Conceito: Diagnostico antes do canal')
    expect(text).toContain('Problema: Desperdicio de verba')
    expect(text).toContain('Regras de decisão: Se funil nao converte')
    expect(text).toContain('Contraindicações: Impulsionar post sem destino')
    expect(strategyCardEmbeddingHash(text)).toMatch(/^[a-f0-9]{64}$/)
  })
})
