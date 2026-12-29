import { ToolbarText } from '../../shared/ToolbarButton'
import { ArrowLeft } from 'lucide-react'
import type { SearchReturn } from './useWorkspaceSearch'
import './searchReturn.css'

type ReturnLink = Pick<SearchReturn, 'label' | 'go'> & { blocked?: boolean }
export function ReturnAction({ action }: { action: ReturnLink }) {
  return (
    <ToolbarText
      className="ghost search-return"
      title={action.blocked ? '请先停止当前任务或等待导入完成。' : action.label}
      aria-label={action.label}
      disabled={action.blocked}
      onClick={action.go}
    >
      <ArrowLeft />
      <span>{action.label}</span>
    </ToolbarText>
  )
}
