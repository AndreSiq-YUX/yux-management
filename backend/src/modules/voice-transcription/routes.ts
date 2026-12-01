import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { runWithDatabaseRequestContext } from '../../db/request-context.js'
import { getProviderConnectionByKey, loadPlatformProviderSecret } from '../platform/adminRepository.js'

const extensions = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/ogg': 'ogg',
}
const openAiBaseUrl = 'https://api.openai.com/v1'

type Options = {
  authorize: (request: FastifyRequest, reply: FastifyReply) => void | FastifyReply | Promise<void | FastifyReply>
}

export async function registerVoiceTranscriptionRoutes(app: FastifyInstance, { authorize }: Options) {
  app.addContentTypeParser(Object.keys(extensions), { parseAs: 'buffer' }, (_request, body, done) => done(null, body))

  app.post<{ Body: Buffer }>('/voice-transcriptions', {
    bodyLimit: 4 * 1024 * 1024,
    config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
    preHandler: async (request, reply) => authorize(request, reply),
  }, async (request, reply) => {
    const contentType = request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase()
    const extension = contentType && extensions[contentType as keyof typeof extensions]
    if (!extension) return reply.code(415).send({ error: 'unsupported_audio_format' })
    if (!Buffer.isBuffer(request.body) || !request.body.length) return reply.code(400).send({ error: 'empty_audio' })

    const apiKey = await resolveOpenAiKey(app)
    if (!apiKey) return reply.code(503).send({ error: 'voice_transcription_unavailable' })

    const form = new FormData()
    form.set('file', new Blob([Uint8Array.from(request.body)], { type: contentType }), `voice.${extension}`)
    form.set('model', 'gpt-transcribe')
    form.set('languages[]', 'pt')

    const disconnect = new AbortController()
    const onClose = () => {
      if (!reply.raw.writableEnded) disconnect.abort()
    }
    reply.raw.once('close', onClose)
    try {
      const response = await fetch(`${openAiBaseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        redirect: 'error',
        signal: AbortSignal.any([disconnect.signal, AbortSignal.timeout(40_000)]),
      })
      if (!response.ok) {
        await response.body?.cancel()
        request.log.warn({ providerStatus: response.status }, 'voice transcription provider rejected request')
        if (response.status === 400 || response.status === 422) {
          return reply.code(422).send({ error: 'invalid_audio' })
        }
        return reply.code(502).send({ error: 'voice_transcription_failed' })
      }
      const result: unknown = await response.json()
      const text = result && typeof result === 'object' && 'text' in result && typeof result.text === 'string'
        ? result.text.trim()
        : ''
      if (!text) return reply.code(422).send({ error: 'no_speech_detected' })
      return { text }
    } catch (error) {
      if (disconnect.signal.aborted) return reply
      request.log.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'voice transcription failed')
      return reply.code(502).send({ error: 'voice_transcription_failed' })
    } finally {
      reply.raw.off('close', onClose)
    }
  })
}

function resolveOpenAiKey(app: FastifyInstance) {
  // Access only the platform-owned credential, after the route checks the caller's permissions.
  return runWithDatabaseRequestContext({ role: 'yux_admin', organizationIds: [], serviceRole: 'api' }, async () => {
    const provider = await getProviderConnectionByKey(app.pg, 'openai_direct')
    if (provider && ['disabled', 'needs_reauth', 'failed'].includes(provider.status)) return undefined

    const configuredUrl = provider?.publicConfig.baseUrl
    if (provider && (!configuredUrl || String(configuredUrl).trim().replace(/\/$/, '') === openAiBaseUrl)) {
      const { PROVIDER_SECRET_ENCRYPTION_KEY_B64, SESSION_SECRET } = app.config
      const keyMaterial = PROVIDER_SECRET_ENCRYPTION_KEY_B64 ? `provider-key:${PROVIDER_SECRET_ENCRYPTION_KEY_B64}` : SESSION_SECRET
      try {
        const storedKey = await loadPlatformProviderSecret(app.pg, provider.id, 'api_key', keyMaterial)
        if (storedKey?.trim()) return storedKey.trim()
      } catch (error) {
        app.log.warn({ reason: error instanceof Error ? error.name : 'unknown' }, 'failed to decrypt openai_direct secret for voice transcription')
        return undefined
      }
    }

    return app.config.OPENAI_API_KEY?.trim() || undefined
  })
}
