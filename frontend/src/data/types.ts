/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
  receipt?: HandoverReceipt | null
  /** 动作落盘后的这条记录；页面据此只更新一行，不整表重挂。 */
  row?: EntryRow
}

/**
 * 年度交班回执：年度汇总确认办结后留下的实际回执。
 * carbonVersion 是确认当时实际采用的碳库估算版本，一旦生成就不再被后续更正覆盖。
 */
export type HandoverReceipt = {
  id: string
  summaryId: number
  annualReportNo: string
  summaryYear: string
  carbonVersion: string
  carbonEntryId: number | null
  deliveredAt: string
  source: '确认记录' | '办结恢复'
  recovered: boolean
  correctionVersion?: string
  differenceAction?: '本轮另开差额核销' | '把更正留给下一年度复查'
  differenceDecidedAt?: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
