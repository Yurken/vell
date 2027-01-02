import { useMemo, useState } from 'react'
import { ArrowUpRight, FlaskConical } from 'lucide-react'
import { TaskPanel } from '../../shared/ui'
import type { Run } from '../../shared/model'
import { duplicateRunNames } from '../experiments/runNames'
import type { ToolProps } from './Tools'
import {
  githubInput,
  githubRecord,
  githubRows,
  projectRepositories,
  type GithubRepository,
} from './githubRepository'
import { useTools } from './useTools'

type Props = Pick<ToolProps, 'project' | 'record' | 'pick' | 'notify'> & { close: () => void }

export default function GithubTool({ project, record, pick, notify, close }: Props) {
  const t = useTools(project, notify)
  const [limit, more] = useState(15)
  const input = githubInput(t.term)
  const index = useMemo(() => projectRepositories(project.runs), [project.runs])
  const repositories = githubRows(index, input, t.repos)
  const names = duplicateRunNames(project.runs)
  const error = input.kind === 'invalid' ? input.error : t.error
  function create(repo: GithubRepository, planning: boolean) {
    close()
    record(githubRecord(repo, planning))
  }
  function review(run: Run) {
    close()
    pick({ tab: 'experiments', title: run.name, category: '实验', runId: run.id })
  }
  return (
    <TaskPanel title="GitHub 项目" onClose={close}>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          if (input.kind === 'query' && !t.busy) void t.github()
        }}
      >
        <input
          className="field fill"
          type="search"
          data-focus
          aria-label="关键词或仓库地址"
          placeholder="关键词、owner/repo 或仓库地址"
          disabled={t.busy}
          value={t.term}
          onChange={(e) => {
            t.setTerm(e.target.value)
            t.setError('')
            more(15)
          }}
        />
        {input.kind !== 'repository' && (
          <button className="btn primary" disabled={input.kind !== 'query' || t.busy}>
            {t.busy ? '检索中…' : '搜索 GitHub'}
          </button>
        )}
      </form>
      {error && (
        <span className="red" role="alert">
          {error}
        </span>
      )}
      {repositories.length > 0 && (
        <div className="scroller results stack">
          {repositories.slice(0, limit).map((repo) => (
            <div className="stack rel-item" key={repo.key}>
              <div className="row wrap">
                <button className="link row fill cut" title={repo.url} onClick={() => t.open(repo.url)}>
                  <span className="cut">{repo.name}</span>
                  <ArrowUpRight />
                </button>
                <button className="btn" onClick={() => create(repo, true)}>
                  筹备实验
                </button>
                <button className="btn" onClick={() => create(repo, false)}>
                  记录实验
                </button>
              </div>
              {repo.description && (
                <p className="cut" title={repo.description}>
                  {repo.description}
                </p>
              )}
              {repo.runs.length > 0 && <LinkedRuns runs={repo.runs} names={names} review={review} />}
            </div>
          ))}
          {repositories.length > limit && (
            <button className="ghost" onClick={() => more(limit + 15)}>
              显示更多
            </button>
          )}
        </div>
      )}
    </TaskPanel>
  )
}

function LinkedRuns({
  runs,
  names,
  review,
}: {
  runs: Run[]
  names: Map<string, string>
  review: (run: Run) => void
}) {
  const [limit, more] = useState(5)
  return (
    <div>
      {runs.slice(0, limit).map((run) => {
        const title = names.get(run.id) ?? run.name
        return (
          <button key={run.id} className="list-row" onClick={() => review(run)}>
            <FlaskConical />
            <span className="fill cut" title={title}>
              {title}
            </span>
            <span className="muted">{run.status ?? '已记录'}</span>
          </button>
        )
      })}
      {runs.length > limit && (
        <button className="ghost" onClick={() => more(limit + 10)}>
          更多实验 · {runs.length - limit}
        </button>
      )}
    </div>
  )
}
