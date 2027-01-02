import { useState } from 'react'
import { TaskPanel } from '../../shared/ui'
import { currentDraft } from '../../shared/model'
import { applyInsert } from './shared'
import { equationLabels } from './texSyntax'
import type { TexProps } from './useTexChanges'
import './texSource.css'

export function TexExamples({ draft, project, edit, done, close }: TexProps & { close: () => void }) {
  const [error, fail] = useState('')
  const labels = equationLabels(draft.blocks)
  let next = 'eq:loss'
  for (let n = 2; labels.has(next); n++) next = 'eq:loss' + n
  const key = [...labels].find(([, count]) => count === 1)?.[0]
  const options = [
    ['行内公式', '距离为 $L_2$。'],
    ['独立公式', '\\[x=\\frac{a}{b}\\]'],
    ['编号公式', '\\begin{equation}\\label{' + next + '}\nL_2=\\sum_{i=1}^{n}(x_i-y_i)^2\n\\end{equation}'],
    ['公式引用', '见式 \\eqref{' + (key ?? next) + '}。'],
    [
      '三线表',
      [
        '\\begin{tabular}{lr}',
        '\\toprule',
        '方法 & 准确率 \\\\',
        '\\midrule',
        '基线 & — \\\\',
        '复测 & — \\\\',
        '\\bottomrule',
        '\\end{tabular}',
      ].join('\n'),
    ],
  ]
  const target = draft.blocks.find((b) => b.id === draft.cursor?.blockId) ?? draft.blocks.at(-1)!
  function insert(text: string) {
    let id: string | undefined
    edit((p) => {
      const d = currentDraft(p)
      if (
        p.id !== project.id ||
        d.id !== draft.id ||
        d.blocks.find((b) => b.id === target.id)?.text !== target.text
      )
        return
      if (applyInsert(p, { text }, target.id)) id = d.cursor?.blockId
    })
    if (id) done(id)
    else fail('插入位置已变化，请重新选择。')
  }
  return (
    <TaskPanel title="公式与表格" onClose={close}>
      <div className="scroller results stack">
        {options.map(([title, text]) => (
          <div className="stack" key={title}>
            <div className="row">
              <strong className="fill">{title}</strong>
              <button
                className="btn"
                disabled={title === '公式引用' && !key}
                aria-label={'插入' + title + '示例'}
                onClick={() => insert(text)}
              >
                插入示例
              </button>
            </div>
            <code className="tex-example">{text}</code>
          </div>
        ))}
      </div>
      <span className="hint">示例单独成段。编号公式与三线表各占一段。</span>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
    </TaskPanel>
  )
}
