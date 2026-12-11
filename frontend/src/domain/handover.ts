import {
  createReceipt,
  findReceipt,
  findReceiptByReportNo,
  listReceipts,
  listRows,
  saveRows,
  updateReceipt,
} from '@/data/local-store'
import type { ActionResult, EntryRow, HandoverReceipt } from '@/data/types'

// 年度交班回执：年度汇总确认办结时留下的实际办结凭据。
// 回执单独持久化，年度汇总、碳储量对账与刷新后的旧页面读到的都是同一份。

export const COMPLETED_STATUS = '已确认'
export const WITHDRAWN_STATUS = '已撤回'

export const DIFFERENCE_ACTIONS = ['本轮另开差额核销', '把更正留给下一年度复查'] as const
export type DifferenceAction = (typeof DIFFERENCE_ACTIONS)[number]

export type CarbonEstimate = { entryId: number; version: string }

export type ReceiptView = {
  receipt: HandoverReceipt
  annualReportNo: string
  summaryYear: string
  summaryStatus: string
  currentCarbonVersion: string
  changed: boolean
  decision: DifferenceAction | ''
}

export type HandoverStats = {
  total: number
  missingReceipts: number
  changed: number
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

/** 年报号取登记编号；没有登记编号时用年份与记录编号兜底，保证同一份年报稳定同号。 */
export function annualReportNoOf(row: EntryRow): string {
  const registered = text(row['登记编号'])
  if (registered) return registered
  const year = text(row['汇总年份'])
  return year ? `${year}-${row.id}` : `年度汇总-${row.id}`
}

/** 碳库估算版本取生效版本，其次估算方法与登记编号。 */
export function carbonVersionOf(row: EntryRow): string {
  return text(row['生效版本']) || text(row['估算方法']) || text(row['登记编号']) || `碳储量-${row.id}`
}

/** 当前实际采用的碳库估算版本：最近一条已确认的碳储量记录。 */
export function currentCarbonEstimate(): CarbonEstimate | null {
  const confirmed = listRows('carbon').filter((row) => row.status === COMPLETED_STATUS)
  if (!confirmed.length) return null
  const latest = confirmed.reduce((left, right) => (Number(right.id) > Number(left.id) ? right : left))
  return { entryId: Number(latest.id), version: carbonVersionOf(latest) }
}

function carbonEntryHoldingVersion(version: string): number | null {
  if (!version) return null
  const matches = listRows('carbon').filter((row) => carbonVersionOf(row) === version)
  if (!matches.length) return null
  const latest = matches.reduce((left, right) => (Number(right.id) > Number(left.id) ? right : left))
  return Number(latest.id)
}

export function receiptForRow(row: EntryRow): HandoverReceipt | undefined {
  return findReceiptByReportNo(annualReportNoOf(row))
}

export function summaryRowsOfReport(reportNo: string): { row: EntryRow; index: number }[] {
  return listRows('summary')
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => annualReportNoOf(row) === reportNo)
}

function currentVersionChanged(version: string, current: CarbonEstimate | null): boolean {
  return Boolean(version) && Boolean(current) && version !== current?.version
}

/**
 * 年度汇总「确认记录」：写入办结事实并发出年度交班回执。
 * 同号年报一旦办结，重试只沿用原回执，绝不发出第二份。
 */
export function confirmSummaryEntry(id: number): ActionResult {
  const rows = listRows('summary')
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) {
    return { ok: false, message: `没有找到编号为 ${id} 的年度汇总` }
  }
  const row = rows[index]
  const reportNo = annualReportNoOf(row)
  const existing = findReceiptByReportNo(reportNo)

  if (row.status === COMPLETED_STATUS || row.status === WITHDRAWN_STATUS) {
    if (existing) {
      return {
        ok: true,
        message: `年报 ${reportNo} 已办结，沿用原年度交班回执（采用碳库估算版本 ${existing.carbonVersion}），未重复发出第二份回执`,
        receipt: existing,
        row,
      }
    }
    if (row.status === COMPLETED_STATUS) {
      // 确认早已写入、回执却没收到：重试本身不发出回执，只提示凭年报号做办结恢复。
      return {
        ok: true,
        message: `年报 ${reportNo} 已确认生效，重试不发出第二份年度交班回执；请在年度交班回执处凭年报号恢复`,
        row,
      }
    }
    return {
      ok: true,
      message: `年报 ${reportNo} 已撤回，重试不发出年度交班回执`,
      row,
    }
  }

  const adopted = currentCarbonEstimate()
  // 已有回执时一律沿用回执记载的采用版本，后续更正不得覆盖已办结事实。
  const version = existing
    ? existing.carbonVersion
    : adopted?.version || text(row['生效版本']) || '未采用'
  const updated: EntryRow = {
    ...row,
    status: COMPLETED_STATUS,
    pending: false,
    abnormal: false,
    生效版本: version,
  }
  const next = [...rows]
  next[index] = updated
  saveRows('summary', next)

  if (existing) {
    return {
      ok: true,
      message: `已按原年度交班回执恢复确认（年报号 ${reportNo}，采用 ${existing.carbonVersion}），C1 未被覆盖，未发出第二份回执`,
      receipt: existing,
      row: updated,
    }
  }

  const receipt = createReceipt({
    id: `handover:${reportNo}`,
    summaryId: Number(row.id),
    annualReportNo: reportNo,
    summaryYear: text(row['汇总年份']),
    carbonVersion: version,
    carbonEntryId:
      adopted && adopted.version === version ? adopted.entryId : carbonEntryHoldingVersion(version),
    deliveredAt: new Date().toISOString(),
    source: '确认记录',
    recovered: false,
  }).receipt

  return {
    ok: true,
    message: `年度汇总已确认记录，年度交班回执已保存（年报号 ${reportNo}，采用碳库估算版本 ${version}）`,
    receipt,
    row: updated,
  }
}

/**
 * 跨页办结恢复：
 * - 本地已确认但回执缺失：凭记录恢复同一份实际回执；
 * - 回执已存在但本地未办成：凭回执恢复本地已生效结果，并辨明估算是否改动；
 * - 两边都有：只读回执，不变更已办事实；
 * - 两边都没有：不生成回执，只提示是否需要重新核对估算。
 */
export function recoverHandover(rawReportNo: string): ActionResult {
  const reportNo = text(rawReportNo)
  if (!reportNo) {
    return { ok: false, message: '缺少年报号，无法恢复年度交班回执' }
  }
  const matches = summaryRowsOfReport(reportNo)
  if (!matches.length) {
    return { ok: false, message: `没有找到年报号为 ${reportNo} 的年度汇总` }
  }
  const target =
    matches.find(({ row }) => row.status === COMPLETED_STATUS) ??
    matches.find(({ row }) => row.status === WITHDRAWN_STATUS) ??
    matches[0]
  const { row, index } = target
  const existing = findReceiptByReportNo(reportNo)
  const current = currentCarbonEstimate()
  const currentVersion = current?.version ?? ''
  const recorded = text(row['生效版本'])

  if (existing) {
    if (row.status === COMPLETED_STATUS) {
      const changed = currentVersionChanged(existing.carbonVersion, current)
      return {
        ok: true,
        message: changed
          ? `已读回同一份年度交班回执（年报号 ${reportNo}，采用 ${existing.carbonVersion}），已办事实未变更；当前碳库估算为 ${currentVersion}，需重新核对改过的估算`
          : `已读回同一份年度交班回执（年报号 ${reportNo}，采用 ${existing.carbonVersion}），已办事实未变更`,
        receipt: existing,
      }
    }
    if (row.status === WITHDRAWN_STATUS) {
      return { ok: false, message: `年报 ${reportNo} 已撤回，不能凭旧年度交班回执恢复确认` }
    }
    // 回执在本地已经生效，页面只是还没看到办结结果：按回执恢复，绝不重新确认或重发回执。
    const updated: EntryRow = {
      ...row,
      status: COMPLETED_STATUS,
      pending: false,
      abnormal: false,
      生效版本: existing.carbonVersion,
    }
    const next = [...listRows('summary')]
    next[index] = updated
    saveRows('summary', next)
    const changed = currentVersionChanged(existing.carbonVersion, current)
    return {
      ok: true,
      message: changed
        ? `已凭年度交班回执恢复本地已生效结果（年报号 ${reportNo}，采用 ${existing.carbonVersion}）；当前碳库估算已改为 ${currentVersion}，需重新核对改过的估算，未重复确认年报`
        : `已凭年度交班回执恢复本地已生效结果（年报号 ${reportNo}，采用 ${existing.carbonVersion}），未重复确认年报`,
      receipt: existing,
    }
  }

  if (row.status === COMPLETED_STATUS) {
    const version = recorded || currentVersion || '未采用'
    const receipt = createReceipt({
      id: `handover:${reportNo}`,
      summaryId: Number(row.id),
      annualReportNo: reportNo,
      summaryYear: text(row['汇总年份']),
      carbonVersion: version,
      carbonEntryId: carbonEntryHoldingVersion(version),
      deliveredAt: new Date().toISOString(),
      source: '办结恢复',
      recovered: true,
    }).receipt
    return {
      ok: true,
      message: `已凭年度交班回执恢复本地已生效结果（年报号 ${reportNo}，采用 ${version}），已办事实未变更`,
      receipt,
    }
  }

  const changed = currentVersionChanged(recorded, current)
  const message = changed
    ? `年报 ${reportNo} 尚未办成，不能生成年度交班回执；碳库估算已由 ${recorded} 改为 ${currentVersion}，需重新核对改过的估算`
    : recorded
      ? `年报 ${reportNo} 尚未办成，不能生成年度交班回执；采用的碳库估算 ${recorded} 未改动，核对后可确认`
      : `年报 ${reportNo} 尚未办成，不能生成年度交班回执；当前碳库估算版本为 ${currentVersion || '尚未采用'}，请先核对估算`
  return { ok: true, message, receipt: null }
}

/** 在回执记载的采用版本下登记本轮差额处置；回执本身与采用版本保持不变。 */
export function decideHandoverDifference(receiptId: string, decision: string): ActionResult {
  if (!DIFFERENCE_ACTIONS.includes(decision as DifferenceAction)) {
    return { ok: false, message: `没有登记「${decision}」这个差额处置` }
  }
  const receipt = findReceipt(receiptId)
  if (!receipt) {
    return { ok: false, message: '没有找到对应的年度交班回执' }
  }
  const current = currentCarbonEstimate()
  if (current && current.version === receipt.carbonVersion) {
    return {
      ok: false,
      message: `采用版本 ${receipt.carbonVersion} 与当前碳库估算一致，没有本轮差额可核销`,
    }
  }
  const updated = updateReceipt(receiptId, {
    differenceAction: decision as DifferenceAction,
    differenceDecidedAt: new Date().toISOString(),
    correctionVersion: current?.version ?? '',
  })
  return {
    ok: true,
    message: `已在 ${receipt.carbonVersion} 采用回执下登记本轮差额处置：${decision}${
      current ? `（更正 ${current.version}）` : ''
    }`,
    receipt: updated,
  }
}

export function handoverReceiptViews(): ReceiptView[] {
  const current = currentCarbonEstimate()
  const currentVersion = current?.version ?? ''
  const summaries = listRows('summary')
  return listReceipts().map((receipt) => {
    const summary =
      summaries.find((row) => annualReportNoOf(row) === receipt.annualReportNo) ?? null
    return {
      receipt,
      annualReportNo: receipt.annualReportNo,
      summaryYear: receipt.summaryYear || text(summary?.['汇总年份']),
      summaryStatus: summary?.status ?? '已确认',
      currentCarbonVersion: currentVersion,
      changed: currentVersionChanged(receipt.carbonVersion, current),
      decision: receipt.differenceAction ?? '',
    }
  })
}

export function handoverStats(): HandoverStats {
  const receiptNos = new Set(listReceipts().map((receipt) => receipt.annualReportNo))
  const summaries = listRows('summary')
  const missingReceipts = summaries.filter(
    (row) => row.status === COMPLETED_STATUS && !receiptNos.has(annualReportNoOf(row)),
  ).length
  const current = currentCarbonEstimate()
  const changed = listReceipts().filter((receipt) =>
    currentVersionChanged(receipt.carbonVersion, current),
  ).length
  return { total: receiptNos.size, missingReceipts, changed }
}
