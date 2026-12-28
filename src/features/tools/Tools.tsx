import { VenueDirectory } from '../venues/VenueDirectory'
import { useState } from 'react'
import {
  Clipboard,
  FileSearch,
  Archive,
  BookOpen,
  Search,
  ArrowUpRight,
  Presentation,
  FileCheck2,
  Languages,
  NotebookPen,
  GitBranch,
  Library,
  ScrollText,
  Link2,
  FolderDown,
} from 'lucide-react'
import { Dialog, Title } from '../../shared/ui'
import { currentDraft, type Project, type EditProject, type Prepare, type Go } from '../../shared/model'
import type { RunInput } from '../experiments/shared'
import type { Hit } from '../workspace/shared'
import { cleanMarkdown, diagnose, portal, sites } from './shared'
import { outline } from './slides'
import { useTools } from './useTools'
import './tools.css'
export type ToolProps = {
  project: Project
  edit: EditProject
  go: Go
  prepare: Prepare
  record: (run: RunInput) => void
  pick: (hit: Hit) => void
  notify: (s: string) => void
  discover: (query: string) => void
  openBackup: () => void
  openGlobal: () => void
  openCapture: () => void
  temporary: () => void
  blocked: boolean
  newNote: (text: string) => void
}
const items = [
  ['github', 'GitHub 项目', GitBranch],
  ['venue', '刊会查询', Library],
  ['patent', '专利检索', ScrollText],
  ['links', '科研友链', Link2],
  ['translation', '学术翻译', Languages],
  ['markdown', 'Markdown 整理', NotebookPen],
  ['check', '文稿校验', FileCheck2],
  ['slides', '生成 PPT', Presentation],
  ['package', '导出研究资料', FolderDown],
] as const
export function Tools({
  project: p,
  edit,
  notify,
  record,
  pick,
  prepare,
  discover,
  openGlobal,
  openCapture,
  temporary,
  openBackup,
  blocked,
  newNote,
}: ToolProps) {
  const d = currentDraft(p)
  const [mode, setMode] = useState<string>()
  const t = useTools(p, notify)
  const [text, setText] = useState('')
  const [attach, setAttach] = useState(false)
  const title = items.find((item) => item[0] === mode)?.[1]
  const open = (m: string) => {
    t.setError('')
    t.setTerm('')
    setText('')
    setMode(m)
  }
  const close = () => {
    if (!t.busy) setMode(undefined)
  }
  const actions = items.map(([key, label, Icon]) => (
    <button key={key} className="list-row" onClick={() => open(key)}>
      <Icon />
      {label}
    </button>
  ))
  const issues = mode === 'check' ? diagnose(p, d) : []
  const pages = mode === 'slides' ? outline(p, d) : []
  return (
    <div className="page utilities">
      <Title>工具</Title>
      <div className="tool-list">
        <h2>检索</h2>
        <button className="list-row" onClick={() => discover(p.question)}>
          <Search />
          论文检索
        </button>
        {actions.slice(0, 4)}
        <h2>写作</h2>
        {actions.slice(4, 8)}
        <h2>资料</h2>
        <button className="list-row" onClick={openCapture}>
          <Clipboard />
          快速摘录
        </button>
        <button className="list-row" disabled={blocked} onClick={temporary}>
          <FileSearch />
          临时阅读
        </button>
        <button className="list-row" onClick={openGlobal}>
          <BookOpen />
          全部文献
        </button>
        {actions[8]}
        <button className="list-row" disabled={blocked} onClick={openBackup}>
          <Archive />
          备份与恢复
        </button>
      </div>
      {mode === 'directory' && (
        <VenueDirectory
          project={p}
          edit={edit}
          onClose={() => setMode('venue')}
          choose={(venue) => {
            close()
            pick({ tab: 'submission', title: venue.name, category: '刊会', venue })
          }}
        />
      )}
      {title && (
        <Dialog title={title} onClose={close}>
          {(mode === 'venue' || mode === 'patent' || mode === 'github') && (
            <>
              <form
                className="row"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!t.term.trim()) return
                  if (mode === 'github') void t.github()
                  else t.open(portal(mode, t.term))
                }}
              >
                <input
                  className="field fill"
                  data-focus
                  aria-label="关键词"
                  maxLength={160}
                  disabled={t.busy}
                  value={t.term}
                  onChange={(e) => t.setTerm(e.target.value)}
                />
                <button className="btn primary" disabled={!t.term.trim() || t.busy}>
                  {mode === 'github' ? '搜索 GitHub' : mode === 'venue' ? '前往 DBLP' : '前往 Google Patents'}
                </button>
              </form>
              {mode === 'venue' && (
                <button className="list-row" onClick={() => setMode('directory')}>
                  <Library />
                  刊会目录
                </button>
              )}
              {mode === 'venue' && (
                <button
                  className="list-row"
                  onClick={() =>
                    t.open('https://www.scimagojr.com/journalsearch.php?q=' + encodeURIComponent(t.term))
                  }
                >
                  SCImago 期刊查询
                  <ArrowUpRight />
                </button>
              )}
              {mode === 'github' && (
                <>
                  <div className="scroller results">
                    {t.repos.map((r) => (
                      <div className="stack rel-item" key={r.url}>
                        <div className="row wrap">
                          <button className="link" onClick={() => t.open(r.url)}>
                            {r.name}
                            <ArrowUpRight />
                          </button>
                          <button
                            className="btn"
                            onClick={() => {
                              close()
                              record({ repository: r.url, name: r.name, config: '', log: '', result: '' })
                            }}
                          >
                            关联实验
                          </button>
                        </div>
                        <span>{r.description}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    className="btn"
                    onClick={() => {
                      close()
                      record({
                        name: '',
                        repository: t.term.startsWith('https://github.com/') ? t.term : '',
                        config: '',
                        log: '',
                        result: '',
                      })
                    }}
                  >
                    从仓库地址记录实验
                  </button>
                </>
              )}
            </>
          )}
          {mode === 'links' &&
            sites.map(([name, url]) => (
              <button className="list-row" key={name} onClick={() => t.open(url)}>
                {name}
                <ArrowUpRight />
              </button>
            ))}
          {(mode === 'translation' || mode === 'markdown') && (
            <>
              <select
                className="field"
                aria-label="填入资料"
                defaultValue=""
                onChange={(e) =>
                  setText(
                    p.notes.find((n) => n.id === e.target.value)?.text ??
                      d.blocks.find((b) => b.id === e.target.value)?.text ??
                      '',
                  )
                }
              >
                <option value="">选择笔记或段落…</option>
                {[...p.notes, ...d.blocks]
                  .filter((x) => x.text)
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.text.slice(0, 50)}
                    </option>
                  ))}
              </select>
              <textarea
                data-focus
                className="field"
                aria-label="原文"
                rows={6}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              {mode === 'translation' ? (
                <button
                  className="btn primary"
                  disabled={!text.trim()}
                  onClick={() => {
                    close()
                    prepare({
                      prompt: '中英互译，保留学术术语、数据、公式和引文标记。',
                      materials: [{ label: '待翻译文本', text }],
                    })
                  }}
                >
                  交给 Vell
                </button>
              ) : (
                <>
                  <p className="quote prose">{cleanMarkdown(text)}</p>
                  <button
                    className="btn primary"
                    disabled={!text.trim()}
                    onClick={() => {
                      close()
                      newNote(cleanMarkdown(text))
                    }}
                  >
                    保存为新笔记
                  </button>
                </>
              )}
            </>
          )}
          {(mode === 'check' || mode === 'slides') && (
            <select
              aria-label="选择文稿"
              className="field"
              value={d.id}
              onChange={(e) =>
                edit((x) => {
                  x.draftId = e.target.value
                })
              }
            >
              {p.drafts.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.title}
                </option>
              ))}
            </select>
          )}
          {mode === 'check' && (
            <>
              <div className="scroller results">
                {issues.map((x, i) => (
                  <button
                    className="list-row"
                    key={i}
                    onClick={() => {
                      close()
                      pick(x)
                    }}
                  >
                    <span className="cut fill">{x.title}</span>
                    <span className="muted">{x.category}</span>
                  </button>
                ))}
                {!issues.length && <p>没有发现空段落、未关联的数字或缺失的书目信息。</p>}
              </div>
            </>
          )}
          {mode === 'slides' && (
            <>
              <div className="scroller results">
                {pages.map((x, i) => (
                  <div key={i} className="list-row">
                    <span className="muted">{i + 1}</span>
                    <span className="cut">
                      {x.heading} · {x.lines[0]}
                    </span>
                  </div>
                ))}
              </div>
              {!pages.length && <p>当前文稿没有可导出的正文。</p>}
              <button
                className="btn primary"
                disabled={t.busy || !pages.length}
                onClick={() => void t.save('pptx')}
              >
                导出 PowerPoint
              </button>
            </>
          )}
          {mode === 'package' && (
            <>
              <p>
                {p.name} · {p.papers.length} 篇文献 · {p.notes.length} 条笔记 · {p.runs.length} 次实验 ·{' '}
                {p.drafts.length} 篇文稿
              </p>
              <label className="row">
                <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
                附带 PDF 原件
              </label>
              <p>包含研究问题、计划、书目、笔记、实验参数与结果、文稿和出处。对话、密钥和原始日志不导出。</p>
              <button className="btn primary" disabled={t.busy} onClick={() => void t.save('zip', attach)}>
                导出 ZIP
              </button>
            </>
          )}
          {t.busy && <p role="status">正在处理…</p>}
          {t.error && (
            <p role="alert" className="red">
              {t.error}
            </p>
          )}
        </Dialog>
      )}
    </div>
  )
}
