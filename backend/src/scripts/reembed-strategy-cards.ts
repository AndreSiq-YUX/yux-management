import { loadEnv } from '../config/env.js'
import { createPool } from '../db/client.js'
import { reembedPublishedStrategyCards } from '../modules/strategy-engine/reembed.js'

const env = loadEnv()
const pool = createPool(env.DATABASE_URL)
const dryRun = process.argv.includes('--dry-run')

try {
  const result = await reembedPublishedStrategyCards(pool, env, { dryRun })
  console.log('[reembed-strategy-cards] completed:', JSON.stringify({ dryRun, ...result }))
} finally {
  await pool.end()
}
