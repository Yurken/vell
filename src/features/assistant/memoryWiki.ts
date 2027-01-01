import type { PromptTemplate } from '../../shared/model'

export const maxWikiScope = 500

export function memoryWikiPrompt(scope: string) {
  if (!scope.trim()) throw Error('请填写整理范围。')
  if (scope.length > maxWikiScope) throw Error(`整理范围最多 ${maxWikiScope} 个字符。`)
  return [
    `请把本项目中与「${scope.trim()}」相关的笔记和实验按主题整理成 Wiki，保存为项目记忆。`,
    '先查已有记忆，再核对原文和实测结果。每条写清结论、条件、编号和单位，关联所有出处的原文选段。缺少依据或有分歧的只列为待核对。',
    '跳过重复项，修订时保留原设置，新条目仅在相关时使用。不改原始资料。逐条确认保存，拒绝或取消后立即停止。最后列出新增、修订和待核对项。',
  ].join('\n')
}

export const memoryWiki: PromptTemplate = {
  id: 'memory-wiki',
  name: '整理项目记忆',
  text: memoryWikiPrompt('{{整理范围}}'),
}
