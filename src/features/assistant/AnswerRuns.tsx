import type { Project, Message } from '../../shared/model'
import { RunLink } from '../experiments/RunLinks'
import { useCheckedRuns } from './useAnswerEvidence'

type Props = { project: Project; message: Message; openRun: (id: string) => void }
export default function AnswerRuns({ project, message, openRun }: Props) {
  const { choices, current, loading, lookup } = useCheckedRuns(project, message)
  if (loading) return <p className="muted">正在核对实验记录…</p>
  return choices?.map(({ id }, index) => {
    const run = current?.has(id) && lookup.get(id)
    if (!run)
      return (
        <p className="muted" key={id}>
          实验 {index + 1} · 记录已更改或移除
        </p>
      )
    return (
      <div key={id}>
        <RunLink project={project} runId={id} openRun={openRun} />
        <p className="quote">{run.result}</p>
      </div>
    )
  })
}
