import { ArrowUp, BookOpen, NotebookTabs, Paperclip, Square, X } from 'lucide-react'
import { useState } from 'react'
import { Dialog, IconButton } from '../../shared/ui'
import { paperAt, type Project, type EditProject, type Workspace } from '../../shared/model'
import type { Assistant } from './useAssistant'
import { Materials } from './Materials'
import { Templates } from './Templates'

type Props = {
  project: Project
  edit: EditProject
  settings: Workspace['settings']
  configure: () => void
  assistant: Assistant
}

export function Composer({ project, edit, settings, configure, assistant: a }: Props) {
  const paper = paperAt(project)
  const [dialog, setDialog] = useState<'materials' | 'templates'>()
  const close = () => setDialog(undefined)
  const attachHistory = project.assistantHistory !== false

  return (
    <div className="composer">
      {a.active && (
        <div className="row selected-quote">
          <div className="cut fill" title={a.active.quote}>
            {a.active.quote}
          </div>
          <IconButton label="取消选区" onClick={a.clearSelection}>
            <X />
          </IconButton>
        </div>
      )}
      {paper && (settings.tools !== false || a.active) && (
        <label className="row scope">
          <input type="checkbox" checked={a.include} onChange={(e) => a.setInclude(e.target.checked)} />
          <BookOpen />
          {a.active ? '仅选区' : '当前文献 · 第 ' + paper.page + ' 页'}
        </label>
      )}
      {a.materials.length > 0 && (
        <div className="scroller assistant-files">
          {a.materials.map((item) => (
            <div className="row selected-quote" key={item.id}>
              <button className="fill" title={item.text} onClick={() => setDialog('materials')}>
                <span className="cut">{item.label}</span>
              </button>
              <IconButton
                label={'移除 ' + item.label}
                onClick={() => a.setMaterials(a.materials.filter((s) => s.id !== item.id))}
              >
                <X />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      <textarea
        id="question"
        rows={3}
        aria-label="询问 Vell"
        placeholder="询问 Vell…"
        value={a.prompt}
        onChange={(e) => a.setPrompt(e.target.value)}
        onKeyDown={(e) => {
          if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            void a.send()
          }
        }}
      />
      <div className="row composer-tools">
        <IconButton label="本次资料" onClick={() => setDialog('materials')}>
          <Paperclip />
        </IconButton>
        <IconButton label="提示模板" onClick={() => setDialog('templates')}>
          <NotebookTabs />
        </IconButton>
        <button className="model fill cut" onClick={configure} title={settings.baseUrl}>
          {settings.model || '选择模型'}
        </button>
        <button
          className="ghost"
          aria-pressed={attachHistory}
          aria-label="附带历史对话"
          title={attachHistory ? '附带当前对话最近六轮，点击关闭' : '不附带历史对话，点击开启'}
          onClick={() =>
            edit((p) => {
              p.assistantHistory = !attachHistory
            })
          }
        >
          {attachHistory ? '附历史' : '仅本轮'}
        </button>
        {a.running ? (
          <IconButton label="停止" onClick={a.stop}>
            <Square />
          </IconButton>
        ) : (
          <IconButton label="发送" className="send" disabled={!a.prompt.trim()} onClick={a.send}>
            <ArrowUp />
          </IconButton>
        )}
      </div>
      {dialog === 'materials' && (
        <Materials project={project} assistant={a} settings={settings} edit={edit} onClose={close} />
      )}
      {dialog === 'templates' && (
        <Templates
          project={project}
          edit={edit}
          onClose={close}
          onApply={(text) => {
            a.setPrompt(a.prompt.trim() ? a.prompt.trimEnd() + '\n\n' + text : text)
            close()
            requestAnimationFrame(() => document.getElementById('question')?.focus())
          }}
        />
      )}
      {a.incoming && (
        <Dialog title="替换当前草稿？" onClose={a.declineIncoming}>
          <p>替换后将清除原问题和已选资料。</p>
          <p className="quote">{a.incoming.prompt}</p>
          <div className="actions">
            <button className="btn" onClick={a.declineIncoming}>
              保留原稿
            </button>
            <button className="btn primary" onClick={a.acceptIncoming}>
              替换草稿
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
