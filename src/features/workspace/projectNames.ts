import type { Project } from '../../shared/model'

export const foldedName = (name: string) => name.trim().normalize('NFKC').toLocaleLowerCase()

// Keep names untouched on disk. A literal name such as “课题（1）” may coexist
// with two projects named “课题”, so reserve every real name first.
export function projectNames(projects: Pick<Project, 'id' | 'name'>[]) {
  const counts = new Map<string, number>()
  for (const item of projects) {
    const key = foldedName(item.name)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const labels = new Map<string, string>(),
    serial = new Map<string, number>()
  for (const { id, name } of projects) {
    const key = foldedName(name)
    let label = name
    if (counts.get(key)! > 1) {
      let index = serial.get(key) ?? 0
      do {
        label = name + '（' + ++index + '）'
      } while (counts.has(foldedName(label)))
      serial.set(key, index)
    }
    labels.set(id, label)
  }
  return labels
}
export function filterProjects(projects: Project[], names: Map<string, string>, query: string) {
  const needle = foldedName(query)
  return needle ? projects.filter((p) => foldedName(names.get(p.id) ?? p.name).includes(needle)) : projects
}
