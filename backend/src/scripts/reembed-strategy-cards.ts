import { loadEnv } from '../config/env.js'
import { createPool } from '../db/client.js'
import { runWithDatabaseRequestContext } from '../db/request-context.js'
import { reembedPublishedStrategyCards } from '../modules/strategy-engine/reembed.js'

const env = loadEnv()
const pool = createPool(env.DATABASE_URL)
const dryRun = process.argv.includes('--dry-run')

try {
  const result = await runWithDatabaseRequestContext(
    { role: 'yux_admin', organizationIds: [], serviceRole: 'api' },
    () => reembedPublishedStrategyCards(pool, env, { dryRun }),
  )
  console.log('[reembed-strategy-cards] completed:', JSON.stringify({ dryRun, ...result }))
} finally {
  await pool.end()
}
