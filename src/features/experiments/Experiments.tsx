import { useState } from 'react'
import { Copy, FileInput, FilePenLine, Pencil, Plus } from 'lucide-react'
import { uid, type Project, type EditProject, type Go, type Run, type Source } from '../../shared/model'
import { Dialog, IconButton, Title } from '../../shared/ui'
import { activeReviewTarget, appendResult, attachResult } from '../submission/shared'
import { Comparison } from './Comparison'
import { ImportDialog, RecordDialog, RunDetails } from './RunDialogs'
import { linkedRun, type RunInput } from './shared'
import { useLogImport } from './useLogImport'

type Props = {
  project: Project
  edit: EditProject
  go: Go
  onInsertRun: (run: Run) => void
  openSource: (source: Source) => void
  notify: (text: string) => void
}

export function Experiments(props: Props) {
  return <ProjectRuns key={props.project.id} {...props} />
}

function ProjectRuns({ project, edit, go, onInsertRun, openSource, notify }: Props) {
  const [ids, setIds] = useState<string[]>([])
  const [detailId, setDetailId] = useState('')
  const { fileInput, reading, record, sheet, setRecord, setSheet, openLog } = useLogImport(notify)
  const selected = project.runs.filter((r) => ids.includes(r.id))
  const detail = project.runs.find((r) => r.id === detailId)
  const review = activeReviewTarget(project)
  const locked = detail && linkedRun(project, detail.id)

  function save(records: RunInput[]) {
    if (record && 'id' in record && typeof record.id === 'string') {
      const id = record.id
      edit((p) => {
        const found = p.runs.find((r) => r.id === id)
        if (found && !linkedRun(p, id)) Object.assign(found, records[0])
      })
      notify('已保存实验记录')
    } else {
      const items = records.map((r) => ({ ...r, id: uid(), created: Date.now() }))
      edit((p) => p.runs.unshift(...items))
      if (items.length > 1 && items.length <= 4) setIds(items.map((r) => r.id))
      notify(items.length > 1 ? `已导入 ${items.length} 条实验记录` : '已保存实验记录')
    }
    setRecord(undefined)
    setSheet(undefined)
  }

  function choose(id: string) {
    if (ids.includes(id)) setIds(ids.filter((v) => v !== id))
    else if (ids.length < 4) setIds([...ids, id])
    else notify('每次可并列对比 4 条记录。')
  }

  return (
    <div className="page exp-page">
      <Title
        actions={
          <div className="row">
            <input
              hidden
              ref={fileInput}
              type="file"
              accept=".txt,.log,.csv,.tsv"
              aria-label="选择日志文件"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void openLog(file)
              }}
            />
            <button className="btn" disabled={reading} onClick={() => fileInput.current?.click()}>
              <FileInput />
              {reading ? '正在读取' : '导入日志'}
            </button>
            <button
              className="btn primary"
              onClick={() => setRecord({ name: '', config: '', result: '', log: '' })}
            >
              <Plus />
              记录实验
            </button>
          </div>
        }
      >
        实验
      </Title>
      {selected.length >= 2 && <Comparison runs={selected} clear={() => setIds([])} />}
      {project.runs.length ? (
        <>
          <div className="row exp-count">
            <h2 className="fill">运行记录</h2>
            {project.runs.length > 1 && (
              <span className="muted">
                {ids.length === 1 ? '再选一条进行对比' : ids.length === 0 ? '勾选对比' : ''}
              </span>
            )}
          </div>
          <table className="exp-table exp-runs">
            <thead>
              <tr>
                <th aria-label="对比" />
                <th>实验名称</th>
                <th>参数</th>
                <th>结果</th>
                <th aria-label="用于文稿" />
              </tr>
            </thead>
            <tbody>
              {project.runs.map((r) => (
                <tr key={r.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={'对比 ' + r.name}
                      checked={ids.includes(r.id)}
                      onChange={() => choose(r.id)}
                    />
                  </td>
                  <td>
                    <button className="exp-link" onClick={() => setDetailId(r.id)}>
                      {r.name}
                    </button>
                  </td>
                  <td>
                    <span>{r.config || '—'}</span>
                  </td>
                  <td>
                    <span>{r.result || '未记录'}</span>
                  </td>
                  <td>
                    {r.result && (
                      <IconButton label={r.name + ' · 用于文稿'} onClick={() => onInsertRun(r)}>
                        <FilePenLine />
                      </IconButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <div className="empty">暂无实验记录。可导入 CSV、TSV 或文本日志。</div>
      )}

      {detail && (
        <Dialog title="运行记录" onClose={() => setDetailId('')}>
          <RunDetails project={project} run={detail} openSource={openSource} />
          {review &&
            detail.result &&
            (!review.comment.runId || review.comment.runId === detail.id) &&
            appendResult(review.comment.reply, detail) !== review.comment.reply && (
              <div className="row exp-review">
                <span className="fill cut">
                  {review.venue} · 意见 {review.number}
                </span>
                <button
                  className="btn"
                  onClick={() => {
                    edit((p) => {
                      attachResult(p, review.comment.id, detail.id)
                    })
                    setDetailId('')
                    go('submission')
                  }}
                >
                  引用到审稿回复
                </button>
              </div>
            )}
          {locked && <p className="muted">本次记录已有引用。要调整参数或结果，请复制后编辑。</p>}
          <div className="actions">
            {!locked && (
              <button
                className="btn"
                onClick={() => {
                  setDetailId('')
                  setRecord(detail)
                }}
              >
                <Pencil />
                编辑
              </button>
            )}
            <button
              className="btn"
              onClick={() => {
                setDetailId('')
                setRecord({
                  name: detail.name + ' 副本',
                  config: detail.config,
                  result: detail.result,
                  log: detail.log,
                  source: detail.source,
                })
              }}
            >
              <Copy />
              复制记录
            </button>
            {detail.result && (
              <button
                className="btn primary"
                onClick={() => {
                  setDetailId('')
                  onInsertRun(detail)
                }}
              >
                用于文稿
              </button>
            )}
          </div>
        </Dialog>
      )}
      {record && (
        <RecordDialog
          project={project}
          record={record}
          onSave={(v) => save([v])}
          onClose={() => setRecord(undefined)}
        />
      )}
      {sheet && <ImportDialog sheet={sheet} onSave={save} onClose={() => setSheet(undefined)} />}
    </div>
  )
}
