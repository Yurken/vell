import { validTaskFields } from '../backup/taskFields'
import { interruptReceipts } from '../assistant/checkpoints'
import { emptyWorkspace, paperTab, type Place, type Tab, type Workspace } from '../../shared/model'
import { tabs } from './find'
import { assistantMemories, list, noteFields, shape, validNotePremises } from '../backup/guards'
import { validMindData } from '../backup/mindMapGuard'
import { validPlotData } from '../backup/plotGuard'
import { validVisuals } from '../assistant/visualProposal'
import { validRecentItems } from './recentItems'
import { validTranslations } from '../reader/lineTranslations'

const fields = shape({}, noteFields)
const note = (value: unknown) => fields(value) && validNotePremises(value)
const validNotes = shape({ notes: list(note) }, { deletedNotes: list(shape({ note })) })

// A saved location can disappear independently of the research content.
// Recover only local navigation. Imported archives still require strict validation.
export function parseStoredWorkspace(raw: string | null): Workspace {
  const data = parseWorkspace(raw, false)
  for (const p of data.projects) {
    const available = new Set<Tab>(tabs)
    for (const paper of p.papers) available.add(paperTab(paper.id))
    const valid = (tab: Tab) => available.has(tab)
    if (!valid(p.view)) p.view = 'home'
    p.tabs = [...new Set([...p.tabs.filter(valid), p.view])]
    if (p.pinned) p.pinned = p.pinned.filter(valid)
    if (p.recent) p.recent = p.recent.filter(valid)
    if (p.returnTo !== undefined && !valid(p.returnTo)) delete p.returnTo
    if (p.history) {
      const recover = (stack: Place[]) => {
        const places = stack.filter((place) => valid(place?.tab))
        for (const place of places)
          if (place.returnTo !== undefined && !valid(place.returnTo)) delete place.returnTo
        return places
      }
      p.history.back = recover(p.history.back)
      p.history.forward = recover(p.history.forward)
    }
  }
  return data
}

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
      !p.papers.every(validTranslations) ||
      p.removedPapers?.some(({ paper }) => !validTranslations(paper)) ||
      !validNotes(p) ||
      (p.assistantMemories !== undefined && !assistantMemories(p.assistantMemories)) ||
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
