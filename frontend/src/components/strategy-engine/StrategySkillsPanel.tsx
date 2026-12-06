import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Eye, History, Link2, Plus, RefreshCw, RotateCcw, Save, Sparkles, Trash2, UploadCloud } from 'lucide-react'
import { strategyEngineService } from '@/services/strategyEngineService'
import type {
  ManagedStrategySkill,
  ManagedStrategySkillBinding,
  SkillLoadMode,
  StrategyAgentProfile,
  StrategySkillPreviewResult,
  StrategyVisibility,
} from '@/types/strategyEngine'

type Props = {
  profiles: StrategyAgentProfile[]
}

const KNOWN_MODULES = ['action_engine', 'strategy_admin', 'marketing_studio', 'omnichannel', 'radar']
const KNOWN_CHANNELS = ['web', 'whatsapp', 'instagram', 'email']
const KNOWN_TOOLS = [
  'load_skill',
  'inspect_crm_summary',
  'inspect_campaigns',
  'inspect_workspace_assets',
  'inspect_yux_catalog',
  'read_strategy_card',
  'search_strategy_knowledge',
  'search_customer_knowledge',
]

export function StrategySkillsPanel({ profiles }: Props) {
  const [skills, setSkills] = useState<ManagedStrategySkill[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [search, setSearch] = useState('')
  const [modeFilter, setModeFilter] = useState<'all' | SkillLoadMode>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editorTab, setEditorTab] = useState<'content' | 'bindings' | 'history' | 'preview'>('content')
  const [creatingNew, setCreatingNew] = useState(false)

  // Editor form state
  const [skillKey, setSkillKey] = useState('')
  const [name, setName] = useState('')
  const [summary, setSummary] = useState('')
  const [visibility, setVisibility] = useState<StrategyVisibility>('client_safe')
  const [defaultLoadMode, setDefaultLoadMode] = useState<SkillLoadMode>('on_demand')
  const [priority, setPriority] = useState(100)
  const [triggerHintsText, setTriggerHintsText] = useState('')
  const [allowedTools, setAllowedTools] = useState<string[]>([])
  const [instructionsMd, setInstructionsMd] = useState('')
  const [examplesMd, setExamplesMd] = useState('')
  const [outputGuidelines, setOutputGuidelines] = useState('')
  const [changeNote, setChangeNote] = useState('')
  const [bindings, setBindings] = useState<ManagedStrategySkillBinding[]>([])

  // Preview state
  const [previewProfile, setPreviewProfile] = useState('growth_strategist')
  const [previewModule, setPreviewModule] = useState('action_engine')
  const [previewChannel, setPreviewChannel] = useState('')
  const [previewQuery, setPreviewQuery] = useState('')
  const [previewResult, setPreviewResult] = useState<StrategySkillPreviewResult | null>(null)

  const profileOptions = useMemo(() => {
    const keys = new Set<string>([
      'growth_strategist',
      'mission_supervisor',
      'campaign_launch_specialist',
      'funnel_nurture_specialist',
      'marketing_strategist',
      'ai_sdr_comercial_1',
      'ai_closer',
      'support_assistant',
      'customer_growth_comercial_2',
      'revenue_recovery',
      'crm_controller',
      ...profiles.map(p => String(p.profileKey)),
    ])
    return [...keys].sort()
  }, [profiles])

  async function loadSkills(keepSelectionId?: string | null) {
    setLoading(true)
    try {
      const list = await strategyEngineService.listManagedSkills()
      setSkills(list)
      const nextId = keepSelectionId ?? selectedId ?? list[0]?.id ?? null
      setSelectedId(nextId)
      const chosen = list.find(s => s.id === nextId)
      if (chosen) hydrateForm(chosen)
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Não foi possível carregar as skills.' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadSkills()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function hydrateForm(skill: ManagedStrategySkill) {
    const active = skill.draftVersion ?? skill.publishedVersion
    setCreatingNew(false)
    setSkillKey(skill.skillKey)
    setName(skill.name)
    setSummary(active?.summary ?? skill.summary ?? '')
    setVisibility(skill.visibility)
    setDefaultLoadMode(skill.defaultLoadMode)
    setPriority(skill.priority)
    setTriggerHintsText((active?.triggerHints ?? skill.triggerHints ?? []).join(', '))
    setAllowedTools(skill.allowedToolKeys ?? [])
    setInstructionsMd(active?.instructionsMd ?? '')
    setExamplesMd(active?.examplesMd ?? '')
    setOutputGuidelines(active?.outputGuidelines ?? '')
    setChangeNote('')
    setBindings(skill.bindings.map(b => ({ ...b })))
  }

  function startNewSkill() {
    setCreatingNew(true)
    setSelectedId(null)
    setEditorTab('content')
    setSkillKey('')
    setName('')
    setSummary('')
    setVisibility('client_safe')
    setDefaultLoadMode('on_demand')
    setPriority(100)
    setTriggerHintsText('')
    setAllowedTools([])
    setInstructionsMd('# Nome da Skill\n\n## Quando usar\n- \n\n## Método\n1. \n\n## Anti-padrões\n- \n')
    setExamplesMd('')
    setOutputGuidelines('')
    setChangeNote('Criação inicial via Admin')
    setBindings([{ profileKey: 'growth_strategist', moduleKey: 'action_engine', loadMode: 'on_demand', priority: 100, status: 'active' }])
  }

  const selectedSkill = useMemo(
    () => skills.find(s => s.id === selectedId) ?? null,
    [skills, selectedId],
  )

  const filteredSkills = useMemo(() => {
    const q = search.trim().toLowerCase()
    return skills.filter(s => {
      if (modeFilter !== 'all' && s.defaultLoadMode !== modeFilter) return false
      if (!q) return true
      const haystack = [
        s.skillKey,
        s.name,
        s.summary,
        ...s.triggerHints,
        ...s.bindings.map(b => `${b.profileKey || ''} ${b.moduleKey || ''} ${b.channel || ''}`),
      ].join(' ').toLowerCase()
      return haystack.includes(q)
    })
  }, [skills, search, modeFilter])

  function parseHints(text: string): string[] {
    return text.split(',').map(s => s.trim()).filter(Boolean)
  }

  async function handleSaveDraft(publishImmediately = false) {
    setBusy(publishImmediately ? 'publish' : 'draft')
    setNotice(null)
    try {
      if (creatingNew) {
        const created = await strategyEngineService.createManagedSkill({
          skillKey: skillKey.trim(),
          name: name.trim(),
          summary: summary.trim(),
          visibility,
          defaultLoadMode,
          priority: Number(priority) || 100,
          triggerHints: parseHints(triggerHintsText),
          allowedToolKeys: allowedTools,
          instructionsMd,
          examplesMd,
          outputGuidelines,
          changeNote: changeNote.trim() || 'Criação via Admin',
          publishImmediately,
          bindings,
        })
        await loadSkills(created.id)
        setNotice({ ok: true, text: publishImmediately ? `Skill "${created.name}" criada e publicada.` : `Rascunho de "${created.name}" criado.` })
      } else if (selectedSkill) {
        const saved = await strategyEngineService.saveSkillDraft(selectedSkill.id, {
          name: name.trim(),
          summary: summary.trim(),
          visibility,
          defaultLoadMode,
          priority: Number(priority) || 100,
          triggerHints: parseHints(triggerHintsText),
          allowedToolKeys: allowedTools,
          instructionsMd,
          examplesMd,
          outputGuidelines,
          changeNote: changeNote.trim() || 'Atualização via Admin',
        })
        if (publishImmediately) {
          const published = await strategyEngineService.publishSkill(saved.id, {
            changeNote: changeNote.trim() || 'Publicação via Admin',
          })
          await loadSkills(published.id)
          setNotice({ ok: true, text: `Skill "${published.name}" publicada (v${published.publishedVersion?.versionNumber ?? '?'}).` })
        } else {
          await loadSkills(saved.id)
          setNotice({ ok: true, text: `Rascunho salvo para "${saved.name}". Publique para ativar nos agentes.` })
        }
      }
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao salvar skill.' })
    } finally {
      setBusy(null)
    }
  }

  async function handlePublishExistingDraft() {
    if (!selectedSkill) return
    setBusy('publish')
    setNotice(null)
    try {
      const published = await strategyEngineService.publishSkill(selectedSkill.id, {
        changeNote: changeNote.trim() || 'Publicação via Admin',
      })
      await loadSkills(published.id)
      setNotice({ ok: true, text: `Versão v${published.publishedVersion?.versionNumber ?? '?'} publicada para "${published.name}".` })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao publicar rascunho.' })
    } finally {
      setBusy(null)
    }
  }

  async function handleSaveBindings() {
    if (!selectedSkill) return
    setBusy('bindings')
    setNotice(null)
    try {
      const updated = await strategyEngineService.replaceSkillBindings(selectedSkill.id, bindings)
      await loadSkills(updated.id)
      setNotice({ ok: true, text: `Vínculos atualizados (${updated.bindings.length}) para "${updated.name}".` })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao atualizar vínculos.' })
    } finally {
      setBusy(null)
    }
  }

  async function handleRollback(versionId: string, versionNumber: number) {
    if (!selectedSkill) return
    if (!window.confirm(`Restaurar a versão v${versionNumber} como publicada para "${selectedSkill.name}"?`)) return
    setBusy('rollback')
    setNotice(null)
    try {
      const updated = await strategyEngineService.rollbackSkill(selectedSkill.id, versionId, `Rollback para v${versionNumber}`)
      await loadSkills(updated.id)
      setNotice({ ok: true, text: `Versão v${versionNumber} restaurada como ativa.` })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao restaurar versão.' })
    } finally {
      setBusy(null)
    }
  }

  async function handleSyncCore() {
    setBusy('sync')
    setNotice(null)
    try {
      const report = await strategyEngineService.syncCoreSkills()
      await loadSkills(selectedId)
      setNotice({
        ok: true,
        text: `Core Skills sincronizadas (${report.synced} processadas): ${report.updatedVersions} versão(ões) atualizada(s), ${report.bindingsUpserted} vínculo(s) aplicado(s), ${report.skippedAdminOverrides} editada(s) no Admin preservada(s).`,
      })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao sincronizar Core Skills.' })
    } finally {
      setBusy(null)
    }
  }

  async function handleReembedCards() {
    if (!window.confirm('Reindexar embeddings compostos de todos os cards aprovados desatualizados?')) return
    setBusy('reembed')
    setNotice(null)
    try {
      const result = await strategyEngineService.reembedStrategyCards({ dryRun: false })
      setNotice({
        ok: true,
        text: `Reindexação concluída: ${result.reembedded}/${result.totalCards} cards atualizados (${result.skippedUpToDate} já em dia, modelo ${result.model || 'padrão'}, ${result.tokens} tokens).`,
      })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao reindexar cards.' })
    } finally {
      setBusy(null)
    }
  }

  async function handleRunPreview() {
    setBusy('preview')
    setNotice(null)
    try {
      const result = await strategyEngineService.previewSkills({
        profileKey: previewProfile,
        moduleKey: previewModule || undefined,
        channel: previewChannel || undefined,
        query: previewQuery,
      })
      setPreviewResult(result)
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Falha ao gerar prévia.' })
    } finally {
      setBusy(null)
    }
  }

  function toggleTool(tool: string) {
    setAllowedTools(current => current.includes(tool) ? current.filter(t => t !== tool) : [...current, tool])
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-white p-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
            <Sparkles className="h-5 w-5 text-yux-600" aria-hidden="true" />
            Skills Híbridas dos Agentes (Git + Admin Versionado)
          </h2>
          <p className="text-sm text-gray-600">
            Gerencie skills procedurais para Action Engine, Estrategista Admin, Marketing Studio, WhatsApp (SDR/Closer/Suporte/Retenção) e Radar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={startNewSkill}
            className="inline-flex items-center gap-1.5 rounded-md bg-yux-600 px-3 py-2 text-sm font-semibold text-white hover:bg-yux-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nova Skill
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleSyncCore}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <UploadCloud className="h-4 w-4" aria-hidden="true" />
            {busy === 'sync' ? 'Sincronizando...' : 'Sincronizar Core Skills'}
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={handleReembedCards}
            className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            {busy === 'reembed' ? 'Reindexando...' : 'Reindexar RAG'}
          </button>
          <button
            type="button"
            onClick={() => setEditorTab('preview')}
            className="inline-flex items-center gap-1.5 rounded-md border border-yux-200 bg-yux-50 px-3 py-2 text-sm font-medium text-yux-700 hover:bg-yux-100"
          >
            <Eye className="h-4 w-4" aria-hidden="true" />
            Prévia Efetiva
          </button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-md border px-4 py-3 text-sm ${notice.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-800'}`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-[340px_1fr]">
        <aside className="space-y-3 rounded-lg border bg-white p-4">
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Filtrar por nome, agente, canal..."
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          />
          <div className="flex gap-1 text-xs">
            {(['all', 'always_on', 'on_demand'] as const).map(mode => (
              <button
                key={mode}
                type="button"
                onClick={() => setModeFilter(mode)}
                className={`rounded px-2.5 py-1 font-medium ${modeFilter === mode ? 'bg-yux-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
              >
                {mode === 'all' ? `Todas (${skills.length})` : mode === 'always_on' ? 'Always-On' : 'On-Demand'}
              </button>
            ))}
          </div>

          {loading ? (
            <p className="text-sm text-gray-500">Carregando skills...</p>
          ) : (
            <div className="max-h-[680px] space-y-2 overflow-y-auto pr-1">
              {filteredSkills.map(skill => {
                const isSelected = !creatingNew && skill.id === selectedId
                return (
                  <button
                    key={skill.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(skill.id)
                      hydrateForm(skill)
                      if (editorTab === 'preview') setEditorTab('content')
                    }}
                    className={`w-full rounded-md border p-3 text-left transition ${isSelected ? 'border-yux-600 bg-yux-50' : 'border-gray-200 hover:bg-gray-50'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-gray-900">{skill.name}</span>
                      <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium ${skill.defaultLoadMode === 'always_on' ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-700'}`}>
                        {skill.defaultLoadMode}
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-gray-500">{skill.skillKey}</div>
                    <p className="mt-1 line-clamp-2 text-xs text-gray-600">{skill.summary}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      {skill.publishedVersion && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800">
                          v{skill.publishedVersion.versionNumber} ativa
                        </span>
                      )}
                      {skill.draftVersion && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                          rascunho pendente
                        </span>
                      )}
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">
                        {skill.bindings.length} vínculo(s)
                      </span>
                      <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] text-gray-600">
                        {skill.sourceOrigin === 'git_seed' ? 'Git' : 'Admin'}
                      </span>
                    </div>
                  </button>
                )
              })}
              {!filteredSkills.length && <p className="text-sm text-gray-500">Nenhuma skill encontrada.</p>}
            </div>
          )}
        </aside>

        <section className="rounded-lg border bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditorTab('content')}
                className={`rounded-md px-3 py-1.5 text-sm font-medium ${editorTab === 'content' ? 'bg-yux-600 text-white' : 'bg-gray-100 text-gray-700'}`}
              >
                Conteúdo Markdown
              </button>
              {!creatingNew && selectedSkill && (
                <>
                  <button
                    type="button"
                    onClick={() => setEditorTab('bindings')}
                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium ${editorTab === 'bindings' ? 'bg-yux-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                  >
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Vínculos ({selectedSkill.bindings.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorTab('history')}
                    className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium ${editorTab === 'history' ? 'bg-yux-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    Versões ({selectedSkill.versions.length})
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setEditorTab('preview')}
                className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium ${editorTab === 'preview' ? 'bg-yux-600 text-white' : 'bg-gray-100 text-gray-700'}`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                Prévia Efetiva
              </button>
            </div>
          </div>

          {editorTab === 'content' && (creatingNew || selectedSkill) && (
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Chave da Skill (slug)</span>
                  <input
                    type="text"
                    disabled={!creatingNew}
                    value={skillKey}
                    onChange={e => setSkillKey(e.target.value)}
                    placeholder="ex: whatsapp-sdr-consultivo"
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-sm disabled:bg-gray-100"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Nome</span>
                  <input
                    type="text"
                    value={name}
                    onChange={e => setName(e.target.value)}
                    placeholder="Nome amigável da skill"
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="font-medium text-gray-700">Resumo curto (usado no índice Nível 1 para Progressive Disclosure)</span>
                <input
                  type="text"
                  value={summary}
                  onChange={e => setSummary(e.target.value)}
                  placeholder="Explique em 1-2 frases quando o agente deve acionar esta skill"
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </label>

              <div className="grid gap-3 md:grid-cols-3">
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Modo de carregamento padrão</span>
                  <select
                    value={defaultLoadMode}
                    onChange={e => setDefaultLoadMode(e.target.value as SkillLoadMode)}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="on_demand">on_demand (índice + load_skill)</option>
                    <option value="always_on">always_on (sempre no prompt)</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Visibilidade</span>
                  <select
                    value={visibility}
                    onChange={e => setVisibility(e.target.value as StrategyVisibility)}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="client_safe">client_safe</option>
                    <option value="internal_only">internal_only</option>
                  </select>
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Prioridade (menor = primeiro)</span>
                  <input
                    type="number"
                    value={priority}
                    onChange={e => setPriority(Number(e.target.value))}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="font-medium text-gray-700">Gatilhos / Palavras-chave (separados por vírgula)</span>
                <input
                  type="text"
                  value={triggerHintsText}
                  onChange={e => setTriggerHintsText(e.target.value)}
                  placeholder="funil, cac, ltv, tráfego pago, objeção preço"
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </label>

              <div className="space-y-1">
                <span className="text-sm font-medium text-gray-700">Ferramentas read-only associadas à skill</span>
                <div className="flex flex-wrap gap-2">
                  {KNOWN_TOOLS.map(tool => (
                    <label key={tool} className="inline-flex items-center gap-1.5 rounded border border-gray-200 px-2.5 py-1 text-xs">
                      <input
                        type="checkbox"
                        checked={allowedTools.includes(tool)}
                        onChange={() => toggleTool(tool)}
                      />
                      <span className="font-mono">{tool}</span>
                    </label>
                  ))}
                </div>
              </div>

              <label className="block text-sm">
                <span className="font-medium text-gray-700">Instruções da Skill (Markdown)</span>
                <textarea
                  rows={14}
                  value={instructionsMd}
                  onChange={e => setInstructionsMd(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 p-3 font-mono text-xs leading-relaxed"
                />
              </label>

              <div className="grid gap-3 md:grid-cols-2">
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Exemplos (opcional)</span>
                  <textarea
                    rows={4}
                    value={examplesMd}
                    onChange={e => setExamplesMd(e.target.value)}
                    className="mt-1 w-full rounded-md border border-gray-300 p-2 font-mono text-xs"
                  />
                </label>
                <label className="block text-sm">
                  <span className="font-medium text-gray-700">Diretrizes de saída (opcional)</span>
                  <textarea
                    rows={4}
                    value={outputGuidelines}
                    onChange={e => setOutputGuidelines(e.target.value)}
                    className="mt-1 w-full rounded-md border border-gray-300 p-2 font-mono text-xs"
                  />
                </label>
              </div>

              <label className="block text-sm">
                <span className="font-medium text-gray-700">Nota da alteração</span>
                <input
                  type="text"
                  value={changeNote}
                  onChange={e => setChangeNote(e.target.value)}
                  placeholder="Descreva brevemente o que mudou nesta versão"
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleSaveDraft(false)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {busy === 'draft' ? 'Salvando...' : 'Salvar Rascunho'}
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleSaveDraft(true)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-yux-600 px-4 py-2 text-sm font-semibold text-white hover:bg-yux-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {busy === 'publish' ? 'Publicando...' : 'Salvar e Publicar'}
                </button>
                {!creatingNew && selectedSkill?.draftVersion && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handlePublishExistingDraft()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Publicar Rascunho v{selectedSkill.draftVersion.versionNumber}
                  </button>
                )}
              </div>
            </div>
          )}

          {editorTab === 'bindings' && selectedSkill && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-gray-900">Vínculos da Skill: {selectedSkill.name}</h3>
                  <p className="text-xs text-gray-600">
                    Campos vazios funcionam como curinga. Para WhatsApp, prefira <code>always_on</code> (menor latência).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBindings(prev => [...prev, { profileKey: 'growth_strategist', moduleKey: null, channel: null, workflowKey: null, loadMode: 'on_demand', priority: 100, status: 'active' }])}
                  className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium hover:bg-gray-50"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Adicionar Vínculo
                </button>
              </div>

              <div className="space-y-3">
                {bindings.map((binding, idx) => (
                  <div key={idx} className="grid gap-2 rounded-md border border-gray-200 p-3 md:grid-cols-6">
                    <label className="text-xs">
                      <span className="font-medium text-gray-600">Perfil do Agente</span>
                      <select
                        value={binding.profileKey || ''}
                        onChange={e => setBindings(prev => prev.map((b, i) => i === idx ? { ...b, profileKey: e.target.value || null } : b))}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-xs"
                      >
                        <option value="">(Qualquer perfil)</option>
                        {profileOptions.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="font-medium text-gray-600">Módulo</span>
                      <select
                        value={binding.moduleKey || ''}
                        onChange={e => setBindings(prev => prev.map((b, i) => i === idx ? { ...b, moduleKey: e.target.value || null } : b))}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-xs"
                      >
                        <option value="">(Qualquer módulo)</option>
                        {KNOWN_MODULES.map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="font-medium text-gray-600">Canal</span>
                      <select
                        value={binding.channel || ''}
                        onChange={e => setBindings(prev => prev.map((b, i) => i === idx ? { ...b, channel: e.target.value || null } : b))}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-xs"
                      >
                        <option value="">(Qualquer canal)</option>
                        {KNOWN_CHANNELS.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="font-medium text-gray-600">Modo</span>
                      <select
                        value={binding.loadMode}
                        onChange={e => setBindings(prev => prev.map((b, i) => i === idx ? { ...b, loadMode: e.target.value as SkillLoadMode } : b))}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-xs"
                      >
                        <option value="on_demand">on_demand</option>
                        <option value="always_on">always_on</option>
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="font-medium text-gray-600">Prioridade</span>
                      <input
                        type="number"
                        value={binding.priority}
                        onChange={e => setBindings(prev => prev.map((b, i) => i === idx ? { ...b, priority: Number(e.target.value) || 100 } : b))}
                        className="mt-1 w-full rounded border border-gray-300 px-2 py-1.5 text-xs"
                      />
                    </label>
                    <div className="flex items-end justify-end">
                      <button
                        type="button"
                        onClick={() => setBindings(prev => prev.filter((_, i) => i !== idx))}
                        className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1.5 text-xs text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Remover
                      </button>
                    </div>
                  </div>
                ))}
                {!bindings.length && <p className="text-sm text-gray-500">Nenhum vínculo configurado para esta skill.</p>}
              </div>

              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleSaveBindings()}
                className="inline-flex items-center gap-1.5 rounded-md bg-yux-600 px-4 py-2 text-sm font-semibold text-white hover:bg-yux-700 disabled:opacity-50"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                {busy === 'bindings' ? 'Salvando vínculos...' : 'Salvar Vínculos'}
              </button>
            </div>
          )}

          {editorTab === 'history' && selectedSkill && (
            <div className="space-y-3">
              <h3 className="text-base font-semibold text-gray-900">Histórico Imutável de Versões</h3>
              {selectedSkill.versions.map(ver => (
                <div key={ver.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 p-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-gray-900">v{ver.versionNumber}</span>
                      <span className={`rounded px-2 py-0.5 text-xs font-medium ${ver.status === 'published' ? 'bg-emerald-100 text-emerald-800' : ver.status === 'draft' ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>
                        {ver.status}
                      </span>
                      <span className="text-xs text-gray-500">{ver.sourceOrigin}</span>
                    </div>
                    <p className="mt-1 text-xs text-gray-700">{ver.changeNote || ver.summary}</p>
                    <p className="font-mono text-[11px] text-gray-400">sha256: {ver.contentHash.slice(0, 16)}…</p>
                  </div>
                  {ver.id !== selectedSkill.currentVersionId && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleRollback(ver.id, ver.versionNumber)}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Restaurar v{ver.versionNumber}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {editorTab === 'preview' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Prévia Efetiva de Skills (Custo Zero de LLM)</h3>
                <p className="text-xs text-gray-600">
                  Simule exatamente quais skills entram em <code>always_on</code> e quais entram no índice Nível 1 (<code>on_demand</code>) para qualquer agente ou canal.
                </p>
              </div>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="text-sm">
                  <span className="font-medium text-gray-700">Perfil do Agente</span>
                  <select
                    value={previewProfile}
                    onChange={e => setPreviewProfile(e.target.value)}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    {profileOptions.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="font-medium text-gray-700">Módulo</span>
                  <select
                    value={previewModule}
                    onChange={e => setPreviewModule(e.target.value)}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="">(Nenhum)</option>
                    {KNOWN_MODULES.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>
                <label className="text-sm">
                  <span className="font-medium text-gray-700">Canal</span>
                  <select
                    value={previewChannel}
                    onChange={e => setPreviewChannel(e.target.value)}
                    className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="">(Qualquer)</option>
                    {KNOWN_CHANNELS.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              </div>
              <label className="block text-sm">
                <span className="font-medium text-gray-700">Mensagem de teste (opcional, para ver matching por gatilho)</span>
                <input
                  type="text"
                  value={previewQuery}
                  onChange={e => setPreviewQuery(e.target.value)}
                  placeholder="ex: Quero estruturar tráfego pago com R$ 3.000/mês e recuperar leads parados"
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </label>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleRunPreview()}
                className="inline-flex items-center gap-1.5 rounded-md bg-yux-600 px-4 py-2 text-sm font-semibold text-white hover:bg-yux-700 disabled:opacity-50"
              >
                <Eye className="h-4 w-4" aria-hidden="true" />
                {busy === 'preview' ? 'Calculando...' : 'Simular Skills Efetivas'}
              </button>

              {previewResult && (
                <div className="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-4 text-xs">
                  <div className="flex flex-wrap gap-3 font-medium text-gray-800">
                    <span>Total resolvidas: {previewResult.total_resolved ?? ((previewResult.always_on?.length ?? 0) + (previewResult.on_demand?.length ?? 0))}</span>
                    <span>Always-On: {previewResult.always_on?.length ?? 0}</span>
                    <span>On-Demand (Nível 1): {previewResult.on_demand?.length ?? 0}</span>
                  </div>
                  {previewResult.rendered_prompt_preview ? (
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border bg-white p-3 font-mono text-[11px] text-gray-800">
                      {previewResult.rendered_prompt_preview}
                    </pre>
                  ) : (
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border bg-white p-3 font-mono text-[11px] text-gray-800">
                      {JSON.stringify(previewResult, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          )}

          {editorTab !== 'preview' && !creatingNew && !selectedSkill && !loading && (
            <p className="text-sm text-gray-500">Selecione uma skill na lista ou clique em "Nova Skill" para começar.</p>
          )}
        </section>
      </div>
    </div>
  )
}
