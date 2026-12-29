import { useRef, useState, useLayoutEffect } from 'react'
import { FilePenLine, NotebookPen } from 'lucide-react'
import { ToolbarIcon } from '../../../shared/ToolbarButton'
import { Formula, Prose } from './Formula'
import { Trial } from './Trial'
import type { Guide, GuideNode, GuideStep, GuideTensor } from './guide'
import { evidenceKind } from './paragraph'

const tabs = ['解读', '依据', '试算', '旁注'] as const
const edgeNames = { main: '主路径', residual: '跳连', conditioning: '条件', loss: '损失' }
const phases = { forward: '前向', training: '训练', inference: '推理' }

function Tensors({ items }: { items: GuideTensor[] }) {
  return items.length ? (
    items.map((v, i) => (
      <div key={i} className="fg-tensor">
        <Prose text={v.name} />
        {v.shape && <Formula tex={v.shape} />} {v.dtype && <code>{v.dtype}</code>}
      </div>
    ))
  ) : (
    <span className="muted">未标明</span>
  )
}
function Design({ node }: { node: GuideNode }) {
  const r = node.rationale
  const items = [
    ['背景', r?.background],
    ['设计动机', r?.why_here !== node.mechanics.intuition ? r?.why_here : undefined],
    ['必要性', r?.necessity],
    ['替代方案', r?.alternatives.join('、')],
    ['移除影响 · 推断', r?.ablation_impact],
    ['对照实验 · 设想', r?.experiment_plan],
    ['实现细节', r?.implementation_notes],
  ]
  return (
    <>
      {items.map(
        ([title, value]) =>
          value && (
            <section key={title}>
              <h4>{title}</h4>
              <Prose text={value} />
            </section>
          ),
      )}
    </>
  )
}
function Explanation({ node, step }: { node: GuideNode; step?: GuideStep }) {
  const m = node.mechanics
  return (
    <>
      {node.role && node.role !== m.intuition && (
        <p>
          <Prose text={node.role} />
        </p>
      )}
      <dl className="fg-io">
        <dt>输入</dt>
        <dd>
          <Tensors items={node.io.inputs} />
        </dd>
        <dt>计算</dt>
        <dd>
          <Prose text={m.intuition} />
        </dd>
        {m.formula_latex && (
          <dd className="fg-maths">
            <Formula block tex={m.formula_latex} />
            {m.formula_notes.map((line, i) => (
              <p key={i} className="muted">
                <Prose text={line} />
              </p>
            ))}
          </dd>
        )}
        <dt>输出</dt>
        <dd>
          <Tensors items={node.io.outputs} />
        </dd>
      </dl>
      {step && step.narration !== node.role && step.narration !== m.intuition && (
        <p>
          <Prose text={step.narration} />
        </p>
      )}
      <Design node={node} />
      {m.pseudocode && (
        <details>
          <summary>伪代码</summary>
          <pre>{m.pseudocode}</pre>
        </details>
      )}
      {node.concepts.length > 0 && (
        <details>
          <summary>相关概念</summary>
          {node.concepts.map((v, i) => (
            <p key={i}>
              <b>
                <Prose text={v.term} />
              </b>{' '}
              <Prose text={v.brief} />
            </p>
          ))}
        </details>
      )}
    </>
  )
}
function Evidence({ guide, node, figureOnly }: { guide: Guide; node: GuideNode; figureOnly: boolean }) {
  return (
    <>
      {node.evidence.length === 0 && <p className="muted">此模块没有标注依据。</p>}
      {node.evidence.map((e, i) => (
        <section key={i}>
          <h4>
            {figureOnly && (e.kind === 'paper' || e.kind === 'experiment') ? '未核实' : evidenceKind[e.kind]}{' '}
            · <Prose text={e.locator} />
          </h4>
          <Prose text={e.claim} />
        </section>
      ))}
      {node.papers.map((item, i) => (
        <section key={i}>
          <h4>相关文献 · 待核实</h4>
          <p>{item.title}</p>
          <p className="muted">{item.authors_year}</p>
          {item.takeaway && <Prose text={item.takeaway} />}
        </section>
      ))}
      {!!guide.meta.uncertainties.length && (
        <section>
          <h4>待确认</h4>
          {guide.meta.uncertainties.map((u, i) => (
            <p key={i}>
              <Prose text={u} />
            </p>
          ))}
        </section>
      )}
    </>
  )
}
export function Overview({ guide, focus }: { guide: Guide; focus: (id: string) => void }) {
  const { meta } = guide
  return (
    <article className="fg-article" tabIndex={0}>
      <h3>
        <Prose text={meta.title} />
      </h3>
      {meta.source_paper && (
        <p className="muted">
          {meta.source_paper.title} · {meta.source_paper.figure}
        </p>
      )}
      <p>
        <Prose text={meta.core_insight} />
      </p>
      <p>
        <Prose text={meta.overview_summary} />
      </p>
      {guide.nodes.map((n) => (
        <section key={n.id} className="fg-chapter">
          <button className="ghost" onClick={() => focus(n.id)}>
            <Prose text={n.name} />
          </button>
          <Explanation node={n} step={guide.steps.find((s) => s.focus_node === n.id)} />
          {n.note && <p className="quote">{n.note}</p>}
        </section>
      ))}
      {meta.uncertainties.length > 0 && (
        <section>
          <h4>待确认</h4>
          {meta.uncertainties.map((s, i) => (
            <p key={i}>
              <Prose text={s} />
            </p>
          ))}
        </section>
      )}
    </article>
  )
}

type Props = {
  guide: Guide
  node: GuideNode
  step?: GuideStep
  focus: (id: string) => void
  edit: (partial: Partial<GuideNode>) => void
  figureOnly: boolean
  transfer?: (to: 'note' | 'write') => void
}
export function Inspector({ guide, node, step, focus, edit, figureOnly, transfer }: Props) {
  const [tab, select] = useState<(typeof tabs)[number]>('解读')
  const [notice, report] = useState('')
  const article = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    article.current!.scrollTop = 0
  }, [tab, node.id])
  useLayoutEffect(() => report(''), [node.id])
  function append(text: string) {
    const note = [node.note, text].filter(Boolean).join('\n\n')
    select('旁注')
    report('')
    if (note.length > 6000) {
      report('试算记录超出旁注字数限制，请先缩短旁注。')
      return
    }
    edit({ note })
  }
  const groups = guide.groups.filter((g) => g.node_ids.includes(node.id))
  const lines = guide.edges.filter((e) => e.source === node.id || e.target === node.id)
  return (
    <>
      <div className="row fg-bar">
        <div className="fg-tabs">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="fill" />
        {transfer && (
          <>
            <ToolbarIcon label="存为笔记" onClick={() => transfer('note')}>
              <NotebookPen />
            </ToolbarIcon>
            <ToolbarIcon label="用于文稿" onClick={() => transfer('write')}>
              <FilePenLine />
            </ToolbarIcon>
          </>
        )}
      </div>
      <article ref={article} className="fg-article" tabIndex={0} aria-label="模块解读">
        <div className="fg-heading">
          <h3>
            <Prose text={node.name} />
          </h3>
          <span>
            {[...groups.map((g) => g.label), step && phases[step.phase]].filter(Boolean).join(' · ')}
          </span>
        </div>
        {tab === '解读' && (
          <>
            <Explanation key={node.id} node={node} step={step} />
            {lines.length > 0 && (
              <details>
                <summary>数据流向</summary>
                {lines.map((e) => {
                  const incoming = e.target === node.id
                  const other = guide.nodes.find((n) => n.id === (incoming ? e.source : e.target))!
                  return (
                    <div key={e.id} className="fg-relation">
                      {edgeNames[e.type]} · {incoming ? '来自' : '传至'}
                      <button onClick={() => focus(other.id)}>{other.name}</button>
                      {e.label && <Prose text={e.label} />}{' '}
                      {e.tensor_shape && <Formula tex={e.tensor_shape} />}
                      {e.description && (
                        <p>
                          <Prose text={e.description} />
                        </p>
                      )}
                    </div>
                  )
                })}
              </details>
            )}
            {!!guide.symbol_glossary.length && (
              <details>
                <summary>符号表</summary>
                {guide.symbol_glossary.map((entry, i) => (
                  <p key={i}>
                    <Formula tex={entry.symbol} /> <Prose text={entry.meaning} />
                  </p>
                ))}
              </details>
            )}
          </>
        )}
        {tab === '依据' && <Evidence guide={guide} node={node} figureOnly={figureOnly} />}
        <div hidden={tab !== '试算'}>
          <Trial key={node.id} operation={node.operation} onRecord={append} />
        </div>
        {tab === '旁注' && (
          <>
            <textarea
              className="field"
              value={node.note ?? ''}
              rows={10}
              maxLength={6000}
              aria-label="模块旁注"
              onChange={(e) => edit({ note: e.target.value })}
            />
            {notice && <p role="alert">{notice}</p>}
          </>
        )}
      </article>
    </>
  )
}
