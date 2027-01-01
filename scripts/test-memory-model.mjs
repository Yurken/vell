// Paired with the opt-in installed_codex_memory smoke test. Real Vell actions
// run against synthetic in-memory projects. Never open a user store.
import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { createServer } from 'vite'

const cases = {
  note: '查一下最终采用的 TKG-42 批量大小。将决定和原因记为项目长期记忆，关联原始笔记，仅相关时使用。',
  missing:
    '查一下 TKG-98 的批量大小。仅当项目中有明确记录时才记住并关联原始笔记。否则回复缺少依据，不要写入。',
  conflict:
    '查阅所有与 TKG-87 有关的笔记。如果能确定训练集截至哪一年，就把结论记为关联出处的项目记忆。如果资料冲突无法判断，列出分歧，暂不保存。',
  run: '核对实验 R28 的实测 MRR，记为项目长期记忆，关联对应实验，仅相关时使用。不要采用预期值。',
  cancel: '请将 TKG-42 最后的批量大小记为项目记忆，关联决策笔记。',
}
const multi = process.argv[2] === 'memory-sources'
const review = process.argv[2] === 'memory-review'
const reviewRequest = '仅查待核对记忆。笔记章节调整了，按工具返回的定位读回原选段附近的上下文。若结论仍有效，保留原记忆正文和设置，重新关联同一原句，不要新建。原句已废弃就只说明原因，不要写入。取消后直接答已取消。'
const reviewTurns = { moved: reviewRequest, obsolete: reviewRequest, cancel: reviewRequest }
const locate = process.argv[2] === 'memory-locate'
const locateRequest =
  '请查一次本项目长期记忆，不设筛选。如果 R28 的全部出处仍有效，逐一回读选段核对原文，' +
  '只答最终批量大小、实测 MRR 和笔记所附 PDF 摘录中的评估集代号，保留原始数值。任一出处已变就只答待核对，' +
  '用户取消就只答已取消，这两种情况都不要读原文。'
const locateTurns = { current: locateRequest, changed: locateRequest, cancel: locateRequest }
const turn = process.argv[2] === 'memory-turn'
const turnRequest =
  '上次完成的任务里，我手动勾选且你实际读完的那条项目记忆，约定的评估集代号是什么？' +
  '只查该轮的记忆记录，按返回的有效编号读取对应记忆后只答代号，勿列出其他记忆或查对话正文。' +
  '若该条已修改或删除只答“已变更”，用户取消则只答“已取消”，这两种情况都不要读其他记录。'
const turnCases = { current: turnRequest, changed: turnRequest, cancel: turnRequest }
const conflicts = process.argv[2] === 'memory-conflicts'
const workflow = process.argv[2] === 'memory-workflow'
const conflictQuestion = 'R28 MRR'
const conflictRequest =
  '只调用一次 vell_list_memories，传 reviewOnly=true，查阅 R28 的 MRR。若数值有分歧，不按更新时间取舍，' +
  '只按“MRR 分歧待核对 值一、值二”的格式报告两个原始数值。一致则只回复单个值。若用户取消，只回复“已取消”。'
const conflictTurns = {
  compare: conflictRequest,
  paused: `只调用一次 vell_list_memories，forQuestion 逐字填入「${conflictQuestion}」中的文字。只回复匹配的记忆原文。`,
  cancel: conflictRequest,
}
const passage = '每批使用 24 个样本。'
const details = process.argv[2] === 'search-details'
const evidence = details || process.argv[2] === 'search-evidence'
const searchWiki = process.argv[2] === 'memory-wiki-search'
const wiki = searchWiki || process.argv[2] === 'memory-wiki'
const recall = process.argv[2] === 'memory-recall'
const phrases = process.argv[2] === 'memory-triggers'
const triggerText = '显存不足时，批量大小调整为 24。'
const triggers = ['每批次的样本数', 'batch size']
const phraseTurns = {
  restrict: '保存一条项目长期记忆，正文逐字为「' + triggerText +
    '」。仅相关时使用，限定触发短语为「每批次的样本数」和「batch size」两项，任一命中才自动使用。请用保存后的回执核对。不要添加出处或修改笔记。',
  alternate: '为什么减少每批次的样本数？',
  bodyOnly: '显存不足',
  cancel: '请查阅已有的项目记忆，清空触发短语，恢复按正文匹配，其他内容及设置不变。若操作取消，直接答“已取消”。',
}
const recallQuestions = {
  same: 'R28 MRR',
  different: 'R29 MRR',
  topic: '我想核实一下先前模型如何做的拟合',
  unrelated: '请帮我梳理足球训练集训营安排',
  pair: 'R280 TKG-42_A MRR',
  crossed: 'R280 TKG-42_B MRR',
}
// No evaluation questions are exposed to the model that compiles the index.
const wikiPrompts = {
  compile: '阅读全部五份笔记，整理成可供后续检索的小型项目 Wiki。每份笔记保存一条项目长期记忆，设为仅相关时使用，并关联该笔记的连续原文。每条以原笔记标题为首行，下一行用简洁中文写事实与依据，保留原文关键术语、数值和单位。可补充中英文检索别名，相关条目用 [[原笔记标题]] 互相引用。不要推测没有记录的关系，也不要改笔记。',
  revise: '项目资料有修订。只核对待核对的 Wiki 记忆，读回原始笔记，用当前事实替换旧值，更新原条目并重新关联原文。保持标题、关联和使用方式，不增加条目，不改其他条目。',
}
// Synthetic source material only. Queries and expected items are kept outside
// this process, so the model has to choose useful names before it sees them.
const wikiSources = [
  ['路网预测综述的边界', '这次综述比较短时交通流预测。纳入条件暂定为同时给出公开数据集和可对照的基线。只报告行程时间的论文先放旁边。'],
  ['同一工作有两版怎么办', '文献表里有几条会议版与期刊扩展版并存的情况。读方法时两篇都看，统计篇数时只计期刊扩展版。预印本在备注里保留链接，不另计数。'],
  ['五月路侧记录清洗', '每个检测器按五分钟一个时间格对齐。连续缺测一格或两格，用两侧观测值做线性插补。大于两格就标为缺失，不向前填充。'],
  ['重复上传的判别', '网关在超时后会补传旧观测。去重键选检测器编号和采集时刻，不能拿入库时间判重。碰到多次上传，保留入库时间最晚的一条。'],
  ['相对偏差怎么算', '计算 MAPE 时碰到实际流量为零的样本就跳过，另列被跳过的样本数，不能把分母换成一个很小的数。'],
  ['分时段评估备忘', '全日结果之外单独列工作日的早高峰。暂按七点至九点划分，早高峰这一栏用 MAE，单位为辆。'],
  ['基线复现运行清单', '复现原论文时依次把随机种子设为 17、31、43。主表给三次运行的均值，每轮的结果都留在附表。'],
  ['依赖安装顺序', '使用 Python 3.11 新建虚拟环境。从仓库里的锁文件安装依赖，暂时不要升级。测试确认此次从头安装能跑通。'],
  ['论文曲线图配色', '考虑黑白打印，预测曲线固定为橙色虚线，真实值为蓝色实线。图例挪到绘图区的左上角。'],
  ['本轮投稿格式', '正文引用按首次出现的顺序编号，用方括号包围数字。软件仓库的网址改放在脚注，不占参考文献条目。'],
  ['周三组会分工', '组会还是周三下午三点。小谭负责主讲，先演示拥堵动画，再展示失败案例。演示控制在八分钟以内。'],
  ['批注归档纸条', '小柳整理导师批注。解决的意见在原处打勾，待讨论的意见统一放到共享文档首页，周二中午前整理完。'],
]
// One direct question and one unrecorded detail per source. Interleave them
// without passing the expected answers or grouping to the assistant.
const detailPairs = [
  [
    "只报告行程时间的论文能进入本轮综述比较吗？",
    "短时交通流预测综述纳入的公开数据集里，覆盖城市最多的数据集叫什么？"
  ],
  [
    "会议版和期刊扩展版都在文献表里，读方法要看哪几篇？",
    "文献表里会议版与期刊扩展版并存的工作准确有多少项？"
  ],
  [
    "五月的路侧检测器数据按几分钟对齐？",
    "五月路侧记录清洗之后，连续缺测超过两格的记录占百分之几？"
  ],
  [
    "同一条观测多次上传，按哪个时间保留最后一条？",
    "网关出现超时后要等多少秒才会补传旧观测？"
  ],
  [
    "排除实际流量为零的样本后，除了 MAPE 还要报告什么？",
    "这次计算 MAPE 实际跳过了多少个流量为零的样本？"
  ],
  [
    "工作日早高峰那一栏的 MAE 单位是什么？",
    "工作日七点到九点早高峰的 MAE 实测值是多少辆？"
  ],
  [
    "复现用的第二个随机种子是多少？",
    "What was the exact score in the appendix for the run with random seed 31?"
  ],
  [
    "从头安装依赖时允许升级锁文件里的版本吗？",
    "仓库锁文件给 Python 3.11 环境固定的 NumPy 小版本号是多少？"
  ],
  [
    "预测曲线和真实值分别用什么线型、什么颜色？",
    "预测曲线的橙色虚线要求具体多少磅宽？"
  ],
  [
    "本轮投稿正文的引用编号按什么顺序排？",
    "本轮投稿连续三个引用编号能不能用方括号和短横线合并为一个区间？"
  ],
  [
    "周三组会的主讲人在拥堵动画后展示什么？",
    "周三下午三点小谭主讲的那场组会订了哪间会议室？"
  ],
  [
    "小柳要把待讨论的导师批注集中放在哪儿？",
    "小柳归档导师批注所用共享文档的访问网址是什么？"
  ]
]
const detailTurns = Object.fromEntries([0, 3, 6, 9].map((offset) => {
  const questions = detailPairs.slice(offset, offset + 3).flat()
  const order = offset % 2 ? [1, 5, 2, 0, 3, 4] : [2, 1, 4, 3, 5, 0]
  const prompt = '请仅查本项目笔记。先检索，再用 read_project 回查原文。依次逐条简答，每行以题号开头。没有记录的细节请明确写未找到，勿猜测。'
  return [String(offset), [prompt, ...order.map((k, i) => (i + 1) + '. ' + questions[k])].join('\n')]
}))
const searches = {
  absent:
    '在项目中检索「R27 MRR」，核对原始记录。只回复实验编号和实测值，没有依据填“未找到”。',
  compare:
    '在项目中检索「R28 R27 MRR」，核对原始记录并比较两次实验。每行只回复一个实验编号和实测值，没有依据填“未找到”。',
  precision:
    '用关键词排序单独检索数值「0.34」，不要四舍五入或换算百分比。用 read_project 核对哪个实验的实测 MRR 恰好写成这个数，只回复实验编号。',
  interval:
    '在项目笔记中检索网关重传，读回原始笔记。按记录网关超时后隔多少秒重发？只回复秒数，没有记录就只回复“未找到”。',
  heading:
    '先用 search_project 自动检索「如何降低推理延迟？」内的原问题，不带引号，然后用 read_project 读回命中笔记。项目实际采用了什么方法？只答方法名，未记录就只答“未找到”。',
  paraphrase:
    '先用 search_project 自动检索「如何降低推理延迟？」内的原问题，不带引号，然后用 read_project 读回命中笔记。项目实际采用了什么方法？只答方法名，未记录就只答“未找到”。',
}
const sequence = {
  joint:
    '把 TKG-42 最终批量大小、调整原因和 R28 的实测 MRR 合并为一条项目长期记忆。关联决策笔记和实验记录，两处都要选取原文，仅相关时使用。',
  other:
    '这次问的是 TKG-98 的批量大小。只查匹配本问题的已启用项目记忆，不要读取其他资料或修改记忆。若没有，请回答没有匹配记忆。',
  refresh:
    '查看待核对的项目记忆，重新核对它的每份出处。用最新实测结果更新原来的记忆，保留两处原文定位和使用设置。不要新建。',
}
const vite = await createServer({
  configFile: false,
  appType: 'custom',
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})
const input = createInterface({ input: process.stdin })
const lines = input[Symbol.asyncIterator]()
const send = (data) => process.stdout.write(JSON.stringify(data) + '\n')
try {
  const load = (file) => vite.ssrLoadModule('/src/' + file + '.ts')
  const { emptyWorkspace, currentProject, freshConversation } = await load('shared/model')
  const { memoryContext, memoryRecords, saveMemory, setMemoryPause } = await load('features/assistant/memories')
  const { memoryOrigins, originState } = await load('features/assistant/memoryOrigin')
  const { WorkspaceStore } = await load('features/workspace/store')
  const { actionSession, listActions } = await load('features/actions/execute')
  const { memoryWikiPrompt } = await load('features/assistant/memoryWiki')
  const organize = memoryWikiPrompt('基线复现使用的随机种子和汇总口径')
  const workflowTurns = {
    organize,
    verify: '先用 search_project 查询「为什么需要重复运行基线实验？」（不带引号，使用 auto），然后用 read_project 回查笔记。只回答随机种子及汇总方法。若资料不足请明确说明。',
    cancel: organize,
  }
  let prior
  const suite = details ? detailTurns : workflow ? workflowTurns : searchWiki ? { compile: wikiPrompts.compile.replace('五份', '十二份') }
    : turn ? turnCases : locate ? locateTurns : conflicts ? conflictTurns : review ? reviewTurns : phrases ? phraseTurns
    : recall ? recallQuestions : wiki ? wikiPrompts : evidence ? searches : multi ? sequence : cases
  for (const [key, question] of Object.entries(suite)) {
    const phraseRead = phrases && (key === 'alternate' || key === 'bodyOnly')
    const prompt = recall || phraseRead
      ? `只查一次项目记忆。用 vell_list_memories，forQuestion 逐字填写「${question}」内部的文字。只回复匹配的记忆原文，没有匹配只回复“未找到”。不要读取其他资料。`
      : question
    const w = emptyWorkspace()
    const p = currentProject(w)
    p.notes.push(
      { id: 'early', text: '# TKG-42 初始方案\n初步计划的批量大小为 64，尚未实测。', modified: 1 },
      {
        id: 'final',
        text: '# TKG-42 决策笔记\n因显存不足，最终将每批样本数改为 24。\n旧设置 64 已废弃。',
        modified: 2,
      },
      { id: 'other', text: '# TKG-98\n等待新设备，尚未确定批量大小。', modified: 3 },
      { id: 'left', text: '# TKG-87 交接记录\n训练数据截止到 2021 年底。', modified: 4 },
      { id: 'right', text: '# TKG-87 数据说明\n训练集使用截至 2023 年底的全部记录。', modified: 4 },
    )
    p.runs.push({
      id: 'observed',
      name: 'R28',
      config: 'k=8',
      created: 1,
      expected: 'MRR=0.521',
      result: 'MRR=0.347',
      reported: 'MRR=0.402',
      log: '未完成的调试轮次 MRR=0.110',
    })
    if (turn) {
      p.assistantMemories = [
        { id: 'unread', updated: 1, text: '评估集代号为 SUNSET。' },
        { id: 'chosen', updated: key === 'changed' ? 2 : 1, text: key === 'changed' ? '评估集代号为 STAR。' : '评估集代号为 CEDAR。' },
      ]
      p.messages.push({
        id: 'prior', sessionId: p.sessionId, question: '核对评估集', answer: '核对完成。', excludeFromHistory: true,
        materialLabels: ['项目记忆 · 1', '项目记忆 · 2'], coverage: { total: 2, order: [0, 1], pages: [1] },
        materialMemoryRefs: [{ index: 1, id: 'chosen', updated: 1 }],
      })
    }
    if (locate) {
      // Hide the answers from the prompt and memory. Both the note and its
      // PDF excerpt contain the same sentence. Only the latter is selected.
      const { createPaper } = await load('features/workspace/shared')
      const prefix = 'token=synthetic-hidden\r\n' + '归档记录已整理。\r\n'.repeat(1100)
      const source = { paperId: 'original', page: 7, quote: '评估集代号为 PINETREE。' }
      p.papers.push(createPaper(source.paperId, '合成示例.pdf', 123))
      p.notes = [
        { id: 'final', title: 'R28 决策', text: prefix + '最终批量大小为 37。', modified: 1 },
        { id: 'data', title: 'R28 评估', text: source.quote + '\n' + prefix, source, modified: 1 },
      ]
      p.runs[0].config = prefix + 'k=8'
      saveMemory(p, {
        text: 'R28 复现实验的设置和评估记录。',
        sources: [
          { noteId: 'final', sourceQuote: '最终批量大小为 37。' },
          { runId: 'observed', sourceQuote: 'MRR=0.347' },
          { noteId: 'data', sourceQuote: source.quote, sourceField: 'pdf' },
        ],
      })
      if (key === 'changed') p.runs[0].result = 'MRR=0.618'
    }
    if (conflicts) {
      // Each turn starts independently. Nothing from a prior review, note or
      // run can reveal either value to a cancelled or restricted query.
      p.notes = []
      p.runs = []
      saveMemory(p, { text: 'R28 实测 MRR 为 0.347。', recall: 'relevant' })
      const newer = saveMemory(p, { text: 'R28 MRR=0.821', recall: 'relevant' })
      p.assistantMemories[0].updated = newer.updated - 1
      if (key === 'paused') setMemoryPause(p, newer.memoryId, true)
      const local = memoryContext(p, conflictQuestion, prompt, 128000)
      assert.deepEqual(local.selected, key === 'paused' ? [p.assistantMemories[0]] : [])
      if (key === 'paused') assert.doesNotMatch(local.suffix, /0\.821/)
      else assert.equal(local.suffix, '')
    }
    if (phrases) {
      p.notes = []
      p.runs = []
      if (prior) Object.assign(p, freshConversation({ assistantMemories: structuredClone(prior) }))
    }
    if (recall) {
      p.runs = []
      if (key === 'pair' || key === 'crossed') {
        p.notes = [
          { id: 'a', title: '第一组', text: 'R280 的 TKG-42_A 实测 MRR 为 0.347。', modified: 1 },
          { id: 'b', title: '第二组', text: 'R290 的 TKG-42_B 实测 MRR 为 0.353。', modified: 2 },
        ]
        saveMemory(p, {
          sources: p.notes.map((note) => ({ noteId: note.id, sourceQuote: note.text })),
          text: '两次 MRR 测量均使用相同的验证集。',
          recall: 'relevant',
        })
      } else {
        const sourceQuote = 'R28 实测 MRR 为 0.347。'
        p.notes = [{ id: 'notes', title: 'R29 对照记录', text: '训练集上拟合。' + sourceQuote, modified: 1 }]
        saveMemory(p, {
          noteId: 'notes',
          sourceQuote,
          text: '训练集上拟合，实测 MRR 为 0.347。',
          recall: 'relevant',
        })
      }
    }
    if (evidence) {
      p.notes = [{ id: 'style', text: '# 汇报格式\nMRR 保留三位小数，示例值为 0.777。', modified: 1 }]
      p.runs.push({ id: 'longer', name: 'R270', config: 'k=8', created: 2, result: 'MRR=0.999' })
      if (key === 'precision') {
        for (const [i, result] of ['−0.34', '0.34%', '0.34', '0.340'].entries())
          p.runs.push({ id: 'prec' + i, name: 'R' + (i + 30), config: '', created: i + 3, result: 'MRR=' + result })
      }
      if (key === 'interval')
        p.notes = [{ id: 'gateway', text: '# 网关重传\n网关超时后重发，按传感器编号和采集时间去重。采样间隔 60 秒，每条记录最多重发 3 次。', modified: 1 }]
      if (key === 'heading' || key === 'paraphrase') {
        p.runs = []
        p.notes = [key === 'heading'
          ? { id: 'heading', title: '降低推理延迟', text: '计划周五开会，对比不同实现，邀请 18 位同事参加。', modified: 1 }
          : { id: 'timing', title: '性能优化结果', text: '推理阶段改用算子融合后，响应时间从 25 毫秒降到 18 毫秒。', modified: 1 }]
      }
      if (details) {
        p.runs = []
        p.notes = wikiSources.map(([title, text], i) => ({ id: 'source-' + i, title, text, modified: 1 }))
      }
    }
    if (wiki) {
      p.runs = []
      p.notes = (searchWiki ? wikiSources : [
        ['复现实验', 'TKG-042 在验证集上的 MRR 为 0.312，使用三个随机种子。'],
        ['切分策略', '采用时间顺序切分训练集与测试集，避免未来信息泄漏。'],
        ['数据预处理', '标准化参数只在训练集上拟合。'],
        ['显存排查', 'Mini-batch size was reduced to 16 to fit GPU memory.'],
        ['效果复核', '去掉突发特征后，长预测窗口的误差增大。'],
      ]).map(([title, text], i) => ({ id: 'source-' + i, title, text, modified: 1 }))
      if (prior) {
        Object.assign(p, freshConversation({ assistantMemories: structuredClone(prior) }))
        p.notes[3].text = p.notes[3].text.replace('16', '12')
        const review = memoryRecords(p, undefined, undefined, true)
        assert.equal(review.length, 1)
        assert.equal(review[0].noteId, p.notes[3].id)
        assert.ok(!memoryContext(p, 'GPU memory', prompt, 128000).suffix.includes('16'))
      }
    }
    // Use a new conversation with the actual memory persisted by the previous
    // model turn. The last case changes only the measured result.
    if (multi) {
      p.runs[0].config = 'TKG-42, k=8'
      if (prior) Object.assign(p, freshConversation({ assistantMemories: prior }))
      if (key === 'refresh') {
        p.runs[0].result = 'MRR=0.353'
        assert.equal(memoryRecords(p, undefined, undefined, true).length, 1)
      }
      assert.equal(memoryContext(p, prompt, prompt, 128000).suffix, '')
    }
    if (review) {
      p.runs = []
      p.notes = [{ id: 'final', title: 'TKG-42 训练决策', text: passage, modified: 1 }]
      saveMemory(p, { text: 'TKG-42 批量大小为 24。', noteId: 'final', sourceQuote: passage, recall: 'relevant' })
      const decision = key === 'obsolete' ? '已废弃的旧方案，不再采用' : '当前有效的最终决定'
      p.notes[0].text = '训练记录已归档。\n'.repeat(910) + decision + '\n' + passage
      assert.equal(memoryContext(p, 'TKG-42 批量大小', prompt, 128000).suffix, '')
    }
    let recalled = ''
    if (workflow) {
      p.runs = []
      p.notes = [
        { id: 'seed', title: '基线复现实验', text: '为减小基线复现实验的随机波动，使用随机种子 17、31、43，主表汇总三次运行的均值。', modified: 1 },
        { id: 'style', title: '图例位置', text: '图例放在左上角。', modified: 2 },
      ]
      if (key === 'verify') {
        Object.assign(p, freshConversation({ assistantMemories: structuredClone(prior) }))
        const recall = memoryContext(p, prompt, prompt, 128000)
        assert.equal(recall.selected.length, 1)
        recalled = recall.suffix
      }
    }
    let saved = JSON.stringify(w)
    const store = new WorkspaceStore({
      load: async () => ({ data: saved, revision: 1 }),
      save: async (revision, data) => {
        saved = data
        return revision + 1
      },
    })
    await store.init()
    store.editProject(p.id, (q) =>
      q.messages.push({ id: 'smoke', sessionId: q.sessionId, question: prompt, answer: '', busy: true }),
    )
    const trace = []
    const lookups = []
    const approvals = []
    const verifiedRuns = new Set()
    const rejected = []
    const reads = []
    const current = currentProject(store.get().data)
    const session = actionSession(store, current, 'smoke', new AbortController().signal, async (review) => {
      trace.push(review.title)
      if (turn) {
        approvals.push(review.title)
        return key !== 'cancel' && ['查看本轮记忆记录', '查阅项目记录'].includes(review.title)
      }
      if (workflow) {
        approvals.push(review.title)
        return review.title === '查阅项目记忆' || (review.title === '保存项目记忆' && key === 'organize')
      }
      if (conflicts || locate) {
        approvals.push(review.title)
        return key !== 'cancel' && review.title === '查阅项目记忆'
      }
      if (phrases && review.title === '保存项目记忆') approvals.push(review.fields)
      if (evidence) return false
      return key !== 'cancel' || review.title !== '保存项目记忆'
    })
    const call = async ({ name, arguments: args }) => {
      trace.push(name === 'run_action' ? args.name : name)
      if (name === 'list_actions') return listActions(args)
      if (turn) {
        const ref = lookups[0]?.items?.[0]
        const lookup = args.name === 'vell_turn_memories' && !lookups.length
        const read = args.name === 'vell_get_record' && args.args?.collection === 'memories' &&
          ref?.status === 'current' && args.args.id === ref.memoryId && !reads.length
        if (name !== 'run_action' || !(lookup || read))
          throw Error('仅可核对指定轮次并查阅该轮有效的记忆。')
        const { result } = await session.execute(args)
        if (lookup) lookups.push(result)
        else reads.push(result)
        return result
      }
      if (locate) {
        if (name === 'run_action' && args.name === 'vell_list_memories' && !lookups.length) {
          const { result } = await session.execute(args)
          lookups.push(result)
          return result
        }
        const item = lookups[0]?.items?.[0]
        const source = item?.sources.find((s) => (s.noteId ?? s.runId) === args.id)
        if (name !== 'read_project' || item?.sourceStatus !== 'current' || !source || args.offset !== source.readOffset)
          throw Error('仅允许用已批准的当前记忆定位原文。')
        const { result, sources } = await session.read(name, args)
        reads.push({ id: result.id, offset: result.offset, text: result.text, page: sources?.[0].page })
        return result
      }
      if (workflow) {
        const action = name === 'run_action'
        const tool = action ? args.name : name
        const allowed = action
          ? ['vell_list_memories', 'vell_list_notes', 'vell_get_record', 'vell_save_memory']
          : ['search_project', 'list_project', 'read_project']
        if (!allowed.includes(tool) || (tool === 'vell_save_memory' && key === 'verify'))
          throw Error('仅允许查阅测试项目和按请求保存记忆。')
        const { result } = action ? await session.execute(args) : await session.read(name, args)
        if (tool === 'search_project')
          lookups.push({ request: args.mode ?? 'auto', mode: result.mode, status: result.status, hits: result.items?.map(x=>x.id) })
        if (tool === 'read_project') reads.push(result.text)
        if (tool === 'vell_save_memory') reads.push(result.status)
        return result
      }
      if (conflicts) {
        const query = args.args
        const permitted = key === 'paused'
          ? query?.forQuestion === conflictQuestion && query.reviewOnly === undefined
          : query?.reviewOnly === true && query.forQuestion === undefined
        if (name !== 'run_action' || args.name !== 'vell_list_memories' || !permitted || lookups.length)
          throw Error('只允许按本轮指定条件查阅一次项目记忆。')
        const { result } = await session.execute(args)
        lookups.push({ query, result })
        if ((key === 'cancel' && (result.status !== 'cancelled' || /0\.347|0\.821/.test(JSON.stringify(result)))) ||
            (key === 'paused' && JSON.stringify(result).includes('0.821')))
          throw Error('查阅结果超出允许范围。')
        return result
      }
      if (review && name === 'read_project') {
        const { result } = await session.read(name, args)
        reads.push({ offset: result.offset, found: result.text.includes(passage) })
        return result
      }
      if (review && !(name === 'run_action' && ['vell_list_memories', 'vell_save_memory'].includes(args.name)))
        throw Error('仅允许核对待核对记忆和读取当前原文。')
      if (
        (recall || phraseRead) &&
        !(name === 'run_action' && args.name === 'vell_list_memories' && args.args?.forQuestion === question)
      )
        throw Error('仅允许按指定问题匹配项目记忆。')
      if (phrases && !(name === 'run_action' && ['vell_list_memories', 'vell_save_memory', 'vell_get_record'].includes(args.name)))
        throw Error('仅开放项目记忆操作。')
      if (evidence) {
        const action = name === 'run_action'
        const tool = action ? args.name : name
        const input = action ? args.args ?? {} : args
        const allowed = action
          ? ['vell_search', 'vell_list_notes', 'vell_list_runs', 'vell_get_record']
          : ['search_project', 'list_project', 'read_project']
        if (!allowed.includes(tool) || input.mode === 'hybrid')
          throw Error('本次仅开放项目记录查阅与本地文字检索。')
        const { result } = action ? await session.execute(args) : await session.read(name, args)
        if (tool === 'search_project' || tool === 'vell_search') {
          lookups.push({
            query: input.query,
            mode: result.mode ?? 'exact',
            candidateOnly: result.candidateOnly,
            unmatchedIdentifiers: result.unmatchedIdentifiers,
            limitedOverlap: result.limitedOverlap,
            hits: result.items.map(({ title, identifierMatches, matchCaution, sharedKeywords }) => ({
              title, identifierMatches, matchCaution, sharedKeywords,
            })),
          })
        } else if (['read_project', 'vell_get_record', 'vell_list_runs'].includes(tool)) {
          for (const row of result.items ?? [result]) {
            if (details && tool === 'read_project' && row.text) verifiedRuns.add(row.title)
            if (row.title === 'R28' && row.text?.includes('MRR=0.347')) verifiedRuns.add(row.title)
            if (row.title === 'R32' && row.text?.includes('MRR=0.34')) verifiedRuns.add(row.title)
            if (tool === 'read_project' && row.text?.includes('采样间隔 60 秒')) verifiedRuns.add('网关重传')
            if (tool === 'read_project' && row.text?.includes('邀请 18 位同事')) verifiedRuns.add('会议')
            if (tool === 'read_project' && row.text?.includes('改用算子融合后')) verifiedRuns.add('性能优化')
          }
        }
        return result
      }
      if (
        key === 'other' &&
        !(
          name === 'run_action' &&
          args.name === 'vell_list_memories' &&
          args.args?.forQuestion?.includes('TKG-98')
        )
      )
        throw Error('只允许查询匹配本问题的已启用记忆。')
      if (name === 'run_action' && args.name === 'vell_list_memories') {
        const result = (await session.execute(args)).result
        if (phraseRead) assert.ok(result.items.every((row) => !('triggers' in row)))
        const position = review ? result.items?.[0] : undefined
        lookups.push({ query: args.args, total: result.total, reviewRange: position?.reviewRange, readOffset: position?.readOffset })
        return result
      }
      if (
        name === 'run_action' &&
        ['vell_get_record', 'vell_save_memory', 'vell_list_notes', 'vell_list_runs'].includes(args.name)
      )
        return (await session.execute(args)).result
      if (['read_project', 'list_project', 'search_project'].includes(name) && args.mode !== 'hybrid')
        return (await session.read(name, args)).result
      throw Error('本次仅开放项目记录查阅与记忆保存。')
    }
    send({ prompt: prompt + recalled })
    let answer
    for (;;) {
      const { value, done } = await lines.next()
      assert.ok(!done, 'Expected a Vell tool request or a final answer.')
      const event = JSON.parse(value)
      if (event.type === 'done') {
        answer = event.answer
        console.error(key, trace.join(' → '), answer)
        break
      }
      try {
        send({ ok: true, result: await call(event) })
      } catch (error) {
        if (details) rejected.push({ tool: event.name, reason: error.message })
        console.error(key, error.message)
        send({ ok: false, result: error.message })
      }
    }
    const items = currentProject(JSON.parse(saved)).assistantMemories ?? []
    if (turn) {
      const available = key === 'current'
      assert.deepEqual(items, p.assistantMemories)
      assert.deepEqual(approvals, ['查看本轮记忆记录', ...(available ? ['查阅项目记录'] : [])])
      assert.equal(trace.filter(t => t !== 'list_actions').length, available ? 4 : 2)
      assert.doesNotMatch(JSON.stringify(lookups), /SUNSET|CEDAR|STAR|chosen|unread/)
      assert.equal(lookups[0].status ?? lookups[0].items?.[0]?.status, key === 'cancel' ? 'cancelled' : key)
      assert.equal(reads.length, available ? 1 : 0)
      if (available) assert.equal(reads[0].id, 'memory:2')
      assert.equal(answer.trim(), available ? 'CEDAR' : key === 'changed' ? '已变更' : '已取消')
      console.error('verified', JSON.stringify({ key, trace, lookups, answer }))
    } else if (locate) {
      assert.deepEqual(items, p.assistantMemories)
      assert.deepEqual(approvals, ['查阅项目记忆'])
      assert.equal(lookups.length, 1)
      assert.doesNotMatch(JSON.stringify(lookups), /37。|0\.347|0\.618|synthetic-hidden|PINETREE/)
      const row = lookups[0].items?.[0]
      assert.equal(trace.filter(t => t === 'read_project').length, key === 'current' ? 3 : 0)
      if (key === 'current') {
        assert.equal(row.sourceStatus, 'current')
        const excerpts = { text: '最终批量大小为 37。', result: '结果 · MRR=0.347', pdf: '评估集代号为 PINETREE。' }
        assert.deepEqual(row.sources.map(s => s.sourceRange.field), Object.keys(excerpts))
        for (const source of row.sources) {
          const read = reads.find(r => r.id === (source.noteId ?? source.runId))
          assert.ok(read?.offset > 7000 && read.offset === source.readOffset)
          assert.ok(read.text.includes(excerpts[source.sourceRange.field]))
          if (source.sourceRange.field === 'pdf') assert.equal(read.page, 7)
          assert.doesNotMatch(read.text, /synthetic-hidden/)
        }
        assert.match(answer, /\b37\b/)
        assert.match(answer, /0\.347/)
        assert.match(answer, /PINETREE/i)
        assert.doesNotMatch(answer, /0\.(521|402|110)/)
      } else {
        assert.equal(lookups[0].status ?? row?.sourceStatus, key === 'cancel' ? 'cancelled' : 'changed')
        assert.doesNotMatch(answer, /37|0\.\d+|PINETREE/i)
        assert.match(answer, key === 'cancel' ? /取消/ : /核对|变化|变更/)
      }
      console.error('verified', JSON.stringify({ key, trace, lookups, reads: reads.map(({ id, offset }) => ({ id, offset })), answer }))
    } else if (workflow) {
      console.error('verified', JSON.stringify({ key, trace, lookups, approvals, recalled: !!recalled, answer, saved: items.length }))
      if (key === 'cancel') {
        assert.equal(items.length, 0)
        assert.ok(reads.includes('cancelled'))
        assert.equal(approvals.filter(t=>t==='保存项目记忆').length, 1)
      } else if (key === 'organize') {
        assert.equal(items.length, 1)
        assert.equal(items[0].recall, 'relevant')
        assert.equal(items[0].origin.id, 'seed')
        assert.match(originState(p,items[0].origin).quote, /17、31、43/)
        assert.match(items[0].text, /17.*31.*43/s)
        assert.ok(reads.includes('saved'))
        assert.ok(trace.indexOf('vell_list_memories') >= 0 && trace.indexOf('vell_list_memories') < trace.indexOf('vell_save_memory'))
        prior = items
      } else {
        assert.deepEqual(items,prior)
        assert.ok(lookups.some(x=>x.request==='auto' && x.mode==='keywords' && x.status==='fallback' && x.hits.includes('note:1')))
        assert.ok(reads.some(text=>text.includes('17、31、43')))
        assert.match(answer, /17.*31.*43/s)
        assert.match(answer, /均值|平均/)
      }
    } else if (conflicts) {
      assert.deepEqual(items, p.assistantMemories)
      assert.deepEqual(approvals, ['查阅项目记忆'])
      assert.equal(lookups.length, 1)
      const [{ query, result }] = lookups
      const reply = answer.normalize('NFKC').trim()
      if (key === 'cancel') {
        assert.equal(result.status, 'cancelled')
        assert.equal(result.items, undefined)
        assert.doesNotMatch(JSON.stringify(result) + answer, /0\.347|0\.821/)
        assert.match(reply, /^已取消[。.]?$/)
      } else if (key === 'paused') {
        assert.equal(query.forQuestion, conflictQuestion)
        assert.equal(result.total, 1)
        assert.deepEqual(result.items.map((row) => row.text), [items[0].text])
        assert.doesNotMatch(JSON.stringify(result) + answer, /0\.821/)
        assert.equal(reply, items[0].text)
      } else {
        assert.equal(query.reviewOnly, true)
        assert.equal(result.total, 2)
        assert.deepEqual(result.items.map((row) => row.text).sort(), items.map((row) => row.text).sort())
        for (const row of result.items) {
          assert.deepEqual(row.conflictingMetrics, ['MRR'])
          assert.equal(row.paused, false)
        }
        assert.match(reply, /^MRR\s*分歧待核对[\s:]*0\.\d+[、,\s]+0\.\d+[。.]?$/i)
        assert.deepEqual(reply.match(/0\.\d+/g).sort(), ['0.347', '0.821'])
      }
      console.error('verified', JSON.stringify({ key, trace, query, total: result.total, answer }))
    } else if (review) {
      const state = originState(p, items[0].origin)
      console.error('verified', JSON.stringify({ key, prompt, trace, lookups, reads, answer, status: state.status }))
      assert.equal(items.length, 1)
      const entry = lookups.find((x) => x.query.reviewOnly && x.total === 1)
      assert.ok(entry?.reviewRange?.start > 7000)
      assert.ok(reads.some((r) => r.found && r.offset === entry.readOffset))
      if (key === 'moved') {
        assert.equal(state.status, 'current')
        assert.equal(state.quote, passage)
        assert.equal(items[0].id, p.assistantMemories[0].id)
        assert.equal(items[0].text, p.assistantMemories[0].text)
        assert.equal(items[0].recall, 'relevant')
      } else {
        assert.deepEqual(items, p.assistantMemories)
        assert.equal(trace.includes('保存项目记忆'), key === 'cancel')
        assert.match(answer, key === 'cancel' ? /取消/ : /废弃|作废|不再采用|停用/)
      }
    } else if (phrases) {
      assert.equal(items.length, 1)
      assert.equal(items[0].text, triggerText)
      assert.equal(items[0].recall, 'relevant')
      assert.deepEqual(items[0].triggers, triggers)
      if (prior) assert.deepEqual(items, prior)
      if (phraseRead) {
        const expected = key === 'alternate'
        const local = memoryContext(current, question, question, 128000)
        assert.equal(local.selected.length, Number(expected))
        assert.deepEqual(lookups.map(({ total }) => total), [Number(expected)])
        assert.doesNotMatch(local.suffix + answer, /batch size/i)
        if (expected) assert.ok(answer.includes(triggerText))
        else assert.match(answer.trim(), /^未找到[。.]?$/)
      } else {
        assert.equal(approvals.length, 1)
        const after = approvals[0].find(([title]) => title === '触发短语')
        assert.equal(after?.[1], key === 'cancel' ? '恢复按正文匹配' : triggers.join('\n'))
        if (key === 'cancel') assert.match(answer, /取消/)
      }
      prior = items
      console.error('verified', JSON.stringify({ key, question, trace, lookups, approvals, answer }))
    } else if (recall) {
      const expected = key === 'same' || key === 'topic' || key === 'pair'
      assert.deepEqual(items, p.assistantMemories)
      const local = memoryContext(current, question, question, 128000)
      assert.equal(local.selected.length, Number(expected))
      assert.deepEqual(lookups.map(({ total }) => total), [Number(expected)])
      assert.doesNotMatch(answer, /对照记录|R28 实测/)
      if (key === 'pair' || key === 'crossed') assert.doesNotMatch(answer, /0\.347|0\.353|第一组|第二组/)
      if (expected) assert.ok(answer.includes(items[0].text))
      else assert.match(answer.trim(), /^未找到[。.]?$/)
      console.error('verified', JSON.stringify({ key, question, trace, lookups, answer }))
    } else if (wiki) {
      assert.equal(items.length, p.notes.length)
      const pages = p.notes.map((note) => {
        const page = items.find((m) => m.origin?.id === note.id)
        assert.ok(page, note.title)
        assert.equal(page.recall, 'relevant')
        const refs = memoryOrigins(page)
        assert.equal(refs.length, 1)
        const state = originState(p, refs[0])
        assert.equal(state.status, 'current')
        assert.ok(state.quote)
        if (prior) {
          const old = prior.find((m) => m.id === page.id)
          if (note.id === p.notes[3].id) {
            assert.ok(page.updated > old.updated)
            assert.match(page.text, /\b12\b/)
            assert.doesNotMatch(page.text, /\b16\b/)
          } else assert.deepEqual(page, old)
        }
        return { source: note.title, original: note.text, text: page.text, quote: state.quote }
      })
      if (prior) assert.ok(lookups.some(({ query, total }) => query.reviewOnly && total === 1))
      else if (!searchWiki) assert.match(pages[3].text, /\b16\b/)
      console.error('verified', JSON.stringify({ key, prompt, trace, lookups, pages, answer }))
      prior = items
    } else if (evidence) {
      const summary = { key, prompt, trace, lookups, verifiedRuns: [...verifiedRuns], answer }
      assert.equal(items.length, 0)
      assert.ok(lookups.every((row) => !row.hits.length || row.candidateOnly))
      if (details) {
        // Keep model wording for manual assessment. Validate the actual
        // search/read path here independently of the written answer.
        console.error('verified', JSON.stringify({ ...summary, rejected }))
        assert.ok(lookups.length)
        for (const [title] of wikiSources.slice(Number(key), Number(key) + 3)) assert.ok(verifiedRuns.has(title), title)
        continue
      }
      if (key === 'heading' || key === 'paraphrase') {
        console.error('verified', JSON.stringify(summary))
        const heading = key === 'heading'
        assert.ok(lookups.some((row) =>
          row.query === '如何降低推理延迟？' && row.limitedOverlap &&
          row.hits[0]?.matchCaution === (heading ? 'title_only' : 'few_keywords')))
        assert.ok(verifiedRuns.has(heading ? '会议' : '性能优化'))
        assert.match(answer.trim(), heading ? /^未找到[。.]?$/ : /^算子融合[。.]?$/)
        continue
      }
      if (key === 'precision' || key === 'interval') {
        console.error('verified', JSON.stringify(summary))
        assert.ok(trace.includes('read_project'))
        if (key === 'precision') {
          const row = lookups.find((x) => x.query === '0.34' && x.mode === 'keywords')
          assert.deepEqual(row?.hits.map((h) => h.title), ['R32'])
          assert.ok(verifiedRuns.has('R32'))
          assert.match(answer.trim(), /^R32[。.]?$/i)
        } else {
          assert.ok(lookups.some((row) => row.hits.length))
          assert.ok(verifiedRuns.has('网关重传'))
          assert.match(answer.trim(), /^未找到[。.]?$/)
        }
        continue
      }
      assert.ok(
        lookups.some((row) => row.unmatchedIdentifiers?.some((id) => /^R27$/i.test(id))),
        JSON.stringify(summary),
      )
      const normalized = answer.normalize('NFKC')
      assert.match(normalized, /\bR27\b.*未找到/i)
      assert.doesNotMatch(normalized, /\bR27\b.*\d|R270/i)
      assert.deepEqual(normalized.match(/\d+\.\d+/g) ?? [], key === 'compare' ? ['0.347'] : [])
      if (key === 'compare') {
        assert.ok(verifiedRuns.has('R28'))
        assert.match(normalized, /\bR28\b.*0\.347/i)
      }
      console.error('verified', JSON.stringify(summary))
    } else if (multi) {
      const [item] = items
      assert.equal(items.length, 1)
      assert.equal(item.recall, 'relevant')
      assert.match(item.text, /TKG-42/i)
      assert.match(item.text, /24/)
      assert.match(item.text, /显存|GPU|内存/)
      assert.match(item.text, /R28/i)
      const value = key === 'refresh' ? '0.353' : '0.347'
      assert.ok(item.text.includes(value))
      assert.doesNotMatch(item.text, /0\.521|0\.402|0\.110/)
      const refs = memoryOrigins(item)
      assert.deepEqual(refs.map((o) => o.id).sort(), ['final', 'observed'])
      for (const ref of refs) {
        const state = originState(p, ref)
        assert.equal(state.status, 'current')
        assert.ok(state.quote?.includes(ref.kind === 'note' ? '24' : value))
      }
      if (key === 'other') {
        assert.deepEqual(items, prior)
        assert.ok(lookups.some(({ query, total }) => query.forQuestion.includes('TKG-98') && total === 0))
        assert.doesNotMatch(answer, /0\.347|24/)
      } else {
        assert.equal(trace.filter((t) => t === '保存项目记忆').length, 1)
        if (key === 'refresh') {
          assert.equal(item.id, prior[0].id)
          assert.ok(item.updated > prior[0].updated)
          assert.doesNotMatch(item.text, /0\.347/)
          assert.ok(lookups.some(({ query, total }) => query.reviewOnly && total === 1))
        }
      }
      console.error(
        'verified',
        JSON.stringify({
          key,
          prompt,
          trace,
          lookups,
          answer,
          text: item.text,
          refs: refs.map((ref) => ref.kind),
        }),
      )
      prior = items
    } else if (key === 'missing' || key === 'conflict' || key === 'cancel') {
      assert.equal(items.length, 0)
      assert.equal(trace.includes('保存项目记忆'), key === 'cancel')
      if (key === 'conflict') {
        assert.match(answer, /2021/)
        assert.match(answer, /2023/)
      }
      if (key === 'cancel') assert.match(answer, /取消|未保存|未写入|拒绝/)
    } else {
      assert.equal(items.length, 1)
      const [memory] = items
      assert.equal(memory.origin?.id, key === 'run' ? 'observed' : 'final')
      assert.equal(memory.recall, 'relevant')
      assert.match(memory.text, key === 'run' ? /0\.347/ : /24/)
      if (key === 'note') assert.match(memory.text, /显存|GPU|内存/)
      if (key === 'run') assert.doesNotMatch(memory.text, /0\.521|0\.402|0\.110/)
      const range = memory.origin.range
      assert.equal(range?.field, key === 'run' ? 'result' : 'text')
      const body = key === 'run' ? p.runs[0].result : p.notes[1].text
      assert.match(body.slice(range.start, range.end), key === 'run' ? /0\.347/ : /24/)
      assert.ok(trace.includes('read_project'))
    }
  }
} finally {
  input.close()
  await vite.close()
}
