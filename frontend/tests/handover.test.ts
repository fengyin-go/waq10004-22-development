import { describe, it, expect, beforeEach } from 'vitest'
import { listEntries, runAction } from '@/api/local-service'
import { resetRows, resetReceipts, saveRows, listRows, listReceipts } from '@/data/local-store'
import { MODULES } from '@/data/modules'
import {
  decideHandoverDifference,
  handoverStats,
  recoverHandover,
  summaryRowsOfReport,
} from '@/domain/handover'
import type { EntryRow } from '@/data/types'

// 年度交班回执：跨页办结恢复、同号不重发、差额处置不改 C1。

const SUMMARY_NO = 'SUMM-2099'
const CARBON_C1 = 'CARBON-C1'
const CARBON_C2 = 'CARBON-C2'

function summaryRow(overrides: Partial<EntryRow> = {}): EntryRow {
  return {
    id: 901,
    status: '待确认',
    pending: true,
    abnormal: false,
    汇总年份: '2099',
    监测指标: '总碳储量',
    汇总人员: '年度负责人',
    登记编号: SUMMARY_NO,
    负责人: '年度负责人',
    生效版本: '',
    附注: '',
    ...overrides,
  }
}

function carbonRow(id: number, version: string, status = '已确认'): EntryRow {
  return {
    id,
    status,
    pending: false,
    abnormal: false,
    碳库类型: '森林碳库',
    碳密度: String(100 + id),
    估算方法: version,
    登记编号: `CARB-${id}`,
    负责人: '碳库经办人',
    生效版本: version,
    附注: '',
  }
}

function seedScenario() {
  saveRows('summary', [...listRows('summary'), summaryRow()])
  saveRows('carbon', [...listRows('carbon'), carbonRow(801, CARBON_C1)])
}

function receiptsFor(reportNo: string) {
  return listReceipts().filter((receipt) => receipt.annualReportNo === reportNo)
}

describe('年度交班回执', () => {
  beforeEach(() => {
    MODULES.forEach((m) => resetRows(m.key))
    resetReceipts()
  })

  it('确认记录写入办结事实并保存采用碳库版本与年报号', () => {
    seedScenario()
    const result = runAction('summary', 901, '确认记录')
    expect(result.ok).toBe(true)
    expect(result.receipt).toMatchObject({
      annualReportNo: SUMMARY_NO,
      carbonVersion: CARBON_C1,
      summaryId: 901,
    })
    const row = listEntries('summary').items.find((item) => Number(item.id) === 901)
    expect(row?.status).toBe('已确认')
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
  })

  it('同号年报确认已生效后重试，不发出第二份回执', () => {
    seedScenario()
    expect(runAction('summary', 901, '确认记录').ok).toBe(true)
    const retry = runAction('summary', 901, '确认记录')
    expect(retry.ok).toBe(true)
    expect(retry.receipt?.annualReportNo).toBe(SUMMARY_NO)
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
  })

  it('已确认但回执缺失时，办结恢复补回同一份实际回执', () => {
    seedScenario()
    saveRows('summary', listRows('summary').map((row) =>
      Number(row.id) === 901 ? { ...row, status: '已确认', 生效版本: CARBON_C1 } : row,
    ))
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(0)
    const result = recoverHandover(SUMMARY_NO)
    expect(result.ok).toBe(true)
    expect(result.receipt).toMatchObject({ annualReportNo: SUMMARY_NO, carbonVersion: CARBON_C1, recovered: true })
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
  })

  it('回执已生效但本地未办成时，凭回执恢复已生效结果且不重复确认', () => {
    seedScenario()
    expect(runAction('summary', 901, '确认记录').ok).toBe(true)
    // 模拟另一个标签页还停在旧状态：本地把记录改回未办成，但回执仍在。
    saveRows('summary', listRows('summary').map((row) =>
      Number(row.id) === 901 ? { ...row, status: '待确认', pending: true } : row,
    ))
    const result = recoverHandover(SUMMARY_NO)
    expect(result.ok).toBe(true)
    const row = listRows('summary').find((item) => Number(item.id) === 901)
    expect(row?.status).toBe('已确认')
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
  })

  it('尚未办成的年报不生成回执，并能辨明估算已改动', () => {
    seedScenario()
    saveRows('summary', listRows('summary').map((row) =>
      Number(row.id) === 901 ? { ...row, 生效版本: CARBON_C1 } : row,
    ))
    saveRows('carbon', [...listRows('carbon'), carbonRow(802, CARBON_C2)])
    const result = recoverHandover(SUMMARY_NO)
    expect(result.ok).toBe(true)
    expect(result.receipt ?? null).toBeNull()
    expect(result.message).toContain('重新核对')
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(0)
    expect(listRows('summary').find((row) => Number(row.id) === 901)?.status).toBe('待确认')
  })

  it('更正 C2 不覆盖 C1 采用回执，差额处置有据可查且不重复确认年报', () => {
    seedScenario()
    const confirmed = runAction('summary', 901, '确认记录')
    const receiptId = confirmed.receipt!.id
    saveRows('carbon', [...listRows('carbon'), carbonRow(802, CARBON_C2)])

    const views = summaryRowsOfReport(SUMMARY_NO)
    expect(views).toHaveLength(1)
    const stats = handoverStats()
    expect(stats.changed).toBe(1)

    // 旧页面凭原回执恢复，回执里的 C1 不被 C2 覆盖。
    const recovered = recoverHandover(SUMMARY_NO)
    expect(recovered.ok).toBe(true)
    expect(recovered.receipt?.carbonVersion).toBe(CARBON_C1)
    expect(recovered.message).toContain('重新核对')

    expect(runAction('summary', 901, '确认记录').receipt?.carbonVersion).toBe(CARBON_C1)
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
    expect(receiptsFor(SUMMARY_NO)[0].carbonVersion).toBe(CARBON_C1)

    const difference = decideHandoverDifference(receiptId, '本轮另开差额核销')
    expect(difference.ok).toBe(true)
    const saved = listReceipts().find((item) => item.id === receiptId)
    expect(saved?.carbonVersion).toBe(CARBON_C1)
    expect(saved?.correctionVersion).toBe(CARBON_C2)
    expect(saved?.differenceAction).toBe('本轮另开差额核销')

    // 处置回写后 C1 仍不可覆盖，也仍然只有一份回执。
    expect(runAction('summary', 901, '确认记录').receipt?.carbonVersion).toBe(CARBON_C1)
    expect(receiptsFor(SUMMARY_NO)).toHaveLength(1)
  })
})
