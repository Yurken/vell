import { lazy, Suspense, useState } from 'react'
import { ClipboardPaste, FileInput, FolderCode, Plus } from 'lucide-react'
import {
  type Project,
  type Attachment,
  type EditProject,
  type Go,
  type Run,
  type Prepare,
  type Source,
} from '../../shared/model'
import { IconButton, Title } from '../../shared/ui'
import type { Hit } from '../workspace/shared'
import { rememberRun } from '../workspace/recentRuns'
import { visitRun } from '../workspace/edits'
import { ExperimentDetails } from './ExperimentDetails'
import { SupplementPanel } from './SupplementPanel'
import { useSupplement } from './useSupplement'
import { selectSupplement } from '../submission/supplement'
import { ComparisonInsert } from './ComparisonInsert'
import { RunsTable } from './RunsTable'
import { LogDialogs } from './LogDialogs'
import { saveRecords } from './recordChanges'
import { Comparison } from './Comparison'
import { RecordDialog } from './RunDialogs'
import { type RunInput } from './shared'
import { useLogImport } from './useLogImport'
import { DirectoryBar } from './DirectoryBar'
import { useExperimentDirectory } from './useExperimentDirectory'

const ImportDialog = lazy(() => import('./ImportDialog').then((m) => ({ default: m.ImportDialog })))
const SnapshotDialog = lazy(() => import('./SnapshotDialog').then((m) => ({ default: m.SnapshotDialog })))
const MetricDialog = lazy(() => import('./MetricDialog').then((m) => ({ default: m.MetricDialog })))
type Props = {
  pick?: (hit: Hit) => void
  prepare: Prepare
  project: Project
  edit: EditProject
  go: Go
  onInsertRun: (run: Run, image?: Attachment) => void
  openSource: (source: Source, fromRunId?: string) => void
  notify: (text: string) => void
}

export function Experiments(props: Props) {
  return <ProjectRuns key={props.project.id} {...props} />
}

function ProjectRuns({ project, edit, go, prepare, pick, onInsertRun, openSource, notify }: Props) {
  const ids = project.compareRuns ?? []
  const setIds = (next: string[]) =>
    edit((p) => {
      p.compareRuns = next
    })
  const [detailId, showDetail] = useState('')
  function setDetailId(id: string) {
    showDetail(id)
    if (id && project.recentRunIds?.[0] !== id) edit(visitRun(id))
  }
  const supplement = useSupplement(project, edit, go)
  const [snapshots, setSnapshots] = useState(false)
  const [metrics, setMetrics] = useState(false)
  const local = useExperimentDirectory(project.id)
  const logs = useLogImport()
  const { fileInput, reading, record, sheet, setRecord, setSheet, openLog } = logs
  const [inserting, setInserting] = useState(false)
  const selected = ids.flatMap((id) => project.runs.find((r) => r.id === id) ?? [])
  const detail = project.runs.find((r) => r.id === detailId)

  function save(records: RunInput[], keepOpen = false) {
    let issue = '当前项目不可用。'
    edit((p) => {
      issue = saveRecords(p, records, record)
      if (!issue && records.length === 1) {
        const id = record && 'id' in record && typeof record.id === 'string' ? record.id : p.runs[0]?.id
        if (id) rememberRun(p, id)
      }
      const task = p.supplement
      if (!issue && records.length === 1 && task && !task.candidateId && !(record && 'id' in record))
        selectSupplement(p, task.id, p.runs[0].id)
    })
    if (issue) return issue
    notify(sheet ? '已导入 ' + records.length + ' 条实验记录' : '已保存实验记录')
    setRecord(undefined)
    if (!keepOpen) setSheet(undefined)
    return ''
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
            <IconButton label="粘贴实验表格" disabled={reading} onClick={() => logs.setPaste(true)}>
              <ClipboardPaste />
            </IconButton>
            <button className="btn" disabled={reading} onClick={() => fileInput.current?.click()}>
              <FileInput />
              {reading ? '正在读取' : '导入日志'}
            </button>
            <button
              className="btn primary"
              disabled={reading}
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
      {project.supplement && <SupplementPanel project={project} flow={supplement} />}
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
          <RunsTable project={project} choose={choose} onInsertRun={onInsertRun} setDetailId={setDetailId} />
        </>
      ) : (
        <div className="empty">暂无实验记录。可导入 CSV、TSV 或文本日志。</div>
      )}

      <Suspense fallback={null}>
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
            pick={pick}
            project={project}
            run={detail}
            edit={edit}
            go={go}
            prepare={prepare}
            openSource={openSource}
            onInsertRun={onInsertRun}
            openRelated={setDetailId}
            previewReply={supplement.open}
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
        <LogDialogs logs={logs} />
        {sheet && (
          <ImportDialog runs={project.runs} sheet={sheet} onSave={save} onClose={() => setSheet(undefined)} />
        )}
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
      </Suspense>
    </div>
  )
}
