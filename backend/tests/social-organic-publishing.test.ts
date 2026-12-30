import type pg from 'pg'
import { describe, expect, it } from 'vitest'
import {
  executeSocialPublishingAction,
  fetchFacebookPostInsightsV25,
  fetchInstagramAccountInsightsV25,
  fetchInstagramMediaInsightsV25,
} from '../src/lib/edge-compat/socialPublishingProvider.js'
import {
  MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION,
  MIN_TOTAL_POSTS_FOR_BEST_SLOTS,
  batchApproveAndSchedulePosts,
  cancelOrRescheduleCalendarPost,
  computeSocialContentHash,
  createScheduledSocialPost,
  dispatchDueSocialPosts,
  getSocialInsightsDashboard,
  validateSocialPostPreflight,
} from '../src/modules/social-organic/service.js'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function mockPool(query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>): Pick<pg.Pool, 'query'> {
  return { query } as unknown as Pick<pg.Pool, 'query'>
}

describe('Organic Social Publishing v25 & Scheduler (Phase 3)', () => {
  it('publishes Instagram Reels with async container polling + first comment on Graph API v25.0', async () => {
    const calls: string[] = []
    let pollCount = 0
    const fetcher: typeof fetch = async (input) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/ig_123/media') && !url.includes('media_publish')) {
        return jsonResponse({ id: 'container_reels_1' })
      }
      if (url.includes('/container_reels_1')) {
        pollCount += 1
        return jsonResponse({ status_code: pollCount === 1 ? 'IN_PROGRESS' : 'FINISHED' })
      }
      if (url.includes('/ig_123/media_publish')) {
        return jsonResponse({ id: 'ig_media_999', permalink: 'https://instagram.com/reel/abc' })
      }
      if (url.includes('/ig_media_999/comments')) {
        return jsonResponse({ id: 'comment_1' })
      }
      throw new Error(`Unexpected URL: ${url}`)
    }

    const result = await executeSocialPublishingAction({
      connection: { provider: 'meta_instagram', provider_asset_id: 'ig_123', provider_parent_asset_id: 'page_1' },
      content: {
        title: 'Reels Clínica',
        body: 'Confira 3 dicas rápidas!',
        social_format: 'reels',
        first_comment: '#saude #clinica',
        media_assets_json: [{ url: 'https://cdn.example.com/reels.mp4', mediaType: 'video' }],
      },
      run: { request_payload: {} },
      accessToken: 'page-token-secret',
      fetcher,
    })

    expect(result.providerPostId).toBe('ig_media_999')
    expect(pollCount).toBe(2)
    expect(calls.some(u => u.includes('/v25.0/ig_123/media'))).toBe(true)
    expect(calls.some(u => u.includes('/ig_media_999/comments'))).toBe(true)
  })

  it('publishes Instagram Carousel (child items -> CAROUSEL container -> poll -> publish) and Facebook multi-photo carousel', async () => {
    const igCalls: string[] = []
    const igFetcher: typeof fetch = async (input) => {
      const url = String(input)
      igCalls.push(url)
      if (url.includes('/ig_123/media_publish')) return jsonResponse({ id: 'ig_carousel_777' })
      if (url.includes('/ig_123/media')) return jsonResponse({ id: `c_${igCalls.length}` })
      return jsonResponse({ status_code: 'FINISHED' })
    }

    const igRes = await executeSocialPublishingAction({
      connection: { provider: 'meta_instagram', provider_asset_id: 'ig_123' },
      content: {
        title: 'Carrossel Educativo',
        body: 'Arraste para o lado!',
        social_format: 'carousel',
        media_assets_json: [
          { url: 'https://cdn.example.com/1.jpg', mediaType: 'image' },
          { url: 'https://cdn.example.com/2.jpg', mediaType: 'image' },
        ],
      },
      run: { request_payload: {} },
      accessToken: 'page-token',
      fetcher: igFetcher,
    })
    expect(igRes.providerPostId).toBe('ig_carousel_777')

    const fbCalls: string[] = []
    const fbFetcher: typeof fetch = async (input) => {
      const url = String(input)
      fbCalls.push(url)
      if (url.includes('/page_1/photos')) return jsonResponse({ id: `ph_${fbCalls.length}` })
      if (url.includes('/page_1/feed')) return jsonResponse({ id: 'page_1_post_888' })
      throw new Error(`Unexpected FB URL: ${url}`)
    }

    const fbRes = await executeSocialPublishingAction({
      connection: { provider: 'meta_facebook', provider_asset_id: 'page_1' },
      content: {
        title: 'Álbum Facebook',
        body: 'Veja o antes e depois!',
        social_format: 'carousel',
        media_assets_json: [
          { url: 'https://cdn.example.com/1.jpg', mediaType: 'image' },
          { url: 'https://cdn.example.com/2.jpg', mediaType: 'image' },
        ],
      },
      run: { request_payload: {} },
      accessToken: 'page-token',
      fetcher: fbFetcher,
    })
    expect(fbRes.providerPostId).toBe('page_1_post_888')
    expect(fbCalls.filter(u => u.includes('/photos'))).toHaveLength(2)
  })

  it('fetches Graph API v25 Instagram and Facebook Insights strictly without deprecated metrics', async () => {
    const requestedUrls: string[] = []
    const fetcher: typeof fetch = async (input) => {
      const url = String(input)
      requestedUrls.push(url)
      if (url.includes('/ig_media_1/insights')) {
        return jsonResponse({
          data: [
            { name: 'views', values: [{ value: 1500 }] },
            { name: 'reach', values: [{ value: 1100 }] },
            { name: 'likes', values: [{ value: 90 }] },
            { name: 'comments', values: [{ value: 12 }] },
            { name: 'shares', values: [{ value: 8 }] },
            { name: 'saved', values: [{ value: 30 }] },
            { name: 'total_interactions', values: [{ value: 140 }] },
          ],
        })
      }
      if (url.includes('/ig_acct_1/insights')) {
        return jsonResponse({
          data: [
            { name: 'views', total_value: { value: 9000 } },
            { name: 'reach', total_value: { value: 6200 } },
            { name: 'accounts_engaged', total_value: { value: 480 } },
            { name: 'total_interactions', total_value: { value: 720 } },
            { name: 'follows_and_unfollows', total_value: { value: 34 } },
          ],
        })
      }
      if (url.includes('/ig_acct_1?fields=followers_count')) {
        return jsonResponse({ followers_count: 14500 })
      }
      if (url.includes('/fb_post_1/insights')) {
        return jsonResponse({
          data: [
            { name: 'post_media_view', values: [{ value: 2400 }] },
            { name: 'post_total_media_view_unique', values: [{ value: 1850 }] },
            { name: 'post_reactions_by_type_total', values: [{ value: { like: 45, love: 10 } }] },
            { name: 'post_clicks', values: [{ value: 65 }] },
          ],
        })
      }
      throw new Error(`Unexpected URL: ${url}`)
    }

    const igMedia = await fetchInstagramMediaInsightsV25({ mediaId: 'ig_media_1', accessToken: 'tok', fetcher })
    expect(igMedia.views).toBe(1500)
    expect(igMedia.saved).toBe(30)

    const igAcct = await fetchInstagramAccountInsightsV25({ instagramAccountId: 'ig_acct_1', accessToken: 'tok', fetcher })
    expect(igAcct.followerCount).toBe(14500)
    expect(igAcct.accountsEngaged).toBe(480)

    const fbPost = await fetchFacebookPostInsightsV25({ postId: 'fb_post_1', accessToken: 'tok', fetcher })
    expect(fbPost.views).toBe(2400)
    expect(fbPost.reach).toBe(1850)
    expect(fbPost.likes).toBe(55)

    // Ensure ZERO deprecated metrics were queried anywhere!
    const combined = requestedUrls.join(' ')
    expect(combined).not.toContain('profile_views')
    expect(combined).not.toContain('website_clicks')
    expect(combined).not.toContain('post_impressions')
    expect(combined).not.toContain('metric=impressions')
  })

  it('validates preflight rules, enforces hash pinning on batch approval, and respects Kill Switch in dispatchDueSocialPosts', async () => {
    const preflight = validateSocialPostPreflight({
      channel: 'meta_instagram',
      format: 'feed_image',
      caption: 'Texto ' + Array.from({ length: 31 }, (_, i) => `#tag${i}`).join(' '),
      mediaAssets: [],
    })
    expect(preflight.valid).toBe(false)
    expect(preflight.issues.some(i => i.code === 'ig_hashtags_limit')).toBe(true)
    expect(preflight.issues.some(i => i.code === 'ig_missing_media')).toBe(true)

    const expectedHash = computeSocialContentHash({
      channel: 'meta_instagram',
      format: 'feed_image',
      caption: 'Original',
      mediaAssets: [{ url: 'https://cdn.example.com/a.jpg', mediaType: 'image' }],
    })
    const batchPool = mockPool(async (sql) => {
      if (sql.includes('SELECT id, status, content_hash')) {
        return { rows: [{ id: 'cal-1', status: 'planned', content_hash: expectedHash, content_item_id: 'cnt-1' }] }
      }
      return { rows: [] }
    })

    const mismatch = await batchApproveAndSchedulePosts(
      batchPool,
      { META_ORGANIC_PUBLISHING_ENABLED: true, META_GRAPH_VERSION: 'v25.0' },
      {
        organizationId: 'org-1',
        contractId: 'ctr-1',
        actorUserId: 'usr-1',
        items: [{ calendarItemId: 'cal-1', expectedContentHash: 'f'.repeat(64) }],
      },
    )
    expect(mismatch.approvedCount).toBe(0)
    expect(mismatch.rejected[0]?.reason).toBe('content_hash_mismatch')

    // Dispatch respects active organization kill switch!
    const enqueued: unknown[] = []
    const killPool = mockPool(async (sql) => {
      if (sql.includes('FROM public.editorial_calendar_items e')) {
        return {
          rows: [{
            id: 'cal-due-1',
            organization_id: 'org-1',
            client_id: 'cli-1',
            contract_id: 'ctr-1',
            content_item_id: 'cnt-1',
            channel: 'meta_instagram',
            publishing_connection_id: 'conn-1',
            content_hash: expectedHash,
            starts_at: new Date().toISOString(),
          }],
        }
      }
      if (sql.includes('FROM public.action_engine_kill_switches')) {
        return { rows: [{ id: 'kill-1' }] }
      }
      return { rows: [] }
    })

    const dispatchRes = await dispatchDueSocialPosts(
      killPool,
      { META_ORGANIC_PUBLISHING_ENABLED: true, META_GRAPH_VERSION: 'v25.0' },
      { add: async (name, data) => { enqueued.push({ name, data }); return { id: 'job-1' } } },
    )
    expect(dispatchRes.dispatched).toBe(0)
    expect(dispatchRes.blocked).toBe(1)
    expect(enqueued).toHaveLength(0)
  })

  it('persists carousel as carousel_text using real content_items columns (scheduled_at, no created_by) on create and reschedule', async () => {
    const executedSql: Array<{ sql: string; params?: unknown[] }> = []
    const pool = mockPool(async (sql, params) => {
      executedSql.push({ sql, params })
      if (sql.includes('INSERT INTO public.content_items')) {
        return { rows: [{ id: 'cnt-1' }] }
      }
      if (sql.includes('INSERT INTO public.editorial_calendar_items')) {
        return { rows: [{ id: 'cal-1' }] }
      }
      if (sql.includes('SELECT id, status, content_item_id')) {
        return { rows: [{ id: 'cal-1', status: 'scheduled', content_item_id: 'cnt-1' }] }
      }
      return { rows: [] }
    })

    await createScheduledSocialPost(
      pool,
      { META_ORGANIC_PUBLISHING_ENABLED: true, META_GRAPH_VERSION: 'v25.0' },
      {
        organizationId: 'org-1',
        clientId: 'cli-1',
        contractId: 'ctr-1',
        userId: 'usr-1',
        channel: 'meta_instagram',
        format: 'carousel',
        title: 'Carrossel 5 Passos',
        caption: 'Arraste para o lado',
        mediaAssets: [
          { url: 'https://cdn.example.com/1.jpg', mediaType: 'image' },
          { url: 'https://cdn.example.com/2.jpg', mediaType: 'image' },
        ],
        startsAt: '2026-12-31T14:00:00.000Z',
        status: 'scheduled',
      },
    )

    const insertContent = executedSql.find(q => q.sql.includes('INSERT INTO public.content_items'))
    expect(insertContent).toBeTruthy()
    expect(insertContent!.sql).toContain('scheduled_at')
    expect(insertContent!.sql).not.toContain('scheduled_for')
    expect(insertContent!.sql).not.toContain('created_by')
    expect(insertContent!.params?.[4]).toBe('carousel_text')

    await cancelOrRescheduleCalendarPost(pool, {
      organizationId: 'org-1',
      calendarItemId: 'cal-1',
      action: 'reschedule',
      nextStartsAt: '2027-01-02T15:00:00.000Z',
    })

    const updateContent = executedSql.find(q => q.sql.includes('UPDATE public.content_items'))
    expect(updateContent).toBeTruthy()
    expect(updateContent!.sql).toContain('scheduled_at')
    expect(updateContent!.sql).not.toContain('scheduled_for')
  })

  it('requires minimum sample size before recommending best posting slots', async () => {
    const lowSamplePool = mockPool(async (sql) => {
      if (sql.includes('WITH latest_snapshots')) {
        expect(sql).toContain('HAVING COUNT(DISTINCT ls.external_post_id) >= $4')
        return { rows: [{ day_of_week: 2, hour_of_day: 11, avg_engagement: '13.33', post_count: '1' }] }
      }
      if (sql.includes('FROM public.social_account_metrics_daily')) {
        return { rows: [{ total_views: '1200', total_reach: '900', total_accounts_engaged: '100', total_interactions: '120', latest_followers: '500', follows_delta: '10' }] }
      }
      if (sql.includes('FROM public.social_post_metrics_snapshots s')) {
        return {
          rows: [{
            external_post_id: 'only-1',
            provider: 'meta_instagram',
            title: 'Unico post',
            published_url: null,
            social_format: 'feed_image',
            views: 1200,
            reach: 900,
            likes: 80,
            comments: 10,
            shares: 5,
            saved: 25,
            total_interactions: 120,
            engagement_rate: '13.33',
            snapshot_at: '2026-12-30T10:00:00.000Z',
          }],
        }
      }
      return { rows: [] }
    })

    const lowRes = await getSocialInsightsDashboard(lowSamplePool, { organizationId: 'org-1', contractId: 'ctr-1', days: 30 })
    expect(lowRes.bestSlots).toEqual([])
    expect(lowRes.bestSlotsMeta.hasSufficientSample).toBe(false)
    expect(lowRes.bestSlotsMeta.totalMeasuredPosts).toBe(1)
    expect(lowRes.bestSlotsMeta.minTotalPostsRequired).toBe(MIN_TOTAL_POSTS_FOR_BEST_SLOTS)
    expect(lowRes.bestSlotsMeta.minPostsPerSlotRequired).toBe(MIN_POSTS_PER_SLOT_FOR_RECOMMENDATION)

    const enoughPosts = Array.from({ length: 12 }, (_, idx) => ({
      external_post_id: `post-${idx}`,
      provider: 'meta_instagram',
      title: `Post ${idx}`,
      published_url: null,
      social_format: 'reels',
      views: 2000,
      reach: 1500,
      likes: 90,
      comments: 10,
      shares: 10,
      saved: 20,
      total_interactions: 130,
      engagement_rate: '8.67',
      snapshot_at: '2026-12-30T10:00:00.000Z',
    }))
    const goodSamplePool = mockPool(async (sql) => {
      if (sql.includes('WITH latest_snapshots')) {
        return { rows: [{ day_of_week: 3, hour_of_day: 18, avg_engagement: '9.40', post_count: '4' }] }
      }
      if (sql.includes('FROM public.social_account_metrics_daily')) {
        return { rows: [{ total_views: '24000', total_reach: '18000', total_accounts_engaged: '1200', total_interactions: '1560', latest_followers: '500', follows_delta: '40' }] }
      }
      if (sql.includes('FROM public.social_post_metrics_snapshots s')) {
        return { rows: enoughPosts }
      }
      return { rows: [] }
    })

    const goodRes = await getSocialInsightsDashboard(goodSamplePool, { organizationId: 'org-1', contractId: 'ctr-1', days: 30 })
    expect(goodRes.bestSlotsMeta.hasSufficientSample).toBe(true)
    expect(goodRes.bestSlots).toHaveLength(1)
    expect(goodRes.bestSlots[0]?.postCount).toBe(4)
  })
})
