import { useState } from 'react'
import { FileInput, FilePenLine, FolderCode, Plus } from 'lucide-react'
import {
  uid,
  type Project,
  type EditProject,
  type Go,
  type Run,
  type Prepare,
  type Source,
} from '../../shared/model'
import { IconButton, Title } from '../../shared/ui'
import { ExperimentDetails } from './ExperimentDetails'
import { ComparisonInsert } from './ComparisonInsert'
import { hasResult } from './comparisonData'
import { Comparison } from './Comparison'
import { ImportDialog } from './ImportDialog'
import { RecordDialog } from './RunDialogs'
import { SnapshotDialog } from './SnapshotDialog'
import { MetricDialog } from './MetricDialog'
import { linkedRun, type RunInput } from './shared'
import { useLogImport } from './useLogImport'
import { DirectoryBar } from './DirectoryBar'
import { useExperimentDirectory } from './useExperimentDirectory'

type Props = {
  prepare: Prepare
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

function ProjectRuns({ project, edit, go, prepare, onInsertRun, openSource, notify }: Props) {
  const ids = project.compareRuns ?? []
  const setIds = (next: string[]) =>
    edit((p) => {
      p.compareRuns = next
    })
  const [detailId, setDetailId] = useState('')
  const [snapshots, setSnapshots] = useState(false)
  const [metrics, setMetrics] = useState(false)
  const local = useExperimentDirectory(project.id)
  const { fileInput, reading, record, sheet, setRecord, setSheet, openLog } = useLogImport(notify)
  const [inserting, setInserting] = useState(false)
  const selected = ids.flatMap((id) => project.runs.find((r) => r.id === id) ?? [])
  const detail = project.runs.find((r) => r.id === detailId)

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
            <button className="btn" disabled={reading} onClick={() => setSnapshots(true)}>
              <FolderCode />
              代码快照
            </button>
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
      <DirectoryBar local={local} importLog={(file) => void openLog(file)} />
      {selected.length >= 2 && (
        <Comparison
          runs={selected}
          clear={() => setIds([])}
          prepare={prepare}
          insert={() => setInserting(true)}
        />
      )}
      {inserting && (
        <ComparisonInsert
          project={project}
          edit={edit}
          runs={selected}
          close={() => setInserting(false)}
          onInserted={() => go('write')}
        />
      )}
      {project.runs.length ? (
        <>
          <div className="row exp-count">
            <h2 className="fill">运行记录</h2>
            <button className="btn" onClick={() => setMetrics(true)}>
              指标汇总
            </button>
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
                    {r.previousId && <small className="muted">修订版</small>}
                  </td>
                  <td>
                    <span>{r.config || '—'}</span>
                  </td>
                  <td>
                    <span className={r.status === '失败' ? 'red' : undefined}>
                      {r.status === '失败'
                        ? '失败' + (r.failure ? ' · ' + r.failure : '')
                        : r.status === '计划中'
                          ? '计划中'
                          : r.result || '未记录'}
                    </span>
                  </td>
                  <td>
                    {hasResult(r) && (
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

      {metrics && (
        <MetricDialog
          project={project}
          edit={edit}
          close={() => setMetrics(false)}
          done={() => {
            setMetrics(false)
            go('write')
          }}
        />
      )}
      {detail && (
        <ExperimentDetails
          project={project}
          run={detail}
          edit={edit}
          go={go}
          prepare={prepare}
          openSource={openSource}
          onInsertRun={onInsertRun}
          change={(item) => {
            setDetailId('')
            setRecord(item)
          }}
          close={() => setDetailId('')}
        />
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
      {snapshots && (
        <SnapshotDialog
          project={project}
          directory={local.directory}
          edit={edit}
          onClose={() => setSnapshots(false)}
          record={(snapshot) => {
            setSnapshots(false)
            setRecord({ name: '', config: '', result: '', log: '', codeSnapshotId: snapshot.id })
          }}
          importLog={(file, id) => {
            setSnapshots(false)
            void openLog(file, id)
          }}
          openRun={(id) => {
            setSnapshots(false)
            setDetailId(id)
          }}
        />
      )}
    </div>
  )
}
