import { describe, expect, it } from 'vitest'
import { createProject, type PlanItem, type Submission } from '../../shared/model'
import { agenda, inPeriod, localDay, relativeDay, titleLimit } from './agenda'
import { agendaCalendar } from './agendaCalendar'

function plan(id: string, date: string, done = false): PlanItem {
  return {
    id,
    date,
    done,
    kind: '任务',
    versions: [
      {
        text: '核对参数\n内部实验细节',
        created: 3,
        sources: [{ kind: '参考', source: { paperId: 'xx', page: 2, quote: '全文选段' } }],
      },
      { text: '历史题名', created: 1, sources: [] },
    ],
  }
}
function submission(id: string, deadline: string, status: Submission['status'] = '准备中'): Submission {
  return {
    id,
    deadline,
    status,
    venue: '会议甲',
    draftId: 'private-draft',
    comments: [{ id: 'c', text: '审稿意见', reply: '作者回复', resolved: false }],
    materials: { abstract: '未公开摘要', letter: '投稿信', review: '内部预审' },
  }
}
const day = '2028-02-29'
const now = new Date('2028-02-29T12:34:56.897Z')
const unfold = (ics: string) => ics.replaceAll('\r\n ', '')
const uids = (ics: string) => ics.match(/^UID:.+$/gm)

describe('研究日程', () => {
  it('仅列未完成计划和有效的末轮准备或返修，按本地日期稳定排序并直接定位', () => {
    const p = createProject('研究')
    expect(agenda(p, day)).toEqual([])
    p.plans = [
      plan('done', day, true),
      plan('missing', ''),
      plan('future', '2028-03-08'),
      plan('today', day),
      plan('wrong', '2029-02-29'),
      plan('iso', '2028-02-30'),
      plan('utc', '2028-02-29T00:00Z'),
    ]
    p.submissions = [
      submission('old', '2028-02-21'),
      { ...submission('new', '2028-03-07', '返修'), previousId: 'old', round: 2 },
      submission('today', '2028-02-28'),
      submission('r', day, '录用'),
      submission('x', day, '退稿'),
      submission('sent', day, '已投稿'),
      submission('invalid', '2028-02-30'),
    ]
    const before = structuredClone(p)
    const rows = agenda(p, day)
    expect(rows.map((r) => r.days)).toEqual([-1, 0, 7, 8])
    expect(rows.filter((r) => inPeriod(r, '全部'))).toHaveLength(4)
    expect(rows.filter((r) => inPeriod(r, '逾期')).map((r) => r.days)).toEqual([-1])
    expect(rows.filter((r) => inPeriod(r, '临近')).map((r) => r.days)).toEqual([0, 7])
    expect(rows[2].hit).toMatchObject({
      tab: 'submission',
      review: { submissionId: 'new' },
      category: '投稿 · 第 2 轮 · 返修',
    })
    expect(rows[1].hit).toMatchObject({ tab: 'home', planId: 'today' })
    expect(rows[1].key).not.toBe(rows[0].key)
    expect(p).toEqual(before)
  })
  it('本地日历午夜和跨夏令时日的期限计算不依赖一天的实际小时数', () => {
    expect(localDay(new Date(2026, 2, 8, 0, 1))).toBe('2026-03-08')
    expect(localDay(new Date(2026, 2, 8, 23, 59))).toBe('2026-03-08')
    const p = createProject('研究')
    p.plans = [
      plan('1', '2026-03-07'),
      plan('2', '2026-03-09'),
      plan('3', '2026-03-08'),
      plan('4', '2026-03-10'),
    ]
    expect(agenda(p, '2026-03-08').map((x) => relativeDay(x.days))).toEqual([
      '逾期 1 天',
      '今天',
      '明天',
      '2 天后',
    ])
  })
  it('生成全天事件和排他的结束日，默认不含自由文本，事件标识跨改期稳定且按项目和来源区分', async () => {
    const p = createProject('私有项目')
    p.id = 'private-project'
    p.plans = [plan('same-private-id', day)]
    p.submissions = [submission('same-private-id', '2028-12-31')]
    const ics = await agendaCalendar(p.id, agenda(p, day), false, now)
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/)
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
    expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/)
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(ics).toContain('DTSTAMP:20280229T123456Z')
    expect(ics).toContain('DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301')
    expect(ics).toContain('DTSTART;VALUE=DATE:20281231\r\nDTEND;VALUE=DATE:20290101')
    expect(ics).toContain('SUMMARY:研究计划 · 任务')
    expect(ics).toContain('SUMMARY:投稿 · 第 1 轮 · 准备中')
    expect(ics).not.toMatch(
      /私有|private|核对参数|会议甲|意见|回复|摘要|预审|投稿信|实验|全文|历史|DESCRIPTION|ORGANIZER|ATTENDEE|URL:/,
    )
    expect(new Set(uids(ics)).size).toBe(2)
    p.plans[0].date = '2028-03-02'
    const update = await agendaCalendar(p.id, agenda(p, day), true, now)
    expect(uids(update)).toEqual(uids(ics))
    expect(uids(await agendaCalendar('other', agenda(p, day), true, now))).not.toEqual(uids(ics))
    expect(update).toContain('核对参数')
    expect(update).toContain('会议甲')
    expect(update).not.toMatch(/预审|回复|全文|实验|历史|意见/)
  })
  it('显式包含标题仍限首行，保留多字节字符边界和特殊字符，避免向文件插入伪造事件或提醒', async () => {
    const p = createProject('研究')
    p.plans = [plan('bad\r\nATTENDEE:leak', day)]
    p.plans[0].versions[0].text = '\n  ' + '研🔍'.repeat(50) + '\r\n私有正文'
    p.submissions = [{ ...submission('s', day), venue: '会议, A; B\\C\r\nBEGIN:VALARM' }]
    const rows = agenda(p, day)
    expect(rows[0].hit.title).toBe('研🔍'.repeat(titleLimit / 2) + '…')
    const ics = await agendaCalendar(p.id, rows, true, now)
    expect(ics).not.toMatch(/私有正文|BEGIN:VALARM|ATTENDEE|�/)
    expect(ics).toContain('\r\n ')
    expect(unfold(ics)).toContain('会议\\, A\\; B\\\\C')
    expect(unfold(ics)).toContain(rows[0].hit.title)
    for (const line of ics.split('\r\n'))
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
  })
})
