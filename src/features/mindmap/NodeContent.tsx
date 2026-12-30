import { isTauri } from '@tauri-apps/api/core'
import { render } from 'katex'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Download,
  Image,
  Link2,
  Mic,
  Palette,
  Paperclip,
  Play,
  Plus,
  Sigma,
  Square,
  Sticker,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { FileButton } from '../../shared/FileButton'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { downloadText } from '../../shared/files'
import type { MindNode, Project } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { openResource } from '../tools/useTools'
import { venueAddress } from '../venues/shared'
import {
  allowsMedia,
  localAttachment,
  localAudio,
  localPicture,
  maxEquation,
  maxNote,
  maxSeconds,
  maxTag,
  maxTags,
  playVoice,
  stickers,
  validContent,
  validPicture,
  voiceDuration,
  type NodeContentData,
} from './content'
import { illustrationPng, illustrations, type Illustration } from './illustrations'
import { orderedMindNodes } from './maps'
import { change } from './options'
import { shortTopic } from './references'
import './content.css'

export function formula(target: HTMLElement, tex: string) {
  try {
    if (tex.length > maxEquation) throw Error()
    render(tex.trim().replace(/^\$+|\$+$/g, ''), target, {
      output: 'mathml',
      trust: false,
      strict: 'error',
      maxExpand: 250,
      maxSize: 8,
      throwOnError: true,
    })
    return true
  } catch {
    target.textContent = tex
    return false
  }
}

const painted = new WeakMap<HTMLElement, { data: NodeContentData; showNotes: boolean }>()

// Only decorate the topic. The editable .text and Mind Elixir's own tags stay untouched.
export function paintContent(topic: HTMLElement, data: NodeContentData | undefined, showNotes: boolean) {
  const previous = topic.querySelector<HTMLElement>(':scope > .mm-node-content')
  const saved = previous && painted.get(previous)
  if (saved && saved.data === data && saved.showNotes === showNotes) return
  previous?.remove()
  if (!data) return
  const box = document.createElement('span')
  box.className = 'mm-node-content'
  box.contentEditable = 'false'
  const line = (text: string, name = '') => {
    const row = document.createElement('span')
    row.className = name
    row.textContent = text
    box.append(row)
    return row
  }
  if (data.sticker && Object.hasOwn(stickers, data.sticker)) {
    const [name, color, d] = stickers[data.sticker]
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    const path = document.createElementNS(ns, 'path')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', '22')
    svg.setAttribute('height', '22')
    svg.setAttribute('aria-label', name)
    path.setAttribute('d', d)
    path.setAttribute('stroke', color)
    path.setAttribute('stroke-width', '1.8')
    path.setAttribute('fill', 'none')
    svg.append(path)
    box.append(svg)
  }
  if (data.picture && validPicture(data.picture)) {
    const image = document.createElement('img')
    image.className = 'mm-node-picture'
    image.alt = '节点图片'
    image.width = 160
    image.height = 100
    image.draggable = false
    image.src = data.picture
    box.append(image)
  }
  if (data.equation) formula(line('', 'mm-node-math'), data.equation)
  if (data.task) {
    const { done, date } = data.task
    line([done ? '☑ 已完成' : '☐ 待办', date].filter(Boolean).join(' · '))
  }
  if (data.tags?.length) line(data.tags.map((t) => '#' + t).join('  '), 'mm-node-tags')
  const info = [
    data.note && !showNotes && '备注',
    data.url && '网页',
    data.targetId && '节点链接',
    data.attachment && '附件',
    data.audio && '语音 ' + voiceDuration(data.audio) + ' 秒',
  ].filter(Boolean)
  if (info.length) line(info.join(' · '), 'mm-node-meta')
  if (showNotes && data.note) line(data.note, 'mm-node-note')
  if (!box.childElementCount) return
  painted.set(box, { data, showNotes })
  topic.append(box)
}

type SectionProps = { icon: LucideIcon; title: string; status?: string; children: ReactNode }
function Section({ icon: Icon, title, status, children }: SectionProps) {
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon aria-hidden />
        {title}
        <span className="fill cut">{status}</span>
        <ChevronRight aria-hidden />
      </summary>
      {open && <div>{children}</div>}
    </details>
  )
}

function MathPreview({ value }: { value: string }) {
  const target = useRef<HTMLSpanElement>(null)
  const [ok, setOk] = useState(true)
  useLayoutEffect(() => {
    setOk(formula(target.current!, value))
  }, [value])
  return (
    <>
      <span className="mm-content-math" ref={target} />
      {!ok && (
        <small role="status" className="hint">
          <strong>公式未识别，</strong>暂按原文显示。
        </small>
      )}
    </>
  )
}

type Patch = (fields: Partial<NodeContentData>) => void
function TextField({
  field,
  value = '',
  update,
}: {
  field: 'note' | 'equation' | 'url'
  value?: string
  update: Patch
}) {
  const [draft, setDraft] = useState<string>()
  const text = draft ?? value
  const address = field === 'url'
  const math = field === 'equation'
  const label = address ? '网页链接' : math ? 'LaTeX 公式' : '节点备注'
  const valid = !address || !text.trim() || !!venueAddress(text)
  const commit = () => {
    if (draft === undefined || !valid) return
    const next = address ? venueAddress(text) : text
    if (next !== value) update({ [field]: next || undefined })
    setDraft(undefined)
  }
  return (
    <div className="mm-content-input">
      <div className="row">
        <span className="fill">{label}</span>
        {text !== value && valid && (
          <button className="link" type="button" onClick={commit} onMouseDown={(e) => e.preventDefault()}>
            <Check />
            保存
          </button>
        )}
      </div>
      <textarea
        aria-label={label}
        value={text}
        rows={address ? 2 : 3}
        maxLength={address ? 2048 : math ? maxEquation : maxNote}
        spellCheck={false}
        placeholder={address ? 'https://' : math ? '例如  E = mc^2' : '写下想法或补充说明'}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.stopPropagation()
            setDraft(undefined)
          } else if (
            (e.key === 'Enter' && address) ||
            ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's'))
          ) {
            e.preventDefault()
            commit()
          }
        }}
      />
      {!valid && <small role="alert">请填写公开的 HTTPS 地址。</small>}
      {math && text.trim() && <MathPreview value={text} />}
    </div>
  )
}

function Tags({ tags = [], update }: { tags?: string[]; update: Patch }) {
  const [draft, setDraft] = useState('')
  function add() {
    const next = [...new Set([...tags, draft.trim()])]
    if (!draft.trim() || next.length > maxTags) return
    update({ tags: next })
    setDraft('')
  }
  return (
    <div className="mm-content-tags">
      <div className="row">
        <span>标签</span>
        <input
          className="fill"
          aria-label="添加标签"
          placeholder={tags.length >= maxTags ? '已达 12 个' : '输入标签'}
          disabled={tags.length >= maxTags}
          maxLength={maxTag}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
        />
        <ToolbarIcon label="添加标签" disabled={!draft.trim()} onClick={add}>
          <Plus />
        </ToolbarIcon>
      </div>
      {tags.length > 0 && (
        <div className="row">
          {tags.map((tag) => (
            <button
              type="button"
              key={tag}
              aria-label={'移除标签 ' + tag}
              onClick={() => update({ tags: tags.length > 1 ? tags.filter((t) => t !== tag) : undefined })}
            >
              <span className="cut">{tag}</span>
              <X />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type VoiceProps = {
  audio?: string
  disabled: boolean
  load: (blob: Blob) => void
  fail: (message: string) => void
  remove: () => void
}

function Voice({ audio, disabled, load, fail, remove }: VoiceProps) {
  const [state, setState] = useState<'waiting' | 'record' | 'play'>()
  const active = useRef<AbortController | undefined>(undefined)
  const recorder = useRef<MediaRecorder | undefined>(undefined)
  const canRecord =
    !isTauri() && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
  useLayoutEffect(
    () => () => {
      if (active.current) finish()
    },
    [audio],
  )
  function finish() {
    active.current?.abort()
    active.current = undefined
    recorder.current = undefined
    setState(undefined)
  }
  async function record() {
    const session = (active.current = new AbortController())
    const { signal } = session
    fail('')
    setState('waiting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const release = () => stream.getTracks().forEach((track) => track.stop())
      if (signal.aborted) return release()
      signal.addEventListener('abort', release)
      const mic = (recorder.current = new MediaRecorder(stream))
      const parts: Blob[] = []
      mic.ondataavailable = (event) => parts.push(event.data)
      mic.onstop = () => {
        if (signal.aborted) return
        finish()
        load(new Blob(parts, { type: mic.mimeType }))
      }
      mic.onerror = () => {
        if (signal.aborted) return
        finish()
        fail('录音失败，请重新录制。')
      }
      const stop = () => {
        if (mic.state === 'recording') mic.stop()
      }
      const timeout = window.setTimeout(stop, (maxSeconds - 1) * 1000)
      signal.addEventListener('abort', () => {
        clearTimeout(timeout)
        stop()
      })
      document.addEventListener('visibilitychange', stop, { signal })
      mic.start()
      setState('record')
    } catch {
      if (signal.aborted) return
      finish()
      fail('未能使用麦克风，可选择本机音频。')
    }
  }
  async function play() {
    if (!audio) return
    const session = (active.current = new AbortController())
    fail('')
    setState('play')
    try {
      const ctx = new AudioContext()
      session.signal.addEventListener('abort', () => void ctx.close())
      await ctx.resume()
      if (!session.signal.aborted)
        playVoice(ctx, audio, () => {
          if (!session.signal.aborted) finish()
        })
    } catch {
      if (session.signal.aborted) return
      finish()
      fail('语音播放失败，请检查音频输出。')
    }
  }
  return (
    <>
      <div className="row">
        {state ? (
          <button
            type="button"
            className="btn"
            onClick={() => (state === 'record' ? recorder.current?.stop() : finish())}
          >
            <Square />
            {state === 'play' ? '停止播放' : state === 'record' ? '结束录音' : '取消录音'}
          </button>
        ) : (
          <>
            {audio && (
              <ToolbarIcon label="播放语音" onClick={play}>
                <Play />
              </ToolbarIcon>
            )}
            {canRecord && !audio && (
              <button type="button" className="btn" disabled={disabled} onClick={record}>
                <Mic />
                录音
              </button>
            )}
            <FileButton label="选择音频" accept="audio/*" disabled={disabled} select={load}>
              {audio ? '更换音频' : '选择音频'}
            </FileButton>
            {audio && (
              <ToolbarIcon label="删除语音" disabled={disabled} onClick={remove}>
                <X />
              </ToolbarIcon>
            )}
          </>
        )}
      </div>
      <small className="hint">
        {state === 'record' ? (
          <>
            <strong>正在录音，</strong>最长 29 秒。
          </>
        ) : (
          <>
            本地音频，<strong>限 30 秒、6 MiB。</strong>
          </>
        )}
      </small>
    </>
  )
}

type GalleryProps = { picture?: string; disabled: boolean; insert: (art: Illustration) => void }
function Gallery({ picture, disabled, insert }: GalleryProps) {
  const [pending, setPending] = useState<{ art: Illustration; original: string }>()
  const chosen = pending && pending.original === picture ? pending.art : undefined
  return (
    <>
      <div className="mm-content-illustrations">
        {illustrations.map((art) => (
          <button
            key={art.name}
            type="button"
            disabled={disabled}
            aria-pressed={picture ? chosen === art : undefined}
            onClick={() => (picture ? setPending({ art, original: picture }) : insert(art))}
          >
            <svg aria-hidden viewBox="0 0 160 100" strokeLinecap="round" strokeLinejoin="round">
              <rect width="160" height="100" fill={art.paper} />
              {art.layers.map(({ d, fill, stroke, width }) => (
                <path key={d} d={d} fill={fill} stroke={stroke} strokeWidth={width} />
              ))}
            </svg>
            {art.name}
          </button>
        ))}
      </div>
      {chosen && (
        <>
          <small role="status" className="hint">
            <strong>用「{chosen.name}」替换当前图片？</strong>可撤销。
          </small>
          <div className="row">
            <button
              type="button"
              className="btn"
              disabled={disabled}
              onClick={() => {
                setPending(undefined)
                insert(chosen)
              }}
            >
              确认替换
            </button>
            <button type="button" className="btn" onClick={() => setPending(undefined)}>
              取消
            </button>
          </div>
        </>
      )}
    </>
  )
}

type Props = {
  project: Project
  node: MindNode
  onChange: (content: NodeContentData | undefined) => void
  onJump?: (id: string) => void
}

export function NodeContent({ node, project, onChange, onJump }: Props) {
  const data = node.content ?? {}
  const { task, sticker, picture, attachment, audio, targetId, url } = data
  const [error, fail] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState('')
  const active = useRef(true)
  const latest = useLatest({ data, project, onChange })
  useLayoutEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const map = project.mindMaps?.find((m) => m.id === project.mindMapId) ?? project.mindMaps?.[0]
  const target = targetId && map?.nodes.find((n) => n.id === targetId)
  function update(patch: Partial<NodeContentData>) {
    if (!active.current) return
    const state = latest.current
    const next = change(state.data, patch)
    if (next && !validContent(next)) return fail('内容格式不正确，请检查后重试。')
    if (next && !allowsMedia(state.project, state.data, next))
      return fail('导图素材已达 12 MiB，请先移除部分素材。')
    fail('')
    state.data = next ?? {}
    state.onChange(next)
  }
  async function load(source: Promise<Partial<NodeContentData>>) {
    const before = latest.current.data
    setBusy(true)
    fail('')
    try {
      const patch = await source
      // A history action may have restored a different attachment during decoding.
      const keys = Object.keys(patch) as (keyof NodeContentData)[]
      if (keys.every((key) => before[key] === latest.current.data[key])) update(patch)
    } catch (e) {
      fail(e instanceof Error && /[\u4e00-\u9fff]/.test(e.message) ? e.message : '未能读取文件，请检查格式。')
    } finally {
      setBusy(false)
    }
  }
  const label = sticker && stickers[sticker][0]
  return (
    <div className="mm-content-panel scroller">
      <TextField field="note" value={data.note} update={update} />
      <Tags tags={data.tags} update={update} />
      <Section title="任务" icon={CircleCheck} status={task && (task.done ? '已完成' : task.date || '待办')}>
        {!task ? (
          <button type="button" className="btn" onClick={() => update({ task: { done: false } })}>
            <Plus />
            设为待办
          </button>
        ) : (
          <>
            <div className="row">
              <label className="fill">
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={(e) => update({ task: { ...task, done: e.target.checked } })}
                />
                已完成
              </label>
              <ToolbarIcon label="移除任务" onClick={() => update({ task: undefined })}>
                <X />
              </ToolbarIcon>
            </div>
            <label className="row">
              截止日期
              <input
                type="date"
                className="fill"
                value={task.date ?? ''}
                onChange={(e) =>
                  update({ task: { done: task.done, ...(e.target.value && { date: e.target.value }) } })
                }
              />
            </label>
          </>
        )}
      </Section>
      <Section title="贴纸" icon={Sticker} status={label}>
        <div className="mm-content-stickers">
          {(Object.keys(stickers) as (keyof typeof stickers)[]).map((id) => {
            const [name, color, path] = stickers[id]
            return (
              <button
                key={id}
                type="button"
                aria-pressed={sticker === id}
                onClick={() => update({ sticker: sticker === id ? undefined : id })}
              >
                <svg aria-hidden viewBox="0 0 24 24" stroke={color} strokeWidth="1.8" fill="none">
                  <path d={path} />
                </svg>
                {name}
              </button>
            )
          })}
        </div>
      </Section>
      <Section
        title="链接"
        icon={Link2}
        status={[url && '网页', targetId && '节点'].filter(Boolean).join(' · ')}
      >
        <TextField field="url" value={url} update={update} />
        {url && (
          <div className="row">
            <button
              type="button"
              className="link"
              onClick={() => void openResource(url).catch(() => fail('无法直接打开，请复制地址到浏览器。'))}
            >
              打开网页
              <ArrowUpRight />
            </button>
            <span className="fill" />
            <button
              type="button"
              className="ghost"
              onClick={() =>
                !navigator.clipboard
                  ? fail('请选中地址手动复制。')
                  : void navigator.clipboard
                      .writeText(url)
                      .then(() => setCopied(url))
                      .catch(() => fail('请选中地址手动复制。'))
              }
            >
              <Copy />
              {copied === url ? '已复制' : '复制链接'}
            </button>
          </div>
        )}
        {map && onJump && (
          <div>
            关联节点
            <div className="row">
              <select
                className="fill"
                aria-label="关联节点"
                value={targetId ?? ''}
                onChange={(e) => update({ targetId: e.target.value || undefined })}
              >
                <option value="">无关联</option>
                {targetId && !target && (
                  <option value={targetId} disabled>
                    节点已删除
                  </option>
                )}
                {Array.from(orderedMindNodes(map), ({ node: item, depth }) =>
                  item.id === node.id ? null : (
                    <option key={item.id} value={item.id}>
                      {'　'.repeat(Math.min(depth, 5)) + (shortTopic(item.topic) || '未命名节点')}
                    </option>
                  ),
                )}
              </select>
              {target && (
                <ToolbarIcon label="跳转到关联节点" onClick={() => onJump(target.id)}>
                  <ArrowUpRight />
                </ToolbarIcon>
              )}
            </div>
          </div>
        )}
      </Section>
      <Section title="公式" icon={Sigma} status={data.equation && '已添加'}>
        <TextField field="equation" value={data.equation} update={update} />
      </Section>
      <Section title="插画" icon={Palette}>
        <Gallery
          picture={picture}
          disabled={busy}
          insert={(art) => {
            try {
              update({ picture: illustrationPng(art) })
            } catch {
              fail('无法生成插画，请重试。')
            }
          }}
        />
      </Section>
      <Section title="图片" icon={Image} status={picture && '已添加'}>
        {picture && validPicture(picture) && (
          <img className="mm-content-photo" alt="节点图片预览" src={picture} />
        )}
        <div className="row">
          <FileButton
            label="选择图片"
            accept="image/png,image/jpeg"
            disabled={busy}
            select={(file) => void load(localPicture(file).then((picture) => ({ picture })))}
          >
            {picture ? '更换图片' : '选择图片'}
          </FileButton>
          {picture && (
            <ToolbarIcon label="移除图片" disabled={busy} onClick={() => update({ picture: undefined })}>
              <X />
            </ToolbarIcon>
          )}
        </div>
        <small className="hint">
          <strong>PNG 或 JPEG</strong>，自动缩小后保存。
        </small>
      </Section>
      <Section title="附件" icon={Paperclip} status={attachment?.name}>
        {attachment && <pre className="scroller">{attachment.text}</pre>}
        <div className="row">
          <FileButton
            label="选择附件"
            accept=".txt,.md,.bib,.json"
            disabled={busy}
            select={(file) => void load(localAttachment(file).then((attachment) => ({ attachment })))}
          >
            {attachment ? '更换附件' : '选择附件'}
          </FileButton>
          {attachment && (
            <>
              <ToolbarIcon
                label="保存附件到本机"
                onClick={() =>
                  void downloadText(attachment.name, attachment.text).catch(() => fail('未能保存附件。'))
                }
              >
                <Download />
              </ToolbarIcon>
              <ToolbarIcon label="移除附件" disabled={busy} onClick={() => update({ attachment: undefined })}>
                <X />
              </ToolbarIcon>
            </>
          )}
        </div>
        <small className="hint">
          TXT、MD、BIB 或 JSON，<strong>限 128 KiB。</strong>
        </small>
      </Section>
      <Section title="语音" icon={Mic} status={audio && voiceDuration(audio) + ' 秒'}>
        <Voice
          audio={audio}
          disabled={busy}
          remove={() => update({ audio: undefined })}
          fail={fail}
          load={(blob) => void load(localAudio(blob).then((audio) => ({ audio })))}
        />
      </Section>
      {(busy || error) && (
        <div className="mm-content-alert" role={error ? 'alert' : 'status'}>
          {error || '正在处理…'}
        </div>
      )}
    </div>
  )
}
