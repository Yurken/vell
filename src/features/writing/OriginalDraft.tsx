import { useState } from 'react'
import { blockSources, type Project, type Snapshot, type Source } from '../../shared/model'
import { WebCitation } from '../web/WebCitation'
import { Figure } from './Figure'
import { VersionCitation, VersionRun } from './VersionSources'
import { lookup, runIds } from './versionEvidence'
import { MetricSource } from '../experiments/MetricSource'

type Props = {
  project: Project
  copy: Snapshot
  openSource: (source: Source) => void
  openRun: (id: string) => void
  restoreAvailable: boolean
}
export function OriginalDraft({ project, copy, openSource, openRun, restoreAvailable }: Props) {
  const [visible, show] = useState(false)
  const library = lookup(project)
  const papers = new Map(copy.papers?.map((p) => [p.id, p]))
  const runs = new Map(copy.runs?.map((r) => [r.id, r]))
  const issues = new Set<string>()
  function check(s: Source) {
    const issue = library.issue(s.paperId)
    if (issue) issues.add(issue)
  }
  for (const b of copy.blocks) {
    for (const s of blockSources(b)) {
      check(s)
      if (!papers.has(s.paperId)) issues.add('部分版本书目未保存')
    }
    for (const id of runIds(b)) {
      const saved = runs.get(id)
      if (!saved) issues.add('部分实验未保存当时记录')
      if (!library.runs.has(id)) issues.add('当前实验记录缺失')
      if (saved?.source) check(saved.source)
    }
  }
  return (
    <details onToggle={(e) => show(e.currentTarget.open)}>
      <summary>
        查看原稿 · {new Date(copy.created).toLocaleString('zh-CN')}
        {!!issues.size && <span className="muted"> · {[...issues].join(' · ')}</span>}
      </summary>
      {visible &&
        copy.blocks.map((b, i) => (
          <div className="v-original" key={b.id}>
            <div className="muted">第 {i + 1} 段</div>
            {(b.figure || b.image) && <Figure block={b} />}
            {b.section ? <h3>{b.text}</h3> : <p className="prose">{b.text}</p>}
            {b.web && <WebCitation source={b.web} />}
            {blockSources(b).map((s, j) => (
              <VersionCitation
                key={j}
                project={project}
                source={s}
                paper={papers.get(s.paperId)}
                historic
                openSource={openSource}
                restoreAvailable={restoreAvailable}
              />
            ))}
            {b.metricSummary ? (
              <MetricSource
                project={project}
                report={b.metricSummary}
                text={b.text}
                openRun={openRun}
                openSource={openSource}
              />
            ) : (
              runIds(b).map((id) => (
                <VersionRun
                  key={id}
                  project={project}
                  saved={runs.get(id)}
                  current={library.runs.get(id)}
                  papers={copy.papers}
                  openRun={openRun}
                  openSource={openSource}
                  restoreAvailable={restoreAvailable}
                />
              ))
            )}
          </div>
        ))}
    </details>
  )
}
