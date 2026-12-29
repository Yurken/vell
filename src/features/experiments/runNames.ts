import type { Run } from '../../shared/model'

// Project edits replace the runs array. Share one lookup across the visible links.
const cached = new WeakMap<Run[], Map<string, string>>()

// Local display only. Never rewrite the labels in a user's outbound materials.
export function duplicateRunNames(runs: Run[]) {
  const previous = cached.get(runs)
  if (previous) return previous
  const groups = new Map<string, Run[]>()
  for (const run of runs) {
    const name = run.name.trim()
    const group = groups.get(name)
    if (group) group.push(run)
    else groups.set(name, [run])
  }
  const names = new Map<string, string>()
  for (const [name, group] of groups) {
    if (group.length < 2) continue
    group.sort((a, b) => a.created - b.created)
    group.forEach((r, i) => {
      const fields = [
        name,
        '第 ' + (i + 1) + ' 次',
        r.group?.trim(),
        r.seed?.trim() && '种子 ' + r.seed.trim(),
        r.sampleCount !== undefined && 'n = ' + r.sampleCount,
      ]
      names.set(r.id, fields.filter(Boolean).join(' · '))
    })
  }
  cached.set(runs, names)
  return names
}
