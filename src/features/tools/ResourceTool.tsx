import { useState } from 'react'
import { ArrowUpRight, Library } from 'lucide-react'
import { Dialog } from '../../shared/ui'
import { WebClip } from '../web/WebClip'
import { VenueDirectory } from '../venues/VenueDirectory'
import type { PanelProps } from './ToolPanel'
import { toolLabel } from './catalog'
import { portal, sites } from './shared'
import { useTools } from './useTools'
import { looksLikeAddress, patentRecord, relatedPatents } from './patent'
type Props = Omit<PanelProps, 'mode'> & {
  mode: 'directory' | 'venue' | 'patent' | 'links'
  close: () => void
}

export default function ResourceTool({
  project,
  edit,
  mode,
  notify,
  setMode,
  pick,
  newNote,
  discover,
  close,
}: Props) {
  const t = useTools(project, notify)
  const [capture, show] = useState(false)
  const patent = mode === 'patent' ? patentRecord(t.term) : undefined
  const invalid = looksLikeAddress(t.term) && !patent
  const prior = patent ? relatedPatents(project, patent.id) : []
  if (capture)
    return (
      <WebClip
        initial={patent?.url ?? ''}
        onBack={() => show(false)}
        accept={patent ? (url) => patentRecord(url)?.id === patent.id : undefined}
        save={(web) => {
          close()
          newNote(web.quote, undefined, web)
        }}
      />
    )
  if (mode === 'directory')
    return (
      <VenueDirectory
        project={project}
        edit={edit}
        initialQuery={t.term.trim()}
        handoff={{
          origin: 'tool',
          open(hit) {
            close()
            pick(hit)
          },
        }}
        onClose={() => setMode('venue')}
        choose={(venue) => {
          close()
          pick({ tab: 'submission', title: venue.name, category: '刊会', venue })
        }}
      />
    )
  return (
    <Dialog title={toolLabel(mode)!} onClose={close}>
      {mode === 'links' ? (
        <>
          <div className="scroller results">
            {sites.map(([name, url]) => (
              <button className="list-row" key={name} onClick={() => t.open(url)}>
                {name}
                <ArrowUpRight />
              </button>
            ))}
          </div>
          <div className="actions">
            <button
              className="btn"
              onClick={() => {
                close()
                discover(project.question)
              }}
            >
              论文检索
            </button>
            <button className="btn" onClick={() => show(true)}>
              网页摘录
            </button>
          </div>
        </>
      ) : (
        <>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault()
              if (!t.term.trim() || invalid) return
              t.open(patent?.url ?? portal(mode, t.term))
            }}
          >
            <input
              className="field fill"
              data-focus
              aria-label="关键词"
              placeholder={mode === 'patent' ? '关键词、公开号或专利详情网址' : '刊会名称'}
              maxLength={500}
              value={t.term}
              onChange={(e) => t.setTerm(e.target.value)}
            />
            <button className="btn primary" disabled={!t.term.trim() || invalid}>
              {mode === 'venue' ? '前往 DBLP' : patent ? '打开专利' : '前往 Google Patents'}
            </button>
          </form>
          {invalid && (
            <span className="muted" role="alert">
              {mode === 'patent' ? '请输入关键词、公开号或 Google Patents 详情网址。' : '请填写刊会名称。'}
            </span>
          )}
          {mode === 'venue' ? (
            <>
              <button className="list-row" onClick={() => setMode('directory')}>
                <Library />
                刊会目录
              </button>
              <button
                className="list-row"
                disabled={invalid}
                onClick={() =>
                  t.open('https://www.scimagojr.com/journalsearch.php?q=' + encodeURIComponent(t.term))
                }
              >
                SCImago 期刊查询
                <ArrowUpRight />
              </button>
            </>
          ) : (
            patent && (
              <>
                <div className="row">
                  <span className="fill cut">{patent.id}</span>
                  <button className="btn" onClick={() => show(true)}>
                    摘录专利
                  </button>
                </div>
                {!!prior.length && (
                  <div className="scroller results">
                    {prior.map((n) => (
                      <button
                        key={n.id}
                        className="list-row"
                        onClick={() => {
                          close()
                          pick({ tab: 'notes', category: '笔记', title: n.web!.title, noteId: n.id })
                        }}
                      >
                        <span className="cut fill">{n.web!.title}</span>
                        <span className="muted">查看笔记</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )
          )}
        </>
      )}
    </Dialog>
  )
}
