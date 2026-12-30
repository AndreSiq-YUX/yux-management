import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  Monitor,
  Moon,
  MoreHorizontal,
  Send,
  Share2,
  Smartphone,
  Sun,
  ThumbsUp,
  Video,
} from 'lucide-react'
import type { SocialMediaAssetItem, SocialMediaFormat, SocialPreflightIssue } from '@/services/socialOrganicService'

export type PreviewSurface = 'ig_feed' | 'ig_reels' | 'ig_story' | 'fb_mobile' | 'fb_desktop'
export type PreviewDevice = 'iphone' | 'android' | 'desktop'

export interface SocialPostPreviewSimulatorProps {
  mode?: 'organic' | 'ad'
  profileName?: string
  profileHandle?: string
  profileAvatarUrl?: string | null
  format?: SocialMediaFormat
  caption: string
  firstComment?: string | null
  mediaAssets?: SocialMediaAssetItem[]
  adHeadline?: string
  adDescription?: string
  adCtaLabel?: string
  defaultSurface?: PreviewSurface
}

const SURFACE_LABELS: Record<PreviewSurface, string> = {
  ig_feed: 'IG Feed',
  ig_reels: 'IG Reels 9:16',
  ig_story: 'IG Stories',
  fb_mobile: 'FB Mobile',
  fb_desktop: 'FB Desktop',
}

export function computeClientPreflight(input: {
  surface: PreviewSurface
  format: SocialMediaFormat
  caption: string
  mediaAssets: SocialMediaAssetItem[]
}): SocialPreflightIssue[] {
  const issues: SocialPreflightIssue[] = []
  const isIg = input.surface.startsWith('ig_')
  const hashtags = input.caption.match(/#[\p{L}\p{N}_]+/gu) ?? []

  if (isIg) {
    if (input.caption.length > 2200) {
      issues.push({ severity: 'error', code: 'ig_caption_too_long', message: 'Legenda acima de 2.200 caracteres (limite do Instagram).' })
    }
    if (hashtags.length > 30) {
      issues.push({ severity: 'error', code: 'ig_hashtags_limit', message: `${hashtags.length} hashtags detectadas (máximo 30 no Instagram).` })
    } else if (hashtags.length > 10) {
      issues.push({ severity: 'warning', code: 'ig_hashtags_warn', message: `${hashtags.length} hashtags (recomenda-se até 10 para melhor alcance).` })
    }
    if (input.mediaAssets.length === 0) {
      issues.push({ severity: 'error', code: 'ig_missing_media', message: 'Instagram exige ao menos 1 imagem ou vídeo.' })
    }
    if (input.surface === 'ig_reels' && input.mediaAssets[0] && input.mediaAssets[0].mediaType !== 'video') {
      issues.push({ severity: 'warning', code: 'ig_reels_video', message: 'Reels funciona melhor com vídeo vertical 9:16.' })
    }
  } else if (input.caption.length > 63206) {
    issues.push({ severity: 'error', code: 'fb_caption_too_long', message: 'Texto acima do limite de 63.206 caracteres do Facebook.' })
  }

  if (input.format === 'carousel' && input.mediaAssets.length < 2) {
    issues.push({ severity: 'error', code: 'carousel_min', message: 'Carrossel precisa de pelo menos 2 mídias.' })
  }
  return issues
}

export function SocialPostPreviewSimulator({
  mode = 'organic',
  profileName = 'Sua Empresa',
  profileHandle = 'suaempresa',
  profileAvatarUrl = null,
  format = 'feed_image',
  caption,
  firstComment = null,
  mediaAssets = [],
  adHeadline = 'Solicite uma avaliação personalizada',
  adDescription = 'Atendimento rápido pelo WhatsApp',
  adCtaLabel = 'Saiba mais',
  defaultSurface = 'ig_feed',
}: SocialPostPreviewSimulatorProps) {
  const [surface, setSurface] = useState<PreviewSurface>(defaultSurface)
  const [device, setDevice] = useState<PreviewDevice>(defaultSurface === 'fb_desktop' ? 'desktop' : 'iphone')
  const [dark, setDark] = useState(false)
  const [showSafeZones, setShowSafeZones] = useState(true)
  const [expandedCaption, setExpandedCaption] = useState(false)
  const [slideIndex, setSlideIndex] = useState(0)

  const safeSlideIndex = Math.min(slideIndex, Math.max(0, mediaAssets.length - 1))
  const currentMedia = mediaAssets[safeSlideIndex] ?? null

  const preflightIssues = useMemo(
    () => computeClientPreflight({ surface, format, caption, mediaAssets }),
    [caption, format, mediaAssets, surface],
  )

  const isVerticalSurface = surface === 'ig_reels' || surface === 'ig_story'
  const frameWidth = surface === 'fb_desktop' || device === 'desktop'
    ? 'max-w-[520px]'
    : device === 'android'
      ? 'max-w-[330px]'
      : 'max-w-[360px]'

  const cardTheme = dark
    ? 'bg-neutral-950 text-neutral-100 border-neutral-800'
    : 'bg-white text-neutral-900 border-neutral-200'

  const mutedText = dark ? 'text-neutral-400' : 'text-neutral-500'
  const truncatedIg = !expandedCaption && caption.length > 125
  const visibleIgCaption = truncatedIg ? caption.slice(0, 125).trimEnd() : caption
  const truncatedFb = !expandedCaption && caption.length > 180
  const visibleFbCaption = truncatedFb ? caption.slice(0, 180).trimEnd() : caption

  const selectSurface = (next: PreviewSurface) => {
    setSurface(next)
    if (next === 'fb_desktop') setDevice('desktop')
    else if (device === 'desktop') setDevice('iphone')
  }

  return (
    <div className="space-y-3 rounded-xl border border-yx-line bg-yx-surface-2/40 p-4">
      {/* Controls bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {(Object.keys(SURFACE_LABELS) as PreviewSurface[]).map(key => (
            <button
              key={key}
              type="button"
              onClick={() => selectSurface(key)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                surface === key
                  ? 'border-yx-blue bg-yx-blue text-white'
                  : 'border-yx-line bg-yx-surface text-yx-fg-2 hover:border-yx-fg-3'
              }`}
            >
              {SURFACE_LABELS[key]}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {!isVerticalSurface && surface !== 'fb_desktop' ? (
            <div className="inline-flex rounded-md border border-yx-line bg-yx-surface p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setDevice('iphone')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${device === 'iphone' ? 'bg-yx-blue-soft text-yx-blue font-medium' : 'text-yx-fg-2'}`}
              >
                <Smartphone className="h-3 w-3" /> iPhone
              </button>
              <button
                type="button"
                onClick={() => setDevice('android')}
                className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${device === 'android' ? 'bg-yx-blue-soft text-yx-blue font-medium' : 'text-yx-fg-2'}`}
              >
                Android
              </button>
            </div>
          ) : surface === 'fb_desktop' ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-yx-line bg-yx-surface px-2 py-1 text-[11px] text-yx-fg-2">
              <Monitor className="h-3 w-3" /> Desktop Web
            </span>
          ) : null}

          {isVerticalSurface ? (
            <button
              type="button"
              onClick={() => setShowSafeZones(v => !v)}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                showSafeZones ? 'border-amber-500/40 bg-amber-500/15 text-amber-700' : 'border-yx-line bg-yx-surface text-yx-fg-2'
              }`}
            >
              <Eye className="h-3 w-3" /> Safe Zones
            </button>
          ) : null}

          <button
            type="button"
            aria-label={dark ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
            onClick={() => setDark(v => !v)}
            className="rounded-md border border-yx-line bg-yx-surface p-1.5 text-yx-fg-2 hover:text-yx-fg"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Simulated Device Frame */}
      <div className="flex justify-center py-2">
        {isVerticalSurface ? (
          <div
            className={`relative w-full ${frameWidth} aspect-[9/16] overflow-hidden rounded-[26px] border-4 border-neutral-900 bg-neutral-900 text-white shadow-lg`}
          >
            {/* Media backdrop */}
            {currentMedia ? (
              currentMedia.mediaType === 'video' ? (
                <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-b from-slate-800 via-slate-900 to-black p-6 text-center">
                  <Video className="h-10 w-10 text-white/70" />
                  <p className="mt-2 text-xs text-white/80">Prévia de vídeo vertical 9:16</p>
                  <p className="mt-1 max-w-full truncate text-[10px] text-white/50">{currentMedia.url}</p>
                </div>
              ) : (
                <img src={currentMedia.url} alt={currentMedia.altText || 'Preview'} className="h-full w-full object-cover" />
              )
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-indigo-950 via-slate-900 to-neutral-950 p-6 text-center">
                <ImageIcon className="h-10 w-10 text-white/40" />
                <p className="mt-2 text-xs text-white/70">Adicione uma mídia 9:16 para visualizar</p>
              </div>
            )}

            {/* Safe zones overlay */}
            {showSafeZones ? (
              <div aria-label="Grade de safe zones" className="pointer-events-none absolute inset-0">
                <div className="absolute inset-x-0 top-0 h-[14%] border-b border-dashed border-amber-400/80 bg-amber-500/20 px-3 pt-2 text-[10px] font-semibold text-amber-200">
                  Zona coberta (topo)
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[24%] border-t border-dashed border-amber-400/80 bg-amber-500/20 px-3 pt-1 text-[10px] font-semibold text-amber-200">
                  Zona coberta (legenda / CTA)
                </div>
                {surface === 'ig_reels' ? (
                  <div className="absolute bottom-[24%] right-0 top-[40%] w-[18%] border-l border-dashed border-amber-400/80 bg-amber-500/15" />
                ) : null}
              </div>
            ) : null}

            {/* Story top progress */}
            {surface === 'ig_story' ? (
              <div className="absolute inset-x-3 top-3 space-y-2">
                <div className="h-0.5 w-full rounded-full bg-white/30">
                  <div className="h-full w-1/2 rounded-full bg-white" />
                </div>
                <div className="flex items-center gap-2">
                  <div className="grid h-7 w-7 place-items-center rounded-full bg-white/20 text-xs font-bold">
                    {profileName.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="text-xs">
                    <p className="font-semibold leading-none">{profileHandle}</p>
                    <p className="mt-0.5 text-[10px] text-white/75">{mode === 'ad' ? 'Patrocinado' : 'Agora'}</p>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Reels right actions */}
                <div className="absolute bottom-20 right-3 flex flex-col items-center gap-4 text-[10px]">
                  <span className="flex flex-col items-center gap-0.5"><Heart className="h-5 w-5" /> 1,2k</span>
                  <span className="flex flex-col items-center gap-0.5"><MessageCircle className="h-5 w-5" /> 48</span>
                  <span className="flex flex-col items-center gap-0.5"><Send className="h-5 w-5" /> 96</span>
                </div>
                {/* Reels bottom profile + caption */}
                <div className="absolute inset-x-3 bottom-4 pr-12 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="grid h-7 w-7 place-items-center rounded-full bg-white/20 font-bold">
                      {profileName.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="font-semibold">@{profileHandle}</span>
                    {mode === 'ad' ? (
                      <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">Patrocinado</span>
                    ) : null}
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[11px] text-white/90">{caption || 'Sua legenda aparece aqui...'}</p>
                  {mode === 'ad' ? (
                    <div className="mt-2 rounded-md bg-blue-600 px-3 py-1.5 text-center text-xs font-semibold">
                      {adCtaLabel}
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>
        ) : surface === 'ig_feed' ? (
          <article className={`w-full ${frameWidth} overflow-hidden rounded-2xl border shadow-md ${cardTheme}`}>
            {/* IG Header */}
            <header className="flex items-center justify-between px-3 py-2.5">
              <div className="flex items-center gap-2.5">
                {profileAvatarUrl ? (
                  <img src={profileAvatarUrl} alt={profileName} className="h-8 w-8 rounded-full object-cover" />
                ) : (
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-tr from-amber-500 via-pink-500 to-purple-600 text-xs font-bold text-white">
                    {profileName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div>
                  <p className="text-xs font-semibold leading-tight">{profileHandle}</p>
                  {mode === 'ad' ? <p className={`text-[10px] ${mutedText}`}>Patrocinado</p> : null}
                </div>
              </div>
              <MoreHorizontal className={`h-4 w-4 ${mutedText}`} />
            </header>

            {/* Media area */}
            <div className="relative aspect-square w-full bg-neutral-100 dark:bg-neutral-900">
              {currentMedia ? (
                currentMedia.mediaType === 'video' ? (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-neutral-900 text-white">
                    <Video className="h-8 w-8 text-white/70" />
                    <span className="mt-1 text-xs text-white/70">Vídeo</span>
                  </div>
                ) : (
                  <img src={currentMedia.url} alt={currentMedia.altText || 'Preview'} className="h-full w-full object-cover" />
                )
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center text-neutral-400">
                  <ImageIcon className="h-8 w-8" />
                  <span className="mt-1 text-xs">Prévia da mídia (1:1 / 4:5)</span>
                </div>
              )}

              {mediaAssets.length > 1 ? (
                <>
                  <span className="absolute right-2.5 top-2.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white">
                    {safeSlideIndex + 1}/{mediaAssets.length}
                  </span>
                  {safeSlideIndex > 0 ? (
                    <button
                      type="button"
                      aria-label="Slide anterior"
                      onClick={() => setSlideIndex(i => Math.max(0, i - 1))}
                      className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-1 text-white"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                  ) : null}
                  {safeSlideIndex < mediaAssets.length - 1 ? (
                    <button
                      type="button"
                      aria-label="Próximo slide"
                      onClick={() => setSlideIndex(i => Math.min(mediaAssets.length - 1, i + 1))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/60 p-1 text-white"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  ) : null}
                </>
              ) : null}
            </div>

            {/* Ad CTA Strip */}
            {mode === 'ad' ? (
              <div className="flex items-center justify-between border-b border-neutral-200 px-3 py-2 text-xs font-semibold text-blue-600 dark:border-neutral-800 dark:text-blue-400">
                <span>{adCtaLabel}</span>
                <ChevronRight className="h-4 w-4" />
              </div>
            ) : null}

            {/* Action bar + Caption */}
            <div className="space-y-1.5 px-3 py-2.5 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Heart className="h-5 w-5" />
                  <MessageCircle className="h-5 w-5" />
                  <Send className="h-5 w-5" />
                </div>
                <Bookmark className="h-5 w-5" />
              </div>

              <p className="whitespace-pre-line leading-snug">
                <span className="mr-1.5 font-semibold">{profileHandle}</span>
                {visibleIgCaption || <span className={mutedText}>Sua legenda aparece aqui...</span>}
                {truncatedIg ? (
                  <button
                    type="button"
                    onClick={() => setExpandedCaption(true)}
                    className={`ml-1 font-medium ${mutedText}`}
                  >
                    ...mais
                  </button>
                ) : null}
              </p>

              {firstComment ? (
                <p className={`border-t pt-1.5 text-[11px] ${dark ? 'border-neutral-800' : 'border-neutral-100'} ${mutedText}`}>
                  <span className="mr-1 font-semibold text-yx-fg">1º comentário:</span>
                  {firstComment}
                </p>
              ) : null}
            </div>
          </article>
        ) : (
          /* Facebook Mobile & Desktop Feed */
          <article className={`w-full ${frameWidth} overflow-hidden rounded-xl border shadow-md ${cardTheme}`}>
            <header className="flex items-center justify-between px-3.5 py-3">
              <div className="flex items-center gap-2.5">
                {profileAvatarUrl ? (
                  <img src={profileAvatarUrl} alt={profileName} className="h-9 w-9 rounded-full object-cover" />
                ) : (
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-blue-600 text-xs font-bold text-white">
                    {profileName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div>
                  <p className="text-xs font-semibold leading-tight">{profileName}</p>
                  <p className={`text-[11px] ${mutedText}`}>
                    {mode === 'ad' ? 'Patrocinado · Público' : 'Agora · Público'}
                  </p>
                </div>
              </div>
              <MoreHorizontal className={`h-4 w-4 ${mutedText}`} />
            </header>

            <div className="px-3.5 pb-2.5 text-xs leading-relaxed">
              <p className="whitespace-pre-line">
                {visibleFbCaption || <span className={mutedText}>Escreva o texto do post para visualizar aqui...</span>}
                {truncatedFb ? (
                  <button
                    type="button"
                    onClick={() => setExpandedCaption(true)}
                    className="ml-1 font-semibold text-blue-600"
                  >
                    Ver mais
                  </button>
                ) : null}
              </p>
            </div>

            {currentMedia ? (
              <div className="relative aspect-[1.91/1] w-full bg-neutral-100 dark:bg-neutral-900">
                {currentMedia.mediaType === 'video' ? (
                  <div className="flex h-full w-full flex-col items-center justify-center bg-neutral-900 text-white">
                    <Video className="h-8 w-8 text-white/70" />
                    <span className="mt-1 text-xs">Vídeo Facebook</span>
                  </div>
                ) : (
                  <img src={currentMedia.url} alt={currentMedia.altText || 'Preview'} className="h-full w-full object-cover" />
                )}
                {mediaAssets.length > 1 ? (
                  <span className="absolute bottom-2 right-2 rounded bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
                    +{mediaAssets.length - 1} fotos
                  </span>
                ) : null}
              </div>
            ) : null}

            {mode === 'ad' ? (
              <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 ${dark ? 'bg-neutral-900' : 'bg-neutral-100'}`}>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold">{adHeadline}</p>
                  <p className={`truncate text-[11px] ${mutedText}`}>{adDescription}</p>
                </div>
                <span className="shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
                  {adCtaLabel}
                </span>
              </div>
            ) : null}

            <footer className={`grid grid-cols-3 border-t py-2 text-center text-xs ${dark ? 'border-neutral-800' : 'border-neutral-200'} ${mutedText}`}>
              <span className="inline-flex items-center justify-center gap-1"><ThumbsUp className="h-3.5 w-3.5" /> Curtir</span>
              <span className="inline-flex items-center justify-center gap-1"><MessageCircle className="h-3.5 w-3.5" /> Comentar</span>
              <span className="inline-flex items-center justify-center gap-1"><Share2 className="h-3.5 w-3.5" /> Compartilhar</span>
            </footer>
          </article>
        )}
      </div>

      {/* Real-time Preflight Validator */}
      <div className="rounded-lg border border-yx-line bg-yx-surface p-3 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-yx-fg">Validação técnica em tempo real</span>
          <span className="text-[11px] text-yx-fg-3">
            {caption.length} caracteres · {(caption.match(/#[\p{L}\p{N}_]+/gu) ?? []).length} hashtags
          </span>
        </div>
        {preflightIssues.length === 0 ? (
          <p className="mt-1.5 inline-flex items-center gap-1.5 text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Tudo certo para publicação nesta superfície.
          </p>
        ) : (
          <ul className="mt-1.5 space-y-1">
            {preflightIssues.map(issue => (
              <li
                key={issue.code}
                className={`flex items-start gap-1.5 ${
                  issue.severity === 'error' ? 'text-red-600' : 'text-amber-700'
                }`}
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{issue.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
