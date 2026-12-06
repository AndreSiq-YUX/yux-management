import { loadEnv } from '../config/env.js'
import { createPool } from '../db/client.js'
import { syncCoreSkills } from '../modules/strategy-engine/skills-sync.js'

const env = loadEnv()
const pool = createPool(env.DATABASE_URL)

try {
  const result = await syncCoreSkills(pool)
  console.log('[sync-core-skills] completed:', JSON.stringify(result))
} finally {
  await pool.end()
}
