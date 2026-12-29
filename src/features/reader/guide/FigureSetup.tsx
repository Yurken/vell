import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Crop, Scan, SlidersHorizontal } from 'lucide-react'
import { Dialog } from '../../../shared/ui'
import { ToolbarIcon } from '../../../shared/ToolbarButton'
import { getText } from '../usePdfFind'
import { Figure, useFigure, whole } from './Figure'
import { guidePrompt, parseGuide } from './guide'
import type { DiagramProps, Loaded } from './Diagram'
import type { Area } from '../annotations'
import sample from './sample.json'

function example(): Loaded {
  const guide = parseGuide(JSON.stringify(sample))
  guide.nodes[0].evidence = [
    { kind: 'figure', locator: '左侧 Scaled embedding', claim: '输入为词元编号，箭头从嵌入层指向加法节点。' },
    { kind: 'inference', locator: '缩放词嵌入', claim: '示例采用平方根缩放，图中没有标明具体缩放系数。' },
  ]
  guide.nodes[1].evidence = [
    {
      kind: 'figure',
      locator: '右侧加号',
      claim: '位置向量与嵌入向量在此相加，输出保留批次、序列与特征三个维度。',
    },
  ]
  return { guide, origin: 'sample' }
}

export function FigureSetup({
  reader,
  pdf,
  close,
  back,
  page,
  area,
  turn,
  select,
  show,
}: DiagramProps & {
  turn: (n: number) => void
  select: (a?: Area) => void
  show: (item: Loaded) => void
}) {
  const model = reader.figureModel
  const preview = useFigure(pdf, page, whole)
  const crop = useFigure(pdf, page, area === whole ? undefined : area)
  const image = area === whole ? preview : crop
  const file = useRef<HTMLInputElement>(null)
  const [note, write] = useState('')
  const [include, attach] = useState(false)
  const [text, setText] = useState<{ page: number; content: string }>()
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const active = useRef<AbortController | undefined>(undefined)
  const context = include && text?.page === page ? text.content : ''
  useEffect(() => {
    if (!include) return
    let live = true
    getText(pdf, page)
      .catch(() => '')
      .then((content) => {
        if (live) setText({ page, content })
      })
    return () => {
      live = false
    }
  }, [pdf, page, include])
  useEffect(() => () => active.current?.abort(), [])
  function stop() {
    active.current?.abort()
    active.current = undefined
    wait(false)
  }
  async function run(input?: File) {
    if (!area || !image?.src || active.current) return
    const task = new AbortController()
    active.current = task
    wait(true)
    fail('')
    try {
      if (input && input.size > 15_000_000) throw Error('文件过大，请导入小于 15 MB 的图解。')
      const result = input
        ? await input.text()
        : await model!.explain(guidePrompt(page, context, note), image.src, task.signal)
      if (task.signal.aborted) return
      const guide = parseGuide(result, !input)
      if (JSON.stringify(guide).length > 650000) throw Error('图解过大，请分区解读。')
      if (
        !input &&
        !include &&
        guide.nodes.some((n) => n.evidence.some((e) => e.kind === 'paper' || e.kind === 'experiment'))
      )
        throw Error('未附正文，无法核对模型引用的正文或实验依据。请附带对应页正文后重试。')
      show({
        guide,
        origin: input ? 'import' : include ? 'page' : 'image',
        model: input ? undefined : model?.model,
      })
    } catch (e) {
      if (!task.signal.aborted) fail(e instanceof Error ? e.message : '无法读取图解，请检查文件内容。')
    } finally {
      if (active.current === task) {
        active.current = undefined
        wait(false)
      }
    }
  }
  function go(n: number) {
    attach(false)
    fail('')
    turn(n)
  }
  return (
    <Dialog
      title="架构图解"
      onClose={close}
      actions={
        <>
          <ToolbarIcon label="返回研读" disabled={busy} onClick={back}>
            <ArrowLeft />
          </ToolbarIcon>
          {model && (
            <ToolbarIcon label="图解模型设置" disabled={busy} onClick={model.configure}>
              <SlidersHorizontal />
            </ToolbarIcon>
          )}
        </>
      }
    >
      <div className="fg fg-setup">
        <section className="fg-left">
          <div className="row fg-bar">
            <ToolbarIcon label="上一页" disabled={busy || page <= 1} onClick={() => go(page - 1)}>
              <ChevronLeft />
            </ToolbarIcon>
            <span>
              第 {page} / {pdf.numPages} 页
            </span>
            <ToolbarIcon label="下一页" disabled={busy || page >= pdf.numPages} onClick={() => go(page + 1)}>
              <ChevronRight />
            </ToolbarIcon>
            <div className="fill" />
            <ToolbarIcon
              label="使用整页"
              aria-pressed={area === whole}
              disabled={busy || !preview?.src}
              onClick={() => {
                fail('')
                select(whole)
              }}
            >
              <Scan />
            </ToolbarIcon>
            <ToolbarIcon
              label="清除选区"
              disabled={busy || !area}
              onClick={() => {
                fail('')
                select()
              }}
            >
              <Crop />
            </ToolbarIcon>
          </div>
          <div className="fg-stage">
            {preview?.src ? (
              <Figure
                label="框选论文插图"
                src={preview.src}
                crop={area}
                change={
                  busy
                    ? undefined
                    : (a) => {
                        fail('')
                        select(a)
                      }
                }
              />
            ) : (
              <span role="status">{preview?.error || '正在读取原页…'}</span>
            )}
          </div>
        </section>
        <div className="fg-right fg-form">
          <div className="fg-fields">
            <h3>图像范围</h3>
            <div className="fg-preview">
              {area ? (
                image?.src ? (
                  <img src={image.src} alt="选区预览" />
                ) : (
                  <span role="status">{image?.error || '正在读取选区…'}</span>
                )
              ) : (
                <span>在原页拖动框选架构图，或选择整页</span>
              )}
            </div>
            <label className="row">
              <input
                type="checkbox"
                checked={include}
                disabled={busy}
                onChange={(e) => {
                  fail('')
                  attach(e.target.checked)
                }}
              />
              附带第 {page} 页正文
            </label>
            {include &&
              (context.trim() ? (
                <details open>
                  <summary>正文预览 · {context.length} 字</summary>
                  <p className="fg-context">{context}</p>
                </details>
              ) : (
                <span role="status">
                  {text?.page === page ? '本页无可选文字，请取消附带正文。' : '正在读取正文…'}
                </span>
              ))}
            <label>
              关注点
              <textarea
                className="field"
                rows={3}
                maxLength={1200}
                value={note}
                disabled={busy}
                onChange={(e) => write(e.target.value)}
                placeholder="例如，残差分支在哪里汇合？（选填）"
              />
            </label>
          </div>
          <div className="fg-send">
            {busy && <span role="status">正在读取图解…</span>}
            {error && <span role="alert">{error}</span>}
            {model?.reason ? (
              <span>{model.reason}</span>
            ) : (
              model && (
                <div className="fg-destination">
                  发送至 {model.model}
                  <div>{model.baseUrl}</div>
                </div>
              )
            )}
            {busy ? (
              <button className="btn" onClick={stop}>
                停止
              </button>
            ) : (
              <button
                className="btn primary"
                disabled={
                  !model ||
                  !!model.reason ||
                  !area ||
                  !image?.src ||
                  (include && !context.trim()) ||
                  context.length > 60000
                }
                onClick={() => void run()}
              >
                生成图解
              </button>
            )}
            {include && context.length > 60000 && <span role="alert">正文超过 6 万字，请取消附带正文。</span>}
            <div className="row wrap">
              <button className="ghost" disabled={busy} onClick={() => show(example())}>
                查看示例
              </button>
              <div className="fill" />
              <input
                hidden
                type="file"
                accept=".json,.html,.htm"
                ref={file}
                onChange={(e) => {
                  const input = e.target.files?.[0]
                  e.target.value = ''
                  if (input) void run(input)
                }}
              />
              <button
                className="ghost"
                disabled={busy}
                onClick={() => {
                  if (!area || !image?.src)
                    fail('请先框选对应的原图或选择整页，再导入 PaperScope 的 JSON 或 HTML。')
                  else file.current?.click()
                }}
              >
                导入图解
              </button>
            </div>
          </div>
        </div>
      </div>
    </Dialog>
  )
}
