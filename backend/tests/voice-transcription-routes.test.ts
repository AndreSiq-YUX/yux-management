import { createCipheriv, randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthStore, AuthUser } from '../src/auth/routes.js'
import type { AppEnv } from '../src/config/env.js'
import { buildServer } from '../src/server.js'

const organizationId = '00000000-0000-4000-8000-000000000001'
const providerId = '00000000-0000-4000-8000-000000000010'
const sessionCookie = 'yux_session=valid-session-token'
const encryptionKey = randomBytes(32)
const encryptionKeyB64 = encryptionKey.toString('base64')

const baseEnv: AppEnv = {
  NODE_ENV: 'test',
  PORT: 4000,
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/yux_test',
  REDIS_URL: 'redis://localhost:6379',
  SESSION_COOKIE_NAME: 'yux_session',
  SESSION_SECRET: 'test-secret-value-with-at-least-32-chars',
  CORS_ORIGIN: 'http://localhost:3000',
  MISSION_CONVERSATIONS_ENABLED: true,
  MISSION_CONVERSATIONS_TENANT_ALLOWLIST: organizationId,
  OPENAI_API_KEY: 'sk-env-openai-key',
  PROVIDER_SECRET_ENCRYPTION_KEY_B64: encryptionKeyB64,
}

type PoolScenario = {
  organizationIds?: string[]
  enabledModules?: string[]
  providerRow?: {
    id: string
    provider_type: string
    provider_key: string
    display_name: string
    environment: string
    status: string
    public_config: Record<string, unknown>
    secret_reference: string | null
    last_checked_at: string | null
    last_error: string | null
    is_default: boolean
    fallback_provider_id: string | null
    created_at: string
    updated_at: string
  } | null
  secretRow?: { ciphertext: string; nonce: string; auth_tag: string } | null
}

function encryptSecret(secret: string) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce)
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()])
  return {
    ciphertext: ciphertext.toString('base64'),
    nonce: nonce.toString('base64'),
    auth_tag: cipher.getAuthTag().toString('base64'),
  }
}

function createFakeAuthStore(user: AuthUser | null): AuthStore {
  return {
    async findActiveUserByEmail() { return null },
    async createSession() {},
    async deleteSession() {},
    async findUserBySession() { return user },
  }
}

function createFakePool(scenario: PoolScenario = {}) {
  const organizationIds = scenario.organizationIds ?? [organizationId]
  const enabledModules = scenario.enabledModules ?? ['action_engine']

  return {
    async query(sql: string) {
      if (sql.includes('FROM public.memberships')) {
        return { rows: organizationIds.map(id => ({ organization_id: id })) }
      }
      if (sql.includes('FROM public.contract_modules')) {
        return { rows: enabledModules.map(key => ({ module_key: key })) }
      }
      if (sql.includes('FROM public.platform_provider_connections')) {
        return { rows: scenario.providerRow ? [scenario.providerRow] : [] }
      }
      if (sql.includes('FROM public.platform_provider_secrets')) {
        return { rows: scenario.secretRow ? [scenario.secretRow] : [] }
      }
      return { rows: [] }
    },
    async end() {},
  }
}

function providerRow(overrides: Partial<NonNullable<PoolScenario['providerRow']>> = {}): NonNullable<PoolScenario['providerRow']> {
  return {
    id: providerId,
    provider_type: 'llm',
    provider_key: 'openai_direct',
    display_name: 'OpenAI Direct',
    environment: 'production',
    status: 'active',
    public_config: {},
    secret_reference: 'OPENAI_API_KEY',
    last_checked_at: null,
    last_error: null,
    is_default: true,
    fallback_provider_id: null,
    created_at: '2026-11-30T12:00:00Z',
    updated_at: '2026-11-30T12:00:00Z',
    ...overrides,
  }
}

const adminUser: AuthUser = {
  id: '00000000-0000-4000-8000-000000000101',
  email: 'admin@yux.local',
  name: 'Admin YUX',
  role: 'yux_admin',
}

const operatorUser: AuthUser = {
  id: '00000000-0000-4000-8000-000000000102',
  email: 'operator@yux.local',
  name: 'Operator YUX',
  role: 'yux_operator',
}

const clientAdminUser: AuthUser = {
  id: '00000000-0000-4000-8000-000000000103',
  email: 'client@acme.local',
  name: 'Client Admin',
  role: 'client_admin',
}

let app: FastifyInstance | undefined

async function createApp(options: {
  env?: Partial<AppEnv>
  user?: AuthUser | null
  pool?: PoolScenario
} = {}) {
  app = await buildServer(
    { ...baseEnv, ...options.env },
    {
      authStore: createFakeAuthStore(options.user === undefined ? adminUser : options.user),
      pool: createFakePool(options.pool) as never,
    },
  )
  return app
}

afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  await app?.close()
  app = undefined
})

describe('voice transcription routes', () => {
  it('rejects unauthenticated requests on both mission and strategy voice endpoints', async () => {
    const server = await createApp({ user: null })
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const missionRes = await server.inject({
      method: 'POST',
      url: `/api/action-engine/mission-conversations/voice-transcriptions?organizationId=${organizationId}`,
      headers: { 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })
    const strategyRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })

    expect(missionRes.statusCode).toBe(401)
    expect(strategyRes.statusCode).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('enforces RBAC on both strategy and mission voice routes', async () => {
    const server = await createApp({ user: clientAdminUser })
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const strategyRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })
    const missionRes = await server.inject({
      method: 'POST',
      url: `/api/action-engine/mission-conversations/voice-transcriptions?organizationId=${organizationId}`,
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })

    expect(strategyRes.statusCode).toBe(403)
    expect(missionRes.statusCode).toBe(403)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('halts before calling OpenAI when mission query is invalid or rollout is disabled', async () => {
    const server = await createApp({
      user: operatorUser,
      env: { MISSION_CONVERSATIONS_ENABLED: false },
    })
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const badQueryRes = await server.inject({
      method: 'POST',
      url: '/api/action-engine/mission-conversations/voice-transcriptions?organizationId=not-a-uuid',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })
    const disabledRes = await server.inject({
      method: 'POST',
      url: `/api/action-engine/mission-conversations/voice-transcriptions?organizationId=${organizationId}`,
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio-bytes'),
    })

    expect(badQueryRes.statusCode).toBe(400)
    expect(badQueryRes.json()).toEqual({ error: 'invalid_mission_conversation_query' })
    expect(disabledRes.statusCode).toBe(503)
    expect(disabledRes.json()).toEqual({ error: 'mission_conversations_disabled' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('transcribes audio via OpenAI gpt-transcribe with Portuguese language hint and matching file extension', async () => {
    const server = await createApp({ user: operatorUser })
    const capturedRequests: Array<{ url: string; auth: string | null; model: unknown; languages: unknown[]; fileName: string; fileType: string; size: number }> = []

    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const form = init?.body as FormData
      const file = form.get('file') as File
      const headers = new Headers(init?.headers)
      capturedRequests.push({
        url,
        auth: headers.get('Authorization'),
        model: form.get('model'),
        languages: form.getAll('languages[]'),
        fileName: file.name,
        fileType: file.type,
        size: file.size,
      })
      return new Response(JSON.stringify({ text: '  Quero lançar uma campanha de captação  ' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }))

    const missionRes = await server.inject({
      method: 'POST',
      url: `/api/action-engine/mission-conversations/voice-transcriptions?organizationId=${organizationId}`,
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm; codecs=opus' },
      payload: Buffer.from('fake-webm-audio'),
    })
    const strategyRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/mp4' },
      payload: Buffer.from('fake-mp4-audio'),
    })
    const oggRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/ogg;codecs=opus' },
      payload: Buffer.from('fake-ogg-audio'),
    })

    expect(missionRes.statusCode).toBe(200)
    expect(missionRes.json()).toEqual({ text: 'Quero lançar uma campanha de captação' })
    expect(strategyRes.statusCode).toBe(200)
    expect(oggRes.statusCode).toBe(200)

    expect(capturedRequests).toEqual([
      {
        url: 'https://api.openai.com/v1/audio/transcriptions',
        auth: 'Bearer sk-env-openai-key',
        model: 'gpt-transcribe',
        languages: ['pt'],
        fileName: 'voice.webm',
        fileType: 'audio/webm',
        size: Buffer.byteLength('fake-webm-audio'),
      },
      {
        url: 'https://api.openai.com/v1/audio/transcriptions',
        auth: 'Bearer sk-env-openai-key',
        model: 'gpt-transcribe',
        languages: ['pt'],
        fileName: 'voice.mp4',
        fileType: 'audio/mp4',
        size: Buffer.byteLength('fake-mp4-audio'),
      },
      {
        url: 'https://api.openai.com/v1/audio/transcriptions',
        auth: 'Bearer sk-env-openai-key',
        model: 'gpt-transcribe',
        languages: ['pt'],
        fileName: 'voice.ogg',
        fileType: 'audio/ogg',
        size: Buffer.byteLength('fake-ogg-audio'),
      },
    ])
  })

  it('prefers the decrypted platform openai_direct secret when active and blocks disabled or corrupted secrets', async () => {
    const serverWithSecret = await createApp({
      env: { OPENAI_API_KEY: 'sk-env-fallback' },
      pool: {
        providerRow: providerRow({ status: 'active' }),
        secretRow: encryptSecret('sk-db-platform-key'),
      },
    })
    let seenAuth: string | null = null
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      seenAuth = new Headers(init?.headers).get('Authorization')
      return new Response(JSON.stringify({ text: 'Texto transcrito' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }))

    const okRes = await serverWithSecret.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    expect(okRes.statusCode).toBe(200)
    expect(seenAuth).toBe('Bearer sk-db-platform-key')
    await serverWithSecret.close()

    const disabledServer = await createApp({
      env: { OPENAI_API_KEY: 'sk-env-fallback' },
      pool: { providerRow: providerRow({ status: 'disabled' }) },
    })
    const disabledRes = await disabledServer.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    expect(disabledRes.statusCode).toBe(503)
    expect(disabledRes.json()).toEqual({ error: 'voice_transcription_unavailable' })
    await disabledServer.close()

    const corruptedServer = await createApp({
      env: { OPENAI_API_KEY: 'sk-env-fallback' },
      pool: {
        providerRow: providerRow({ status: 'active' }),
        secretRow: { ciphertext: 'bad', nonce: 'bad', auth_tag: 'bad' },
      },
    })
    const corruptedRes = await corruptedServer.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    expect(corruptedRes.statusCode).toBe(503)
    expect(corruptedRes.json()).toEqual({ error: 'voice_transcription_unavailable' })
  })

  it('rejects unsupported content types, empty bodies, oversized bodies, and accepts audio above 1 MiB up to 4 MiB', async () => {
    const server = await createApp()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ text: 'Áudio longo' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })))

    const unsupportedRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'application/octet-stream' },
      payload: Buffer.from('raw-bytes'),
    })
    expect(unsupportedRes.statusCode).toBe(415)

    const unsupportedJsonRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'application/json' },
      payload: JSON.stringify({ audio: 'invalid' }),
    })
    expect(unsupportedJsonRes.statusCode).toBe(415)
    expect(unsupportedJsonRes.json()).toEqual({ error: 'unsupported_audio_format' })

    const emptyRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.alloc(0),
    })
    expect(emptyRes.statusCode).toBe(400)
    expect(emptyRes.json()).toEqual({ error: 'empty_audio' })

    const mediumAudio = Buffer.alloc(1.5 * 1024 * 1024, 1)
    const mediumRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: mediumAudio,
    })
    expect(mediumRes.statusCode).toBe(200)
    expect(mediumRes.json()).toEqual({ text: 'Áudio longo' })

    const oversizedAudio = Buffer.alloc(4 * 1024 * 1024 + 1, 1)
    const oversizedRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: oversizedAudio,
    })
    expect(oversizedRes.statusCode).toBe(413)
  })

  it('maps OpenAI errors, empty speech, missing API key, and network failures to safe API errors', async () => {
    const noKeyServer = await createApp({ env: { OPENAI_API_KEY: undefined } })
    const noKeyRes = await noKeyServer.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    expect(noKeyRes.statusCode).toBe(503)
    expect(noKeyRes.json()).toEqual({ error: 'voice_transcription_unavailable' })
    await noKeyServer.close()

    const server = await createApp()
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('bad audio', { status: 400 }))
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ text: '   ' }), { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockRejectedValueOnce(new Error('network down'))
    vi.stubGlobal('fetch', fetchMock)

    const invalidAudioRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    const upstreamFailureRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    const silentRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    const networkRes = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })

    expect(invalidAudioRes.statusCode).toBe(422)
    expect(invalidAudioRes.json()).toEqual({ error: 'invalid_audio' })
    expect(upstreamFailureRes.statusCode).toBe(502)
    expect(upstreamFailureRes.json()).toEqual({ error: 'voice_transcription_failed' })
    expect(silentRes.statusCode).toBe(422)
    expect(silentRes.json()).toEqual({ error: 'no_speech_detected' })
    expect(networkRes.statusCode).toBe(502)
    expect(networkRes.json()).toEqual({ error: 'voice_transcription_failed' })
  })

  it('enforces the 12 requests per minute rate limit', async () => {
    const server = await createApp()
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ text: 'ok' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })))

    for (let i = 0; i < 12; i += 1) {
      const res = await server.inject({
        method: 'POST',
        url: '/api/strategy-engine/voice-transcriptions',
        headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
        payload: Buffer.from('audio'),
      })
      expect(res.statusCode).toBe(200)
    }

    const throttled = await server.inject({
      method: 'POST',
      url: '/api/strategy-engine/voice-transcriptions',
      headers: { cookie: sessionCookie, 'content-type': 'audio/webm' },
      payload: Buffer.from('audio'),
    })
    expect(throttled.statusCode).toBe(429)
  })
})
