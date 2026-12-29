import { ToolbarIcon } from '../../shared/ToolbarButton'
import { lazy, Suspense, useState } from 'react'
import { CalendarDays, Plus, SearchCheck, MessageSquare, History, Pencil } from 'lucide-react'
import { Cite, Title, Dialog } from '../../shared/ui'
import { type Project, type EditProject, type Source, type PlanItem, type Prepare } from '../../shared/model'
import type { RunInput } from '../experiments/shared'
import type { Hit } from '../workspace/shared'
import { useAgendaTarget } from './useAgendaTarget'
import { PlanDialog } from './LazyPlanDialog'
import type { EvidenceTarget } from './planEvidence'
import './research.css'

const AgendaDialog = lazy(() => import('./AgendaDialog').then((m) => ({ default: m.AgendaDialog })))

export function Plan({
  project: p,
  edit,
  openSource,
  prepare,
  discover,
  openRun,
  record,
  pick,
}: {
  project: Project
  edit: EditProject
  openSource: (s: Source) => void
  prepare: Prepare
  discover: (q: string, target?: EvidenceTarget) => void
  openRun: (id: string) => void
  record: (r: RunInput) => void
  pick: (hit: Hit) => void
}) {
  const [dialog, set] = useState<'add' | 'revise' | 'versions' | 'agenda'>()
  const list = p.plans ?? []
  const item = list.find((x) => x.id === p.planId) ?? list[0]
  const current = item?.versions[0]
  const close = () => set(undefined)
  const { detail, openDeadline } = useAgendaTarget(pick, close)
  const evidence = (version: PlanItem['versions'][number]) =>
    version.sources.map(({ kind, source }, i) => (
      <div key={i} className="row">
        <span className={kind === '反例' ? 'red' : 'muted'}>{kind}</span>
        <Cite project={p} source={source} onOpen={openSource} />
      </div>
    ))
  return (
    <div className="page">
      <Title
        actions={
          <>
            <ToolbarIcon label="日程" onClick={() => set('agenda')}>
              <CalendarDays />
            </ToolbarIcon>
            <ToolbarIcon label="添加计划" onClick={() => set('add')}>
              <Plus />
            </ToolbarIcon>
          </>
        }
      >
        研究计划
      </Title>
      <label className="stack">
        研究问题
        <textarea
          className="field"
          rows={2}
          value={p.question}
          onChange={(e) =>
            edit((x) => {
              x.question = e.target.value
            })
          }
        />
      </label>
      <div className="row wrap plan-actions">
        <ToolbarIcon label="检索文献" onClick={() => discover(p.question)}>
          <SearchCheck />
        </ToolbarIcon>
        <ToolbarIcon
          label="请 Vell 分析"
          disabled={!p.question.trim()}
          onClick={() =>
            prepare({
              prompt: '梳理研究假设、可验证的指标与尚缺的证据。',
              materials: [{ label: '研究问题', text: p.question }],
            })
          }
        >
          <MessageSquare />
        </ToolbarIcon>
      </div>
      {!!item && (
        <div className="relations">
          <div className="relation-list">
            {list.map((x) => (
              <button
                key={x.id}
                className="list-row"
                aria-current={x.id === item.id}
                onClick={() =>
                  edit((d) => {
                    d.planId = x.id
                  })
                }
              >
                <span className="muted">{x.done ? '已完成' : x.kind}</span>
                <span className="cut">{x.versions[0].text}</span>
              </button>
            ))}
          </div>
          <div className="stack relation-body" ref={detail} data-plan={item.id}>
            <div className="row">
              <label className="row">
                <input
                  type="checkbox"
                  checked={item.done}
                  onChange={(e) =>
                    edit((d) => {
                      d.plans!.find((x) => x.id === item.id)!.done = e.target.checked
                    })
                  }
                />
                已完成
              </label>
              <span className="muted fill">{item.date}</span>
              <ToolbarIcon label="修订计划" onClick={() => set('revise')}>
                <Pencil />
              </ToolbarIcon>
              <ToolbarIcon label="计划版本" onClick={() => set('versions')}>
                <History />
              </ToolbarIcon>
            </div>
            <p className="prose">{current.text}</p>
            {evidence(current)}
            {p.runs
              .filter((r) => r.planId === item.id)
              .map((r) => (
                <button key={r.id} className="list-row" onClick={() => openRun(r.id)}>
                  实验 · {r.name}
                </button>
              ))}
            <div className="row wrap">
              <button
                className="btn"
                onClick={() => discover(current.text, { projectId: p.id, planId: item.id, version: current })}
              >
                查找依据
              </button>
              <button
                className="btn"
                onClick={() =>
                  record({
                    name: current.text.slice(0, 70),
                    config: '',
                    log: '',
                    result: '',
                    planId: item.id,
                    source: current.sources[0]?.source,
                  })
                }
              >
                记录实验
              </button>
              <button
                className="btn"
                onClick={() =>
                  prepare({
                    prompt: '拟定可检验的实验方案，区分已有证据、假设与反例。',
                    materials: [
                      { label: item.kind, text: current.text },
                      ...current.sources.map((s) => ({
                        label: s.kind,
                        text: s.source.quote,
                        source: s.source,
                      })),
                    ],
                  })
                }
              >
                设计实验
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog === 'agenda' && (
        <Suspense fallback={null}>
          <AgendaDialog project={p} open={openDeadline} close={close} />
        </Suspense>
      )}
      {(dialog === 'add' || dialog === 'revise') && (
        <PlanDialog
          project={p}
          edit={edit}
          initial={dialog === 'revise' ? item : undefined}
          onClose={close}
        />
      )}
      {dialog === 'versions' && (
        <Dialog title="计划版本" onClose={close}>
          {item.versions.map((v, i) => (
            <div key={i} className="stack">
              <span className="muted">
                版本 {item.versions.length - i} · {new Date(v.created).toLocaleString()}
              </span>
              <p>{v.text}</p>
              {evidence(v)}
            </div>
          ))}
        </Dialog>
      )}
    </div>
  )
}
