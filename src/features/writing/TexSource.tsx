import { useState } from 'react'
import { Dialog } from '../../shared/ui'
import { currentDraft } from '../../shared/model'
import { applyInsert } from './shared'
import { asTex } from './texWriter'
import { equationLabels, texParagraph } from './texSyntax'
import { TexImport } from './TexImport'
import type { TexProps } from './useTexChanges'
import './texSource.css'

function Examples({ draft, project, edit, done, close }: TexProps & { close: () => void }) {
  const [error, fail] = useState('')
  const labels = equationLabels(draft.blocks)
  let next = 'eq:loss'
  for (let n = 2; labels.has(next); n++) next = 'eq:loss' + n
  const key = [...labels].find(([, count]) => count === 1)?.[0]
  const options = [
    ['行内公式', '距离为 $L_2$。'],
    ['独立公式', '$$x=\\frac{a}{b}$$'],
    ['编号公式', '$$L_2=\\sum_{i=1}^{n}(x_i-y_i)^2$$ {#' + next + '}'],
    ['公式引用', '见式 \\eqref{' + (key ?? next) + '}。'],
    ['三线表', '| 方法 | 准确率 |\n| --- | ---: |\n| 基线 | — |\n| 复测 | — |'],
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
    <Dialog title="公式与表格" onClose={close}>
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
      <span className="muted">示例单独成段。编号公式与三线表各占一段。</span>
      {error && (
        <div role="alert" className="red">
          {error}
        </div>
      )}
    </Dialog>
  )
}

export default function TexSource(props: TexProps) {
  const [modal, open] = useState<'examples' | 'import'>()
  const { project, draft, done } = props
  const labels = equationLabels(draft.blocks)
  const close = () => open(undefined)
  return (
    <>
      <div className="tex-tools">
        <div className="row wrap">
          <button className="btn" onClick={() => open('examples')}>
            公式与表格
          </button>
          <button className="btn" onClick={() => open('import')}>
            导入 TeX 修改
          </button>
        </div>
        {draft.blocks.map((block, i) => {
          const issue = texParagraph(block, labels).issue
          return (
            issue && (
              <button className="link" key={block.id} onClick={() => done(block.id)}>
                第 {i + 1} 段 · {issue}
              </button>
            )
          )
        })}
      </div>
      <pre className="tex">{asTex(project, draft)}</pre>
      {modal === 'examples' && <Examples {...props} close={close} />}
      {modal === 'import' && <TexImport {...props} close={close} />}
    </>
  )
}
