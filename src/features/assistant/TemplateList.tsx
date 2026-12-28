import { useState } from 'react'
import { Copy, Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { uid, type PromptTemplate } from '../../shared/model'
import { scopes, type Destination, type Skill } from './skills'
import type { TransferType } from './SkillTransfer'

type Props = {
  items: Skill[]
  manage: boolean
  setManage: (value: boolean) => void
  select: (skill: Skill) => void
  edit: (skill: Skill, creating: boolean) => void
  save: (scope: Destination, template: PromptTemplate) => void
  remove: (scope: Destination, template: PromptTemplate) => void
  move: (type: TransferType) => void
  multiple: boolean
}

export function TemplateList({
  items,
  manage,
  setManage,
  select,
  edit,
  save,
  remove,
  move,
  multiple,
}: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('全部')
  const [deleting, setDeleting] = useState<string>()
  const visible = items.filter(
    ({ scope, template }) =>
      (manage || !template.disabled) &&
      (filter === '全部' || scope === filter) &&
      (template.name + '\n' + template.text).toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <>
      <div className="row">
        <input
          type="search"
          className="field fill"
          data-focus
          aria-label="搜索模板"
          placeholder="搜索名称或正文"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setDeleting(undefined)
          }}
        />
        {manage ? (
          <button
            className="btn"
            onClick={() =>
              edit(
                {
                  scope: filter === '通用' ? '通用' : '当前项目',
                  template: { id: uid(), name: '', text: '' },
                },
                true,
              )
            }
          >
            <Plus />
            新建模板
          </button>
        ) : (
          <button className="btn" onClick={() => setManage(true)}>
            管理技能
          </button>
        )}
      </div>
      <div className="row between wrap">
        <div className="segments">
          {['全部', ...scopes].map((scope) => (
            <button
              key={scope}
              aria-pressed={scope === filter}
              onClick={() => {
                setFilter(scope)
                setDeleting(undefined)
              }}
            >
              {scope}
            </button>
          ))}
        </div>
        {manage && (
          <button
            className="link"
            onClick={() => {
              setManage(false)
              setDeleting(undefined)
            }}
          >
            选择技能
          </button>
        )}
      </div>
      <div className="scroller results">
        {visible.length === 0 && <p className="muted">没有匹配的模板</p>}
        {visible.map((item) => {
          const { scope, template } = item
          const key = scope + template.id
          return (
            <div key={key} className="list-row template-entry">
              <button
                className="fill"
                title={template.text}
                disabled={template.disabled}
                onClick={() => select(item)}
              >
                <span className="cut">{template.name}</span>
              </button>
              <span className="muted">{scope}</span>
              {manage && (
                <>
                  <IconButton
                    label={'复制 ' + template.name}
                    onClick={() =>
                      edit(
                        {
                          scope: '当前项目',
                          template: {
                            id: uid(),
                            name: template.name.slice(0, 77).replace(/[\uD800-\uDBFF]$/, '') + ' 副本',
                            text: template.text,
                          },
                        },
                        true,
                      )
                    }
                  >
                    <Copy />
                  </IconButton>
                  {scope !== '内置' && (
                    <>
                      <button
                        className="ghost"
                        aria-label={(template.disabled ? '启用 ' : '停用 ') + template.name}
                        onClick={() => {
                          save(scope, { ...template, disabled: !template.disabled })
                          setDeleting(undefined)
                        }}
                      >
                        {template.disabled ? '启用' : '停用'}
                      </button>
                      <IconButton
                        label={(template.locked ? '解锁 ' : '锁定 ') + template.name}
                        onClick={() => {
                          save(scope, { ...template, locked: !template.locked })
                          setDeleting(undefined)
                        }}
                      >
                        {template.locked ? <Lock /> : <LockOpen />}
                      </IconButton>
                      {!template.locked && (
                        <>
                          <IconButton label={'编辑 ' + template.name} onClick={() => edit(item, false)}>
                            <Pencil />
                          </IconButton>
                          {deleting === key ? (
                            <button
                              className="ghost red"
                              onClick={() => {
                                remove(scope, template)
                                setDeleting(undefined)
                              }}
                            >
                              确认删除
                            </button>
                          ) : (
                            <IconButton label={'删除 ' + template.name} onClick={() => setDeleting(key)}>
                              <Trash2 />
                            </IconButton>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
      {manage && (
        <div className="row wrap">
          {multiple && (
            <button className="ghost" onClick={() => move('从其他项目复制')}>
              从其他项目复制
            </button>
          )}
          <div className="fill" />
          <button className="btn" onClick={() => move('导入')}>
            导入技能
          </button>
          <button className="btn" onClick={() => move('导出')}>
            导出技能
          </button>
        </div>
      )}
    </>
  )
}
