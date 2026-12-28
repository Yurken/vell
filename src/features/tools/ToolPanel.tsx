import { VenueDirectory } from '../venues/VenueDirectory'
import { useState } from 'react'
import { ArrowUpRight, Library } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { currentDraft } from '../../shared/model'
import type { ToolProps } from './Tools'
import { cleanMarkdown, diagnose, portal, sites } from './shared'
import { outline } from './slides'
import { ProjectPackage } from './ProjectPackage'
import { PackageCheck } from './PackageCheck'
import { useTools } from './useTools'

type Props = Pick<ToolProps, 'project' | 'edit' | 'notify' | 'record' | 'pick' | 'prepare' | 'newNote'> & {
  mode: string
  setMode: (m?: string) => void
  title?: string
}
export default function ToolPanel({
  project: p,
  edit,
  notify,
  record,
  pick,
  prepare,
  newNote,
  mode,
  setMode,
  title,
}: Props) {
  const d = currentDraft(p)
  const t = useTools(p, notify)
  const [text, setText] = useState('')
  const close = () => {
    if (!t.busy) setMode(undefined)
  }
  const issues = mode === 'check' ? diagnose(p, d) : []
  const pages = mode === 'slides' ? outline(p, d) : []
  return (
    <>
      {' '}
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
            <ProjectPackage project={p} busy={t.busy} save={(attach) => void t.save('zip', attach)} />
          )}
          {mode === 'verify' && <PackageCheck />}
          {t.busy && <p role="status">正在处理…</p>}
          {t.error && (
            <p role="alert" className="red">
              {t.error}
            </p>
          )}
        </Dialog>
      )}
    </>
  )
}
