import { useState } from 'react'
import { Copy, Lock, LockOpen, NotebookTabs, Pencil, Plus, Trash2 } from 'lucide-react'
import { IconButton } from '../../shared/ui'
import { uid, type PromptTemplate } from '../../shared/model'
import { useSearchCursor } from '../search/useSearchCursor'
import { matchingActions, unavailable, type ActionSkill } from '../tools/catalog'
import { ToolIcon, type ToolAccess } from '../tools/Tools'
import { scopes, type Destination, type Skill } from './skills'
import type { TransferType } from './SkillTransfer'

type Row = Skill | ActionSkill
const rowKey = (item: Row) =>
  'template' in item ? item.scope + ':' + item.template.id : 'action:' + item.id

type Props = ToolAccess & {
  items: Skill[]
  suggested?: ActionSkill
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
  suggested,
  launch,
  blocked,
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
  const templates = items.filter(
    ({ scope, template }) =>
      (manage || !template.disabled) &&
      (filter === '全部' || scope === filter) &&
      (template.name + '\n' + template.text).toLowerCase().includes(query.toLowerCase().trim()),
  )
  const actions = filter === '全部' || filter === '内置' ? matchingActions(query) : []
  const first = !query && suggested && actions.includes(suggested) ? suggested : undefined
  const visible: Row[] = [
    ...templates.filter((item) => item.scope !== '内置'),
    ...(first ? [first, ...actions.filter((row) => row !== first)] : actions),
    ...templates.filter((item) => item.scope === '内置'),
  ]
  const disabled = (row: Row) =>
    'template' in row ? !!row.template.disabled : unavailable(row.id, blocked)
  const cursor = useSearchCursor(visible, undefined, rowKey, disabled, false)
  function choose(row: Row) {
    if ('template' in row) select(row)
    else launch(row.id)
  }
  return (
    <>
      <div className="row">
        <input
          type="search"
          className="field fill"
          data-focus
          aria-label="搜索技能"
          placeholder="搜索技能或模板内容"
          {...cursor.inputProps}
          onKeyDown={(event) => cursor.navigate(event, choose)}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            cursor.resetCursor()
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
                cursor.resetCursor()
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
      <div className="scroller results" id={cursor.listId} ref={cursor.list}>
        {visible.length === 0 && <p className="muted">没有匹配的技能</p>}
        {visible.map((item, index) => {
          const id = cursor.rowId(index)
          const current = cursor.activeIndex === index ? 'location' : undefined
          if (!('template' in item))
            return (
              <button
                key={rowKey(item)}
                id={id}
                className="list-row template-entry"
                aria-label={item.name}
                aria-current={current}
                aria-description={disabled(item) ? '当前任务结束后可用' : item.group}
                disabled={disabled(item)}
                onClick={() => choose(item)}
              >
                <ToolIcon id={item.id} />
                <span className="cut fill">{item.name}</span>
                <span className="muted">内置 · {item.group}</span>
              </button>
            )
          const { scope, template } = item
          const key = rowKey(item)
          return (
            <div key={key} className="list-row template-entry" id={id} aria-current={current}>
              <button
                className="fill"
                title={template.text}
                disabled={template.disabled}
                onClick={() => select(item)}
              >
                <NotebookTabs />
                <span className="cut">{template.name}</span>
              </button>
              <span className="muted">{scope === '内置' ? '内置 · 模板' : scope}</span>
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
