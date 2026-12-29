import { ArrowLeft } from 'lucide-react'
import type { SearchReturn } from './useWorkspaceSearch'
import './searchReturn.css'

export function ReturnToSearch({ action }: { action: SearchReturn }) {
  return (
    <button
      className="ghost search-return"
      title={action.blocked ? '请先停止当前任务或等待导入完成。' : action.label + '继续检索'}
      aria-label={action.label}
      disabled={action.blocked}
      onClick={action.go}
    >
      <ArrowLeft />
      <span>{action.label}</span>
    </button>
  )
}
