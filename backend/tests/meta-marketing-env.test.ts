import { describe, expect, it } from 'vitest'
import { loadEnv } from '../src/config/env.js'

const baseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://localhost:5432/yux_test',
  SESSION_SECRET: '0123456789abcdef0123456789abcdef',
}

describe('Meta Marketing & Organic Social isolated env configuration', () => {
  it('keeps WhatsApp Meta env vars isolated from Meta Marketing & Social env vars', () => {
    const env = loadEnv({
      ...baseEnv,
      META_APP_ID: '28325415990443440',
      META_APP_SECRET: 'whatsapp-secret',
      META_MARKETING_OAUTH_REDIRECT_URI: 'https://hub.yux.com.br/oauth/meta/callback',
      META_MARKETING_APP_ID: '999999999999999',
      META_MARKETING_APP_SECRET: 'marketing-secret',
      META_MARKETING_ADS_REDIRECT_URI: 'https://hub.yux.com.br/oauth/meta-marketing/callback',
      META_MARKETING_LOGIN_CONFIG_ID: 'cfg_123456',
      META_MARKETING_OAUTH_ENABLED: 'false',
      META_ORGANIC_PUBLISHING_ENABLED: 'false',
      META_ADS_LIVE_MUTATIONS_ENABLED: 'false',
      MARKETING_AUTONOMY_V2_ENABLED: 'false',
    })

    expect(env.META_APP_ID).toBe('28325415990443440')
    expect(env.META_MARKETING_OAUTH_REDIRECT_URI).toBe('https://hub.yux.com.br/oauth/meta/callback')
    expect(env.META_MARKETING_APP_ID).toBe('999999999999999')
    expect(env.META_MARKETING_APP_SECRET).toBe('marketing-secret')
    expect(env.META_MARKETING_ADS_REDIRECT_URI).toBe('https://hub.yux.com.br/oauth/meta-marketing/callback')
    expect(env.META_MARKETING_LOGIN_CONFIG_ID).toBe('cfg_123456')
    expect(env.META_MARKETING_OAUTH_ENABLED).toBe(false)
    expect(env.META_ORGANIC_PUBLISHING_ENABLED).toBe(false)
    expect(env.META_ADS_LIVE_MUTATIONS_ENABLED).toBe(false)
    expect(env.MARKETING_AUTONOMY_V2_ENABLED).toBe(false)
  })

  it('treats empty Meta Marketing env vars as undefined without breaking defaults', () => {
    const env = loadEnv({
      ...baseEnv,
      META_MARKETING_APP_ID: '',
      META_MARKETING_APP_SECRET: '   ',
      META_MARKETING_ADS_REDIRECT_URI: '',
      META_MARKETING_LOGIN_CONFIG_ID: '',
    })

    expect(env.META_MARKETING_APP_ID).toBeUndefined()
    expect(env.META_MARKETING_APP_SECRET).toBeUndefined()
    expect(env.META_MARKETING_ADS_REDIRECT_URI).toBeUndefined()
    expect(env.META_MARKETING_LOGIN_CONFIG_ID).toBeUndefined()
    expect(env.META_MARKETING_OAUTH_ENABLED).toBeUndefined()
  })
})
