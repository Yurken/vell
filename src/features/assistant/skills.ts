import { uid, type PromptTemplate, type Project, type Workspace } from '../../shared/model'
import { actionSkills } from '../tools/catalog'
import { builtins, validTemplate, variables } from './shared'

export const scopes = ['当前项目', '通用', '内置'] as const
export type Scope = (typeof scopes)[number]
export type Destination = Exclude<Scope, '内置'>
export type Skill = { scope: Scope; template: PromptTemplate }
export type SkillText = Pick<PromptTemplate, 'name' | 'text'>
export const maxItems = 500
export const maxBytes = 2 * 1024 * 1024

export function skillList(project: Project, workspace: Workspace): Skill[] {
  const sets: Record<Scope, PromptTemplate[]> = {
    当前项目: project.promptTemplates ?? [],
    通用: workspace.promptTemplates ?? [],
    内置: builtins,
  }
  return scopes.flatMap((scope) => sets[scope].map((template) => ({ scope, template })))
}

export function validSkill({ name, text }: SkillText) {
  return (
    !!name.trim() &&
    name.length <= 80 &&
    !/\p{Cc}/u.test(name) &&
    text.length <= 64000 &&
    !/\p{Cc}/u.test(text.replace(/[\r\n\t]/g, '')) &&
    validTemplate(text) &&
    variables(text).length <= 32
  )
}

function fields(value: unknown, names: string[]): value is Record<string, unknown> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((key) => Object.hasOwn(value, key))
  )
}

// This exchange format contains only visible names and user text. Runtime configuration
// and any nested executable metadata are rejected rather than copied into the library.
export function decodeSkills(raw: string): SkillText[] {
  const file: unknown = JSON.parse(raw)
  if (
    !fields(file, ['format', 'version', 'templates']) ||
    file.format !== 'vell-skills' ||
    file.version !== 1 ||
    !Array.isArray(file.templates) ||
    !file.templates.length ||
    file.templates.length > maxItems
  )
    throw Error()
  return file.templates.map((item) => {
    if (
      !fields(item, ['name', 'text']) ||
      typeof item.name !== 'string' ||
      typeof item.text !== 'string' ||
      !validSkill({ name: item.name, text: item.text })
    )
      throw Error()
    return { name: item.name.trim(), text: item.text.trim() }
  })
}

export function encodeSkills(items: SkillText[]) {
  const templates = items.map(({ name, text }) => ({ name, text }))
  return JSON.stringify({ format: 'vell-skills', version: 1, templates }, null, 2)
}

const normalize = (name: string) => name.trim().normalize('NFKC').toLowerCase()

export function usedName(items: PromptTemplate[], template: PromptTemplate) {
  const name = normalize(template.name)
  return (
    actionSkills.some((item) => normalize(item.name) === name) ||
    [...builtins, ...items].some((item) => item.id !== template.id && normalize(item.name) === name)
  )
}

export function planTransfer(items: SkillText[], existing: PromptTemplate[]) {
  const known = [...existing, ...builtins]
  const names = new Set([...known, ...actionSkills].map((item) => normalize(item.name)))
  const contents = new Set(known.map((item) => item.text.trim()))
  const next = new Map<string, number>()
  return items.map((item) => {
    if (!validSkill(item)) return { item, reason: '格式无效' }
    const text = item.text.trim()
    if (contents.has(text)) return { item, reason: '已有相同内容' }
    contents.add(text)
    const root = item.name.trim()
    let name = root
    if (names.has(normalize(name))) {
      let i = next.get(root) ?? 2
      do {
        const suffix = '（' + i++ + '）'
        name = root.slice(0, 80 - suffix.length).replace(/[\uD800-\uDBFF]$/, '') + suffix
      } while (names.has(normalize(name)))
      next.set(root, i)
    }
    names.add(normalize(name))
    return { item, name }
  })
}

export function transfer(items: SkillText[], existing: PromptTemplate[]) {
  const additions = planTransfer(items, existing).flatMap(({ item, name }) =>
    name ? [{ id: uid(), name, text: item.text.trim() }] : [],
  )
  existing.unshift(...additions)
  return additions.length
}
