import { loadEnv } from '../config/env.js'
import { createPool } from '../db/client.js'
import { runWithDatabaseRequestContext } from '../db/request-context.js'
import { reportLegacyStudioBrand } from '../modules/marketing-studio/legacy-brand-report.js'

const pool = createPool(loadEnv().DATABASE_URL)

try {
  const findings = await runWithDatabaseRequestContext(
    { role: 'yux_admin', organizationIds: [], serviceRole: 'api' },
    () => reportLegacyStudioBrand(pool),
  )
  console.log(JSON.stringify({ contracts: findings.length, findings }, null, 2))
} finally {
  await pool.end()
}
