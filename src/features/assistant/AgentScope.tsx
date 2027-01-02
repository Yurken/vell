import { Brain, ChevronDown, Folder, FolderPlus, Link2Off, Paperclip } from 'lucide-react'
import { useState } from 'react'
import { Dialog, TaskPanel, HelpDetails, WarningNote } from '../../shared/ui'
import { ToolbarIcon } from '../../shared/ToolbarButton'
import type { AgentWorkspace } from './useAgentWorkspace'

export function AgentScope({
  agent,
  running,
  memories,
  restoreScope,
}: {
  agent: AgentWorkspace
  running: boolean
  memories: () => void
  restoreScope?: () => void
}) {
  const [open, show] = useState(false)
  const { folder, enabled, limited, busy, changeFolder } = agent
  const remoteAccess = agent.remote && enabled && !limited
  const label = limited
    ? '仅本轮资料'
    : !enabled
      ? '不查项目'
      : folder
        ? '当前项目 · ' + folder.name
        : '当前项目'
  return (
    <>
      <div className="row agent-scope">
        <button
          className="ghost"
          aria-label={'工作范围 · ' + label}
          aria-expanded={open}
          disabled={running || busy}
          onClick={() => show(!open)}
        >
          {limited ? <Paperclip /> : <Folder />}
          <span className="cut">{label}</span>
          <ChevronDown />
        </button>
        {!open && !folder && enabled && !limited && (
          <ToolbarIcon
            label="关联项目文件夹"
            disabled={running || busy}
            onClick={() => void changeFolder(false)}
          >
            <FolderPlus />
          </ToolbarIcon>
        )}
        <ToolbarIcon
          label="长期记忆"
          count={agent.pendingMemories}
          title={agent.pendingMemories ? '长期记忆 · ' + agent.pendingMemories + ' 条待核对' : '长期记忆'}
          disabled={running}
          onClick={memories}
        >
          <Brain />
        </ToolbarIcon>
      </div>
      {open && (
        <TaskPanel title="工作范围" compact onClose={() => show(false)}>
          <div className="field-group">
            <label className="row">
              <input
                type="checkbox"
                data-focus
                aria-describedby={remoteAccess ? 'project-scope remote-scope' : 'project-scope'}
                disabled={running || busy}
                checked={enabled}
                onChange={(e) => agent.disable(!e.target.checked)}
              />
              允许 Vell 查阅当前项目
            </label>
            <p className="hint" id="project-scope">
              {limited && !restoreScope && <strong>本轮仅查阅所选内容。</strong>}
              修改项目、联网检索和导出前会请你确认。
            </p>
            <HelpDetails summary="可查阅哪些资料">
              <p>包括文献、笔记、文稿、实验记录、代码和已启用的长期记忆。</p>
              <p>指定原文或添加本次资料后，仅查阅所选内容。</p>
            </HelpDetails>
          </div>
          {restoreScope && (
            <div className="field-group">
              <p>当前草稿只发送任务说明。需要原资料时，请重新添加。</p>
              <p className="hint">
                {enabled
                  ? '恢复后可查阅项目，并按设置带入对话历史和长期记忆。'
                  : '恢复后可带入普通对话历史，仍不查阅项目。'}
              </p>
              <button
                className="btn"
                disabled={running || busy}
                onClick={() => {
                  restoreScope()
                  show(false)
                }}
              >
                恢复常规范围
              </button>
            </div>
          )}
          <div className="field-group">
            <div className="row">
              <strong className="fill cut">{folder?.name ?? '未关联项目文件夹'}</strong>
              <button className="btn" disabled={running || busy} onClick={() => void changeFolder(false)}>
                {folder ? '更换文件夹' : '关联项目文件夹'}
              </button>
              {folder && (
                <ToolbarIcon
                  label="解除文件夹关联"
                  disabled={running || busy}
                  onClick={() => void changeFolder(true)}
                >
                  <Link2Off />
                </ToolbarIcon>
              )}
            </div>
            <p className="hint">仅在本机关联。Vell 可浏览目录、搜索和读取文件，不会改动文件。</p>
          </div>
          {remoteAccess &&
            (agent.autoAllowProjectReads ? (
              <WarningNote id="remote-scope" title="远端模型会直接收到按需查阅的内容。" />
            ) : (
              <p className="hint" id="remote-scope">
                每个远端模型在本次会话中首次查阅项目或接收相关上下文前会请求确认。
              </p>
            ))}
        </TaskPanel>
      )}
    </>
  )
}

export function WorkspacePermission({
  agent,
  project,
  destination,
}: {
  agent: AgentWorkspace
  project: string
  destination: string
}) {
  const request = agent.permission
  if (!request) return null
  const decline = () => request.respond(false)
  if (request.file || request.items)
    return (
      <Dialog title={request.file ? '允许查阅这篇文献？' : '允许查阅所选资料？'} compact onClose={decline}>
        <strong className="scope-label">{destination}</strong>
        <p className="scope-label">{request.file ?? '本次选择了 ' + request.items + ' 项资料'}</p>
        <p className="hint">
          仅本次任务有效。{agent.remote ? '远端模型' : '本机模型'}可通过工具读取指定范围内的内容。
        </p>
        <div className="actions">
          <button className="btn" data-focus onClick={decline}>
            拒绝
          </button>
          <button className="btn primary" onClick={() => request.respond(true)}>
            {request.file ? '允许本次研读' : '允许本次查阅'}
          </button>
        </div>
      </Dialog>
    )
  return (
    <Dialog title="允许远端模型查阅项目？" compact onClose={decline}>
      <strong className="scope-label">{destination}</strong>
      <p className="scope-label">
        本次会话中，模型可查阅「{project}」的文献、笔记、文稿、实验日志和代码等资料
        {agent.folder && <>，以及关联文件夹「{agent.folder.name}」中的文件</>}。
      </p>
      <WarningNote id="workspace-permission-hint" title="以下内容会发送给该模型。">
        本轮启用的长期记忆、涉及项目的近期问答和早期摘要、目录、检索片段和按需读取的内容。
      </WarningNote>
      <div className="actions">
        <button className="btn" data-focus onClick={decline}>
          拒绝
        </button>
        <button
          className="btn primary"
          aria-describedby="workspace-permission-hint"
          onClick={() => request.respond(true)}
        >
          本次会话允许
        </button>
      </div>
    </Dialog>
  )
}
