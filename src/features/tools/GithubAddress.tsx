import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { githubRepository } from './githubRepository'
import { openResource } from './useTools'

function useGithubLink() {
  const [failed, setFailed] = useState('')
  async function open(url: string) {
    setFailed('')
    try {
      await openResource(url)
    } catch {
      setFailed(url)
    }
  }
  return { failed, open }
}

export function GithubAddress({ value }: { value: string }) {
  const { failed, open } = useGithubLink()
  const repo = githubRepository(value)
  if (!repo) return <>{value}</>
  return (
    <>
      <button
        type="button"
        className="link row"
        title={repo.url}
        aria-label={'打开 GitHub 仓库 · ' + repo.name}
        onClick={() => void open(repo.url)}
      >
        <span className="cut">{repo.url}</span>
        <ArrowUpRight />
      </button>
      {failed === repo.url && <span role="alert">无法打开仓库，请检查默认浏览器。</span>}
    </>
  )
}
