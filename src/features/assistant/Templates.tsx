import { useState } from 'react'
import { ArrowLeft, Copy, Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { type EditProject, type Project, type PromptTemplate, uid } from '../../shared/model'
import { Dialog, IconButton } from '../../shared/ui'
import { builtins, renderTemplate, validTemplate, variables } from './shared'

type Props = {
  project: Project
  edit: EditProject
  onApply: (text: string) => void
  onClose: () => void
}

function Fill({ template, onApply }: { template: PromptTemplate; onApply: Props['onApply'] }) {
  const [values, setValues] = useState(new Map<string, string>())
  const fields = variables(template.text)
  return (
    <>
      {fields.map((field, index) => (
        <label key={field}>
          {field}
          <input
            className="field"
            data-focus={index === 0 || undefined}
            value={values.get(field) ?? ''}
            onChange={(e) => setValues(new Map(values).set(field, e.target.value))}
          />
        </label>
      ))}
      <p className="quote">{renderTemplate(template.text, values)}</p>
      <div className="actions">
        <button
          className="btn primary"
          disabled={fields.some((field) => !values.get(field)?.trim())}
          onClick={() => onApply(renderTemplate(template.text, values))}
        >
          填入问题
        </button>
      </div>
    </>
  )
}

export function Templates({ project, edit, onApply, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<PromptTemplate>()
  const [selected, setSelected] = useState<PromptTemplate>()
  const [deleting, setDeleting] = useState<string>()
  const personal = project.promptTemplates ?? []
  const items = [...personal, ...builtins].filter(({ name, text }) =>
    (name + '\n' + text).toLowerCase().includes(query.toLowerCase().trim()),
  )
  function back() {
    setEditing(undefined)
    setSelected(undefined)
    setDeleting(undefined)
  }
  function update(template: PromptTemplate) {
    edit((p) => {
      const items = (p.promptTemplates ??= [])
      const index = items.findIndex((t) => t.id === template.id)
      if (index === -1) items.unshift(template)
      else items[index] = template
    })
    back()
    setQuery('')
  }
  function remove(template: PromptTemplate) {
    if (deleting !== template.id) return setDeleting(template.id)
    edit((p) => {
      p.promptTemplates = p.promptTemplates?.filter((t) => t.id !== template.id || t.locked)
    })
    back()
  }
  const custom = editing && personal.some((t) => t.id === editing.id)
  return (
    <Dialog title="提示模板" onClose={onClose}>
      {(selected || editing) && (
        <div className="row">
          <IconButton label="返回模板列表" onClick={back}>
            <ArrowLeft />
          </IconButton>
          <strong className="cut">{selected?.name ?? (custom ? '编辑模板' : '新建模板')}</strong>
        </div>
      )}
      {selected ? (
        <Fill template={selected} onApply={onApply} />
      ) : editing ? (
        <>
          <label>
            模板名称
            <input
              className="field"
              value={editing.name}
              maxLength={80}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </label>
          <label>
            模板内容
            <textarea
              className="field"
              rows={7}
              value={editing.text}
              placeholder="例如：将所选段落翻译为{{目标语言}}，保留引用与公式。"
              onChange={(e) => setEditing({ ...editing, text: e.target.value })}
            />
          </label>
          <p className="muted">{'用 {{变量名}} 标记每次使用时填写的内容。'}</p>
          {editing.text.trim() && !validTemplate(editing.text) && (
            <p className="red" role="alert">
              请检查变量名称和括号是否完整。
            </p>
          )}
          <div className="actions">
            <button className="btn" onClick={back}>
              取消
            </button>
            <button
              className="btn primary"
              disabled={!editing.name.trim() || !validTemplate(editing.text)}
              onClick={() => update({ ...editing, name: editing.name.trim(), text: editing.text.trim() })}
            >
              保存模板
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <input
              type="search"
              data-focus
              className="field fill"
              aria-label="搜索模板"
              placeholder="搜索模板"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setDeleting(undefined)
              }}
            />
            <button className="btn" onClick={() => setEditing({ id: uid(), name: '', text: '' })}>
              <Plus />
              新建模板
            </button>
          </div>
          <div className="scroller results">
            {items.length === 0 && <p className="muted">没有匹配的模板</p>}
            {items.map((template) => (
              <div key={template.id} className="list-row template-entry">
                <button className="fill" title={template.text} onClick={() => setSelected(template)}>
                  <span className="cut">{template.name}</span>
                </button>
                {builtins.includes(template) ? (
                  <IconButton
                    label={'复制 ' + template.name}
                    onClick={() => setEditing({ ...template, id: uid(), name: template.name + ' 副本' })}
                  >
                    <Copy />
                  </IconButton>
                ) : (
                  <>
                    <IconButton
                      label={(template.locked ? '解锁 ' : '锁定 ') + template.name}
                      onClick={() => update({ ...template, locked: !template.locked })}
                    >
                      {template.locked ? <Lock /> : <LockOpen />}
                    </IconButton>
                    {!template.locked && (
                      <>
                        <IconButton label={'编辑 ' + template.name} onClick={() => setEditing(template)}>
                          <Pencil />
                        </IconButton>
                        {deleting === template.id ? (
                          <button className="ghost red" onClick={() => remove(template)}>
                            确认删除
                          </button>
                        ) : (
                          <IconButton label={'删除 ' + template.name} onClick={() => remove(template)}>
                            <Trash2 />
                          </IconButton>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </Dialog>
  )
}
