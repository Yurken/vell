import type { ToolAccess } from '../tools/Tools'
import { suggestedAction } from '../tools/catalog'
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import type { EditProject, EditWorkspace, Project, PromptTemplate, Workspace } from '../../shared/model'
import { TaskPanel, IconButton } from '../../shared/ui'
import { skillList, transfer, type Skill, type Destination } from './skills'
import { FillSkill, SkillEditor } from './SkillForm'
import { SkillTransfer, type TransferType } from './SkillTransfer'
import { TemplateList } from './TemplateList'

type Props = {
  project: Project
  edit: EditProject
  workspace: Workspace
  update: EditWorkspace
  actions: ToolAccess
  current?: Skill
  wikiIssue?: string
  repeat?: Skill
  onRelease: () => void
  onApply: (text: string, skill: Skill, repeat: boolean, execute: boolean) => void
  canExecute: boolean
  onClose: () => void
}

export function Templates({
  project,
  edit,
  workspace,
  update,
  actions,
  current,
  wikiIssue,
  repeat,
  onRelease,
  onApply,
  canExecute,
  onClose,
}: Props) {
  const [manage, setManage] = useState(false)
  const [editing, setEditing] = useState<{ item: Skill; creating: boolean }>()
  const [selected, setSelected] = useState(current)
  const [moving, setMoving] = useState<TransferType>()
  const [notice, setNotice] = useState('')
  function back() {
    setEditing(undefined)
    setSelected(undefined)
    setMoving(undefined)
    setNotice('')
  }
  function change(scope: Destination, apply: (items: PromptTemplate[]) => void) {
    if (scope === '当前项目') edit((p) => apply((p.promptTemplates ??= [])))
    else update((w) => apply((w.promptTemplates ??= [])))
  }
  function retained(scope: Skill['scope'], id: string) {
    return repeat?.scope === scope && repeat.template.id === id
  }
  function save(scope: Destination, template: PromptTemplate) {
    change(scope, (items) => {
      const index = items.findIndex((t) => t.id === template.id)
      if (index < 0) items.unshift(template)
      else items[index] = template
    })
    if (retained(scope, template.id) && (template.disabled || editing)) onRelease()
    back()
  }
  function remove(scope: Destination, template: PromptTemplate) {
    change(scope, (items) => {
      const index = items.findIndex((t) => t.id === template.id && !t.locked)
      if (index >= 0) items.splice(index, 1)
    })
    if (retained(scope, template.id)) onRelease()
  }
  const title = selected?.template.name ?? (editing ? (editing.creating ? '新建模板' : '编辑模板') : moving)
  return (
    <TaskPanel placement="wide" title={manage ? '技能与提示模板' : '选择技能'} onClose={onClose}>
      {title && (
        <div className="row">
          <IconButton label="返回模板列表" onClick={back}>
            <ArrowLeft />
          </IconButton>
          <strong className="cut">{title}</strong>
        </div>
      )}
      {notice && (
        <p role="status" className="muted">
          {notice}
        </p>
      )}
      {selected ? (
        <FillSkill
          item={selected}
          wikiIssue={wikiIssue}
          repeat={retained(selected.scope, selected.template.id)}
          canExecute={canExecute}
          instruction={project.assistantDraft}
          apply={(text, again, execute) => onApply(text, selected, again, execute)}
        />
      ) : editing ? (
        <SkillEditor
          editing={editing.item}
          creating={editing.creating}
          common={workspace.promptTemplates ?? []}
          personal={project.promptTemplates ?? []}
          cancel={back}
          save={save}
        />
      ) : moving ? (
        <SkillTransfer
          mode={moving}
          workspace={workspace}
          project={project}
          onClose={back}
          onCopy={(scope, items) => {
            let count = 0
            change(scope, (existing) => {
              count = transfer(items, existing)
            })
            back()
            setNotice('已添加 ' + count + ' 项至' + scope)
          }}
        />
      ) : (
        <TemplateList
          items={skillList(project, workspace)}
          suggested={manage ? undefined : suggestedAction(project.assistantDraft ?? '')}
          blocked={actions.blocked}
          launch={(id) => {
            onClose()
            actions.launch(id)
          }}
          select={setSelected}
          multiple={workspace.projects.length > 1}
          manage={manage}
          setManage={setManage}
          save={save}
          remove={remove}
          edit={(item, creating) => {
            setNotice('')
            setEditing({ item, creating })
          }}
          move={(type) => {
            setNotice('')
            setMoving(type)
          }}
        />
      )}
    </TaskPanel>
  )
}
