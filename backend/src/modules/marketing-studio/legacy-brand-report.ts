import type { Queryable } from '../action-engine/repository.js'

type LegacyValue = string | string[]
export type LegacyBrandFinding = {
  organizationId: string
  organizationName: string
  contractId: string
  brandProfileStatus: string | null
  fields: Array<{ field: string; studioValue: LegacyValue; companyValue: LegacyValue | null; situation: 'missing_in_company' | 'different' }>
}

/** Studio column -> the Empresa column that replaced it. */
const FIELDS = {
  tone_of_voice: 'tone_of_voice',
  persona: 'persona',
  visual_preferences: 'visual_guidelines',
  forbidden_topics: 'forbidden_topics',
  priority_topics: 'priority_topics',
} as const

/**
 * Read-only list of brand values still stored in the Studio settings that differ
 * from Empresa. Agents and screens read Empresa only, so each one needs a person
 * to decide whether it should be registered there.
 */
export async function reportLegacyStudioBrand(db: Queryable): Promise<LegacyBrandFinding[]> {
  const { rows } = await db.query<{
    organization_id: string; organization_name: string; contract_id: string; status: string | null
    studio: Record<string, LegacyValue | null>; company: Record<string, LegacyValue | null> | null
  }>(
    `SELECT settings.organization_id, organization.name AS organization_name, settings.contract_id, brand.status,
            to_jsonb(settings) AS studio, to_jsonb(brand) AS company
     FROM public.marketing_studio_settings settings
     JOIN public.organizations organization ON organization.id = settings.organization_id
     LEFT JOIN public.marketing_brand_profiles brand
       ON brand.contract_id = settings.contract_id AND brand.organization_id = settings.organization_id
     ORDER BY organization.name, settings.contract_id`,
  )
  return rows.flatMap((row) => {
    const fields = Object.entries(FIELDS).flatMap(([field, companyField]) => {
      const studioValue = row.studio[field] ?? null
      const companyValue = row.company?.[companyField] ?? null
      if (studioValue === null || !comparable(studioValue) || comparable(studioValue) === comparable(companyValue)) return []
      const missing = !comparable(companyValue)
      return [{ field, studioValue, companyValue: missing ? null : companyValue, situation: missing ? 'missing_in_company' as const : 'different' as const }]
    })
    return fields.length ? [{
      organizationId: row.organization_id, organizationName: row.organization_name, contractId: row.contract_id,
      brandProfileStatus: row.status, fields,
    }] : []
  })
}

function comparable(value: LegacyValue | null): string {
  const items = (Array.isArray(value) ? value : [value ?? '']).map(item => item.trim().toLocaleLowerCase('pt-BR')).filter(Boolean)
  return items.sort().join('\n')
}
