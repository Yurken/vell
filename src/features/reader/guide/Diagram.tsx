import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Fullscreen,
  List,
  Pause,
  Play,
  Scan,
  ScanLine,
  Trash2,
} from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { uid, type StudyRecord } from '../../../shared/model'
import { downloadText } from '../../../shared/files'
import { Dialog, TaskPanel } from '../../../shared/ui'
import { ToolbarIcon } from '../../../shared/ToolbarButton'
import type { ReaderProps } from '../shared'
import { areaRect, type Area } from '../annotations'
import { StudyOriginal } from '../StudyOriginal'
import { FigureSetup } from './FigureSetup'
import { boxOf, Figure, useFigure } from './Figure'
import { Inspector, Overview } from './Inspector'
import { Flow } from './Flow'
import { parseGuide, type Guide, type GuideNode } from './guide'
import { transcript, paragraph } from './paragraph'
import demo from './sample.svg'
import './diagram.css'

export type DiagramProps = {
  reader: ReaderProps
  pdf: PDFDocumentProxy
  page: number
  area?: Area
  record?: StudyRecord
  close: () => void
  back: () => void
  remove?: () => void
}
export type Loaded = {
  guide: Guide
  model?: string
  origin: NonNullable<StudyRecord['figure']>['origin'] | 'sample'
}
function restore(record?: StudyRecord): Loaded | undefined {
  if (!record?.figure || !areaRect(record.figure.rect, 1, 1)) return
  try {
    return { guide: parseGuide(record.figure.data), origin: record.figure.origin, model: record.model }
  } catch {
    return
  }
}
export default function Diagram(props: DiagramProps) {
  const [page, turn] = useState(props.page)
  const [area, select] = useState(props.area)
  const [loaded, show] = useState(() => restore(props.record))
  if (!loaded && props.record)
    return (
      <TaskPanel title="图解数据不可用" onClose={props.close}>
        <article className="rd-study-body rd-study-readonly">{props.record.text}</article>
        <button className="btn" onClick={props.back}>
          研读记录
        </button>
      </TaskPanel>
    )
  return loaded ? (
    <Reading
      {...props}
      area={area}
      page={page}
      initial={loaded}
      back={props.record ? props.back : () => show(undefined)}
    />
  ) : (
    <FigureSetup
      {...props}
      page={page}
      turn={(n) => {
        turn(n)
        select(undefined)
      }}
      area={area}
      select={select}
      show={show}
    />
  )
}

function Reading({
  reader,
  pdf,
  page,
  area,
  record,
  close,
  back,
  remove,
  initial,
}: DiagramProps & { initial: Loaded }) {
  const { origin, model } = initial
  const sample = origin === 'sample'
  const [id] = useState(() => record?.id ?? uid())
  const [guide, update] = useState(initial.guide)
  const [saved, keep] = useState(record || sample ? guide : undefined)
  const [index, seek] = useState(0)
  const [picked, pick] = useState<string>()
  const [playing, play] = useState(false)
  const [marking, mark] = useState(false)
  const [expanded, expand] = useState(false)
  const [overview, read] = useState(false)
  const [original, view] = useState(false)
  const [leaving, leave] = useState(false)
  const [deleting, confirm] = useState(false)
  const [message, report] = useState('')
  const picture = useFigure(pdf, page, sample ? undefined : area)
  const src = sample ? demo : picture?.src
  const step = guide.steps[index]
  const node = guide.nodes.find((n) => n.id === (picked ?? step.focus_node))!
  const last = guide.steps.length - 1
  const dirty = guide !== saved
  const caption = sample
    ? '示例'
    : '第 ' + page + ' 页 · ' + (origin === 'import' ? '导入图解' : origin === 'page' ? '文献图解' : '仅图像')
  function go(pos: number) {
    play(false)
    mark(false)
    pick(undefined)
    read(false)
    seek(Math.min(last, Math.max(0, pos)))
  }
  function focus(id: string) {
    const i = guide.steps.findIndex((s) => s.focus_node === id)
    if (i >= 0) go(i)
    else {
      go(guide.steps.findIndex((s) => s.active_nodes.includes(id)))
      pick(id)
    }
  }
  useEffect(() => {
    if (!playing) return
    if (index === last) {
      play(false)
      return
    }
    const t = window.setTimeout(() => seek(index + 1), 4800)
    return () => clearTimeout(t)
  }, [index, last, playing])
  function toggle() {
    if (playing) {
      play(false)
      return
    }
    go(index === last ? 0 : index)
    play(true)
  }
  function edit(partial: Partial<GuideNode>) {
    play(false)
    update({ ...guide, nodes: guide.nodes.map((n) => (n === node ? { ...n, ...partial } : n)) })
    report('')
  }
  function save() {
    if (sample || !reader.saveFigure || !area) return false
    const data = JSON.stringify(guide)
    if (data.length > 650000) {
      report('图解过大，请缩短旁注后再保存。')
      return false
    }
    reader.saveFigure({
      paperId: reader.paperId,
      task: '精读',
      start: page,
      count: 1,
      id,
      created: record?.created ?? Date.now(),
      text: transcript(guide),
      model,
      figure: { data, rect: area, origin },
    })
    keep(guide)
    report('已保存到研读记录')
    return true
  }
  function transfer(to: 'note' | 'write') {
    if (!area || sample || (dirty && !save())) return
    const action = to === 'note' ? reader.onClip : reader.onInsert
    close()
    action({ paperId: reader.paperId, page, rect: area, quote: '' }, paragraph(node))
  }
  async function exportGuide() {
    try {
      await downloadText(guide.meta.title.slice(0, 64) + '.json', JSON.stringify(guide), 'application/json')
    } catch {
      report('导出失败，请检查保存位置。')
    }
  }
  return (
    <TaskPanel placement="wide"
      title={guide.meta.title}
      draft={!sample && dirty}
      baseline={false}
      onClose={close}
      actions={
        <>
          <ToolbarIcon
            label={record ? '研读记录' : '返回选图'}
            onClick={() => {
              play(false)
              if (dirty && !sample) leave(true)
              else back()
            }}
          >
            {record ? <List /> : <ArrowLeft />}
          </ToolbarIcon>
          <ToolbarIcon
            label={overview ? '分步解读' : '连续精读'}
            aria-pressed={overview}
            onClick={() => {
              read(!overview)
              play(false)
            }}
          >
            <BookOpen />
          </ToolbarIcon>
          <ToolbarIcon label="导出图解 JSON" onClick={() => void exportGuide()}>
            <Download />
          </ToolbarIcon>
          {!sample && (
            <ToolbarIcon label={dirty ? '保存图解' : '图解已保存'} disabled={!dirty} onClick={save}>
              {dirty ? <Bookmark /> : <BookmarkCheck />}
            </ToolbarIcon>
          )}
          {remove && (
            <ToolbarIcon
              label="删除研读记录"
              onClick={() => {
                play(false)
                confirm(true)
              }}
            >
              <Trash2 />
            </ToolbarIcon>
          )}
        </>
      }
    >
      <div
        className="fg"
        data-demo={sample}
        tabIndex={-1}
        data-focus
        onKeyDown={(e) => {
          if (
            e.nativeEvent.isComposing ||
            e.altKey ||
            e.metaKey ||
            e.ctrlKey ||
            (e.target as HTMLElement).closest('textarea,input,select,summary,[contenteditable]')
          )
            return
          if (e.key === 'ArrowLeft') go(index - 1)
          else if (e.key === 'ArrowRight') go(index + 1)
          else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) toggle()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <section className="fg-left">
          <div className="row fg-bar">
            <span className="cut">
              {caption}
              {model && ' · ' + model}
            </span>
            <div className="fill" />
            {marking && <span>在原图框选「{node.name}」</span>}
            {!marking && message && <span role="status">{message}</span>}
            {!sample && (
              <ToolbarIcon
                label={original ? '返回原图' : '对照原页'}
                aria-pressed={original}
                onClick={() => {
                  view(!original)
                  mark(false)
                  play(false)
                }}
              >
                <FileText />
              </ToolbarIcon>
            )}
            {!original && (
              <ToolbarIcon
                label={marking ? '取消定位' : '校正模块位置'}
                disabled={!src}
                aria-pressed={marking}
                onClick={() => {
                  mark(!marking)
                  play(false)
                  read(false)
                }}
              >
                <ScanLine />
              </ToolbarIcon>
            )}
            {!original && (
              <ToolbarIcon
                label={expanded ? '显示数据流' : '放大原图'}
                aria-pressed={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded ? <Scan /> : <Fullscreen />}
              </ToolbarIcon>
            )}
          </div>
          {original ? (
            <StudyOriginal
              pdf={pdf}
              page={page}
              paperId={reader.paperId}
              focus={{ paperId: reader.paperId, page, quote: '', rect: area }}
            />
          ) : (
            <div className="fg-stage">
              {src ? (
                <Figure
                  label={sample ? '示例原图' : '论文原图'}
                  src={src}
                  nodes={guide.nodes}
                  selected={node.id}
                  focus={focus}
                  change={
                    marking
                      ? (a) => {
                          edit({ bbox: boxOf(a), manual_box: true })
                          mark(false)
                        }
                      : undefined
                  }
                />
              ) : (
                <span>{picture?.error ?? '正在读取原图…'}</span>
              )}
            </div>
          )}
          {!expanded && !original && (
            <Flow guide={guide} step={picked ? undefined : step} node={node} focus={focus} />
          )}
          <div className="row fg-play">
            <ToolbarIcon label="上一步" disabled={!index} onClick={() => go(index - 1)}>
              <ChevronLeft />
            </ToolbarIcon>
            <ToolbarIcon label={playing ? '暂停' : '播放步骤'} disabled={!last} onClick={toggle}>
              {playing ? <Pause /> : <Play />}
            </ToolbarIcon>
            <ToolbarIcon label="下一步" disabled={index === last} onClick={() => go(index + 1)}>
              <ChevronRight />
            </ToolbarIcon>
            <span>
              {index + 1} / {last + 1}
            </span>
            <select
              aria-label="解读步骤"
              className="field fill"
              value={index}
              onChange={(e) => go(Number(e.target.value))}
            >
              {guide.steps.map((s, i) => (
                <option key={i} value={i}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        </section>
        <div
          className="fg-right"
          onFocusCapture={(e) => {
            if ((e.target as HTMLElement).closest('input,select,textarea')) play(false)
          }}
        >
          {overview ? (
            <Overview guide={guide} focus={focus} />
          ) : (
            <Inspector
              guide={guide}
              step={picked ? undefined : step}
              node={node}
              focus={focus}
              edit={edit}
              figureOnly={origin === 'image'}
              transfer={sample ? undefined : transfer}
            />
          )}
        </div>
      </div>
      {leaving && (
        <Dialog title="放弃未保存的更改？" onClose={() => leave(false)}>
          <div className="actions">
            <button className="btn" data-focus onClick={() => leave(false)}>
              继续编辑
            </button>
            <button className="btn primary" onClick={back}>
              放弃更改
            </button>
          </div>
        </Dialog>
      )}
      {deleting && remove && (
        <Dialog title="删除研读记录？" onClose={() => confirm(false)}>
          <p>图解和旁注将被删除，已存入笔记和文稿的内容会保留。</p>
          <div className="actions">
            <button className="btn" data-focus onClick={() => confirm(false)}>
              取消
            </button>
            <button className="btn primary" onClick={remove}>
              确认删除
            </button>
          </div>
        </Dialog>
      )}
    </TaskPanel>
  )
}
