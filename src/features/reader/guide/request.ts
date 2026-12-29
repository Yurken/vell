import { invoke, isTauri } from '@tauri-apps/api/core'
import { uid } from '../../../shared/model'
import { CredentialError, credentialRequest } from '../../assistant/credentials'
import { modelLabel, validateSettings, type Config } from '../../assistant/profiles'

export type FigureModel = ReturnType<typeof figureModel>

export function figureModel(settings: Config, key: string, configure: () => void) {
  const { baseUrl, model, provider, offline } = settings
  const reason = !isTauri()
    ? '在桌面版连接视觉模型后可生成图解。'
    : !model || !baseUrl
      ? '请先在模型设置中连接视觉模型。'
      : validateSettings(settings)
  return {
    configure,
    reason,
    model: modelLabel(settings),
    baseUrl: provider === 'codex' ? '远程模型' : baseUrl,
    async explain(prompt: string, image: string, signal: AbortSignal) {
      if (reason || signal.aborted) throw Error(reason || '已停止。')
      if (prompt.length > 64000) throw Error('附带文字过长，请缩短关注点或取消附带正文。')
      const taskId = uid()
      const cancel = () => void invoke('stop_assistant', { taskId }).catch(() => {})
      signal.addEventListener('abort', cancel, { once: true })
      try {
        const credentials = await credentialRequest(settings, key)
        if (signal.aborted) throw Error('已停止。')
        return await invoke<string>('start_figure_guide', {
          request: {
            taskId,
            provider,
            model,
            baseUrl,
            offline,
            prompt,
            image,
            ...credentials,
          },
        })
      } catch (error) {
        if (signal.aborted) throw Error('已停止。')
        if (error instanceof CredentialError) throw error
        // Never echo an IPC diagnostic that could contain the request or credentials.
        throw Error(
          typeof error === 'string' &&
            /^[\u4e00-\u9fff]/u.test(error) &&
            error.length < 250 &&
            !(key && error.includes(key))
            ? error
            : '图解生成失败，请检查模型连接及图片支持。',
        )
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    },
  }
}
