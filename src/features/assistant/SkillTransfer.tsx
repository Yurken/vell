import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import type { Project, PromptTemplate, Workspace } from '../../shared/model'
import { download } from '../../shared/files'
import {
  decodeSkills,
  encodeSkills,
  maxBytes,
  maxItems,
  planTransfer,
  type Destination,
  type SkillText,
} from './skills'

export type TransferType = '导入' | '导出' | '从其他项目复制'
type Props = {
  mode: TransferType
  project: Project
  workspace: Workspace
  onCopy: (scope: Destination, items: SkillText[]) => void
  onClose: () => void
}

function useSkillFile() {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [items, setItems] = useState<SkillText[]>([])
  async function load(file: File) {
    if (loading) return
    setLoading(true)
    setError('')
    setItems([])
    try {
      if (file.size > maxBytes) return setError('技能文件超过 2 MiB，请分批导入。')
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      setItems(decodeSkills(text))
    } catch {
      setError('无法读取此文件。请选择 Vell 导出的纯文本技能 JSON。')
    } finally {
      setLoading(false)
    }
  }
  return { input, error, loading, items, load }
}

export function SkillTransfer({ mode, project, workspace, onClose, onCopy }: Props) {
  const [scope, setScope] = useState<Destination>('当前项目')
  const [origin, setOrigin] = useState('')
  const [checks, setChecks] = useState<number[]>([])
  const file = useSkillFile()
  const others = workspace.projects.filter((p) => p.id !== project.id)
  const existing: PromptTemplate[] = (scope === '通用' ? workspace : project).promptTemplates ?? []
  const exporting = mode === '导出'
  const items = exporting
    ? existing
    : mode === '导入'
      ? file.items
      : (others.find((p) => p.id === origin)?.promptTemplates ?? [])
  const chosen = new Set(checks)
  const picked = items.filter((_, i) => chosen.has(i))
  const plan = exporting ? [] : planTransfer(picked, existing)
  const byItem = new Map(plan.map((entry) => [entry.item, entry]))
  const valid = exporting ? picked.length : plan.filter((item) => item.name).length
  const encoded = exporting ? encodeSkills(picked) : ''
  const tooLarge = exporting && (new Blob([encoded]).size > maxBytes || picked.length > maxItems)
  function confirm() {
    if (!valid || tooLarge) return
    if (!exporting) return onCopy(scope, picked)
    download('Vell-技能.json', encoded, 'application/json')
    onClose()
  }
  return (
    <>
      {mode === '从其他项目复制' && (
        <label>
          来源项目
          <select
            className="field"
            value={origin}
            onChange={(e) => {
              setOrigin(e.target.value)
              setChecks([])
            }}
          >
            <option value="">选择项目</option>
            {others.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {mode === '导入' && (
        <>
          <input
            ref={file.input}
            hidden
            aria-label="导入技能文件"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const selected = e.target.files?.[0]
              if (!selected) return
              setChecks([])
              void file.load(selected)
              e.target.value = ''
            }}
          />
          <button className="btn" disabled={file.loading} onClick={() => file.input.current?.click()}>
            <Upload />
            {file.loading ? '读取中…' : '选择技能文件'}
          </button>
          {file.error && (
            <p className="red" role="alert">
              {file.error}
            </p>
          )}
        </>
      )}
      <label>
        {exporting ? '导出范围' : '保存范围'}
        <select
          className="field"
          value={scope}
          onChange={(e) => {
            setScope(e.target.value as Destination)
            if (exporting) setChecks([])
          }}
        >
          <option value="当前项目">当前项目 · {project.name}</option>
          <option value="通用">通用 · 本机所有项目</option>
        </select>
      </label>
      {exporting && (
        <p className="hint">
          仅导出勾选的名称和模板正文。<strong>请检查正文是否含有私人资料。</strong>
        </p>
      )}
      {items.length > 0 ? (
        <div className="scroller results">
          <label className="row">
            <input
              type="checkbox"
              checked={checks.length === items.length}
              onChange={(e) => setChecks(e.target.checked ? items.map((_, i) => i) : [])}
            />
            全选 · {items.length}
          </label>
          {items.map((item, i) => {
            const result = byItem.get(item)
            return (
              <div key={i} className="list-row">
                <input
                  type="checkbox"
                  aria-label={item.name}
                  checked={chosen.has(i)}
                  onChange={(e) =>
                    setChecks(e.target.checked ? [...checks, i] : checks.filter((key) => key !== i))
                  }
                />
                <details className="fill scope-label">
                  <summary>{item.name}</summary>
                  <p className="quote">{item.text}</p>
                </details>
                {result && (result.reason || result.name !== item.name) && (
                  <span className="muted scope-label">{result.reason ?? '另存为 ' + result.name}</span>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        (origin || exporting) && <p className="muted">此范围没有可用模板。</p>
      )}
      {tooLarge && (
        <p role="alert" className="red">
          每份文件最多 500 项、2 MiB，请分批选择。
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={onClose}>
          取消
        </button>
        <button className="btn primary" onClick={confirm} disabled={!valid || tooLarge}>
          {exporting ? '导出所选' : mode === '导入' ? '导入所选' : '复制所选'} · {valid}
        </button>
      </div>
    </>
  )
}
