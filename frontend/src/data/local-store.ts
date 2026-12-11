import { SEED_ROWS } from './seed'
import type { EntryRow, HandoverReceipt } from './types'

// 本地持久化：数据放在 localStorage 里，刷新、关掉再打开都还在。
const STORAGE_KEY = 'eco-monitor:entries'
// 年度交班回执单独存放：年度汇总与碳库对账读的是同一份实际回执。
const RECEIPT_KEY = 'eco-monitor:handover-receipts'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function storage(): Storage | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  return window.localStorage
}

type EntriesCache = { raw: string; rows: Record<string, EntryRow[]> }

let entriesCache: EntriesCache | null = null

function parseEntries(raw: string): Record<string, EntryRow[]> {
  try {
    const parsed = JSON.parse(raw) as Record<string, EntryRow[]>
    return { ...clone(SEED_ROWS), ...parsed }
  } catch {
    return clone(SEED_ROWS)
  }
}

function readStorage(): Record<string, EntryRow[]> {
  const store = storage()
  if (!store) {
    // 没有浏览器存储（测试环境）：进程内缓存就是唯一数据源。
    if (!entriesCache) entriesCache = { raw: '', rows: clone(SEED_ROWS) }
    return entriesCache.rows
  }
  const fallback = clone(SEED_ROWS)
  const raw = store.getItem(STORAGE_KEY)
  if (!raw) {
    // 业务数据回到示例数据时，旧的交班回执一并作废，避免出现孤儿回执。
    store.removeItem(RECEIPT_KEY)
    receiptsCache = null
    store.setItem(STORAGE_KEY, JSON.stringify(fallback))
    entriesCache = { raw: JSON.stringify(fallback), rows: fallback }
    return fallback
  }
  if (entriesCache && entriesCache.raw === raw) {
    return entriesCache.rows
  }
  const rows = parseEntries(raw)
  entriesCache = { raw, rows }
  return rows
}

export function allRows(): Record<string, EntryRow[]> {
  return readStorage()
}

export function listRows(key: string): EntryRow[] {
  return allRows()[key] ?? []
}

export function saveRows(key: string, rows: EntryRow[]): void {
  const next = { ...readStorage(), [key]: rows }
  const raw = JSON.stringify(next)
  entriesCache = { raw, rows: next }
  storage()?.setItem(STORAGE_KEY, raw)
}

export function resetRows(key: string): EntryRow[] {
  const rows = clone(SEED_ROWS[key] ?? [])
  saveRows(key, rows)
  return rows
}

export function storageKey(): string {
  return STORAGE_KEY
}

// ---- 年度交班回执 ----

type ReceiptCache = { raw: string | null; items: Record<string, HandoverReceipt> }

let receiptsCache: ReceiptCache | null = null

export function allReceipts(): Record<string, HandoverReceipt> {
  const store = storage()
  if (!store) {
    if (!receiptsCache) receiptsCache = { raw: null, items: {} }
    return receiptsCache.items
  }
  const raw = store.getItem(RECEIPT_KEY)
  if (receiptsCache && receiptsCache.raw === raw) {
    return receiptsCache.items
  }
  let items: Record<string, HandoverReceipt> = {}
  if (raw) {
    try {
      items = JSON.parse(raw) as Record<string, HandoverReceipt>
    } catch {
      items = {}
    }
  }
  receiptsCache = { raw, items }
  return items
}

function writeReceipts(items: Record<string, HandoverReceipt>): void {
  const raw = JSON.stringify(items)
  receiptsCache = { raw, items }
  storage()?.setItem(RECEIPT_KEY, raw)
}

export function listReceipts(): HandoverReceipt[] {
  return Object.values(allReceipts()).sort((a, b) => a.deliveredAt.localeCompare(b.deliveredAt))
}

export function findReceipt(receiptId: string): HandoverReceipt | undefined {
  return allReceipts()[receiptId]
}

export function findReceiptByReportNo(reportNo: string): HandoverReceipt | undefined {
  return Object.values(allReceipts()).find((item) => item.annualReportNo === reportNo)
}

/** 只写入新回执；已存在的回执不会被覆盖，保证同号年报只有一份。 */
export function createReceipt(receipt: HandoverReceipt): { receipt: HandoverReceipt; created: boolean } {
  const existing = allReceipts()[receipt.id]
  if (existing) return { receipt: existing, created: false }
  const next = { ...allReceipts(), [receipt.id]: receipt }
  writeReceipts(next)
  return { receipt, created: true }
}

/** 只更新差额处置等附加信息，不回写回执已记载的办结事实。 */
export function updateReceipt(receiptId: string, patch: Partial<HandoverReceipt>): HandoverReceipt | undefined {
  const existing = allReceipts()[receiptId]
  if (!existing) return undefined
  const frozen: Partial<HandoverReceipt> = { ...patch }
  // C1 采用回执的办结事实不可覆盖。
  delete frozen.id
  delete frozen.summaryId
  delete frozen.annualReportNo
  delete frozen.summaryYear
  delete frozen.carbonVersion
  delete frozen.carbonEntryId
  delete frozen.deliveredAt
  delete frozen.source
  delete frozen.recovered
  const updated: HandoverReceipt = { ...existing, ...frozen }
  writeReceipts({ ...allReceipts(), [receiptId]: updated })
  return updated
}

export function resetReceipts(): void {
  receiptsCache = { raw: null, items: {} }
  storage()?.removeItem(RECEIPT_KEY)
}

export function receiptStorageKey(): string {
  return RECEIPT_KEY
}

// 跨标签页（旧页面）也要看到另一页写入的回执与办结事实。
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) entriesCache = null
    if (event.key === RECEIPT_KEY || event.key === null) receiptsCache = null
  })
}
