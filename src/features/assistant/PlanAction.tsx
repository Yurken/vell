import { lazy, Suspense, useState, type RefObject } from 'react'
import { ListPlus } from 'lucide-react'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import type { Message, Project, EditProject } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { PlanDialog } from '../research/LazyPlanDialog'
import { completeAnswer, planFromAnswer, saveAnswerPlan, type AnswerPlan } from './answerPlan'

const PlanMaterials = lazy(() => import('./PlanMaterials').then((m) => ({ default: m.PlanMaterials })))
type Props = {
  project: Project
  message: Message
  answer: RefObject<HTMLDivElement | null>
  edit: EditProject
  pick: (hit: Hit) => void
}

function selectedText(answer: HTMLDivElement | null) {
  const selection = answer?.ownerDocument.getSelection()
  if (!answer || !selection || selection.isCollapsed || selection.rangeCount !== 1) return
  if (!answer.contains(selection.getRangeAt(0).commonAncestorContainer)) return
  // Selection preserves line breaks between rendered paragraphs and list items.
  return { text: selection.toString().trim(), rendered: answer.innerText }
}

export function PlanAction({ project, message, answer, edit, pick }: Props) {
  const [draft, show] = useState<AnswerPlan>()
  if (!completeAnswer(message)) return null
  return (
    <>
      <ToolbarIcon
        label="加入研究计划"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const selected = selectedText(answer.current)
          show(planFromAnswer(project, message, selected?.text, selected?.rendered))
        }}
      >
        <ListPlus />
      </ToolbarIcon>
      {draft && (
        <PlanDialog
          project={project}
          edit={edit}
          onClose={() => show(undefined)}
          prefill={{
            kind: '任务',
            text: draft.text,
            original: draft.answer,
            picker: (selected, add) =>
              draft.choices.length > 0 && (
                <Suspense fallback={null}>
                  <PlanMaterials project={project} choices={draft.choices} selected={selected} add={add} />
                </Suspense>
              ),
            create: (fields, version) => {
              let planId: string | undefined
              edit((p) => {
                planId = saveAnswerPlan(p, draft, fields, version)
              })
              if (!planId) return false
              pick({ tab: 'home', planId, category: '研究计划', title: version.text })
              return true
            },
          }}
        />
      )}
    </>
  )
}
