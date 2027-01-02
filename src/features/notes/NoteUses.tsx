import { useState } from 'react'
import { ArrowUpRight, ChevronLeft } from 'lucide-react'
import { TaskPanel, IconButton } from '../../shared/ui'
import type { Note } from '../../shared/model'
import { changedPart } from '../writing/passage'
import { DraftVersions } from '../writing/DraftVersions'
import type { NotesProps } from './shared'
import { usesOf, location, revise, type Use } from './adoption'
import './adoption.css'

type Props = Pick<NotesProps, 'project' | 'pick' | 'notify' | 'edit'> & { note: Note; close: () => void }
function Compare({ original, current }: { original: string; current: string }) {
  if (original === current) return <p className="quote">{original || '空白段落'}</p>
  const diff = changedPart(original, current)
  return (
    <div className="nt-compare">
      <section>
        <span className="muted">文稿原段</span>
        <p>
          {diff.prefix}
          <del>{diff.removed}</del>
          {diff.suffix}
        </p>
      </section>
      <section>
        <span className="muted">当前笔记</span>
        <p>
          {diff.prefix}
          <ins>{diff.added}</ins>
          {diff.suffix}
        </p>
      </section>
    </div>
  )
}
export default function NoteUses({ note, project, close, pick, notify, edit }: Props) {
  const rows = usesOf(project, note)
  const [initial, set] = useState<{ row: Use; note: Note }>()
  const [value, change] = useState('')
  const [version, browse] = useState(false)
  const [error, warn] = useState('')
  const row = initial?.row
  function visit(item: Use) {
    close()
    pick(location(item))
  }
  function submit() {
    if (!initial) return
    let issue: string | undefined = '目标项目不可用。'
    edit((p) => {
      issue = revise(p, initial.note, initial.row, value)
    })
    if (issue) {
      warn(issue)
      return
    }
    visit(initial.row)
    notify('已更新段落，并保留修订前的版本')
  }
  const draft = project.drafts.find((d) => d.id === row?.draftId)
  if (version && draft && row?.version)
    return (
      <DraftVersions
        project={project}
        draft={draft}
        edit={edit}
        initial={row.version}
        pick={(hit) => {
          close()
          pick(hit)
        }}
        onClose={() => browse(false)}
        notify={notify}
      />
    )
  return (
    <TaskPanel title="稿件引用" onClose={close}>
      {!row ? (
        <div className="scroller results">
          {rows.map((item, i) => (
            <button
              key={i}
              className="list-row"
              onClick={() => {
                set({ row: item, note })
                change(item.block.text)
                warn('')
              }}
            >
              <span className="fill cut">
                {item.title} · 第 {item.index + 1} 段
              </span>
              <span className="muted">{item.status}</span>
            </button>
          ))}
          {!rows.length && <span className="muted">没有关联段落</span>}
        </div>
      ) : (
        <>
          <div className="row">
            <IconButton label="返回引用列表" onClick={() => set(undefined)}>
              <ChevronLeft />
            </IconButton>
            <span className="fill cut">
              {row.title} · 第 {row.index + 1} 段
            </span>
            <button
              className="ghost"
              onClick={() => (row.version && !row.submissionId ? browse(true) : visit(row))}
            >
              {row.submissionId ? '打开送审稿' : row.version ? '查看版本' : '定位段落'}
              <ArrowUpRight />
            </button>
          </div>
          <Compare original={row.block.text} current={initial.note.text} />
          {!row.version && row.block.text.trim() !== initial.note.text.trim() && (
            <>
              <label>
                修订段落
                <textarea
                  className="field"
                  aria-label="修订段落"
                  rows={4}
                  value={value}
                  onChange={(e) => change(e.target.value)}
                />
              </label>
              {error && (
                <span role="alert" className="red">
                  {error}
                </span>
              )}
              <div className="row wrap">
                <button
                  className="ghost"
                  disabled={!initial.note.text.trim() || value === initial.note.text}
                  onClick={() => change(initial.note.text)}
                >
                  填入笔记全文
                </button>
                <button
                  className="ghost"
                  disabled={value === row.block.text}
                  onClick={() => change(row.block.text)}
                >
                  还原原段
                </button>
                <span className="fill" />
                <button
                  className="btn primary"
                  disabled={!value.trim() || value === row.block.text}
                  onClick={submit}
                >
                  保存并打开文稿
                </button>
              </div>
            </>
          )}
        </>
      )}
    </TaskPanel>
  )
}
