import type { Queryable } from './repository.js'

export type MissionBrandContext = {
  companyProfile: Record<string, unknown>
  brandRules: Record<string, unknown>
  provenance: { companyProfile: Provenance | null; brand: Provenance | null; contractRequired?: true }
}
type Provenance = { id: string; updatedAt: string }
type Row = Record<string, unknown>

const MAX_TEXT_LENGTH = 1200

/**
 * Company identity and brand rules maintained in Empresa, for mission planning.
 * Brand profiles belong to a contract, so another contract's profile is never
 * used as a fallback. Contacts and internal notes stay out of the model context.
 */
export async function getMissionBrandContext(
  db: Queryable, input: { organizationId: string; contractId?: string | null },
): Promise<MissionBrandContext> {
  const company = (await db.query<Row>(
    `SELECT id, updated_at, trade_name, legal_name, description, website_url, industry, business_models,
            positioning, differentiators, service_regions
     FROM public.organization_company_profiles WHERE organization_id = $1`,
    [input.organizationId],
  )).rows[0]
  const brand = input.contractId ? (await db.query<Row>(
    `SELECT id, updated_at, tone_of_voice, persona, brand_voice_summary, vocabulary_do, vocabulary_dont,
            forbidden_topics, priority_topics, visual_identity, visual_guidelines, compliance_notes
     FROM public.marketing_brand_profiles
     WHERE organization_id = $1 AND contract_id = $2 AND status = 'active'`,
    [input.organizationId, input.contractId],
  )).rows[0] : undefined
  return {
    companyProfile: contentOf(company),
    brandRules: contentOf(brand),
    provenance: {
      companyProfile: provenanceOf(company),
      brand: provenanceOf(brand),
      ...(input.contractId ? {} : { contractRequired: true as const }),
    },
  }
}

function contentOf(row?: Row): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row ?? {}).flatMap(([key, value]) => {
    if (key === 'id' || key === 'updated_at' || isEmpty(value)) return []
    if (typeof value !== 'string') return [[key, value]]
    // Descriptive texts are shortened; rules (lists and compliance notes) reach the agents in full.
    return [[key, key === 'compliance_notes' ? value.trim() : value.trim().slice(0, MAX_TEXT_LENGTH)]]
  }))
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string') return !value.trim()
  if (Array.isArray(value)) return value.length === 0
  return typeof value === 'object' && Object.keys(value).length === 0
}

function provenanceOf(row?: Row): Provenance | null {
  if (!row) return null
  const updatedAt = row.updated_at
  return { id: String(row.id), updatedAt: updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt) }
}
