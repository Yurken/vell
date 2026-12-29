import { validTaskFields } from '../backup/taskFields'
import { interruptReceipts } from '../assistant/checkpoints'
import { emptyWorkspace, type Workspace } from '../../shared/model'
import { list, noteFields, shape } from '../backup/guards'
import { validMindData } from '../backup/mindMapGuard'
import { validPlotData } from '../backup/plotGuard'
import { validVisuals } from '../assistant/visualProposal'
import { validRecentItems } from './recentItems'

const note = shape({}, noteFields)
const validNotes = shape({ notes: list(note) }, { deletedNotes: list(shape({ note })) })

export function parseWorkspace(raw: string | null, interrupt = true): Workspace {
  if (raw === null) return emptyWorkspace()
  const data = JSON.parse(raw) as Workspace
  if (
    data?.schema !== 1 ||
    !Array.isArray(data.projects) ||
    !data.projects.some((p) => p.id === data.active)
  ) {
    throw new Error('无法识别此工作区，原始数据已保留')
  }
  for (const p of data.projects) {
    if (
      !p.drafts.some((d) => d.id === p.draftId) ||
      !Array.isArray(p.papers) ||
      !validNotes(p) ||
      !Array.isArray(p.tabs) ||
      !Array.isArray(p.messages) ||
      p.messages.some((m) => !validTaskFields(m) || (m.visuals !== undefined && !validVisuals(m.visuals))) ||
      !Array.isArray(p.submissions) ||
      !Array.isArray(p.runs) ||
      (p.recentItems !== undefined && !validRecentItems(p.recentItems)) ||
      !validMindData(p) ||
      !validPlotData(p)
    ) {
      throw new Error('项目数据不完整，原始数据已保留')
    }
    for (const m of p.messages)
      if (interrupt && m.busy) {
        interruptReceipts(m)
        m.busy = false
        m.error = '任务已中断，已保留部分结果'
      }
  }
  return data
}
