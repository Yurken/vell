import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Trash2 } from 'lucide-react'
import type { LineTranslation, Source } from '../../shared/model'
import { TaskPanel, WarningNote } from '../../shared/ui'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import { useLatest } from '../../shared/useLatest'
import { modelDestination } from '../assistant/profiles'
import { languages } from '../preview/excerpts'
import { useTemporaryTask } from '../preview/useTemporaryTask'
import { linePrompt, overlaps, parseLineReply, sameLine, type TranslationChange } from './lineTranslations'
import { translationSource, type LineSource } from './pdfLines'
import type { ReaderProps, TextMap } from './shared'
import './lineTranslations.css'

export type TranslationModel = Parameters<typeof useTemporaryTask>[0] & { configure: () => void }

type Controls = {
  entries: LineTranslation[]
  change: (change: TranslationChange) => void
  close: () => void
}

function Translate({
  model,
  lines,
  entries,
  change,
  close,
}: Controls & {
  model: TranslationModel
  lines: LineSource[]
}) {
  const [language, choose] = useState(languages[0])
  const task = useTemporaryTask(model)
  const { running, text, error, issue, send, stop } = task
  const prompt = linePrompt(lines, language)
  const tooLong = prompt.length > 64000 || lines.some((line) => line.quote.length > 20000)
  const existing = lines.flatMap((line) => entries.filter((e) => sameLine(e.source, line)))
  const overlapping = entries.some(
    (e) => !e.hidden && !existing.includes(e) && lines.some((line) => overlaps(e.source, line)),
  )
  const [invalid, warn] = useState(false)
  const done = useRef(false)
  const finish = useLatest((values: string[]) => {
    change({
      action: 'save',
      lines: lines.map((source, i) => ({ source, language, text: values[i] })),
    })
    close()
  })
  useEffect(() => {
    if (!text || done.current) return
    const values = parseLineReply(text, lines.length)
    if (!values) return warn(true)
    done.current = true
    finish.current(values)
  }, [text, lines, finish])
  const problem = tooLong
    ? '选区过长，请分次选择。'
    : invalid
      ? '译文与选区数量或编号不符，未保存。'
      : error || (!model.settings.model ? '请先连接翻译模型。' : issue)
  return (
    <TaskPanel title="原位翻译" onClose={close}>
      <div className="row">
        <span className="fill">
          {lines.length === 1 ? '第 ' + lines[0].page + ' 页' : '已选 ' + lines.length + ' 页'}
        </span>
        <label className="row">
          译为
          <select
            className="inline-value"
            aria-label="目标语言"
            value={language}
            disabled={!!running}
            onChange={(e) => choose(e.target.value)}
          >
            {languages.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="scroller rd-line-preview">
        {lines.map((line, i) => (
          <p key={i}>{line.quote}</p>
        ))}
      </div>
      {task.showEndpoint && (
        <div className="hint" id="translation-destination">
          仅允许查阅以上选区 · <strong>{modelDestination(model.settings)}</strong>
        </div>
      )}
      {existing.length > 0 && (
        <WarningNote id="translation-replace" title={`重新翻译会替换其中 ${existing.length} 条已有译文。`} />
      )}
      {overlapping && <span className="hint">与选区重叠的译文会暂时隐藏，仍可在「原位译文」中切换。</span>}
      {!running && problem && <span role="alert">{problem}</span>}
      <div className="actions">
        {running ? (
          <>
            <span role="status" className="fill muted">
              正在翻译…
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                void stop()
                close()
              }}
            >
              停止翻译
            </button>
          </>
        ) : (
          <>
            {existing.some((entry) => entry.hidden) && (
              <button
                className="ghost"
                onClick={() => {
                  change({ action: 'show', ids: existing.map((entry) => entry.id) })
                  close()
                }}
              >
                显示已有译文
              </button>
            )}
            <div className="fill" />
            <button className="btn" onClick={close}>
              取消
            </button>
            {issue && !model.blocked ? (
              <button
                className="btn primary"
                onClick={() => {
                  close()
                  model.configure()
                }}
              >
                模型设置
              </button>
            ) : (
              <button
                className="btn primary"
                aria-describedby={
                  [
                    task.showEndpoint && 'translation-destination',
                    existing.length > 0 && 'translation-replace',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
                disabled={!!issue || tooLong}
                onClick={() => {
                  warn(false)
                  send(
                    '原位翻译',
                    prompt,
                    lines.map((source) => ({ source, text: source.quote, label: '选区' })),
                    invalid,
                  )
                }}
              >
                {invalid || error ? '重试' : existing.length ? '重新翻译' : '确认翻译'}
              </button>
            )}
          </>
        )}
      </div>
    </TaskPanel>
  )
}

function Translations({
  entries,
  change,
  close,
  locate,
  first,
}: Controls & { locate: (source: Source) => void; first?: string }) {
  const [removing, setRemoving] = useState('')
  const visible = entries.some((entry) => !entry.hidden)
  const ordered = [...entries].sort(
    (a, b) =>
      Number(b.id === first) - Number(a.id === first) ||
      a.source.page - b.source.page ||
      a.source.start - b.source.start,
  )
  return (
    <TaskPanel
      title="原位译文"
      onClose={close}
      actions={
        <>
          {visible && (
            <button
              className="ghost"
              onClick={() => {
                change({ action: 'hide', ids: entries.map((e) => e.id) })
                close()
              }}
            >
              全部显示原文
            </button>
          )}
          {entries.some((e) => e.hidden) && (
            <button
              className="ghost"
              onClick={() => {
                change({ action: 'show', ids: entries.map((e) => e.id) })
                close()
              }}
            >
              全部显示译文
            </button>
          )}
        </>
      }
    >
      <span className="hint">点击可切换原文和译文，按住译文可临时查看原文。</span>
      <div className="scroller rd-line-list">
        {ordered.map(({ id, source, language, text, hidden }) => (
          <div key={id} className="row">
            <button
              className="fill rd-line-source"
              onClick={() => {
                close()
                locate(source)
              }}
            >
              <small>
                第 {source.page} 页 · {language}
                {hidden ? ' · 显示原文' : ' · 显示译文'}
              </small>
              <span>{source.quote}</span>
              <span className="muted">{text}</span>
            </button>
            {removing === id ? (
              <>
                <button className="ghost" onClick={() => setRemoving('')}>
                  取消
                </button>
                <button
                  className="btn danger"
                  onClick={() => {
                    change({ action: 'delete', ids: [id] })
                    if (entries.length === 1) close()
                    setRemoving('')
                  }}
                >
                  确认删除
                </button>
              </>
            ) : (
              <>
                <ToolbarIcon
                  label={hidden ? '显示译文' : '显示原文'}
                  onClick={() => change({ action: hidden ? 'show' : 'hide', ids: [id] })}
                >
                  {hidden ? <Eye /> : <EyeOff />}
                </ToolbarIcon>
                <ToolbarIcon label="删除译文" onClick={() => setRemoving(id)}>
                  <Trash2 />
                </ToolbarIcon>
              </>
            )}
          </div>
        ))}
      </div>
    </TaskPanel>
  )
}

export function useLineTranslations(
  { lineTranslations: entries = [], changeTranslations: change, translationModel: model }: ReaderProps,
  maps: Map<number, TextMap>,
  locate: (source: Source) => void,
) {
  const [panel, show] = useState<LineSource[] | { first?: string } | string>()
  const close = () => show(undefined)
  const controls = change && { entries, close, change }
  function translate(sources: Source[]) {
    try {
      const lines = sources.map((source) => {
        const map = maps.get(source.page)
        if (!map) throw Error('原文位置已变化，请重新选择。')
        return translationSource(source, map)
      })
      show(lines)
    } catch (error) {
      show((error as Error).message)
    }
  }
  return {
    translate: controls && model ? translate : undefined,
    browse: controls && entries.length ? (first?: string) => show({ first }) : undefined,
    dialog:
      controls &&
      panel &&
      (typeof panel === 'string' ? (
        <TaskPanel title="原位翻译" onClose={close}>
          <span role="alert">{panel}</span>
        </TaskPanel>
      ) : Array.isArray(panel) ? (
        model && <Translate {...controls} model={model} lines={panel} />
      ) : (
        <Translations {...controls} locate={locate} first={panel.first} />
      )),
  }
}
