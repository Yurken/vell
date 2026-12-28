import { useMemo, useState } from 'react'
import { SlidersHorizontal, ChevronDown, ChevronRight } from 'lucide-react'
import { hasResult } from '../experiments/comparisonData'
import type { Prepare, Project, Source, WebExcerpt } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { TabIcon } from '../workspace/Navigation'
import { find, type Hit } from '../workspace/shared'
import type { Insert } from '../writing/shared'
import { useFullText } from './useFullText'
import { cap, usePageMatches } from './usePageMatches'
import { vectorCorpus, within, scopes, type Scope, type Passage } from './corpus'
import { insertItem, literalPassages } from './transfer'
import { HybridControls } from './HybridControls'
import { useHybrid } from './useHybrid'
import './search.css'

type Props = {
  project: Project
  onPick: (hit: Hit) => void
  onClose: () => void
  prepare: Prepare
  onInsert: (item: Insert) => void
  onNote: (text: string, s?: Source, stay?: boolean, web?: WebExcerpt) => void
}
type Result = { hit: Hit; item?: Passage; match?: string }
export function SearchDialog({ project: p, onPick, onClose, prepare, onInsert, onNote }: Props) {
  const [q, setQ] = useState('')
  const [scope, setScope] = useState<Scope>('all')
  const [include, setInclude] = useState(false)
  const [selected, setSelected] = useState('')
  const [advanced, configure] = useState(false)
  const [expanded, expand] = useState<string>()
  const [picked, select] = useState<Passage[]>([])
  const [clear, confirmClear] = useState(false)
  const hybrid = useHybrid()
  const allowPdf = !!p.papers.length && (scope === 'all' || scope === 'papers')
  const active = allowPdf && include
  const scan = useFullText(p, active, selected)
  const pages = usePageMatches(scan.papers, active ? q : '')
  const only = active ? selected : ''
  const corpus = useMemo(
    () => (advanced ? vectorCorpus(p, scope, active ? scan.papers : [], only) : []),
    [advanced, p, scope, active, scan.papers, only],
  )
  const result: Result[] = hybrid.items
    ? hybrid.items.map((item) => ({ item, hit: item.hit, match: item.match }))
    : [
        ...(only
          ? []
          : literalPassages(
              p,
              find(p, q).filter((hit) => within(hit, scope)),
              q,
            )),
        ...(active ? pages.items.map((item) => ({ hit: item.hit, item })) : []),
      ]
  const pending = hybrid.pending || (active && (scan.running || pages.running))
  const reset = () => {
    expand(undefined)
    hybrid.reset()
    confirmClear(false)
  }
  const ready =
    q.trim() && corpus.length > 0 && corpus.length <= 20000 && !hybrid.pending && !(active && scan.running)
  function toggle(item: Passage) {
    select((current) =>
      current.some((x) => x.id === item.id) ? current.filter((x) => x.id !== item.id) : [...current, item],
    )
  }
  return (
    <Dialog title="搜索项目" onClose={onClose}>
      <div className="row search-controls">
        <input
          className="field fill"
          type="search"
          aria-label="搜索项目内容"
          data-focus
          maxLength={500}
          value={q}
          placeholder="搜索项目内容或前往页面"
          onChange={(e) => {
            setQ(e.target.value)
            reset()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && result.length && !hybrid.pending) {
              e.preventDefault()
              onPick(result[0].hit)
            }
          }}
        />
        <select
          className="field"
          aria-label="检索范围"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value as Scope)
            reset()
            scan.resume()
          }}
        >
          {Object.entries(scopes).map(([id, label]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
        <IconButton
          label="混合检索"
          aria-pressed={advanced}
          onClick={() => {
            configure(!advanced)
            reset()
          }}
        >
          <SlidersHorizontal />
        </IconButton>
      </div>
      {allowPdf && (
        <div className="row wrap search-fulltext">
          <label className="row">
            <input
              type="checkbox"
              checked={include}
              onChange={(e) => {
                setInclude(e.target.checked)
                reset()
                scan.resume()
              }}
            />
            检索 PDF 全文
          </label>
          {active && (
            <>
              <select
                className="field fill"
                value={selected}
                aria-label="全文范围"
                onChange={(e) => {
                  setSelected(e.target.value)
                  scan.resume()
                  reset()
                }}
              >
                <option value="">全部原件</option>
                {p.papers.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title}
                  </option>
                ))}
              </select>
              <span className="muted">
                {pages.items.length >= cap
                  ? '已显示前 ' + cap + ' 页'
                  : '已读取 ' + scan.done + '/' + (selected ? 1 : p.papers.length) + ' 篇'}
                {scan.reused ? ' · 复用 ' + scan.reused + ' 篇索引' : ''}
                {scan.blank ? ' · ' + scan.blank + ' 篇无文字层' : ''}
                {scan.failed ? ' · 无法读取 ' + scan.failed + ' 篇' : ''}
                {scan.limited ? ' · 范围过大，请指定原件' : ''}
              </span>
              {(scan.running || scan.stopped) && (
                <button className="ghost" onClick={scan.stopped ? scan.resume : scan.stop}>
                  {scan.stopped ? '继续' : '停止'}
                </button>
              )}
            </>
          )}
        </div>
      )}
      {advanced && (
        <HybridControls
          hybrid={hybrid}
          q={q}
          corpus={corpus}
          ready={!!ready}
          clear={clear}
          confirmClear={confirmClear}
          setInclude={setInclude}
        />
      )}
      <div className="scroller results search-results">
        {result.map(({ hit, item, match }, i) => {
          const isOpen = !!item && expanded === item.id
          const checked = !!item && picked.some((x) => x.id === item.id)
          return (
            <div key={item?.id ?? i} className="search-entry">
              <div className="row">
                <button className="list-row fill" onClick={() => onPick(hit)}>
                  <TabIcon id={hit.tab} />
                  <span className="cut fill">{hit.title}</span>
                  <span className="muted cut" title={hit.category}>
                    {match ? match + ' · ' : ''}
                    {hit.category}
                  </span>
                </button>
                {item && (
                  <IconButton
                    label={isOpen ? '收起片段' : '查看片段'}
                    aria-expanded={isOpen}
                    onClick={() => expand(isOpen ? undefined : item.id)}
                  >
                    {isOpen ? <ChevronDown /> : <ChevronRight />}
                  </IconButton>
                )}
              </div>
              {isOpen && item && (
                <div className="search-fragment">
                  <p>{item.material.text}</p>
                  <div className="row wrap">
                    <button
                      className="ghost"
                      onClick={() => {
                        onClose()
                        onNote(item.material.text, item.material.source, false, item.web)
                      }}
                    >
                      存为笔记
                    </button>
                    <button
                      className="ghost"
                      disabled={
                        !!item.hit.runId && !p.runs.some((r) => r.id === item.hit.runId && hasResult(r))
                      }
                      onClick={() => {
                        onClose()
                        onInsert({
                          web: item.web,
                          text: item.material.text,
                          noteId: item.hit.noteId,
                          source: item.material.source,
                          run: item.hit.runId ? p.runs.find((r) => r.id === item.hit.runId) : undefined,
                        })
                      }}
                    >
                      用于文稿
                    </button>
                    <button
                      className="btn"
                      aria-pressed={checked}
                      disabled={
                        !checked &&
                        (picked.length >= 12 ||
                          (!!item.hit.runId && !p.runs.some((r) => r.id === item.hit.runId && hasResult(r))))
                      }
                      onClick={() => toggle(item)}
                    >
                      {checked ? '移出本次资料' : '加入本次资料'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )
        })}
        {!result.length && <p className="muted">{pending ? '正在检索…' : '未找到匹配的资料'}</p>}
      </div>
      {!!picked.length && (
        <div className="row wrap">
          <div className="fill cut" title={picked.map((x) => x.material.label).join('\n')}>
            已选 {picked.length} 段资料
          </div>
          <button className="ghost" onClick={() => select([])}>
            清空选择
          </button>
          <button
            className="btn"
            onClick={() => {
              onClose()
              onInsert({ text: '', items: picked.map(insertItem) })
            }}
          >
            批量入稿
          </button>
          <button
            className="btn primary"
            onClick={() => {
              onClose()
              prepare({
                prompt: q.trim() || '核对所选资料及其依据。',
                materials: picked.map((x) => ({ ...x.material, web: x.web })),
              })
            }}
          >
            交给 Vell
          </button>
        </div>
      )}
    </Dialog>
  )
}
