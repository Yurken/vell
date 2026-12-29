import { invoke, isTauri } from '@tauri-apps/api/core'
import { useRef, useState } from 'react'
import type { Project } from '../../shared/model'
import { slidePackage } from './slides'
import { downloadPackage } from './packages'
import type { PackageOptions } from './packageScope'

export async function openResource(url: string) {
  if (isTauri()) await invoke('open_resource', { url })
  else window.open(url, '_blank', 'noopener,noreferrer')
}
export async function queryRepositories(query: string) {
  const raw = await invoke<string>('lookup_repositories', { query })
  const items = JSON.parse(raw).items as { full_name: string; description?: string }[]
  return items
    .filter((item) => /^[\w.-]+\/[\w.-]+$/.test(item.full_name))
    .map((item) => ({
      name: item.full_name,
      url: 'https://github.com/' + item.full_name,
      description: item.description ?? '',
    }))
}
export function useTools(p: Project, notify: (s: string) => void) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  const [repos, setRepos] = useState<{ name: string; url: string; description: string }[]>([])
  const [term, setTerm] = useState('')
  const run = async (fn: () => Promise<void>) => {
    if (active.current) return
    active.current = true
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(typeof e === 'string' ? e : e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
      active.current = false
    }
  }
  const save = (format: 'pptx' | 'zip', options: PackageOptions | boolean = false, draftId?: string) =>
    run(async () => {
      if (format === 'pptx') {
        const { data, name } = await slidePackage(p, draftId)
        return downloadPackage(format, data, name)
      }
      const data = await (await import('./exportProject')).exportProject(p, options)
      await downloadPackage(format, data, p.name)
    })
  const github = () =>
    run(async () => {
      if (!isTauri()) {
        await openResource('https://github.com/search?type=repositories&q=' + encodeURIComponent(term.trim()))
        return
      }
      setRepos([])
      const items = await queryRepositories(term)
      setRepos(items)
      if (!items.length) setError('未找到匹配的项目。')
    })
  function open(url: string) {
    void openResource(url).catch(() => notify('无法打开链接，请检查默认浏览器。'))
  }
  return {
    busy,
    error,
    setError,
    save,
    github,
    repos,
    term,
    setTerm: (s: string) => {
      setTerm(s)
      setRepos([])
    },
    open,
  }
}
