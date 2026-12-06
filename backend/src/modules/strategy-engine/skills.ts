import { createHash } from 'node:crypto'
import type pg from 'pg'
import { z } from 'zod'
import { recordAuditEvent } from '../platform/adminRepository.js'

export const skillBindingInputSchema = z.object({
  organizationId: z.string().uuid().nullable().optional(),
  blueprintKey: z.string().trim().min(1).max(120).nullable().optional(),
  profileKey: z.string().trim().min(1).max(120).nullable().optional(),
  workflowKey: z.string().trim().min(1).max(120).nullable().optional(),
  moduleKey: z.string().trim().min(1).max(120).nullable().optional(),
  channel: z.string().trim().min(1).max(80).nullable().optional(),
  assistantId: z.string().uuid().nullable().optional(),
  loadMode: z.enum(['always_on', 'on_demand']).default('on_demand'),
  priority: z.number().int().min(1).max(1000).default(100),
  status: z.enum(['active', 'paused', 'archived']).default('active'),
})

export const createSkillBodySchema = z.object({
  skillKey: z.string().trim().min(2).max(120).regex(/^[a-z0-9][a-z0-9_-]*$/, 'invalid_skill_key_format'),
  name: z.string().trim().min(2).max(200),
  description: z.string().trim().max(2000).default(''),
  summary: z.string().trim().min(4).max(800),
  trustLevel: z.enum(['platform_instruction', 'tenant_playbook']).default('platform_instruction'),
  ownerOrganizationId: z.string().uuid().nullable().optional(),
  visibility: z.enum(['internal_only', 'client_safe']).default('client_safe'),
  defaultLoadMode: z.enum(['always_on', 'on_demand']).default('on_demand'),
  priority: z.number().int().min(1).max(1000).default(100),
  triggerHints: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  allowedToolKeys: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  instructionsMd: z.string().trim().min(10).max(24000),
  examplesMd: z.string().trim().max(12000).default(''),
  outputGuidelines: z.string().trim().max(4000).default(''),
  changeNote: z.string().trim().max(500).default('Criação inicial'),
  publishImmediately: z.boolean().default(false),
  bindings: z.array(skillBindingInputSchema).max(40).default([]),
})

export const saveSkillDraftBodySchema = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  summary: z.string().trim().min(4).max(800),
  visibility: z.enum(['internal_only', 'client_safe']).optional(),
  defaultLoadMode: z.enum(['always_on', 'on_demand']).optional(),
  priority: z.number().int().min(1).max(1000).optional(),
  status: z.enum(['draft', 'active', 'archived']).optional(),
  triggerHints: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  allowedToolKeys: z.array(z.string().trim().min(1).max(120)).max(20).optional(),
  instructionsMd: z.string().trim().min(10).max(24000),
  examplesMd: z.string().trim().max(12000).default(''),
  outputGuidelines: z.string().trim().max(4000).default(''),
  changeNote: z.string().trim().max(500).default('Rascunho atualizado'),
})

export const publishSkillBodySchema = z.object({
  versionId: z.string().uuid().optional(),
  changeNote: z.string().trim().max(500).optional(),
})

export const rollbackSkillBodySchema = z.object({
  targetVersionId: z.string().uuid(),
  note: z.string().trim().max(500).default('Rollback via Admin'),
})

export const replaceSkillBindingsBodySchema = z.object({
  bindings: z.array(skillBindingInputSchema).max(60),
})

export const previewSkillsBodySchema = z.object({
  profileKey: z.string().trim().min(1).max(120).default('growth_strategist'),
  workflowKey: z.string().trim().max(120).optional(),
  moduleKey: z.string().trim().max(120).optional(),
  channel: z.string().trim().max(80).optional(),
  blueprintKey: z.string().trim().max(120).optional(),
  organizationId: z.string().uuid().nullable().optional(),
  assistantId: z.string().uuid().nullable().optional(),
  query: z.string().trim().max(2000).default(''),
})

export type SkillActor = {
  userId: string
  role: string
}

export class SkillAccessError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 403) {
    super(message)
    this.statusCode = statusCode
  }
}

export function assertSkillWriteAccess(
  actor: SkillActor,
  trustLevel: string,
  ownerOrganizationId?: string | null,
) {
  if (trustLevel === 'platform_instruction') {
    if (actor.role !== 'yux_admin') {
      throw new SkillAccessError('platform_instruction_requires_yux_admin', 403)
    }
    if (ownerOrganizationId) {
      throw new SkillAccessError('platform_instruction_cannot_belong_to_tenant', 400)
    }
    return
  }
  if (!['yux_admin', 'yux_operator'].includes(actor.role)) {
    throw new SkillAccessError('insufficient_role_for_skill_write', 403)
  }
}

export function computeSkillVersionHash(input: {
  skillKey: string
  summary: string
  triggerHints: string[]
  instructionsMd: string
  examplesMd?: string
  outputGuidelines?: string
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        skillKey: input.skillKey,
        summary: input.summary.trim(),
        triggerHints: input.triggerHints.map((s) => s.trim()).filter(Boolean),
        instructionsMd: input.instructionsMd.trim(),
        examplesMd: (input.examplesMd || '').trim(),
        outputGuidelines: (input.outputGuidelines || '').trim(),
      }),
      'utf8',
    )
    .digest('hex')
}

type SkillRow = {
  id: string
  skill_key: string
  name: string
  description: string
  summary: string
  trigger_hints: string[]
  trust_level: 'platform_instruction' | 'tenant_playbook'
  visibility: 'internal_only' | 'client_safe'
  default_load_mode: 'always_on' | 'on_demand'
  source_origin: 'git_seed' | 'admin_ui'
  owner_organization_id: string | null
  current_version_id: string | null
  allowed_tool_keys: string[]
  status: string
  priority: number
  created_at: string
  updated_at: string
}

type SkillVersionRow = {
  id: string
  skill_id: string
  version_number: number
  status: 'draft' | 'published' | 'archived'
  summary: string
  trigger_hints: string[]
  instructions_md: string
  examples_md: string
  output_guidelines: string
  content_hash: string
  change_note: string
  source_origin: 'git_seed' | 'admin_ui'
  created_by: string | null
  published_by: string | null
  published_at: string | null
  created_at: string
  updated_at: string
}

type SkillBindingRow = {
  id: string
  skill_id: string
  organization_id: string | null
  blueprint_key: string | null
  profile_key: string | null
  workflow_key: string | null
  module_key: string | null
  channel: string | null
  assistant_id: string | null
  load_mode: 'always_on' | 'on_demand'
  priority: number
  status: 'active' | 'paused' | 'archived'
  created_at: string
  updated_at: string
}

export async function listStrategySkills(pool: pg.Pool) {
  const [skillsRes, versionsRes, bindingsRes] = await Promise.all([
    pool.query<SkillRow>(
      `SELECT id, skill_key, name, description, summary, trigger_hints, trust_level, visibility,
              default_load_mode, source_origin, owner_organization_id, current_version_id,
              allowed_tool_keys, status, priority, created_at, updated_at
         FROM public.yux_strategy_skills
        ORDER BY priority ASC, name ASC`,
    ),
    pool.query<SkillVersionRow>(
      `SELECT id, skill_id, version_number, status, summary, trigger_hints, instructions_md,
              examples_md, output_guidelines, content_hash, change_note, source_origin,
              created_by, published_by, published_at, created_at, updated_at
         FROM public.yux_strategy_skill_versions
        ORDER BY version_number DESC`,
    ),
    pool.query<SkillBindingRow>(
      `SELECT id, skill_id, organization_id, blueprint_key, profile_key, workflow_key,
              module_key, channel, assistant_id, load_mode, priority, status, created_at, updated_at
         FROM public.yux_strategy_skill_bindings
        WHERE status <> 'archived'
        ORDER BY priority ASC, created_at ASC`,
    ),
  ])

  const versionsBySkill = new Map<string, SkillVersionRow[]>()
  for (const row of versionsRes.rows) {
    const list = versionsBySkill.get(row.skill_id) ?? []
    list.push(row)
    versionsBySkill.set(row.skill_id, list)
  }
  const bindingsBySkill = new Map<string, SkillBindingRow[]>()
  for (const row of bindingsRes.rows) {
    const list = bindingsBySkill.get(row.skill_id) ?? []
    list.push(row)
    bindingsBySkill.set(row.skill_id, list)
  }

  return skillsRes.rows.map((skill) => {
    const versions = versionsBySkill.get(skill.id) ?? []
    const publishedVersion =
      versions.find((v) => v.id === skill.current_version_id) ||
      versions.find((v) => v.status === 'published') ||
      null
    const draftVersion = versions.find((v) => v.status === 'draft') || null
    const bindings = bindingsBySkill.get(skill.id) ?? []
    return {
      id: skill.id,
      skillKey: skill.skill_key,
      name: skill.name,
      description: skill.description,
      summary: skill.summary,
      triggerHints: skill.trigger_hints ?? [],
      trustLevel: skill.trust_level,
      visibility: skill.visibility,
      defaultLoadMode: skill.default_load_mode,
      sourceOrigin: skill.source_origin,
      ownerOrganizationId: skill.owner_organization_id,
      currentVersionId: skill.current_version_id,
      allowedToolKeys: skill.allowed_tool_keys ?? [],
      status: skill.status,
      priority: skill.priority,
      createdAt: skill.created_at,
      updatedAt: skill.updated_at,
      publishedVersion: publishedVersion ? mapVersion(publishedVersion) : null,
      draftVersion: draftVersion ? mapVersion(draftVersion) : null,
      versions: versions.slice(0, 15).map(mapVersion),
      bindings: bindings.map(mapBinding),
    }
  })
}

export async function createStrategySkill(
  pool: pg.Pool,
  actor: SkillActor,
  rawInput: z.infer<typeof createSkillBodySchema>,
) {
  const input = createSkillBodySchema.parse(rawInput)
  assertSkillWriteAccess(actor, input.trustLevel, input.ownerOrganizationId ?? null)

  const contentHash = computeSkillVersionHash({
    skillKey: input.skillKey,
    summary: input.summary,
    triggerHints: input.triggerHints,
    instructionsMd: input.instructionsMd,
    examplesMd: input.examplesMd,
    outputGuidelines: input.outputGuidelines,
  })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const versionStatus = input.publishImmediately ? 'published' : 'draft'
    const skillStatus = input.publishImmediately ? 'active' : 'draft'

    const skillInsert = await client.query<{ id: string }>(
      `INSERT INTO public.yux_strategy_skills (
         skill_key, name, description, summary, trigger_hints, trust_level,
         visibility, default_load_mode, source_origin, owner_organization_id,
         allowed_tool_keys, status, priority
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'admin_ui',$9,$10,$11,$12)
       RETURNING id`,
      [
        input.skillKey,
        input.name,
        input.description || input.summary,
        input.summary,
        input.triggerHints,
        input.trustLevel,
        input.visibility,
        input.defaultLoadMode,
        input.ownerOrganizationId ?? null,
        input.allowedToolKeys,
        skillStatus,
        input.priority,
      ],
    )
    const skillId = skillInsert.rows[0]!.id

    const versionInsert = await client.query<{ id: string }>(
      `INSERT INTO public.yux_strategy_skill_versions (
         skill_id, version_number, status, summary, trigger_hints,
         instructions_md, examples_md, output_guidelines, content_hash,
         change_note, source_origin, created_by, published_by, published_at
       ) VALUES (
         $1, 1, $2, $3, $4,
         $5, $6, $7, $8,
         $9, 'admin_ui', $10, $11, $12
       )
       RETURNING id`,
      [
        skillId,
        versionStatus,
        input.summary,
        input.triggerHints,
        input.instructionsMd,
        input.examplesMd,
        input.outputGuidelines,
        contentHash,
        input.changeNote,
        actor.userId,
        input.publishImmediately ? actor.userId : null,
        input.publishImmediately ? new Date().toISOString() : null,
      ],
    )
    const versionId = versionInsert.rows[0]!.id

    if (input.publishImmediately) {
      await client.query(
        `UPDATE public.yux_strategy_skills SET current_version_id = $2 WHERE id = $1`,
        [skillId, versionId],
      )
    }

    for (const binding of input.bindings) {
      await insertBinding(client, skillId, binding)
    }

    await client.query('COMMIT')

    await recordAuditEvent(pool, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: input.publishImmediately ? 'strategy_skill.created_and_published' : 'strategy_skill.created_draft',
      entityType: 'yux_strategy_skill',
      entityId: skillId,
      organizationId: input.ownerOrganizationId ?? null,
      safeAfter: {
        skillKey: input.skillKey,
        trustLevel: input.trustLevel,
        versionNumber: 1,
        contentHash,
        bindingsCount: input.bindings.length,
      },
      note: input.changeNote,
    }).catch(() => undefined)

    const all = await listStrategySkills(pool)
    return all.find((item) => item.id === skillId) ?? null
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function saveStrategySkillDraft(
  pool: pg.Pool,
  actor: SkillActor,
  skillId: string,
  rawInput: z.infer<typeof saveSkillDraftBodySchema>,
) {
  const input = saveSkillDraftBodySchema.parse(rawInput)
  const existingRes = await pool.query<SkillRow>(
    `SELECT * FROM public.yux_strategy_skills WHERE id = $1 LIMIT 1`,
    [skillId],
  )
  const existing = existingRes.rows[0]
  if (!existing) throw new SkillAccessError('strategy_skill_not_found', 404)
  assertSkillWriteAccess(actor, existing.trust_level, existing.owner_organization_id)

  const contentHash = computeSkillVersionHash({
    skillKey: existing.skill_key,
    summary: input.summary,
    triggerHints: input.triggerHints,
    instructionsMd: input.instructionsMd,
    examplesMd: input.examplesMd,
    outputGuidelines: input.outputGuidelines,
  })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `UPDATE public.yux_strategy_skills
          SET name = COALESCE($2, name),
              description = COALESCE($3, description),
              visibility = COALESCE($4, visibility),
              default_load_mode = COALESCE($5, default_load_mode),
              priority = COALESCE($6, priority),
              status = COALESCE($7, status),
              allowed_tool_keys = COALESCE($8, allowed_tool_keys),
              source_origin = 'admin_ui',
              updated_at = NOW()
        WHERE id = $1`,
      [
        skillId,
        input.name ?? null,
        input.description ?? null,
        input.visibility ?? null,
        input.defaultLoadMode ?? null,
        input.priority ?? null,
        input.status ?? null,
        input.allowedToolKeys ?? null,
      ],
    )

    const draftRes = await client.query<{ id: string; version_number: number }>(
      `SELECT id, version_number
         FROM public.yux_strategy_skill_versions
        WHERE skill_id = $1 AND status = 'draft'
        ORDER BY version_number DESC
        LIMIT 1`,
      [skillId],
    )

    if (draftRes.rows[0]) {
      await client.query(
        `UPDATE public.yux_strategy_skill_versions
            SET summary = $2,
                trigger_hints = $3,
                instructions_md = $4,
                examples_md = $5,
                output_guidelines = $6,
                content_hash = $7,
                change_note = $8,
                source_origin = 'admin_ui',
                updated_at = NOW()
          WHERE id = $1`,
        [
          draftRes.rows[0].id,
          input.summary,
          input.triggerHints,
          input.instructionsMd,
          input.examplesMd,
          input.outputGuidelines,
          contentHash,
          input.changeNote,
        ],
      )
    } else {
      const nextNumRes = await client.query<{ next_num: number }>(
        `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_num
           FROM public.yux_strategy_skill_versions
          WHERE skill_id = $1`,
        [skillId],
      )
      await client.query(
        `INSERT INTO public.yux_strategy_skill_versions (
           skill_id, version_number, status, summary, trigger_hints,
           instructions_md, examples_md, output_guidelines, content_hash,
           change_note, source_origin, created_by
         ) VALUES ($1,$2,'draft',$3,$4,$5,$6,$7,$8,$9,'admin_ui',$10)`,
        [
          skillId,
          nextNumRes.rows[0]?.next_num ?? 1,
          input.summary,
          input.triggerHints,
          input.instructionsMd,
          input.examplesMd,
          input.outputGuidelines,
          contentHash,
          input.changeNote,
          actor.userId,
        ],
      )
    }

    await client.query('COMMIT')
    const all = await listStrategySkills(pool)
    return all.find((item) => item.id === skillId) ?? null
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function publishStrategySkill(
  pool: pg.Pool,
  actor: SkillActor,
  skillId: string,
  rawInput: z.infer<typeof publishSkillBodySchema>,
) {
  const input = publishSkillBodySchema.parse(rawInput ?? {})
  const existingRes = await pool.query<SkillRow>(
    `SELECT * FROM public.yux_strategy_skills WHERE id = $1 LIMIT 1`,
    [skillId],
  )
  const existing = existingRes.rows[0]
  if (!existing) throw new SkillAccessError('strategy_skill_not_found', 404)
  assertSkillWriteAccess(actor, existing.trust_level, existing.owner_organization_id)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const targetRes = input.versionId
      ? await client.query<SkillVersionRow>(
          `SELECT * FROM public.yux_strategy_skill_versions WHERE id = $1 AND skill_id = $2 LIMIT 1`,
          [input.versionId, skillId],
        )
      : await client.query<SkillVersionRow>(
          `SELECT * FROM public.yux_strategy_skill_versions
            WHERE skill_id = $1 AND status = 'draft'
            ORDER BY version_number DESC
            LIMIT 1`,
          [skillId],
        )
    const target = targetRes.rows[0]
    if (!target) throw new SkillAccessError('strategy_skill_draft_not_found', 404)

    await client.query(
      `UPDATE public.yux_strategy_skill_versions
          SET status = 'archived'
        WHERE skill_id = $1 AND status = 'published' AND id <> $2`,
      [skillId, target.id],
    )

    if (target.status !== 'published') {
      await client.query(
        `UPDATE public.yux_strategy_skill_versions
            SET status = 'published',
                published_by = $2,
                published_at = NOW(),
                change_note = COALESCE($3, change_note)
          WHERE id = $1`,
        [target.id, actor.userId, input.changeNote ?? null],
      )
    }

    await client.query(
      `UPDATE public.yux_strategy_skills
          SET current_version_id = $2,
              summary = $3,
              trigger_hints = $4,
              status = 'active',
              source_origin = 'admin_ui',
              updated_at = NOW()
        WHERE id = $1`,
      [skillId, target.id, target.summary, target.trigger_hints],
    )

    await client.query('COMMIT')

    await recordAuditEvent(pool, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'strategy_skill.published',
      entityType: 'yux_strategy_skill',
      entityId: skillId,
      organizationId: existing.owner_organization_id,
      safeBefore: { currentVersionId: existing.current_version_id },
      safeAfter: {
        currentVersionId: target.id,
        versionNumber: target.version_number,
        contentHash: target.content_hash,
      },
      note: input.changeNote || target.change_note,
    }).catch(() => undefined)

    const all = await listStrategySkills(pool)
    return all.find((item) => item.id === skillId) ?? null
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function rollbackStrategySkill(
  pool: pg.Pool,
  actor: SkillActor,
  skillId: string,
  rawInput: z.infer<typeof rollbackSkillBodySchema>,
) {
  const input = rollbackSkillBodySchema.parse(rawInput)
  const existingRes = await pool.query<SkillRow>(
    `SELECT * FROM public.yux_strategy_skills WHERE id = $1 LIMIT 1`,
    [skillId],
  )
  const existing = existingRes.rows[0]
  if (!existing) throw new SkillAccessError('strategy_skill_not_found', 404)
  assertSkillWriteAccess(actor, existing.trust_level, existing.owner_organization_id)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const targetRes = await client.query<SkillVersionRow>(
      `SELECT * FROM public.yux_strategy_skill_versions WHERE id = $1 AND skill_id = $2 LIMIT 1`,
      [input.targetVersionId, skillId],
    )
    const target = targetRes.rows[0]
    if (!target) throw new SkillAccessError('strategy_skill_version_not_found', 404)

    await client.query(
      `UPDATE public.yux_strategy_skill_versions
          SET status = 'archived'
        WHERE skill_id = $1 AND status = 'published' AND id <> $2`,
      [skillId, target.id],
    )
    if (target.status !== 'published') {
      await client.query(
        `UPDATE public.yux_strategy_skill_versions
            SET status = 'published', published_by = $2, published_at = NOW()
          WHERE id = $1`,
        [target.id, actor.userId],
      )
    }
    await client.query(
      `UPDATE public.yux_strategy_skills
          SET current_version_id = $2,
              summary = $3,
              trigger_hints = $4,
              status = 'active',
              updated_at = NOW()
        WHERE id = $1`,
      [skillId, target.id, target.summary, target.trigger_hints],
    )
    await client.query('COMMIT')

    await recordAuditEvent(pool, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'strategy_skill.rollback',
      entityType: 'yux_strategy_skill',
      entityId: skillId,
      organizationId: existing.owner_organization_id,
      safeBefore: { currentVersionId: existing.current_version_id },
      safeAfter: {
        currentVersionId: target.id,
        versionNumber: target.version_number,
        contentHash: target.content_hash,
      },
      note: input.note,
    }).catch(() => undefined)

    const all = await listStrategySkills(pool)
    return all.find((item) => item.id === skillId) ?? null
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

export async function replaceStrategySkillBindings(
  pool: pg.Pool,
  actor: SkillActor,
  skillId: string,
  rawInput: z.infer<typeof replaceSkillBindingsBodySchema>,
) {
  const input = replaceSkillBindingsBodySchema.parse(rawInput)
  const existingRes = await pool.query<SkillRow>(
    `SELECT * FROM public.yux_strategy_skills WHERE id = $1 LIMIT 1`,
    [skillId],
  )
  const existing = existingRes.rows[0]
  if (!existing) throw new SkillAccessError('strategy_skill_not_found', 404)
  assertSkillWriteAccess(actor, existing.trust_level, existing.owner_organization_id)

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      `DELETE FROM public.yux_strategy_skill_bindings WHERE skill_id = $1`,
      [skillId],
    )
    for (const binding of input.bindings) {
      await insertBinding(client, skillId, binding)
    }
    await client.query('COMMIT')

    await recordAuditEvent(pool, {
      actorUserId: actor.userId,
      actorRole: actor.role,
      eventType: 'strategy_skill.bindings_replaced',
      entityType: 'yux_strategy_skill',
      entityId: skillId,
      organizationId: existing.owner_organization_id,
      safeAfter: { bindingsCount: input.bindings.length },
    }).catch(() => undefined)

    const all = await listStrategySkills(pool)
    return all.find((item) => item.id === skillId) ?? null
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw error
  } finally {
    client.release()
  }
}

async function insertBinding(
  client: pg.PoolClient,
  skillId: string,
  binding: z.infer<typeof skillBindingInputSchema>,
) {
  await client.query(
    `INSERT INTO public.yux_strategy_skill_bindings (
       skill_id, organization_id, blueprint_key, profile_key, workflow_key,
       module_key, channel, assistant_id, load_mode, priority, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      skillId,
      binding.organizationId ?? null,
      binding.blueprintKey ?? null,
      binding.profileKey ?? null,
      binding.workflowKey ?? null,
      binding.moduleKey ?? null,
      binding.channel ?? null,
      binding.assistantId ?? null,
      binding.loadMode,
      binding.priority,
      binding.status,
    ],
  )
}

function mapVersion(row: SkillVersionRow) {
  return {
    id: row.id,
    skillId: row.skill_id,
    versionNumber: row.version_number,
    status: row.status,
    summary: row.summary,
    triggerHints: row.trigger_hints ?? [],
    instructionsMd: row.instructions_md,
    examplesMd: row.examples_md ?? '',
    outputGuidelines: row.output_guidelines ?? '',
    contentHash: row.content_hash,
    changeNote: row.change_note ?? '',
    sourceOrigin: row.source_origin,
    createdBy: row.created_by,
    publishedBy: row.published_by,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapBinding(row: SkillBindingRow) {
  return {
    id: row.id,
    skillId: row.skill_id,
    organizationId: row.organization_id,
    blueprintKey: row.blueprint_key,
    profileKey: row.profile_key,
    workflowKey: row.workflow_key,
    moduleKey: row.module_key,
    channel: row.channel,
    assistantId: row.assistant_id,
    loadMode: row.load_mode,
    priority: row.priority,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
