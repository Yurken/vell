import {
  BookOpen,
  Copy,
  Download,
  FilePenLine,
  GitFork,
  History,
  PenLine,
  Pin,
  PinOff,
  Trash2,
} from 'lucide-react'
import { ContextMenu, type MenuAnchor } from '../../shared/ContextMenu'
import type { Note } from '../../shared/model'
import { noteTitle } from './markdown'
import type { NoteAction } from './shared'

type Action = Parameters<NoteAction>[0] | 'rename' | 'pin' | 'insert' | 'export'
type Props = {
  anchor: MenuAnchor
  note: Note
  hasSource: boolean
  close: () => void
  run: (action: Action) => void
}

export function NoteMenu({ anchor, note, hasSource, close, run }: Props) {
  function item(action: Action, label: string, icon: typeof Pin) {
    return { label, icon, danger: action === 'delete', onSelect: () => run(action) }
  }
  return (
    <ContextMenu
      anchor={anchor}
      label={'笔记操作 · ' + noteTitle(note)}
      close={close}
      items={[
        item('rename', '重命名', PenLine),
        note.pinned ? item('pin', '取消置顶', PinOff) : item('pin', '置顶', Pin),
        item('duplicate', '创建副本', Copy),
        'separator',
        note.source && hasSource && item('source', '回到原文', BookOpen),
        item('history', '查看版本', History),
        item('export', '导出 Markdown', Download),
        item('map', '加入思维导图', GitFork),
        !!note.text.trim() && hasSource && item('insert', '用于文稿', FilePenLine),
        'separator',
        item('delete', '删除笔记', Trash2),
      ]}
    />
  )
}
