import { useMemo, useRef, useState, useLayoutEffect } from 'react'
import { paperTab, type Source } from '../../shared/model'
import type { LibraryProps } from './shared'
import type { Finding } from './surveyFindings'
import { surveyBaseline, writeSurvey } from './surveyDraft'
import { suggestedDraft, surveyRows, surveySignature, type SurveyRow, type SurveyUse } from './surveyUsage'
import { returnSurvey, clearSurvey, suspendSurvey, type SurveyForm } from './surveySession'
import { pageOf } from './pagination'

export function useSurveyPreview(controls: LibraryProps, rows: Finding[], close: () => void) {
  const { project: p, edit, pick, notify, go, openSource } = controls
  const [saved] = useState(() => returnSurvey(p))
  const [view, setView] = useState<SurveyForm>(
    () =>
      saved?.form ?? {
        draftId: suggestedDraft(rows, p.drafts, p.draftId)?.id ?? 'new',
        section: '',
        heading: '',
        title: p.name + ' · 文献综述',
        excluded: new Set(),
        approved: new Map(),
        filter: '全部',
        query: '',
      },
  )
  const [issue, setIssue] = useState('')
  const [editing, setEditing] = useState<string>()
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (saved && list.current) list.current.scrollTop = saved.scroll
    clearSurvey(p.id)
  }, [saved, p.id])
  const creating = view.draftId === 'new'
  const draft = creating ? undefined : p.drafts.find((d) => d.id === view.draftId)
  const baseline = useMemo(() => draft && surveyBaseline(draft), [draft])
  const papers = useMemo(() => new Map(p.papers.map((f) => [f.id, f])), [p.papers])
  const items = useMemo(() => surveyRows(rows, draft), [rows, draft])
  function checked(row: SurveyRow) {
    if (!row.uses.length) return !view.excluded.has(row.key)
    return !row.duplicate && view.approved.has(row.key) && view.approved.get(row.key) === surveySignature(row)
  }
  const chosen = items.filter(checked)
  const counts = { 全部: items.length, 新增: 0, 有变化: 0, 已写入: 0 }
  for (const item of items) counts[item.status]++
  const term = view.query.trim().toLocaleLowerCase()
  const filtered = items.filter(
    ({ finding, status, key }) =>
      // A matching passage can stop matching while the user is still typing.
      key === editing ||
      ((view.filter === '全部' || view.filter === status) &&
        (!term ||
          [papers.get(finding.paperId)?.title, finding.source.quote, finding.text]
            .join(' ')
            .toLocaleLowerCase()
            .includes(term))),
  )
  const { page, visible } = pageOf(filtered, view.anchor, (row) => row.key)
  function change(input: Partial<SurveyForm>) {
    setIssue('')
    setView((prev) => ({ ...prev, ...input }))
  }
  function filter(input: Partial<SurveyForm>) {
    setEditing(undefined)
    change({ anchor: undefined, ...input })
    if (list.current) list.current.scrollTop = 0
  }
  function target(draftId: string) {
    if (draftId !== view.draftId)
      filter({
        draftId,
        section: '',
        heading: '',
        expanded: undefined,
        approved: new Map(),
        excluded: new Set(),
        filter: '全部',
        query: '',
      })
  }
  function expand(key: string, open: boolean) {
    if (!!view.expanded?.has(key) === open) return
    const expanded = new Set(view.expanded)
    if (open) expanded.add(key)
    else expanded.delete(key)
    change({ expanded })
  }
  function toggle(row: SurveyRow, enable: boolean) {
    if (row.duplicate) return
    if (row.uses.length) {
      const approved = new Map(view.approved)
      if (enable) approved.set(row.key, surveySignature(row))
      else approved.delete(row.key)
      change({ approved })
    } else {
      const excluded = new Set(view.excluded)
      if (enable) excluded.delete(row.key)
      else excluded.add(row.key)
      change({ excluded })
    }
  }
  function open(source: Source) {
    suspendSurvey({
      projectId: p.id,
      destination: paperTab(source.paperId),
      form: view,
      scroll: list.current?.scrollTop ?? 0,
    })
    openSource(source)
  }
  function show(draftId: string, blockId: string, title: string) {
    if (pick)
      pick({ tab: 'write', draftId, title, category: '综述', passage: { blockId, offset: 0, length: 0 } })
    else go('write')
  }
  function visit({ block }: SurveyUse) {
    if (!draft || !pick) return
    suspendSurvey({ projectId: p.id, destination: 'write', form: view, scroll: list.current?.scrollTop ?? 0 })
    show(draft.id, block.id, block.text)
  }
  const heading = view.section === 'new' ? view.heading : undefined
  const section = heading === undefined ? view.section : undefined
  const missing =
    (!creating && !draft) || (section && !draft?.blocks.some((b) => b.section && b.id === section))
  const blank = chosen.find((item) => !item.finding.text.trim())
  const problem = missing
    ? '目标位置已移除，请重新选择。'
    : blank
      ? '第 ' + blank.number + ' 段内容为空。'
      : issue
  const enabled = !!(
    chosen.length &&
    !missing &&
    !blank &&
    (!creating || view.title.trim()) &&
    (heading === undefined || heading.trim())
  )
  function apply() {
    if (!enabled) return
    let inserted: { id: string; blockId: string; title: string } | undefined
    edit((project) => {
      if (
        !writeSurvey(project, rows, view.draftId, view.title, {
          projectId: p.id,
          baseline,
          section,
          heading,
          keys: chosen.map((item) => item.key),
          approved: view.approved,
        })
      )
        return
      const result = project.drafts.find((d) => d.id === project.draftId)!
      inserted = { id: result.id, blockId: result.cursor!.blockId, title: result.title }
    })
    if (!inserted) return setIssue('选中内容或文稿有变动，请重新预览。')
    close()
    show(inserted.id, inserted.blockId, inserted.title)
    notify('已写入 ' + chosen.length + ' 段及对应引用')
  }
  return {
    view,
    draft,
    creating,
    list,
    papers,
    chosen,
    counts,
    checked,
    visible,
    change,
    filter,
    target,
    toggle,
    expand,
    setEditing,
    open,
    visit,
    apply,
    enabled,
    problem,
    pager: {
      page,
      count: filtered.length,
      jump: (index: number) => filter({ anchor: filtered[index]?.key }),
    },
  }
}
