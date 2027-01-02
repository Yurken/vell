import { useLayoutEffect, useRef, useState } from 'react'
import { FilePenLine, Link2, NotebookPen, PanelLeft, PanelRight, Pencil, Plus, X } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import { anchorKey } from './annotations'
import { annotationExcerpt } from './annotationExcerpt'
import { colorOf, groupAnnotations, labels, styleOf } from './markup'
import type { AnnotationTools } from './useAnnotations'
import type { ReaderProps, PdfAnnotation } from './shared'

type Props = Pick<ReaderProps, 'paperId' | 'page' | 'onInsert' | 'onClip' | 'onUses' | 'focus'> & {
  tools: AnnotationTools
}

function RemarkList({ tools, paperId, page, onInsert, onClip, onUses, focus }: Props) {
  const [currentOnly, setCurrentOnly] = useState(false)
  const pages = groupAnnotations(tools.annotations, page, currentOnly)
  const selected = focus ?? tools.jump
  const key = selected?.page === page ? anchorKey(selected) : ''
  const all = useRef<HTMLDivElement>(null)
  const existing = tools.annotations.find((a) => a.source.page === page && styleOf(a) === 'page')
  useLayoutEffect(() => {
    const list = all.current
    if (!list) return
    const item =
      list.querySelector<HTMLElement>('[aria-current="location"]') ??
      list.querySelector<HTMLElement>('[aria-current="page"]')
    if (!item) {
      list.scrollTop = 0
      return
    }
    const box = list.getBoundingClientRect()
    const rect = item.getBoundingClientRect()
    if (rect.top < box.top || rect.bottom > box.bottom) list.scrollTop += rect.top - box.top
  }, [currentOnly, page, key, tools.annotations.length])

  function transfer(mark: PdfAnnotation, action: ReaderProps['onClip']) {
    const link = annotationExcerpt(mark)
    tools.close()
    action(mark.source, link.text, link)
  }
  return (
    <>
      <div className="rd-remark-filter row">
        <button aria-pressed={!currentOnly} onClick={() => setCurrentOnly(false)}>
          全部 · {tools.annotations.length}
        </button>
        <button aria-pressed={currentOnly} onClick={() => setCurrentOnly(true)}>
          第 {page} 页
        </button>
        <div className="fill" />
        <IconButton
          label={existing ? '编辑本页备注' : '添加本页备注'}
          onClick={() => tools.open({ paperId, page, quote: '' }, existing)}
        >
          {existing ? <Pencil /> : <Plus />}
        </IconButton>
      </div>
      <div className="rd-remark-list" ref={all}>
        {!pages.length && <div className="empty">{currentOnly ? '本页暂无标注' : '暂无标注'}</div>}
        {pages.map(([n, entries]) => (
          <section key={n} aria-current={n === page ? 'page' : undefined}>
            {!currentOnly && <h4>第 {n} 页</h4>}
            {entries.map((entry) => {
              const { id, source, note } = entry
              const label = labels[styleOf(entry)]
              const text = note || source.quote || label
              return (
                <div
                  className="rd-remark"
                  key={id}
                  data-ink={colorOf(entry)}
                  aria-current={anchorKey(source) === key ? 'location' : undefined}
                >
                  <button className="rd-remark-anchor" title={text} onClick={() => tools.locate(source)}>
                    <span>{text}</span>
                    {note && source.quote && <small>{source.quote}</small>}
                  </button>
                  <div className="row">
                    <span className="fill muted">{label}</span>
                    <IconButton
                      label="编辑备注"
                      onClick={() => {
                        tools.locate(source)
                        tools.open(source, entry)
                      }}
                    >
                      <Pencil />
                    </IconButton>
                    <IconButton label="存为笔记" onClick={() => transfer(entry, onClip)}>
                      <NotebookPen />
                    </IconButton>
                    <IconButton label="用于文稿" onClick={() => transfer(entry, onInsert)}>
                      <FilePenLine />
                    </IconButton>
                    {onUses && (
                      <IconButton
                        label="查看引用"
                        onClick={() => {
                          tools.close()
                          onUses(source.paperId, id)
                        }}
                      >
                        <Link2 />
                      </IconButton>
                    )}
                  </div>
                </div>
              )
            })}
          </section>
        ))}
      </div>
    </>
  )
}

export function ReadingRemarks(props: Props) {
  const { tools } = props
  if (tools.mode === 'list')
    return (
      <TaskPanel title="阅读备注" onClose={tools.close}>
        <div className="rd-remarks rd-floating">
          <RemarkList {...props} />
        </div>
      </TaskPanel>
    )
  if (!tools.dock) return null
  const right = tools.dock === 'right'
  return (
    <aside className="rd-remarks" data-side={tools.dock} aria-label="阅读备注">
      <header className="row">
        <strong className="fill">阅读备注</strong>
        <IconButton label={right ? '移至左侧' : '移至右侧'} onClick={tools.switchSide}>
          {right ? <PanelLeft /> : <PanelRight />}
        </IconButton>
        <IconButton label="关闭阅读备注" onClick={tools.toggleList}>
          <X />
        </IconButton>
      </header>
      <RemarkList {...props} />
    </aside>
  )
}
