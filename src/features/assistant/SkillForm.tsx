import { useState } from 'react'
import type { PromptTemplate } from '../../shared/model'
import { renderTemplate, variables } from './shared'
import { type Skill, type Destination, usedName, validSkill } from './skills'

type FillProps = {
  item: Skill
  repeat: boolean
  canExecute: boolean
  instruction?: string
  apply: (text: string, repeat: boolean, execute: boolean) => void
}

export function FillSkill({ item, repeat, apply, canExecute, instruction }: FillProps) {
  const template = item.template
  const [values, setValues] = useState(new Map<string, string>())
  const [again, setAgain] = useState(repeat)
  const fields = variables(template.text)
  const rendered = renderTemplate(template.text, values)
  const task = instruction?.trim() ? instruction.trimEnd() + '\n\n' + rendered : rendered
  const invalid =
    !!template.disabled || fields.some((field) => !values.get(field)?.trim()) || task.length > 64000
  return (
    <>
      <div className="scroller results stack">
        {fields.map((field, index) => (
          <label key={field} className="scope-label">
            {field}
            <input
              className="field"
              data-focus={index === 0 || undefined}
              value={values.get(field) ?? ''}
              onChange={(e) => setValues(new Map(values).set(field, e.target.value))}
            />
          </label>
        ))}
        <p className="quote">{task}</p>
      </div>
      {task.length > 64000 && (
        <p role="alert" className="red">
          内容超过 64,000 字符，请缩短变量值。
        </p>
      )}
      <div className="row between wrap">
        <label className="row">
          <input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} />
          在本次会话中连续使用
        </label>
        <div className="row">
          <button
            className={canExecute ? 'btn' : 'btn primary'}
            disabled={invalid}
            onClick={() => apply(rendered, again, false)}
          >
            编辑任务说明
          </button>
          {canExecute && (
            <button className="btn primary" disabled={invalid} onClick={() => apply(rendered, again, true)}>
              执行技能
            </button>
          )}
        </div>
      </div>
    </>
  )
}

type EditorProps = {
  editing: Skill
  creating: boolean
  common: PromptTemplate[]
  personal: PromptTemplate[]
  cancel: () => void
  save: (scope: Destination, item: PromptTemplate) => void
}

export function SkillEditor({ editing, creating, common, personal, cancel, save }: EditorProps) {
  const [scope, setScope] = useState<Destination>(editing.scope === '通用' ? '通用' : '当前项目')
  const [name, setName] = useState(editing.template.name)
  const [text, setText] = useState(editing.template.text)
  const item = { ...editing.template, name: name.trim(), text: text.trim() }
  const same = usedName(scope === '通用' ? common : personal, item)
  const valid = validSkill(item)
  return (
    <>
      <div className="row">
        <label className="fill">
          模板名称
          <input className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          保存范围
          <select
            className="field"
            value={scope}
            disabled={!creating}
            onChange={(e) => setScope(e.target.value as Destination)}
          >
            <option value="当前项目">当前项目</option>
            <option value="通用">通用 · 本机</option>
          </select>
        </label>
      </div>
      <div className="field-group">
        <label>
          模板内容
          <textarea
            className="field"
            rows={7}
            aria-describedby="template-hint"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="将所选段落翻译为{{目标语言}}，保留引用和公式。"
          />
        </label>
        <p className="hint" id="template-hint">
          用 <strong>{'{{变量名}}'}</strong> 标记待填内容。最多 32 个变量、64,000 字符。
        </p>
      </div>
      {same && (
        <p role="alert" className="red">
          此范围已有同名模板，请换一个名称。
        </p>
      )}
      {!valid && item.text && item.name && (
        <p role="alert" className="red">
          请检查变量括号、控制字符或文本长度。
        </p>
      )}
      <div className="actions">
        <button className="btn" onClick={cancel}>
          取消
        </button>
        <button className="btn primary" disabled={!valid || same} onClick={() => save(scope, item)}>
          保存模板
        </button>
      </div>
    </>
  )
}
