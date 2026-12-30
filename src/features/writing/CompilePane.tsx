import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Download, FileCode2, Minus, Plus, X } from 'lucide-react'
import { currentDraft, type EditProject, type Project } from '../../shared/model'
import { ToolbarIcon, ToolbarText } from '../../shared/ToolbarButton'
import type { SidebarMode } from '../preferences/sidebarMode'
import { usePdfDocument } from '../reader/usePdfDocument'
import { SplitDivider } from '../workspace/SplitDivider'
import { dragRegion } from '../workspace/useWindowChrome'
import { useProofCanvas, type useCompile } from './useCompile'
import './compilePane.css'

type Props = {
  compiler: ReturnType<typeof useCompile>
  project: Project
  edit: EditProject
  sidebar: SidebarMode
}

export default function CompilePane({ compiler, project, edit, sidebar }: Props) {
  const { proof, error, busy, saved, desktop, close, save, exportTex } = compiler
  const draft = currentDraft(project)
  const { pdf, message, unlock } = usePdfDocument(proof?.bytes)
  const [requested, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)
  const viewport = useRef<HTMLDivElement>(null)
  const page = Math.min(requested, pdf?.numPages ?? requested)
  const { ref, failed } = useProofCanvas(pdf, page)
  const stale = proof && proof.modified !== draft.modified
  const issue = error || message || (failed && '无法显示当前页，可以另存 PDF 后查看。')
  const status =
    busy ||
    (proof && !pdf && !issue && '正在打开 PDF…') ||
    (stale && '文稿已修改，请重新编译。') ||
    (saved && 'PDF 已保存。')
  function turn(next: number) {
    setPage(next)
    viewport.current?.scrollTo(0, 0)
  }

  return (
    <section className="split-paper compile-pane" aria-label="LaTeX 编译预览">
      <SplitDivider preferred={project.splitPercent ?? 50} sidebar={sidebar} edit={edit} />
      <div className="row split-head" {...dragRegion}>
        <span className="cut proof-title" {...dragRegion}>
          {draft.title}.pdf
        </span>
        <div className="fill" {...dragRegion} />
        {pdf && (
          <>
            {pdf.numPages > 1 && (
              <>
                <ToolbarIcon label="上一页" disabled={page === 1} onClick={() => turn(page - 1)}>
                  <ChevronLeft />
                </ToolbarIcon>
                <span className="proof-number">
                  {page} / {pdf.numPages}
                </span>
                <ToolbarIcon label="下一页" disabled={page === pdf.numPages} onClick={() => turn(page + 1)}>
                  <ChevronRight />
                </ToolbarIcon>
              </>
            )}
            <ToolbarIcon label="缩小" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}>
              <Minus />
            </ToolbarIcon>
            <ToolbarText
              className="proof-zoom"
              title="适应宽度"
              aria-label="适应宽度"
              onClick={() => setZoom(100)}
            >
              {zoom}%
            </ToolbarText>
            <ToolbarIcon label="放大" disabled={zoom >= 250} onClick={() => setZoom(zoom + 25)}>
              <Plus />
            </ToolbarIcon>
          </>
        )}
        <ToolbarIcon label="导出 TeX 源稿" disabled={!!busy} onClick={exportTex}>
          <FileCode2 />
        </ToolbarIcon>
        {proof && (
          <ToolbarIcon label="另存 PDF" disabled={!!busy} onClick={save}>
            <Download />
          </ToolbarIcon>
        )}
        <ToolbarIcon label="关闭预览" onClick={close}>
          <X />
        </ToolbarIcon>
      </div>
      <div className="scroller fill proof-scroll" ref={viewport}>
        {proof && !message && !unlock && (
          <canvas ref={ref} style={{ width: zoom + '%' }} aria-label={'排版稿第 ' + page + ' 页'} />
        )}
        {!desktop && (
          <div className="muted">本地编译需要桌面版 Vell 和 TeX Live。浏览器中可以导出 TeX 源稿。</div>
        )}
      </div>
      {(issue || status || !!proof?.warnings.length) && (
        <div className="scroller proof-status">
          {issue && <div role="alert">{issue}</div>}
          {status && <div role="status">{status}</div>}
          {proof?.warnings.map((item) => <div key={item}>{item}</div>)}
        </div>
      )}
    </section>
  )
}
