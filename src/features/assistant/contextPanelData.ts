import type { Project } from '../../shared/model'
import { hasResult } from '../experiments/comparisonData'
import { duplicateRunNames } from '../experiments/runNames'
import { metricValues } from '../experiments/shared'
import { kinds } from '../plots/options'
import { recentPlaces } from '../workspace/recentPosition'
import type { ContextMode } from './panelTabs'
import type { PanelContent, PanelRow } from './panelTypes'
import { paperPanel } from './paperPanel'
import { writingPanel } from './writingPanel'

function experiments(p: Project, mode: 'planned' | 'results' | 'metrics'): PanelContent {
  const rows: PanelRow[] = []
  const names = duplicateRunNames(p.runs)
  for (const run of p.runs) {
    if ((mode === 'planned') !== (run.status === '计划中')) continue
    const title = names.get(run.id) ?? run.name
    let detail: string
    if (mode === 'metrics') {
      if (!hasResult(run)) continue
      detail = Array.from(metricValues(run.result, run.unit), ([key, value]) => key + ' ' + value.label).join(
        ' · ',
      )
      if (!detail) continue
    } else if (mode === 'planned') {
      detail = run.expected || run.result || run.config
    } else if (run.status === '失败') {
      detail = ['失败', run.failure].filter(Boolean).join(' · ')
    } else {
      detail = hasResult(run) ? run.result : '尚无结果'
    }
    rows.push({
      id: run.id,
      title,
      detail,
      target: { hit: { tab: 'experiments', category: '实验', title, runId: run.id } },
    })
  }
  const empty = { planned: '暂无计划中的实验', results: '暂无实验结果', metrics: '暂无可用的实验指标' }
  return { rows, empty: empty[mode] }
}

export function panelContent(p: Project, mode: ContextMode): PanelContent {
  switch (mode) {
    case 'recent':
      return {
        empty: '暂无最近使用的资料',
        rows: recentPlaces(p, 16).map(({ key, name, kind, detail, place }) => ({
          id: key,
          title: name,
          detail: [kind === name ? '' : kind, detail].filter(Boolean).join(' · '),
          target: { place },
        })),
      }
    case 'figures':
      return {
        empty: '暂无图表或示意图',
        rows: (p.plots ?? []).map((plot) => ({
          id: plot.id,
          title: plot.name,
          detail:
            plot.kind === 'diagram'
              ? '示意图 · ' + plot.nodes.length + ' 个节点'
              : [kinds[plot.kind], plot.ys.join('、')].filter(Boolean).join(' · '),
          target: { hit: { tab: 'plots', category: '绘图', title: plot.name, plotId: plot.id } },
        })),
      }
    case 'planned':
    case 'results':
    case 'metrics':
      return experiments(p, mode)
    case 'pendingPapers':
    case 'studies':
    case 'marks':
    case 'gaps':
    case 'evidence':
    case 'origins':
    case 'usages':
      return paperPanel(p, mode)
    default:
      return writingPanel(p, mode)
  }
}
