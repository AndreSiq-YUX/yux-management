import { useEffect, useState } from 'react'
import { CalendarClock, Plus, Save, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { portalButtonClasses } from '@/components/portal-ui'
import {
  metaMarketingService,
  type MetaMarketingPublishingConnection,
} from '@/services/metaMarketingService'
import {
  socialOrganicService,
  type SocialChannel,
  type SocialMediaAssetItem,
  type SocialMediaFormat,
} from '@/services/socialOrganicService'
import { SocialPostPreviewSimulator } from './SocialPostPreviewSimulator'

export interface SocialPostComposerModalProps {
  open: boolean
  contractId: string
  onClose: () => void
  onSaved?: () => void
}

export function SocialPostComposerModal({
  open,
  contractId,
  onClose,
  onSaved,
}: SocialPostComposerModalProps) {
  const [connections, setConnections] = useState<MetaMarketingPublishingConnection[]>([])
  const [channel, setChannel] = useState<SocialChannel>('meta_instagram')
  const [connectionId, setConnectionId] = useState('')
  const [format, setFormat] = useState<SocialMediaFormat>('feed_image')
  const [title, setTitle] = useState('')
  const [caption, setCaption] = useState('')
  const [firstComment, setFirstComment] = useState('')
  const [mediaUrlInput, setMediaUrlInput] = useState('')
  const [mediaTypeInput, setMediaTypeInput] = useState<'image' | 'video'>('image')
  const [mediaAssets, setMediaAssets] = useState<SocialMediaAssetItem[]>([])
  const [startsAt, setStartsAt] = useState(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
    tomorrow.setMinutes(0, 0, 0)
    return tomorrow.toISOString().slice(0, 16)
  })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    void metaMarketingService
      .listConnections(contractId)
      .then(res => {
        setConnections(res.publishingConnections)
        const match = res.publishingConnections.find(c => c.provider === channel && c.status === 'connected')
        if (match) setConnectionId(match.id)
      })
      .catch(() => setConnections([]))
  }, [channel, contractId, open])

  if (!open) return null

  const filteredConnections = connections.filter(c => c.provider === channel)
  const activeConnection = filteredConnections.find(c => c.id === connectionId) ?? filteredConnections[0]

  const addMedia = () => {
    const clean = mediaUrlInput.trim()
    if (!clean) return
    setMediaAssets(prev => [...prev, { url: clean, mediaType: mediaTypeInput }])
    setMediaUrlInput('')
  }

  const submit = async (status: 'planned' | 'scheduled') => {
    if (!title.trim()) {
      toast.error('Informe um título interno para o post.')
      return
    }
    setSaving(true)
    try {
      await socialOrganicService.createPost({
        contractId,
        channel,
        publishingConnectionId: activeConnection?.id || null,
        format,
        title: title.trim(),
        caption,
        firstComment: firstComment.trim() || null,
        mediaAssets,
        startsAt: new Date(startsAt).toISOString(),
        status,
      })
      toast.success(status === 'scheduled' ? 'Post agendado no calendário.' : 'Rascunho salvo no calendário.')
      onSaved?.()
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Erro ao salvar post.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="social-composer-title"
    >
      <div className="max-h-[92vh] w-full max-w-6xl overflow-y-auto rounded-xl border border-yx-line bg-yx-surface p-6 text-yx-fg shadow-xl">
        <div className="flex items-center justify-between border-b border-yx-line pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-yx-blue">Social Orgânico · FB &amp; IG</p>
            <h2 id="social-composer-title" className="mt-0.5 font-display text-lg font-semibold">
              Criar, simular e agendar publicação
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar compositor"
            className="rounded-lg p-1.5 text-yx-fg-3 hover:bg-yx-surface-2 hover:text-yx-fg"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-5 grid gap-6 lg:grid-cols-2">
          {/* Left: Form */}
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-yx-fg-2">
                Rede social
                <select
                  value={channel}
                  onChange={e => setChannel(e.target.value as SocialChannel)}
                  className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-2 text-sm text-yx-fg"
                >
                  <option value="meta_instagram">Instagram Business</option>
                  <option value="meta_facebook">Página do Facebook</option>
                </select>
              </label>

              <label className="text-xs font-medium text-yx-fg-2">
                Formato
                <select
                  value={format}
                  onChange={e => setFormat(e.target.value as SocialMediaFormat)}
                  className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-2 text-sm text-yx-fg"
                >
                  <option value="feed_image">Imagem única (Feed)</option>
                  <option value="carousel">Carrossel (2 a 10 itens)</option>
                  <option value="reels">Reels / Vídeo vertical (9:16)</option>
                  <option value="story">Stories (9:16)</option>
                  {channel === 'meta_facebook' ? <option value="feed_text">Texto / Link</option> : null}
                </select>
              </label>
            </div>

            {filteredConnections.length > 0 ? (
              <label className="block text-xs font-medium text-yx-fg-2">
                Perfil conectado
                <select
                  value={connectionId}
                  onChange={e => setConnectionId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-2.5 py-2 text-sm text-yx-fg"
                >
                  {filteredConnections.map(conn => (
                    <option key={conn.id} value={conn.id}>
                      {conn.name} ({conn.status})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="block text-xs font-medium text-yx-fg-2">
              Título interno
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="Ex.: Carrossel educativo sobre diagnóstico"
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-3 py-2 text-sm text-yx-fg"
              />
            </label>

            <label className="block text-xs font-medium text-yx-fg-2">
              Legenda / Texto do post
              <textarea
                rows={5}
                value={caption}
                onChange={e => setCaption(e.target.value)}
                placeholder="Escreva a legenda do post..."
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-3 py-2 text-sm text-yx-fg"
              />
            </label>

            {channel === 'meta_instagram' ? (
              <label className="block text-xs font-medium text-yx-fg-2">
                Primeiro comentário (opcional — ideal para hashtags)
                <input
                  type="text"
                  value={firstComment}
                  onChange={e => setFirstComment(e.target.value)}
                  placeholder="#marketing #crescimento"
                  className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-3 py-2 text-sm text-yx-fg"
                />
              </label>
            ) : null}

            <div className="space-y-2 rounded-lg border border-yx-line p-3">
              <p className="text-xs font-semibold text-yx-fg">Mídias ({mediaAssets.length}/10)</p>
              <div className="flex flex-wrap gap-2">
                <select
                  value={mediaTypeInput}
                  onChange={e => setMediaTypeInput(e.target.value as 'image' | 'video')}
                  className="rounded-md border border-yx-line bg-yx-surface px-2 py-1.5 text-xs text-yx-fg"
                >
                  <option value="image">Imagem</option>
                  <option value="video">Vídeo</option>
                </select>
                <input
                  type="url"
                  value={mediaUrlInput}
                  onChange={e => setMediaUrlInput(e.target.value)}
                  placeholder="https://... URL pública da imagem ou vídeo"
                  className="min-w-[200px] flex-1 rounded-md border border-yx-line bg-yx-surface px-2.5 py-1.5 text-xs text-yx-fg"
                />
                <button type="button" onClick={addMedia} className={portalButtonClasses('ghost')}>
                  <Plus className="h-3.5 w-3.5" /> Adicionar
                </button>
              </div>
              {mediaAssets.length > 0 ? (
                <ul className="space-y-1 pt-1 text-xs">
                  {mediaAssets.map((item, idx) => (
                    <li key={`${item.url}-${idx}`} className="flex items-center justify-between gap-2 rounded bg-yx-surface-2 px-2.5 py-1">
                      <span className="truncate">{idx + 1}. [{item.mediaType}] {item.url}</span>
                      <button
                        type="button"
                        aria-label="Remover mídia"
                        onClick={() => setMediaAssets(prev => prev.filter((_, i) => i !== idx))}
                        className="text-red-500 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>

            <label className="block text-xs font-medium text-yx-fg-2">
              Data e hora planejada / agendada
              <input
                type="datetime-local"
                value={startsAt}
                onChange={e => setStartsAt(e.target.value)}
                className="mt-1 w-full rounded-md border border-yx-line bg-yx-surface px-3 py-2 text-sm text-yx-fg"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className={portalButtonClasses('ghost')}>
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit('planned')}
                className={portalButtonClasses('ghost')}
              >
                <Save className="h-4 w-4" /> Salvar rascunho
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void submit('scheduled')}
                className={portalButtonClasses('primary')}
              >
                <CalendarClock className="h-4 w-4" /> Agendar publicação
              </button>
            </div>
          </div>

          {/* Right: Multi-Device Preview Simulator */}
          <div>
            <SocialPostPreviewSimulator
              mode="organic"
              profileName={activeConnection?.name || 'Sua Empresa'}
              profileHandle={activeConnection?.username || 'suaempresa'}
              profileAvatarUrl={activeConnection?.avatarUrl || null}
              format={format}
              caption={caption}
              firstComment={firstComment}
              mediaAssets={mediaAssets}
              defaultSurface={
                channel === 'meta_facebook'
                  ? 'fb_mobile'
                  : format === 'reels'
                    ? 'ig_reels'
                    : format === 'story'
                      ? 'ig_story'
                      : 'ig_feed'
              }
            />
          </div>
        </div>
      </div>
    </div>
  )
}
