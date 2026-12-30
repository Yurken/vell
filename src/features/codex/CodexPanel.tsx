import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  ArrowUp,
  Brain,
  ClipboardPaste,
  FilePlus,
  FolderOpen,
  FolderSync,
  GitBranch,
  Hand,
  History,
  Laptop,
  Lock,
  Plus,
  Settings,
  Square,
  SquarePen,
  Unlink,
  X,
} from 'lucide-react'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { Dialog, HelpDetails, WarningNote } from '../../shared/ui'
import type { Project } from '../../shared/model'
import type { Assistant } from '../assistant/useAssistant'
import { ChatImages } from '../assistant/ChatImages'
import { ContextMeter } from '../assistant/ContextMeter'
import { imagePrompt } from '../assistant/useImagePaste'
import { useExperimentDirectory } from '../experiments/useExperimentDirectory'
import type { RunInput } from '../experiments/shared'
import type { Hit } from '../workspace/shared'
import { clearDraft, confirmPanel, useRightAssistant } from './session'
import { message } from './chat'
import { Dictation } from './Dictation'
import { useChat } from './useChat'
import { ConfirmAction, Recent, Transcript } from './Conversation'
import './codex.css'

type Props = {
  project: Project
  panelVisible: boolean
  assistant: Assistant
  record: (r: RunInput) => void
  pick: (hit: Hit) => void
}

type Sheet = 'settings' | 'model' | 'permission' | 'add' | 'review'
const titles = {
  settings: 'Codex 设置',
  model: '模型与推理',
  permission: '运行权限',
  add: '添加上下文',
  review: '带入 Codex',
}
const strength: Record<string, string> = {
  none: '无',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
  ultra: '超高',
  persistent: '持续',
}

export default function CodexPanel(props: Props) {
  const local = useExperimentDirectory(props.project.id)
  return <Panel {...props} key={props.project.id} local={local} />
}
function Panel({
  project: p,
  panelVisible,
  assistant: a,
  pick,
  record,
  local,
}: Props & { local: ReturnType<typeof useExperimentDirectory> }) {
  const dir = local.directory
  const directoryLabel = dir?.automatic ? p.name + ' · ' + dir.name : dir?.name
  const c = useChat(p, dir)
  const { port, draft } = useRightAssistant()
  const [sheet, setSheet] = useState<Sheet>()
  const [review, setReview] = useState('')
  const [usingDraft, setUsingDraft] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const story = c.thread || c.rows.length > 0
  const visible = panelVisible && a.mode === 'assist'
  const model = c.history.models.find((m) => m.id === (c.model || c.currentModel))
  const handoff =
    draft?.prompt ??
    [
      a.prompt,
      a.context && [a.pageLabel, a.context].join('\n'),
      ...a.materials.filter((item) => !item.image).map((item) => [item.label, item.text].join('\n')),
    ]
      .filter(Boolean)
      .join('\n\n')
      .trim()
  const close = () => setSheet(undefined)
  useLayoutEffect(() => {
    function clear() {
      setReview('')
      setSheet(undefined)
    }
    window.addEventListener('vell-cover', clear)
    return () => window.removeEventListener('vell-cover', clear)
  }, [])
  useLayoutEffect(() => {
    const node = input.current
    if (!node || !visible) return
    node.style.height = 'auto'
    node.style.height = node.scrollHeight + 'px'
  }, [c.prompt, visible])
  function bring(text: string, fromDraft = false) {
    setUsingDraft(fromDraft)
    setReview(text)
    setSheet('review')
  }
  async function add(file: File) {
    try {
      if (file.size > 128 * 1024) throw Error('请选择小于 128 KB 的文本文件。')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!text.trim() || text.includes('\0')) throw Error('请选择非空文本文件。')
      if (!document.documentElement.dataset.vellLocked) bring(file.name + '\n' + text)
    } catch (e) {
      close()
      c.setError(e instanceof TypeError ? '请选择 UTF-8 文本文件。' : message(e))
    }
  }
  function bind() {
    if (local.busy || c.sending) return
    close()
    void local.perform('bind')
  }
  function save(text: string) {
    if (text.length > 10000) return c.setError('回复超过 10,000 个字符，请缩短后再记录。')
    record({ name: '', config: '', result: text, log: '', status: '已记录' })
  }
  function switchTo(mode: 'stop' | 'vell') {
    close()
    void confirmPanel(p, mode).catch((e) => c.setError(message(e)))
  }
  function send() {
    if (!dir) {
      bind()
      return
    }
    void c.send()
  }
  const settings = sheet === 'settings'
  return (
    <section className="codex-panel" aria-label="Codex 聊天" hidden={!visible}>
      <header className="row cx-bar">
        <span className="fill cut">{c.all ? '历史对话' : c.thread?.title || '聊天'}</span>
        <ToolbarIcon
          label="Codex 对话记录"
          disabled={c.sending}
          aria-expanded={c.all}
          onClick={() => {
            if (!c.all) void c.refresh()
            c.setAll(!c.all)
          }}
        >
          <History />
        </ToolbarIcon>
        <ToolbarIcon label="Codex 设置" onClick={() => setSheet('settings')}>
          <Settings />
        </ToolbarIcon>
        <ToolbarIcon
          label="新建 Codex 对话"
          disabled={c.busy}
          onClick={() => {
            c.newChat()
            input.current?.focus()
          }}
        >
          <SquarePen />
        </ToolbarIcon>
      </header>
      {c.all || !story ? <Recent chat={c} bound={!!dir} /> : <Transcript chat={c} save={save} />}
      <ConfirmAction chat={c} />
      {(c.error || local.error) && (
        <div className="cx-error row" role="alert">
          <span className="fill">{c.error || local.error}</span>
          {c.error && (
            <ToolbarIcon label="关闭提示" onClick={() => c.setError('')}>
              <X />
            </ToolbarIcon>
          )}
        </div>
      )}
      {handoff && (
        <div className="row cx-handoff">
          <span className="fill cut muted">
            {draft?.origin ?? 'Vell'} · {handoff}
          </span>
          <button className="ghost" onClick={() => bring(handoff, !!draft)}>
            <ClipboardPaste />
            核对草稿
          </button>
          {draft && (
            <ToolbarIcon label="清除交接草稿" onClick={clearDraft}>
              <X />
            </ToolbarIcon>
          )}
        </div>
      )}
      <div className="row cx-environment">
        <ToolbarText
          className="cx-laptop"
          title={dir ? '本机工作目录 · ' + directoryLabel : '关联本机代码目录'}
          aria-label={dir ? '本机工作目录 ' + directoryLabel : '关联本机代码目录'}
          disabled={local.busy}
          onClick={() => (dir ? setSheet('settings') : bind())}
        >
          <Laptop />
          <span className="cut">{directoryLabel ?? (local.busy ? '正在读取…' : '关联本机代码目录')}</span>
        </ToolbarText>
        <span className="fill" />
        {dir && (
          <ToolbarIcon
            label="查看 Git 仓库"
            onClick={() => pick({ tab: 'git', title: 'Git 仓库', category: '模块' })}
          >
            <GitBranch />
          </ToolbarIcon>
        )}
      </div>
      <div className="cx-composer" aria-busy={c.paste.reading}>
        <ChatImages images={c.images} remove={c.removeImage} />
        {c.paste.reading && (
          <span role="status" className="muted">
            正在读取图片…
          </span>
        )}
        <textarea
          aria-label="发给 Codex"
          placeholder={c.images.length ? imagePrompt : '随心输入'}
          ref={input}
          rows={2}
          value={c.prompt}
          maxLength={120000}
          onPaste={c.paste.onPaste}
          onChange={(e) => c.edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.stopPropagation()
              if (c.canSend && !local.busy) send()
            }
          }}
        />
        <div className="row cx-controls">
          <ToolbarIcon label="添加上下文" onClick={() => setSheet('add')}>
            <Plus />
          </ToolbarIcon>
          <ToolbarIcon
            label={'运行权限 · ' + (c.readOnly ? '只读' : '工作区写入')}
            onClick={() => setSheet('permission')}
          >
            {c.readOnly ? <Lock /> : <Hand />}
          </ToolbarIcon>
          <span className="fill" />
          {c.readOnly && <span className="muted">只读</span>}
          {(c.model || c.currentModel) && (
            <button className="cut cx-model" onClick={() => setSheet('model')}>
              {model?.name || c.model || c.currentModel}
            </button>
          )}
          <ToolbarIcon label="模型与推理" onClick={() => setSheet('model')}>
            <Brain />
          </ToolbarIcon>
          <ContextMeter stats={c.context} pending="等待 Codex 报告上下文用量" />
          {visible && !c.busy && !sheet && <Dictation key={dir?.binding} project={p} chat={c} />}
          {c.sending ? (
            <ToolbarIcon label="停止生成" className="cx-stop" onClick={() => void c.respond()}>
              <Square fill="currentColor" />
            </ToolbarIcon>
          ) : (
            <ToolbarIcon
              label="发送给 Codex"
              className="cx-send"
              disabled={!c.canSend || local.busy}
              onClick={send}
            >
              <ArrowUp />
            </ToolbarIcon>
          )}
        </div>
      </div>
      {sheet && (
        <Dialog title={titles[sheet]} onClose={close} compact={sheet !== 'review'}>
          <div className="stack cx-sheet">
            {settings && (
              <div className="cx-directory">
                <div className="row">
                  {dir ? (
                    <>
                      <ToolbarText
                        className="ghost fill cx-folder"
                        title={'打开本机目录 · ' + directoryLabel}
                        aria-label={'打开本机目录 · ' + directoryLabel}
                        aria-describedby={dir.automatic ? 'cx-backup' : undefined}
                        disabled={local.busy}
                        onClick={() => void local.perform('files')}
                      >
                        <FolderOpen />
                        <span className="cut">{directoryLabel}</span>
                      </ToolbarText>
                      <ToolbarIcon label="更换关联目录" disabled={local.busy || c.sending} onClick={bind}>
                        <FolderSync />
                      </ToolbarIcon>
                      {!dir.automatic && (
                        <ToolbarIcon
                          label="解除关联并使用项目 Code/Workspace"
                          disabled={local.busy || c.sending}
                          onClick={() => void local.perform('forget')}
                        >
                          <Unlink />
                        </ToolbarIcon>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="fill muted">未关联目录</span>
                      <button className="btn" disabled={local.busy || c.sending} onClick={bind}>
                        <FolderOpen />
                        关联目录
                      </button>
                    </>
                  )}
                </div>
                {dir?.automatic && (
                  <WarningNote id="cx-backup" title="工作文件不随项目备份。">
                    请用 Git 或代码快照保存。
                  </WarningNote>
                )}
                <HelpDetails summary="目录与对话说明">
                  <p>Codex、实验和 Git 共用当前项目的工作目录。</p>
                  <p>对话按目录保存在本机。</p>
                </HelpDetails>
              </div>
            )}
            {(settings || sheet === 'permission') && (
              <div>
                <label className="row pref-row">
                  <span className="fill">运行权限</span>
                  <select
                    className="field"
                    aria-label="运行权限"
                    aria-describedby="cx-permission-hint"
                    disabled={c.sending}
                    value={c.readOnly ? 'readOnly' : 'workspaceWrite'}
                    onChange={(e) => c.setReadOnly(e.target.value === 'readOnly')}
                  >
                    <option value="readOnly">只读</option>
                    <option value="workspaceWrite">工作区写入</option>
                  </select>
                </label>
                <p className="hint hint-parts" id="cx-permission-hint">
                  {c.readOnly ? '可查看代码、运行只读命令。' : '可修改代码、运行实验和管理 Git。'}
                  <span>{c.readOnly ? '拒绝写入和额外权限请求。' : '额外权限逐次确认。'}</span>
                </p>
              </div>
            )}
            {(settings || sheet === 'model') && (
              <div>
                <label className="row pref-row">
                  <span className="fill">模型</span>
                  <select
                    className="field"
                    aria-label="Codex 模型"
                    aria-describedby="cx-model-hint"
                    value={c.model}
                    disabled={c.sending}
                    onChange={(e) => {
                      c.setModel(e.target.value)
                      c.setEffort('')
                    }}
                  >
                    <option value="">Codex 默认</option>
                    {c.history.models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name || m.id}
                      </option>
                    ))}
                  </select>
                </label>
                {model && (
                  <label className="row pref-row">
                    <span className="fill">推理强度</span>
                    <select
                      className="field"
                      aria-label="推理强度"
                      aria-describedby="cx-model-hint"
                      disabled={c.sending}
                      value={c.effort}
                      onChange={(e) => c.setEffort(e.target.value)}
                    >
                      <option value="">模型默认</option>
                      {model.efforts.map((e) => (
                        <option key={e} value={e}>
                          {strength[e] ?? e}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <p className="hint hint-parts" id="cx-model-hint">
                  沿用本机 Codex CLI 账号和配置。
                  <span>{dir ? '从下一条消息起生效。' : '关联目录后可选模型。'}</span>
                </p>
              </div>
            )}
            {settings && (
              <div className="row wrap between cx-session-actions">
                <button className="ghost" onClick={() => switchTo('vell')}>
                  <ArrowLeftRight />
                  切换回 Vell 助手
                </button>
                {port && (
                  <button className="ghost" onClick={() => switchTo('stop')}>
                    结束 Codex 会话
                  </button>
                )}
              </div>
            )}
            {sheet === 'add' && (
              <>
                <button className="btn" onClick={() => file.current?.click()}>
                  <FilePlus />
                  添加文本或代码文件
                </button>
                <input
                  type="file"
                  ref={file}
                  hidden
                  onChange={(e) => {
                    const next = e.target.files?.[0]
                    if (next) void add(next)
                  }}
                />
                {handoff && (
                  <button className="btn" onClick={() => bring(handoff, !!draft)}>
                    <ClipboardPaste />
                    带入 Vell 草稿和资料
                  </button>
                )}
                <p className="hint hint-parts">
                  <strong>内容先填入草稿。</strong>
                  <span>工作目录中的代码可直接用文件名引用。</span>
                </p>
              </>
            )}
            {sheet === 'review' && (
              <>
                <WarningNote id="cx-review-hint" title="请移除密钥和不需要的指令。">
                  填入草稿后由你发送。
                </WarningNote>
                <textarea
                  className="field"
                  rows={9}
                  aria-label="Codex 任务草稿"
                  value={review}
                  onChange={(e) => setReview(e.target.value)}
                />
                <div className="actions">
                  <button className="btn" onClick={close}>
                    取消
                  </button>
                  <button
                    className="btn primary"
                    aria-describedby="cx-review-hint"
                    disabled={!review.trim()}
                    onClick={() => {
                      c.edit([c.prompt, review].filter(Boolean).join('\n\n'))
                      if (usingDraft && draft) clearDraft()
                      close()
                      input.current?.focus()
                    }}
                  >
                    填入 Codex
                  </button>
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </section>
  )
}
