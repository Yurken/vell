import {
  Archive,
  ArrowDown,
  Check,
  ChevronRight,
  FileDiff,
  FlaskConical,
  Globe,
  PenTool,
  Search,
  Terminal,
  X,
} from 'lucide-react'
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import { AnswerMarkdown } from '../assistant/AnswerMarkdown'
import { currentDrawing, subscribeDrawing } from '../plots/drawingSession'
import type { Chat } from './useChat'
import type { Item, Approval } from './chat'

function ago(time: number) {
  const minutes = Math.max(0, Math.floor((Date.now() / 1000 - time) / 60))
  if (!minutes) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  const days = Math.floor(minutes / 1440)
  if (days < 7) return days + ' 天前'
  if (days < 30) return Math.floor(days / 7) + ' 周前'
  return new Date(time * 1000).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

export function Recent({ chat: c, bound }: { chat: Chat; bound: boolean }) {
  const [search, setSearch] = useState('')
  const { threads, cursor } = c.history
  const list = c.all
    ? threads.filter((t) => t.title.toLowerCase().includes(search.trim().toLowerCase()))
    : threads.slice(0, 3)
  return (
    <div className="cx-recent scroller">
      {c.all && (
        <div className="cx-search row">
          <Search />
          <input
            autoFocus
            placeholder="搜索对话"
            aria-label="搜索 Codex 对话"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                c.setAll(false)
              }
              if (e.key === 'Enter' && list[0] && !e.nativeEvent.isComposing) void c.open(list[0])
            }}
          />
          <ToolbarIcon label="返回当前任务" onClick={() => c.setAll(false)}>
            <X />
          </ToolbarIcon>
        </div>
      )}
      {list.map((t) => (
        <div className="cx-history-row row" key={t.id} data-active={t.id === c.thread?.id}>
          <ToolbarText className="cut" title={t.title} disabled={c.busy} onClick={() => void c.open(t)}>
            {t.title || '新对话'}
          </ToolbarText>
          <time>{ago(t.updated)}</time>
          <ToolbarIcon
            label={'归档 ' + t.title}
            title="归档"
            disabled={c.busy}
            onClick={() => void c.archive(t)}
          >
            <Archive />
          </ToolbarIcon>
        </div>
      ))}
      {c.loading && !list.length && (
        <p role="status" className="muted">
          正在读取会话…
        </p>
      )}
      {c.all && !c.loading && !list.length && (
        <p className="muted">
          {!bound ? '请先关联本机代码目录' : search ? '未找到匹配的会话' : '当前目录暂无会话'}
        </p>
      )}
      {!c.all && threads.length > 0 && (
        <button className="cx-more" onClick={() => c.setAll(true)}>
          查看全部（{threads.length}
          {cursor ? '＋' : ''} 个）
        </button>
      )}
      {c.all && cursor && (
        <button className="cx-more" disabled={c.loading} onClick={() => void c.refresh(cursor)}>
          加载更多
        </button>
      )}
      {!c.all && !c.images.length && (
        <svg
          className="cx-mark"
          viewBox="0 0 48 48"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.45"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M14 34c-8 0-11-13-3-17C10 10 18 4 25 9c7-3 15 3 14 11 7 6 3 16-5 17-3 7-12 8-16 2-4 1-6-2-4-5Z" />
          <path d="m15 19 4 6-4 6m10-1h7" />
        </svg>
      )}
    </div>
  )
}

function Activity({ item: r }: { item: Item }) {
  const Icon = r.kind === 'command' ? Terminal : r.kind === 'tool' ? Globe : FileDiff
  const failed = r.status === 'failed' || r.status === 'declined' || r.status === 'interrupted' || !!r.exit
  const label = r.kind === 'diff' ? '本轮文件差异' : r.label || '文件修改'
  return (
    <details className="cx-activity">
      <summary>
        <Icon />
        <span className="cut">{label}</span>
        {!r.done ? <span className="muted">运行中</span> : failed ? <X className="red" /> : <Check />}
        <ChevronRight className="cx-chevron" />
      </summary>
      <pre>
        {r.label}
        {r.label && r.text ? '\n\n' : ''}
        {r.text}
        {r.exit != null ? '\n\n退出码 ' + r.exit : ''}
      </pre>
    </details>
  )
}

export function Transcript({ chat: c, save }: { chat: Chat; save: (text: string) => void }) {
  const manual = useSyncExternalStore(subscribeDrawing, currentDrawing)?.manual
  const follow = useRef(true)
  const [away, setAway] = useState(false)
  const bottom = useCallback(() => {
    const node = c.log.current
    if (node) node.scrollTop = node.scrollHeight
    follow.current = true
    setAway(false)
  }, [c.log])
  useLayoutEffect(() => {
    if (follow.current) bottom()
  }, [c.rows, c.sending, c.approval, bottom])
  return (
    <div className="cx-messages">
      <div
        className="cx-log scroller"
        aria-label="Codex 对话"
        ref={c.log}
        onScroll={(e) => {
          const node = e.currentTarget
          follow.current = node.scrollTop + node.clientHeight >= node.scrollHeight - 38
          setAway(!follow.current)
        }}
      >
        {c.rows.map((r, i) => {
          const key = i + '-' + r.id
          if (r.kind === 'user')
            return (
              <div key={key} className="cx-user">
                {!!r.imageCount && <div className="muted">{r.imageCount} 张图片</div>}
                {r.text}
              </div>
            )
          if (r.kind === 'canvas')
            return (
              <div key={key} className="row muted cx-canvas" role="status">
                <PenTool aria-hidden size={15} />
                {r.status === 'interrupted'
                  ? '绘制已中断'
                  : manual && !r.done
                    ? '已暂停，等待你交还画布'
                    : r.label}
              </div>
            )
          if (r.kind === 'notice')
            return (
              <p key={key} className="muted">
                {r.text}
              </p>
            )
          if (r.kind === 'answer' || r.kind === 'plan')
            return (
              r.text && (
                <div key={key} className="cx-reply">
                  <AnswerMarkdown text={r.text} keepInlineCode />
                  {r.done && !r.commentary && r.kind === 'answer' && (
                    <ToolbarIcon label="用回复记录实验" onClick={() => save(r.text!)}>
                      <FlaskConical />
                    </ToolbarIcon>
                  )}
                </div>
              )
            )
          return <Activity key={key} item={r} />
        })}
        {c.sending && !c.approval && !c.rows.some((r) => r.kind === 'canvas' && !r.done) && (
          <div className="cx-running muted" role="status">
            正在处理…
          </div>
        )}
      </div>
      {away && (
        <ToolbarIcon label="回到底部" className="cx-bottom" onClick={bottom}>
          <ArrowDown />
        </ToolbarIcon>
      )}
    </div>
  )
}

export function ConfirmAction({ chat: c }: { chat: Chat }) {
  const a = c.approval
  if (!a) return null
  if (a.questions) return <Questions key={a.key} chat={c} questions={a.questions} />
  return (
    <section className="cx-approval scroller" aria-label="Codex 请求权限" role="alert">
      <strong>
        {a.turn ? '在本轮任务中授权以下权限？' : a.file ? '允许这次文件修改？' : '允许这次命令使用额外权限？'}
      </strong>
      {a.reason && <p>{a.reason}</p>}
      {a.command && <pre>{a.command}</pre>}
      {(a.cwd || a.root) && <p className="muted">{a.cwd || a.root}</p>}
      {a.extra != null && <pre>{JSON.stringify(a.extra, null, 2)}</pre>}
      {a.network != null && <pre>{JSON.stringify(a.network, null, 2)}</pre>}
      <div className="actions">
        <button className="btn" onClick={() => void c.respond(false)}>
          拒绝
        </button>
        <button className="btn primary" onClick={() => void c.respond(true)}>
          {a.turn ? '仅本轮允许' : '允许一次'}
        </button>
      </div>
    </section>
  )
}

function Questions({ chat, questions }: { chat: Chat; questions: NonNullable<Approval['questions']> }) {
  const [values, setValues] = useState(() => questions.map(() => ''))
  const update = (index: number, value: string) =>
    setValues((old) => old.map((s, i) => (i === index ? value : s)))
  return (
    <section className="cx-approval scroller stack" aria-label="Codex 提问">
      {questions.map((q, i) => (
        <div className="stack" key={q.id}>
          <strong>{q.question}</strong>
          {q.options?.map((o) => (
            <button
              key={o.label}
              className="cx-option"
              aria-pressed={values[i] === o.label}
              onClick={() => update(i, o.label)}
            >
              <span>{o.label}</span>
              <span className="muted">{o.description}</span>
            </button>
          ))}
          <input
            aria-label={q.question}
            placeholder="输入回答"
            className="field"
            value={values[i]}
            maxLength={6000}
            onChange={(e) => update(i, e.target.value)}
          />
        </div>
      ))}
      <div className="actions">
        <button className="btn" onClick={() => void chat.respond(false)}>
          跳过
        </button>
        <button
          className="btn primary"
          disabled={values.some((s) => !s.trim())}
          onClick={() => void chat.respond(true, values)}
        >
          提交回答
        </button>
      </div>
    </section>
  )
}
