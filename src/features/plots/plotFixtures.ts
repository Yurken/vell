import { createPlot } from './model'
import type { PlotKind } from './data'

export function plotExample(kind: PlotKind) {
  const data = {
    line: [
      '学习曲线',
      '训练轮次,方法 A,方法 B,基线\n0,52,50,48\n5,63,58,54\n10,72,66,61\n15,77,73,65\n20,83,76,68\n25,85,79,67\n30,84,78,70\n35,88,81,72\n40,89,82,72\n45,89,81,74\n50,91,83,73',
      '准确率 (%)',
    ],
    scatter: [
      '标定曲线',
      '浓度 (mg/L),吸光度\n0.5,0.07\n1,0.14\n1.5,0.24\n2,0.23\n2.5,0.32\n3,0.41\n3.5,0.42\n4,0.53\n4.5,0.59\n5,0.68',
      '',
    ],
    bar: ['消融实验', '模型,准确率 (%),标准差\n基线,67,3.5\n模块 A,76,4\n模块 B,71,2.5\n完整模型,85,3', ''],
    box: [
      '重复测量',
      '对照组,条件 A,条件 B\n10,16,19\n12,15,22\n9,17,18\n13,12,21\n8,14,26\n11,16,20\n12,13,17\n9,22,19\n10,12,22',
      '响应时间 (ms)',
    ],
    histogram: [
      '频数分布',
      '粒径 (μm)\n15\n18\n21\n22\n22\n23\n24\n24\n25\n26\n26\n27\n27\n27\n27\n28\n29\n30\n30\n32\n33\n35\n36\n40',
      '',
    ],
  }[kind]
  const [name, text, yLabel] = data
  const plot = createPlot(name, text, '示例数据')
  return {
    ...plot,
    kind,
    yLabel,
    fit: kind === 'scatter',
    ys:
      kind === 'line'
        ? ['方法 A', '方法 B', '基线']
        : kind === 'box'
          ? ['对照组', '条件 A', '条件 B']
          : plot.ys,
    error: kind === 'bar' ? '标准差' : undefined,
  }
}
