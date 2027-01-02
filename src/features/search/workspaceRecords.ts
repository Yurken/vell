import { duplicateRunNames } from '../experiments/runNames'
import { premiseText } from '../notes/premises'
import { paperTab, type Project } from '../../shared/model'
import type { Hit } from '../workspace/shared'
import { texRecords } from './texSearch'
import { annotationRecords } from './annotationSearch'

type Record = {
  id: string
  title: string
  fields?: (string | undefined)[]
  excerpt?: boolean
  hit: Omit<Hit, 'title'>
}

// Deliberately enumerate searchable fields. The project search also accepts
// private logs and model output, so its broader corpus must stay separate.
export function* workspaceRecords(project: Project, namesOnly: boolean): Generator<Record> {
  yield { id: 'project', title: project.name, hit: { category: '项目', tab: 'home' } }
  if (namesOnly) return
  if (project.question)
    yield {
      id: 'question',
      title: project.question,
      excerpt: true,
      hit: { category: '研究问题', tab: 'home' },
    }
  for (const f of project.papers) {
    yield {
      id: 'paper:' + f.id,
      title: f.title,
      fields: [f.fileName, f.authors, f.year, f.doi, f.bibKey, f.venue, f.tags, f.abstract],
      hit: { tab: paperTab(f.id), category: '文献' },
    }
    for (const row of annotationRecords(f)) yield { ...row, excerpt: true }
  }
  for (const c of project.candidates ?? []) {
    yield {
      id: 'candidate:' + c.id,
      title: c.title,
      fields: [c.authors, c.year, c.doi, c.bibKey, c.venue, c.tags, c.abstract],
      hit: { category: '书目', tab: 'papers', candidateId: c.id },
    }
  }
  for (const n of project.notes) {
    const title = n.title?.trim()
    yield {
      id: 'note:' + n.id,
      title: title || n.text || n.source?.quote || n.web?.title || '空白笔记',
      fields: [title ? n.text : undefined, n.web?.title, n.web?.quote, n.source?.quote, premiseText(n.premises)],
      excerpt: !title,
      hit: { category: '笔记', tab: 'notes', noteId: n.id },
    }
  }
  for (const map of project.mindMaps ?? []) {
    for (const node of map.nodes)
      yield {
        id: 'mindmap:' + map.id + ':' + node.id,
        title: node.topic,
        excerpt: true,
        hit: { category: '思维导图', tab: 'mindmap', mindMapId: map.id, mindNodeId: node.id },
      }
  }
  for (const plot of project.plots ?? []) {
    yield {
      id: 'plot:' + plot.id,
      title: plot.name,
      hit: { category: '绘图', tab: 'plots', plotId: plot.id },
    }
  }
  for (const d of project.drafts) {
    yield { id: 'draft:' + d.id, title: d.title, hit: { category: '文稿', tab: 'write', draftId: d.id } }
    yield* texRecords(d)
    for (const b of d.blocks) {
      yield {
        id: 'block:' + d.id + ':' + b.id,
        title: b.text,
        excerpt: true,
        hit: {
          category: '文稿 · ' + d.title.slice(0, 80),
          tab: 'write',
          draftId: d.id,
          passage: { blockId: b.id, offset: 0, length: 0 },
        },
      }
    }
  }
  for (const plan of project.plans ?? []) {
    yield {
      id: 'plan:' + plan.id,
      title: plan.versions[0].text,
      excerpt: true,
      hit: { category: '计划 · ' + plan.kind, tab: 'home', planId: plan.id },
    }
  }
  const names = duplicateRunNames(project.runs)
  for (const r of project.runs) {
    yield {
      id: 'run:' + r.id,
      title: names.get(r.id) ?? r.name,
      fields: [r.result, r.interpretation],
      hit: { category: '实验', tab: 'experiments', runId: r.id },
    }
  }
  for (const entry of project.submissions) {
    const review = { submissionId: entry.id }
    yield {
      id: 'submission:' + entry.id,
      title: entry.venue,
      hit: { tab: 'submission', category: '投稿', review },
    }
    if (entry.materials) {
      for (const [field, label] of [
        ['abstract', '摘要'],
        ['letter', '投稿信'],
        ['review', '预审意见'],
      ] as const) {
        yield {
          id: 'material:' + entry.id + ':' + field,
          title: entry.materials[field],
          excerpt: true,
          hit: { tab: 'submission', category: '投稿 · ' + label, submissionField: field, review },
        }
      }
    }
    for (const c of entry.comments) {
      yield {
        id: 'comment:' + entry.id + ':' + c.id,
        title: c.text,
        fields: [c.reply],
        excerpt: true,
        hit: { tab: 'submission', category: '审稿意见', review: { ...review, commentId: c.id } },
      }
    }
  }
}
