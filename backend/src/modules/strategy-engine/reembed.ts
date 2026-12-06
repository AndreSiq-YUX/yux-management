import { createHash } from 'node:crypto'
import type pg from 'pg'
import type { AppEnv } from '../../config/env.js'
import { embedPassages } from '../company-intelligence/openrouter-embeddings.js'
import { resolveEmbeddingConfiguration } from '../platform/llm-runtime-config.js'

export type StrategyCardEmbeddingInput = {
  title: string
  problem?: string | null
  principle?: string | null
  applicability?: string[] | null
  triggerSignals?: string[] | null
  decisionRules?: string[] | null
  recommendedActions?: string[] | null
  antiPatterns?: string[] | null
  diagnosticQuestions?: string[] | null
}

/**
 * Canonical semantic text used to embed strategy cards & proposals.
 * Covers title, problem, principle, applicability, decision rules, contraindications
 * and recommended actions instead of only `principle`.
 */
export function buildStrategyCardEmbeddingText(item: StrategyCardEmbeddingInput): string {
  const parts: string[] = []
  const add = (label: string, value?: string | null) => {
    const clean = (value || '').trim()
    if (clean) parts.push(`${label}: ${clean}`)
  }
  const addList = (label: string, values?: string[] | null) => {
    const clean = (values || []).map((v) => String(v || '').trim()).filter(Boolean)
    if (clean.length) parts.push(`${label}: ${clean.join('; ')}`)
  }
  add('Conceito', item.title)
  add('Problema', item.problem)
  add('Princípio', item.principle)
  addList('Sinais', item.triggerSignals)
  addList('Quando aplicar', item.applicability)
  addList('Contraindicações', item.antiPatterns)
  addList('Perguntas de diagnóstico', item.diagnosticQuestions)
  addList('Regras de decisão', item.decisionRules)
  addList('Ações recomendadas', item.recommendedActions)
  return parts.join('\n').slice(0, 6000)
}

export function strategyCardEmbeddingHash(text: string): string {
  return createHash('sha256').update(text.trim(), 'utf8').digest('hex')
}

export async function reembedPublishedStrategyCards(
  pool: pg.Pool,
  env: AppEnv,
  options: { batchSize?: number; dryRun?: boolean; signal?: AbortSignal } = {},
): Promise<{
  totalCards: number
  reembedded: number
  skippedUpToDate: number
  model: string | null
  tokens: number
}> {
  const config = await resolveEmbeddingConfiguration(pool, env)
  const primaryModel = config.attempts[0]?.model || null

  const { rows } = await pool.query<{
    id: string
    concept: string
    problem_solved: string
    trigger_signals: string[]
    diagnosis_questions: string[]
    decision_rules: string[]
    anti_patterns: string[]
    recommended_actions: string[]
    metadata: Record<string, unknown> | null
    latest_hash: string | null
    latest_model: string | null
  }>(
    `SELECT c.id, c.concept, c.problem_solved, c.trigger_signals, c.diagnosis_questions,
            c.decision_rules, c.anti_patterns, c.recommended_actions, c.metadata,
            emb.content_hash AS latest_hash, emb.embedding_model AS latest_model
     FROM public.yux_strategy_concept_cards c
     LEFT JOIN LATERAL (
       SELECT e.content_hash, e.embedding_model
       FROM public.yux_strategy_card_embeddings e
       WHERE e.card_id = c.id
       ORDER BY e.created_at DESC, e.id
       LIMIT 1
     ) emb ON TRUE
     WHERE c.human_review_status = 'approved'
     ORDER BY c.created_at ASC, c.id ASC`,
  )

  const pending: Array<{ id: string; text: string; hash: string }> = []
  let skippedUpToDate = 0

  for (const row of rows) {
    const meta = (row.metadata && typeof row.metadata === 'object' ? row.metadata : {}) as Record<string, unknown>
    const structured = (meta.structured && typeof meta.structured === 'object' ? meta.structured : {}) as Record<string, unknown>
    const applicability = stringArray(meta.applicability ?? structured.applicability)
    const principle = typeof meta.principle === 'string' ? meta.principle : typeof structured.principle === 'string' ? structured.principle : ''
    const text = buildStrategyCardEmbeddingText({
      title: row.concept,
      problem: row.problem_solved,
      principle,
      applicability,
      triggerSignals: row.trigger_signals,
      diagnosticQuestions: row.diagnosis_questions,
      decisionRules: row.decision_rules,
      antiPatterns: row.anti_patterns,
      recommendedActions: row.recommended_actions,
    })
    if (!text) continue
    const hash = strategyCardEmbeddingHash(text)
    if (
      row.latest_hash === hash
      && (!primaryModel || (row.latest_model || '').toLowerCase() === primaryModel.toLowerCase())
    ) {
      skippedUpToDate += 1
      continue
    }
    pending.push({ id: row.id, text, hash })
  }

  if (options.dryRun || pending.length === 0) {
    return {
      totalCards: rows.length,
      reembedded: 0,
      skippedUpToDate,
      model: primaryModel,
      tokens: 0,
    }
  }

  const batchSize = Math.max(1, Math.min(32, options.batchSize ?? 32))
  let reembedded = 0
  let totalTokens = 0
  let resolvedModel: string | null = primaryModel

  for (let offset = 0; offset < pending.length; offset += batchSize) {
    const slice = pending.slice(offset, offset + batchSize)
    const batch = await embedPassages(
      env,
      slice.map((item) => item.text),
      fetch,
      options.signal,
      config,
    )
    resolvedModel = batch.model
    totalTokens += batch.tokens

    for (let index = 0; index < slice.length; index += 1) {
      const target = slice[index]
      const vector = batch.vectors[index]
      await pool.query(
        `INSERT INTO public.yux_strategy_card_embeddings (
           card_id, embedding_model, embedding_dimensions, embedding, embedding_values, content_hash, metadata
         ) VALUES ($1, $2, $3, $4::jsonb, $4::jsonb, $5, $6::jsonb)
         ON CONFLICT (card_id, embedding_model, content_hash) DO NOTHING`,
        [
          target.id,
          batch.model,
          batch.dimensions,
          JSON.stringify(vector),
          target.hash,
          JSON.stringify({ source: 'composite_card_reembed_v1', reembeddedAt: new Date().toISOString() }),
        ],
      )
      reembedded += 1
    }
  }

  return {
    totalCards: rows.length,
    reembedded,
    skippedUpToDate,
    model: resolvedModel,
    tokens: totalTokens,
  }
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0) : []
}
