import type { ChangeEvent } from 'react'
import type { BibliographicForm } from './bibliographicForm'

type Props = { form: BibliographicForm; change: (patch: Partial<BibliographicForm>) => void }
export function BibliographicFields({ form, change }: Props) {
  const bind = (key: keyof BibliographicForm) => ({
    value: form[key],
    className: 'field',
    onChange: (event: ChangeEvent<HTMLInputElement>) => change({ [key]: event.target.value }),
  })
  return (
    <>
      <label>
        标题
        <input {...bind('title')} data-focus required />
      </label>
      <div className="row">
        <label className="fill">
          作者
          <input {...bind('authors')} />
        </label>
        <label className="fill">
          期刊或会议
          <input {...bind('venue')} />
        </label>
      </div>
      <div className="row">
        <label className="lib-year">
          年份
          <input {...bind('year')} inputMode="numeric" />
        </label>
        <label className="fill">
          DOI
          <input {...bind('doi')} spellCheck={false} />
        </label>
      </div>
      <label>
        引用键
        <input
          {...bind('bibKey')}
          maxLength={80}
          pattern="[A-Za-z0-9][A-Za-z0-9._:\-]{0,79}"
          title="以字母或数字开头，可含句点、连字符、下划线和冒号"
          spellCheck={false}
          placeholder="留空时自动生成"
        />
      </label>
    </>
  )
}
