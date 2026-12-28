import { useMemo, useState } from 'react'
import { SlidersHorizontal, ChevronDown, ChevronRight } from 'lucide-react'
import type { Prepare, Project, Source } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { TabIcon } from '../workspace/Navigation'
import { find, type Hit } from '../workspace/shared'
import type { Insert } from '../writing/shared'
import { useFullText } from './useFullText'
import { cap, usePageMatches } from './usePageMatches'
import { vectorCorpus, within, scopes, type Scope, type Passage } from './corpus'
import { limit, useHybrid } from './useHybrid'
import './search.css'

type Props = {
  project: Project
  onPick: (hit: Hit) => void
  onClose: () => void
  prepare: Prepare
  onInsert: (item: Insert) => void
  onNote: (text: string, s?: Source) => void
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
          : find(p, q)
              .filter((hit) => within(hit, scope))
              .map((hit) => ({ hit }))),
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
        <div className="search-advanced">
          <div className="row">
            <input
              className="field fill"
              aria-label="本机向量模型"
              value={hybrid.cfg.model}
              placeholder="向量模型名称"
              disabled={hybrid.pending}
              onChange={(e) => hybrid.change({ ...hybrid.cfg, model: e.target.value })}
            />
            <label className="row">
              本机端口
              <input
                className="field"
                aria-label="本机端口"
                type="number"
                step={1}
                min={1}
                max={65535}
                disabled={hybrid.pending}
                value={hybrid.cfg.port}
                onChange={(e) => hybrid.change({ ...hybrid.cfg, port: e.target.value })}
              />
            </label>
          </div>
          <div className="muted">
            {corpus.length > 20000
              ? '待排序的段落超过 2 万，请缩小检索范围。'
              : corpus.length > limit
                ? '混合检索每次最多 ' + limit + ' 段，请缩小范围。'
                : '运行混合检索时，问题与范围内的 ' +
                  corpus.length +
                  ' 段资料将交由本机服务 127.0.0.1 处理。'}
          </div>
          <div className="row wrap">
            {clear ? (
              <>
                <span>清除全部项目的本机检索索引？</span>
                <button className="ghost" onClick={() => confirmClear(false)}>
                  取消
                </button>
                <button
                  className="btn"
                  onClick={() => {
                    setInclude(false)
                    confirmClear(false)
                    void hybrid.clear()
                  }}
                >
                  确认清除
                </button>
              </>
            ) : (
              <>
                <button className="ghost" disabled={hybrid.pending} onClick={() => confirmClear(true)}>
                  清除索引
                </button>
                <div className="fill" />
                {hybrid.pending ? (
                  <button className="btn" onClick={hybrid.stop}>
                    停止检索
                  </button>
                ) : (
                  <>
                    <button
                      className="btn"
                      disabled={!ready}
                      onClick={() => void hybrid.search(q, corpus, false)}
                    >
                      关键词排序
                    </button>
                    <button
                      className="btn primary"
                      disabled={!ready || !hybrid.valid || corpus.length > limit}
                      onClick={() => void hybrid.search(q, corpus, true)}
                    >
                      运行混合检索
                    </button>
                  </>
                )}
              </>
            )}
          </div>
          {hybrid.progress > 0 && (
            <span className="muted" role="status">
              已处理 {hybrid.progress}/{corpus.length} 段 · 复用 {hybrid.reused} 段
            </span>
          )}
          {hybrid.message && <div role="status">{hybrid.message}</div>}
        </div>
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
                        onNote(item.material.text, item.material.source)
                      }}
                    >
                      存为笔记
                    </button>
                    <button
                      className="ghost"
                      onClick={() => {
                        onClose()
                        onInsert({
                          text: item.material.text,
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
                      disabled={!checked && picked.length >= 12}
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
            className="btn primary"
            onClick={() => {
              onClose()
              prepare({
                prompt: q.trim() || '核对所选资料及其依据。',
                materials: picked.map((x) => x.material),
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
