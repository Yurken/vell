import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Workspace } from '../../shared/model'
import { useLatest } from '../../shared/useLatest'
import { captureFile } from './capture'
import { captureChange, captureIssue, type CaptureItem } from './captureChanges'
import { projectNames } from './projectNames'
import { importOne } from './usePapers'
import { workspaceStore as store } from './useWorkspace'

export function useCaptureTarget(workspace: Workspace, blocked: boolean, onClose: () => void) {
  const names = useMemo(() => projectNames(workspace.projects), [workspace.projects])
  const [origin] = useState(workspace.active)
  const [choice, choose] = useState(() => ({ id: origin, label: names.get(origin) ?? '', name: '' }))
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const writing = useRef(false)
  const mounted = useRef(true)
  const lock = useLatest(blocked)
  useLayoutEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const issue = useMemo(
    () => captureIssue(workspace, origin, choice, blocked),
    [workspace, origin, choice, blocked],
  )
  const disabled = busy || !!issue
  function select(id: string) {
    if (writing.current) return
    fail('')
    choose({ ...choice, id, label: names.get(id) ?? '' })
  }
  function rename(name: string) {
    if (writing.current) return
    fail('')
    choose({ ...choice, name })
  }
  async function save(items: CaptureItem[], screenshot?: { file: File; name: string }) {
    if (disabled || writing.current) return
    wait(true)
    writing.current = true
    fail('')
    try {
      let image
      if (screenshot) {
        try {
          image = await importOne(await captureFile(screenshot.file, screenshot.name))
        } catch (e) {
          fail(
            e instanceof Error && !(e instanceof DOMException)
              ? e.message
              : '图片保存失败，请检查文件和可用空间。',
          )
          return
        }
      }
      if (!mounted.current) return
      if (!(await store.flush())) {
        fail(store.get().error || '请先处理工作区的保存问题。')
        return
      }
      if (!mounted.current) return
      const base = store.get().data
      if (!base) throw Error('工作区不可用。')
      const apply = captureChange(base, origin, choice, lock.current, items, image)
      try {
        await store.commitAddition(base, apply)
      } catch (e) {
        fail(
          String(e).includes('workspace_conflict')
            ? '另一窗口或外部编辑器已修改工作区，请保留摘录后核对。'
            : '摘录未保存，请检查可用空间后重试。',
        )
        return
      }
      if (mounted.current) onClose()
    } catch (e) {
      fail(e instanceof Error ? e.message : '保存失败，请重试。')
    } finally {
      writing.current = false
      if (mounted.current) wait(false)
    }
  }
  return {
    names,
    choice,
    select,
    rename,
    current: choice.id === origin,
    origin,
    blocked,
    disabled,
    busy,
    error,
    issue,
    save,
  }
}
