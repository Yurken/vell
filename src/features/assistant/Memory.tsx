import { useId, useState } from 'react'
import { BookOpenCheck, ChevronDown, ChevronUp, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react'
import type { AssistantMemory, EditProject, MemoryScope, Project, Source } from '../../shared/model'
import { Dialog, TaskPanel } from '../../shared/ui'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import {
  deleteMemory,
  maxMemoryLength,
  recallLabels,
  recallModes,
  saveMemory,
  type RecallMode,
  type rememberCommand,
} from './memories'
import type { Material } from './shared'
import { memoryPickerRows } from './materialPickerRows'
import { useMaterialCursor } from './useMaterialCursor'
import { useMemoryReview } from './useAgentWorkspace'
import { memoryWiki } from './memoryWiki'
import { memoryScopes, scopeName } from './memoryScope'
import { maxMemoryTriggers, maxTriggerLength, minTriggerLength } from './memoryTriggers'
import { memoryOrigins, originState, sameOrigins } from './memoryOrigin'
import { OriginEditor, OriginLinks } from './MemoryOriginPicker'
import type { Hit } from '../workspace/find'

export function MemoryScopePicker({
  value,
  onChange,
  compact,
}: {
  value?: MemoryScope
  onChange: (value: MemoryScope) => void
  compact?: boolean
}) {
  return (
    <select
      className={compact ? 'memory-scope' : 'field'}
      aria-label="记忆适用范围"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value as MemoryScope)}
    >
      {!value && (
        <option value="" disabled>
          选择范围
        </option>
      )}
      {memoryScopes.map((scope) => (
        <option key={scope} value={scope}>
          {scopeName(scope)}
        </option>
      ))}
    </select>
  )
}

export function MemoryCommandOptions({
  memory,
  change,
}: {
  memory: NonNullable<ReturnType<typeof rememberCommand>>
  change: (draft: string) => void
}) {
  const { scope, recall } = memory
  const hints = {
    always: '本地保存，后续对话发给模型',
    relevant: '本地保存，匹配关键词时发给模型',
    manual: '本地保存，手动勾选后发给模型',
  }
  return (
    <div>
      <div className="row wrap">
        {(recall !== 'manual' || !scope) && (
          <MemoryScopePicker compact value={scope} onChange={(value) => change(memory.withScope(value))} />
        )}
        <select
          className="memory-scope"
          aria-label="记忆使用方式"
          value={recall ?? ''}
          onChange={(e) => change(memory.withRecall(e.target.value as RecallMode))}
        >
          {!recall && (
            <option disabled value="">
              选择使用方式
            </option>
          )}
          {recallModes.map((mode) => (
            <option key={mode} value={mode}>
              {recallLabels[mode]}
            </option>
          ))}
        </select>
      </div>
      <p role="status" className="hint">
        {!scope ? '请先选择适用范围' : !recall ? '请先选择使用方式' : hints[recall]}
      </p>
    </div>
  )
}

type EditorProps = {
  project: Project
  edit: EditProject
  memory?: AssistantMemory
  initial?: string
  defaultRecall?: RecallMode
  onClose: () => void
  onChange?: (id: string) => void
}

export function MemoryEditor({
  project,
  edit,
  memory,
  initial,
  defaultRecall,
  onClose,
  onChange,
}: EditorProps) {
  const [text, setText] = useState(memory?.text ?? initial ?? '')
  const [recall, setRecall] = useState<RecallMode>(
    memory ? (memory.recall ?? 'manual') : (defaultRecall ?? 'manual'),
  )
  const [scope, setScope] = useState<MemoryScope>(memory?.scope ?? 'project')
  const [phrases, setPhrases] = useState(memory?.triggers?.join('\n') ?? '')
  const [expanded, setExpanded] = useState(!!memory?.triggers?.length)
  const triggerHint = useId()
  const triggers = phrases
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  const [origins, setOrigins] = useState(() => memoryOrigins(memory))
  const stale = origins.some((origin) => originState(project, origin).status !== 'current')
  const [issue, setIssue] = useState('')
  function save() {
    let id = ''
    try {
      edit((p) => {
        const changed = !sameOrigins(origins, memoryOrigins(memory))
        const sources =
          changed && origins.length
            ? origins.map((origin) => {
                const { status, quote } = originState(p, origin)
                if (status !== 'current') throw Error('记忆出处已变化，请逐一核对。')
                const ref = origin.kind === 'note' ? { noteId: origin.id } : { runId: origin.id }
                return { ...ref, sourceQuote: quote, sourceField: origin.range?.field }
              })
            : undefined
        const saved = saveMemory(p, {
          memoryId: memory?.id,
          updated: memory?.updated,
          text,
          recall,
          triggers: recall === 'relevant' ? triggers : undefined,
          scope,
          sources,
          unlinkSource: changed && !origins.length,
        })
        if (!saved.unchanged) id = saved.memoryId
      })
    } catch (error) {
      setIssue(error instanceof Error ? error.message : '保存记忆失败')
      return
    }
    if (id) onChange?.(id)
    onClose()
  }
  return (
    <TaskPanel title={memory ? '编辑项目记忆' : '存为项目记忆'} onClose={onClose}>
      <textarea
        className="field"
        rows={origins.length || (recall === 'relevant' && expanded) ? 4 : 7}
        data-focus
        aria-label="记忆内容"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setIssue('')
        }}
      />
      <OriginEditor
        project={project}
        origins={origins}
        onChange={(next) => {
          setOrigins(next)
          setIssue('')
        }}
      />
      <div className="segments wrap" role="group" aria-label="记忆使用方式">
        {recallModes.map((mode) => (
          <button
            key={mode}
            aria-pressed={recall === mode}
            onClick={() => {
              setRecall(mode)
              setIssue('')
            }}
          >
            {recallLabels[mode]}
          </button>
        ))}
      </div>
      {recall !== 'manual' && (
        <div className="row between wrap memory-settings">
          <label className="row pref-row">
            适用范围
            <MemoryScopePicker value={scope} onChange={setScope} />
          </label>
          {recall === 'relevant' && (
            <button
              className="ghost"
              aria-label="限定触发短语"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
            >
              限定触发短语{!expanded && !!triggers.length && ' · ' + triggers.length}
              {expanded ? <ChevronUp /> : <ChevronDown />}
            </button>
          )}
        </div>
      )}
      {recall === 'relevant' && expanded && (
        <div className="field-group memory-triggers">
          <textarea
            className="field"
            rows={2}
            aria-label="触发短语"
            aria-describedby={triggerHint}
            placeholder="例如，每批样本数"
            value={phrases}
            onChange={(e) => {
              setPhrases(e.target.value)
              setIssue('')
            }}
          />
          <p className="hint" id={triggerHint}>
            每行一个短语，每条 {minTriggerLength}–{maxTriggerLength} 个字符，最多 {maxMemoryTriggers}{' '}
            条。留空按正文匹配。
          </p>
        </div>
      )}
      <p className="hint">
        {stale && '核对出处后，以下设置才会生效。'}
        {memory?.origin && !origins.length && '保存后不再核对原出处。'}
        {memory?.paused && recall !== 'manual' && '本会话仍暂停自动使用。新对话按此设置生效。'}
        {!!memory?.triggers?.length && recall !== 'relevant' && '保存后将清除触发短语。'}
        {recall === 'manual'
          ? '仅在「本次资料」中勾选后使用。'
          : (scope === 'project' ? '在当前项目中，' : '仅在「' + scopeName(scope) + '」中，') +
            (recall === 'always'
              ? '每次普通对话'
              : triggers.length
                ? '问题含任一完整短语时才'
                : '问题匹配到关键词时') +
            '会将这条记忆发给所选模型。指定资料或关闭项目查阅时不自动使用。'}
      </p>
      {text.length > maxMemoryLength ? (
        <p role="alert">请将记忆精简到 10,000 个字符以内。</p>
      ) : (
        issue && <p role="alert">{issue}</p>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button
          className="btn primary"
          disabled={!text.trim() || text.length > maxMemoryLength}
          onClick={save}
        >
          保存记忆
        </button>
      </div>
    </TaskPanel>
  )
}

type PauseAction = (memory: AssistantMemory) => void

export function MemoryPauseButton({
  memory,
  label,
  onPause,
}: {
  memory: AssistantMemory
  label: string
  onPause: PauseAction
}) {
  const action = memory.paused ? '恢复本会话自动使用' : '暂停本会话自动使用'
  return (
    <ToolbarIcon label={action + ' ' + label} title={action} onClick={() => onPause(memory)}>
      {memory.paused ? <Play /> : <Pause />}
    </ToolbarIcon>
  )
}

type Props = {
  project: Project
  pick?: (hit: Hit) => void
  openSource?: (source: Source) => void
  edit: EditProject
  organize?: () => void
  onPause?: PauseAction
  shown?: boolean
  matches?: AssistantMemory[]
  planned?: AssistantMemory[]
  selected?: Material[]
  toggle?: (item: Material) => void
  invalidate: (id: string) => void
}

export function MemoryList({
  project,
  pick,
  openSource,
  edit,
  organize,
  selected,
  toggle,
  invalidate,
  onPause,
  shown = true,
  matches,
  planned,
}: Props) {
  const items = project.assistantMemories ?? []
  const [onlyMatched, filter] = useState(false)
  const [onlyPending, filterPending] = useState(false)
  const [draft, setDraft] = useState<{ memory?: AssistantMemory }>()
  const [deleting, setDeleting] = useState<AssistantMemory>()
  const [query, setQuery] = useState('')
  const [issue, setIssue] = useState('')
  const close = () => {
    setDeleting(undefined)
    setIssue('')
  }
  function remove() {
    if (!deleting) return
    try {
      edit((p) => {
        deleteMemory(p, deleting.id, deleting.updated)
      })
    } catch (error) {
      setIssue(error instanceof Error ? error.message : '删除记忆失败')
      return
    }
    invalidate(deleting.id)
    close()
  }
  const { conflicts, stale, pending } = useMemoryReview(project, shown)
  const rows = memoryPickerRows(shown ? items : [], selected ?? [], query, matches ?? planned, onlyMatched)
    .filter((row) => !onlyPending || !pending.size || pending.has(row.memory.id))
    .map((row) => ({
      ...row,
      disabled: !row.checked && stale.has(row.memory.id),
      metrics: conflicts.get(row.memory.id),
    }))
  const cursor = useMaterialCursor(shown && !!toggle, rows, (item) => toggle?.(item))
  if (!shown) return null
  return (
    <>
      <div className="row">
        <input
          type="search"
          data-focus
          className="field fill"
          aria-label="搜索项目记忆"
          placeholder="搜索项目记忆"
          value={query}
          ref={cursor.search}
          aria-controls={cursor.listId}
          aria-activedescendant={cursor.activeIndex >= 0 ? cursor.optionId(cursor.activeIndex) : undefined}
          onFocus={cursor.typing}
          onKeyDown={toggle ? cursor.keyDown : undefined}
          onChange={(e) => {
            cursor.reset()
            setQuery(e.target.value)
          }}
        />
        {organize && (
          <ToolbarIcon label={memoryWiki.name} onClick={organize}>
            <BookOpenCheck />
          </ToolbarIcon>
        )}
        <button className="btn" onClick={() => setDraft({})}>
          <Plus />
          新增记忆
        </button>
      </div>
      {!toggle && !!pending.size && (
        <div className="segments">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              aria-pressed={onlyPending === value}
              onClick={() => filterPending(value)}
            >
              {value ? '待核对 · ' + pending.size : '全部'}
            </button>
          ))}
        </div>
      )}
      {matches && !!items.length && (
        <div className="row between wrap">
          <div className="segments">
            {[false, true].map((matched) => (
              <button
                key={String(matched)}
                aria-pressed={onlyMatched === matched}
                onClick={() => {
                  cursor.reset()
                  filter(matched)
                  cursor.search.current?.focus()
                }}
              >
                {matched ? '本轮匹配 · ' + matches.length : '全部'}
              </button>
            ))}
          </div>
          <span className="muted">
            {selected?.length ? '仅带入勾选的记忆' : '附加资料时，记忆需手动勾选'}
          </span>
        </div>
      )}
      <div
        className="scroller results"
        id={cursor.listId}
        ref={cursor.list}
        onScroll={toggle ? cursor.remember : undefined}
      >
        {!rows.length && (
          <p className="muted">
            {!items.length
              ? '此项目尚未保存记忆'
              : onlyMatched && !matches?.length
                ? '没有匹配本轮任务的记忆'
                : '没有匹配的记忆'}
          </p>
        )}
        {rows.map(({ memory, label, rank, checked, disabled, metrics }, i) => (
          <div
            className={toggle ? 'list-row material-option' : 'list-row'}
            key={memory.id}
            aria-current={i === cursor.activeIndex ? 'location' : undefined}
            style={i === cursor.activeIndex ? { background: 'var(--chosen)' } : undefined}
          >
            <div className="fill">
              <label className="row">
                {toggle && (
                  <input
                    type="checkbox"
                    aria-label={label}
                    aria-describedby={metrics ? cursor.optionId(i) + '-review' : undefined}
                    id={cursor.optionId(i)}
                    checked={checked}
                    disabled={disabled}
                    onFocus={() => cursor.point(rows[i])}
                    onChange={() => {
                      cursor.point(rows[i])
                      toggle(rows[i].toggle)
                    }}
                  />
                )}
                <span className="fill">
                  <span className="muted">
                    {stale.has(memory.id) ? '暂停使用' : recallLabels[memory.recall ?? 'manual']}
                    {memory.recall && ' · ' + scopeName(memory.scope)}
                    {memory.paused && !stale.has(memory.id) && ' · 本会话已暂停'}
                    {!onlyMatched && rank !== undefined && (toggle ? ' · 本轮匹配' : ' · 本轮预计使用')}
                    {!toggle && checked && !stale.has(memory.id) && ' · 本轮已勾选'}
                  </span>
                  <span className="memory-content">{memory.text}</span>
                  {!!memory.triggers?.length && (
                    <span className="hint">触发短语 · {memory.triggers.join('、')}</span>
                  )}
                </span>
              </label>
              {metrics && (
                <p className="hint" id={cursor.optionId(i) + '-review'}>
                  <strong>{metrics.join('、')} 数值不一致</strong>
                  {toggle ? '，核对后可手动勾选。' : '，请核对后编辑或暂停。'}
                </p>
              )}
              {memory.origin && (
                <OriginLinks project={project} memory={memory} pick={pick} openSource={openSource} />
              )}
            </div>
            {onPause && memory.recall && !stale.has(memory.id) && (
              <MemoryPauseButton memory={memory} label={label} onPause={onPause} />
            )}
            <ToolbarIcon label={'编辑 ' + label} onClick={() => setDraft({ memory })}>
              <Pencil />
            </ToolbarIcon>
            <ToolbarIcon label={'删除 ' + label} onClick={() => setDeleting(memory)}>
              <Trash2 />
            </ToolbarIcon>
          </div>
        ))}
      </div>
      {draft && (
        <MemoryEditor
          project={project}
          edit={edit}
          memory={draft.memory}
          defaultRecall={toggle ? 'manual' : 'always'}
          onChange={(id) => {
            invalidate(id)
            cursor.reset()
            filter(false)
            filterPending(false)
            setQuery('')
          }}
          onClose={() => setDraft(undefined)}
        />
      )}
      {deleting && (
        <Dialog title="删除这条记忆？" onClose={close}>
          <p className="quote">{deleting.text}</p>
          {issue && <p role="alert">{issue}</p>}
          <p className="hint">
            <strong>删除后会从本次资料中一并移除。</strong>已保存的任务记录不会变更。
          </p>
          <div className="actions">
            <button className="btn" data-focus onClick={close}>
              取消
            </button>
            <button className="btn red" onClick={remove}>
              确认删除
            </button>
          </div>
        </Dialog>
      )}
    </>
  )
}

export function MemoryManager({
  project,
  pick,
  openSource,
  edit,
  organize,
  invalidate,
  onPause,
  onClose,
  selected,
  planned,
}: Pick<Props, 'project' | 'edit' | 'invalidate' | 'selected' | 'planned'> & {
  pick: (hit: Hit) => void
  openSource: (source: Source) => void
  organize: () => void
  onPause: PauseAction
  onClose: () => void
}) {
  return (
    <TaskPanel title="长期记忆" onClose={onClose}>
      <MemoryList
        project={project}
        organize={organize}
        pick={(hit) => {
          onClose()
          pick(hit)
        }}
        openSource={(source) => {
          onClose()
          openSource(source)
        }}
        edit={edit}
        invalidate={invalidate}
        onPause={onPause}
        selected={selected}
        planned={planned}
      />
      <p className="hint">
        {project.assistantMemories?.length
          ? '记忆仅限当前项目，暂停仅限本会话。出处变化后需重新核对。数值有分歧时不会自动使用，可在「本次资料」中手动勾选。'
          : '在对话框输入「记住：」可直接保存项目记忆，供后续对话使用。'}
      </p>
    </TaskPanel>
  )
}
