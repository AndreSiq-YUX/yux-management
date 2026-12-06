import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type pg from 'pg'

export type CoreSkillBindingSpec = {
  profile_key?: string | null
  workflow_key?: string | null
  module_key?: string | null
  channel?: string | null
  blueprint_key?: string | null
  load_mode: 'always_on' | 'on_demand'
  priority: number
}

export type ParsedCoreSkill = {
  skill_key: string
  name: string
  summary: string
  trust_level: 'platform_instruction' | 'tenant_playbook'
  visibility: 'internal_only' | 'client_safe'
  default_load_mode: 'always_on' | 'on_demand'
  priority: number
  trigger_hints: string[]
  allowed_tool_keys: string[]
  bindings: CoreSkillBindingSpec[]
  instructions_md: string
  content_hash: string
  file_path: string
}

export function resolveCoreSkillsDir(explicitDir?: string): string {
  if (explicitDir && existsSync(explicitDir)) return explicitDir
  const moduleDir = dirname(fileURLToPath(import.meta.url))
  const candidates = [
    resolve(process.cwd(), 'skills/core'),
    resolve(process.cwd(), 'dist/skills/core'),
    resolve(process.cwd(), 'backend/skills/core'),
    resolve(process.cwd(), '..', 'skills/core'),
    resolve(moduleDir, '../../../skills/core'),
    resolve(moduleDir, '../../../../skills/core'),
    resolve(moduleDir, '../../../../../skills/core'),
  ]
  const found = candidates.find((candidate) => existsSync(candidate))
  if (!found) throw new Error('core_skills_directory_not_found')
  return found
}

export function parseSkillMarkdown(raw: string, filePath: string): ParsedCoreSkill {
  const normalized = raw.replace(/\r\n/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/)
  if (!match) throw new Error(`invalid_skill_frontmatter:${filePath}`)
  const frontmatter = match[1]
  const body = match[2].trim()
  if (!body) throw new Error(`empty_skill_body:${filePath}`)

  const scalars: Record<string, string> = {}
  const arrays: Record<string, string[]> = {}
  const bindings: CoreSkillBindingSpec[] = []

  const lines = frontmatter.split('\n')
  let inBindings = false
  let currentBinding: Record<string, string> | null = null

  const flushBinding = () => {
    if (!currentBinding) return
    const loadMode = currentBinding.load_mode === 'always_on' ? 'always_on' : 'on_demand'
    bindings.push({
      profile_key: currentBinding.profile_key || null,
      workflow_key: currentBinding.workflow_key || null,
      module_key: currentBinding.module_key || null,
      channel: currentBinding.channel || null,
      blueprint_key: currentBinding.blueprint_key || null,
      load_mode: loadMode,
      priority: Number(currentBinding.priority || 100),
    })
    currentBinding = null
  }

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (/^bindings\s*:\s*$/.test(line)) {
      inBindings = true
      continue
    }
    if (inBindings) {
      const itemStart = line.match(/^\s*-\s+([a-zA-Z0-9_]+)\s*:\s*(.*)$/)
      if (itemStart) {
        flushBinding()
        currentBinding = { [itemStart[1]]: unquote(itemStart[2]) }
        continue
      }
      const itemField = line.match(/^\s{4,}([a-zA-Z0-9_]+)\s*:\s*(.*)$/)
      if (itemField && currentBinding) {
        currentBinding[itemField[1]] = unquote(itemField[2])
        continue
      }
      if (!/^\s/.test(line)) {
        flushBinding()
        inBindings = false
      } else {
        continue
      }
    }
    const kv = line.match(/^([a-zA-Z0-9_]+)\s*:\s*(.*)$/)
    if (!kv) continue
    const key = kv[1]
    const val = kv[2].trim()
    if (val.startsWith('[') && val.endsWith(']')) {
      arrays[key] = val
        .slice(1, -1)
        .split(',')
        .map((item) => unquote(item))
        .filter(Boolean)
    } else {
      scalars[key] = unquote(val)
    }
  }
  flushBinding()

  const skillKey = scalars.skill_key
  const name = scalars.name
  const summary = scalars.summary || ''
  if (!skillKey || !name) throw new Error(`missing_skill_identity:${filePath}`)

  const trustLevel = scalars.trust_level === 'tenant_playbook' ? 'tenant_playbook' : 'platform_instruction'
  const visibility = scalars.visibility === 'client_safe' ? 'client_safe' : 'internal_only'
  const defaultLoadMode = scalars.default_load_mode === 'always_on' ? 'always_on' : 'on_demand'
  const priority = Number(scalars.priority || 100)
  const triggerHints = arrays.trigger_hints || []
  const allowedToolKeys = arrays.allowed_tool_keys || []

  const contentHash = createHash('sha256')
    .update(JSON.stringify({
      skillKey,
      name,
      summary,
      triggerHints,
      instructionsMd: body,
      allowedToolKeys,
    }))
    .digest('hex')

  return {
    skill_key: skillKey,
    name,
    summary,
    trust_level: trustLevel,
    visibility,
    default_load_mode: defaultLoadMode,
    priority: Number.isFinite(priority) ? priority : 100,
    trigger_hints: triggerHints,
    allowed_tool_keys: allowedToolKeys,
    bindings,
    instructions_md: body,
    content_hash: contentHash,
    file_path: filePath,
  }
}

export function loadCoreSkillsFromDisk(explicitDir?: string): ParsedCoreSkill[] {
  const dir = resolveCoreSkillsDir(explicitDir)
  const entries = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name))
  const skills: ParsedCoreSkill[] = []
  for (const entry of entries) {
    const filePath = join(dir, entry.name, 'SKILL.md')
    if (!existsSync(filePath)) continue
    skills.push(parseSkillMarkdown(readFileSync(filePath, 'utf8'), filePath))
  }
  return skills
}

export async function syncCoreSkills(
  pool: pg.Pool,
  options: { directory?: string } = {},
): Promise<{ synced: number; updatedVersions: number; skippedAdminOverrides: number; bindingsUpserted: number }> {
  const skills = loadCoreSkillsFromDisk(options.directory)
  let updatedVersions = 0
  let skippedAdminOverrides = 0
  let bindingsUpserted = 0

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query("SELECT set_config('app.service_role', 'api', true)")
    await client.query("SELECT set_config('app.current_role', 'yux_admin', true)")
    await client.query("SELECT set_config('app.current_orgs', '{}', true)")

    for (const skill of skills) {
      const existing = await client.query<{
        id: string
        current_version_id: string | null
        current_source_origin: string | null
        current_content_hash: string | null
      }>(
        `SELECT s.id, s.current_version_id, v.source_origin AS current_source_origin, v.content_hash AS current_content_hash
         FROM public.yux_strategy_skills s
         LEFT JOIN public.yux_strategy_skill_versions v ON v.id = s.current_version_id
         WHERE s.skill_key = $1
         LIMIT 1`,
        [skill.skill_key],
      )

      let skillId: string
      if (existing.rows[0]) {
        skillId = existing.rows[0].id
        if (existing.rows[0].current_source_origin === 'admin_ui') {
          skippedAdminOverrides += 1
        } else {
          await client.query(
            `UPDATE public.yux_strategy_skills
             SET name = $2, description = $3, summary = $3, trigger_hints = $4,
                 trust_level = $5, visibility = $6, default_load_mode = $7,
                 priority = $8, allowed_tool_keys = $9, status = 'active', updated_at = NOW()
             WHERE id = $1`,
            [
              skillId, skill.name, skill.summary, skill.trigger_hints,
              skill.trust_level, skill.visibility, skill.default_load_mode,
              skill.priority, skill.allowed_tool_keys,
            ],
          )
          if (existing.rows[0].current_content_hash !== skill.content_hash) {
            const nextVer = await client.query<{ next_ver: number }>(
              `SELECT COALESCE(MAX(version_number), 0) + 1 AS next_ver
               FROM public.yux_strategy_skill_versions WHERE skill_id = $1`,
              [skillId],
            )
            const inserted = await client.query<{ id: string }>(
              `INSERT INTO public.yux_strategy_skill_versions (
                 skill_id, version_number, status, summary, trigger_hints,
                 instructions_md, content_hash, change_note, source_origin, published_at
               ) VALUES ($1, $2, 'published', $3, $4, $5, $6, 'Synced from skills/core Git template', 'git_seed', NOW())
               RETURNING id`,
              [skillId, nextVer.rows[0].next_ver, skill.summary, skill.trigger_hints, skill.instructions_md, skill.content_hash],
            )
            await client.query(
              `UPDATE public.yux_strategy_skills SET current_version_id = $2, updated_at = NOW() WHERE id = $1`,
              [skillId, inserted.rows[0].id],
            )
            updatedVersions += 1
          }
        }
      } else {
        const created = await client.query<{ id: string }>(
          `INSERT INTO public.yux_strategy_skills (
             skill_key, name, description, summary, trigger_hints, trust_level,
             visibility, status, default_load_mode, priority, source_origin, allowed_tool_keys
           ) VALUES ($1, $2, $3, $3, $4, $5, $6, 'active', $7, $8, 'git_seed', $9)
           RETURNING id`,
          [
            skill.skill_key, skill.name, skill.summary, skill.trigger_hints,
            skill.trust_level, skill.visibility, skill.default_load_mode,
            skill.priority, skill.allowed_tool_keys,
          ],
        )
        skillId = created.rows[0].id
        const version = await client.query<{ id: string }>(
          `INSERT INTO public.yux_strategy_skill_versions (
             skill_id, version_number, status, summary, trigger_hints,
             instructions_md, content_hash, change_note, source_origin, published_at
           ) VALUES ($1, 1, 'published', $2, $3, $4, $5, 'Initial seed from skills/core Git template', 'git_seed', NOW())
           RETURNING id`,
          [skillId, skill.summary, skill.trigger_hints, skill.instructions_md, skill.content_hash],
        )
        await client.query(
          `UPDATE public.yux_strategy_skills SET current_version_id = $2 WHERE id = $1`,
          [skillId, version.rows[0].id],
        )
        updatedVersions += 1
      }

      for (const binding of skill.bindings) {
        const match = await client.query<{ id: string }>(
          `SELECT id FROM public.yux_strategy_skill_bindings
           WHERE skill_id = $1
             AND organization_id IS NULL
             AND profile_key IS NOT DISTINCT FROM $2
             AND workflow_key IS NOT DISTINCT FROM $3
             AND module_key IS NOT DISTINCT FROM $4
             AND channel IS NOT DISTINCT FROM $5
             AND blueprint_key IS NOT DISTINCT FROM $6
             AND assistant_id IS NULL
           LIMIT 1`,
          [skillId, binding.profile_key ?? null, binding.workflow_key ?? null, binding.module_key ?? null, binding.channel ?? null, binding.blueprint_key ?? null],
        )
        if (!match.rows[0]) {
          await client.query(
            `INSERT INTO public.yux_strategy_skill_bindings (
               skill_id, profile_key, workflow_key, module_key, channel, blueprint_key, load_mode, priority, status, config
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', '{"source":"git_seed"}'::jsonb)`,
            [skillId, binding.profile_key ?? null, binding.workflow_key ?? null, binding.module_key ?? null, binding.channel ?? null, binding.blueprint_key ?? null, binding.load_mode, binding.priority],
          )
          bindingsUpserted += 1
        }
      }
    }

    await client.query('COMMIT')
    return { synced: skills.length, updatedVersions, skippedAdminOverrides, bindingsUpserted }
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

function unquote(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}
