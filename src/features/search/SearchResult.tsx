import { ArrowUpRight, ChevronDown, ChevronRight, Columns2 } from 'lucide-react'
import type { AnnotationLink, Project, Source, WebExcerpt } from '../../shared/model'
import { IconButton } from '../../shared/ui'
import { duplicateRunNames } from '../experiments/runNames'
import { hasResult } from '../experiments/comparisonData'
import { ToolIcon } from '../tools/Tools'
import { TabIcon } from '../workspace/Navigation'
import type { Insert } from '../writing/shared'
import type { Passage } from './corpus'
import { measuredFragment } from './runExcerpt'
import { AnnotationLabel, AnnotationPreview, RegionIcon } from './AnnotationPreview'
import { insertItem, passageLabel } from './transfer'
import type { Result } from './continuation'

function matchReason({ matchCaution, sharedKeywords }: Result) {
  if (matchCaution === 'title_only') return '仅标题匹配'
  if (matchCaution === 'no_keywords') return '与问题没有相同关键词，请核对原文。'
  if (matchCaution === 'few_keywords')
    return sharedKeywords?.length ? '重合词语 · ' + sharedKeywords.join('、') : '与问题重合的关键词较少。'
}

type Props = {
  group?: string
  disabled?: boolean
  rowId: string
  row: Result
  project: Project
  current: boolean
  isOpen: boolean
  checked: boolean
  full: boolean
  pick: () => void
  expand: () => void
  toggle: (item: Passage) => void
  split?: (source: Source) => void
  targets: { source: Source; label: string }[]
  target: number
  choose: (index: number) => void
  onInsert: (item: Insert) => void
  onNote: (text: string, s?: Source, stay?: boolean, web?: WebExcerpt, annotation?: AnnotationLink) => void
}

export function SearchResult({
  group,
  row,
  rowId,
  disabled,
  project,
  current,
  isOpen,
  checked,
  full,
  pick,
  expand,
  toggle,
  split,
  targets,
  target,
  choose,
  onInsert,
  onNote,
}: Props) {
  const { hit, identifierMatches } = row
  // As in literal search, a LaTeX source match only opens the editor.
  const item = hit.texMatch ? undefined : row.item
  const match = identifierMatches
    ? [
        identifierMatches.snippet.length && '正文 ' + identifierMatches.snippet.join('、'),
        identifierMatches.title.length && '标题 ' + identifierMatches.title.join('、'),
      ].filter(Boolean).join(' · ') || '仅关键词'
    : row.match
  const run = hit.runId ? project.runs.find((r) => r.id === hit.runId) : undefined
  const unavailable =
    !!hit.runId &&
    (!run ||
      !hasResult(run) ||
      (item && !item.literal && !measuredFragment(run, item.id, item.material.text)))
  const duplicate = run && !item?.literal && item && duplicateRunNames(project.runs).get(run.id)
  const category = duplicate
    ? '实验 · ' + duplicate
    : hit.noteId ? passageLabel(hit.category, hit.title) : hit.category
  const chosen = targets[target] ?? targets[0]
  const multiple = targets.length > 1
  return (
    <div
      className="search-entry"
      data-search-row=""
      id={rowId}
      aria-current={current ? 'location' : undefined}
    >
      {group && <div className="search-heading">{group}</div>}
      <div className="row">
        <button className="list-row fill" onClick={pick} disabled={disabled}>
          {hit.tool ? (
            <ToolIcon id={hit.tool} />
          ) : hit.annotationId && hit.source?.rect ? (
            <RegionIcon area={hit.source.rect} />
          ) : (
            <TabIcon id={hit.tab} />
          )}
          <span className="cut fill">{hit.title}</span>
          {category === '前往' ? (
            <ArrowUpRight role="img" aria-label="前往" className="search-go" />
          ) : hit.annotationId ? (
            <AnnotationLabel category={category} match={match} />
          ) : (
            <span className="muted cut" title={match ? match + ' · ' + category : category}>
              {match ? match + ' · ' : ''}
              {category}
            </span>
          )}
        </button>
        {!isOpen && split && chosen && !multiple && (
          <IconButton
            label="分屏写作"
            title={'分屏写作 · ' + chosen.label}
            onClick={() => split(chosen.source)}
          >
            <Columns2 />
          </IconButton>
        )}
        {item && (
          <IconButton label={isOpen ? '收起片段' : '查看片段'} aria-expanded={isOpen} onClick={expand}>
            {isOpen ? <ChevronDown /> : <ChevronRight />}
          </IconButton>
        )}
      </div>
      {isOpen && item && (
        <div className="search-fragment">
          {row.matchCaution && <div className="hint search-overlap">{matchReason(row)}</div>}
          {hit.annotationId && hit.source ? (
            <AnnotationPreview source={hit.source} text={item.material.text} field={hit.annotationField} />
          ) : (
            <p>{item.material.text}</p>
          )}
          {split && multiple && (
            <select
              className="field"
              value={target}
              aria-label="分屏原文"
              onChange={(e) => choose(Number(e.target.value))}
            >
              {targets.map(({ label }, index) => (
                <option key={index} value={index}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <div className="row wrap">
            {split && chosen && (
              <button className="ghost" title={chosen.label} onClick={() => split(chosen.source)}>
                分屏写作
              </button>
            )}
            <button
              className="ghost"
              onClick={() =>
                onNote(
                  item.material.text,
                  item.extraSources?.length ? chosen?.source : item.material.source,
                  false,
                  item.web,
                  insertItem(item).annotation,
                )
              }
            >
              存为笔记
            </button>
            <button
              className="ghost"
              disabled={unavailable}
              onClick={() => onInsert({ ...insertItem(item), run })}
            >
              用于文稿
            </button>
            <button
              className="btn"
              aria-pressed={checked}
              disabled={!checked && (full || unavailable)}
              onClick={() => toggle(item)}
            >
              {checked ? '移出本次资料' : '加入本次资料'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
