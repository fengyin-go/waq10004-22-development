<template>
  <section class="handover-panel" data-testid="summary-handover">
    <header class="handover-head">
      <div>
        <h3>年度交班回执</h3>
        <p class="handover-desc">
          回执保存确认当时实际采用的碳库估算版本与年报号；刷新、重进与碳库对账读到的都是同一份。
        </p>
      </div>
      <div class="handover-stats">
        <span data-testid="receipt-total">回执 {{ stats.total }}</span>
        <span data-testid="receipt-missing" :class="{ warn: stats.missingReceipts > 0 }">
          待恢复 {{ stats.missingReceipts }}
        </span>
        <span data-testid="receipt-changed" :class="{ warn: stats.changed > 0 }">
          估算已改动 {{ stats.changed }}
        </span>
      </div>
    </header>

    <form class="handover-recover" @submit.prevent="recover">
      <label>
        <span>年报号</span>
        <input v-model="reportNo" data-testid="recover-report-no" placeholder="输入年报号恢复年度交班回执" />
      </label>
      <button class="btn primary" data-testid="recover-submit" type="submit">凭回执恢复</button>
      <span v-if="message" class="handover-message" data-testid="recover-message">{{ message }}</span>
    </form>

    <div v-if="views.length" class="handover-list">
      <table class="data-table handover-table">
        <thead>
          <tr>
            <th>年报号</th>
            <th>汇总年份</th>
            <th>采用碳库估算（C1）</th>
            <th>当前碳库估算</th>
            <th>办结来源</th>
            <th>估算核对</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in views"
            :key="item.receipt.id"
            :data-testid="`receipt-${item.annualReportNo}`"
            :data-carbon-version="item.receipt.carbonVersion"
          >
            <td>{{ item.annualReportNo }}</td>
            <td>{{ item.summaryYear || '—' }}</td>
            <td>{{ item.receipt.carbonVersion }}</td>
            <td>{{ item.currentCarbonVersion || '—' }}</td>
            <td>{{ item.receipt.recovered ? '办结恢复' : '确认记录' }}</td>
            <td :class="{ warn: item.changed }">
              {{ item.changed ? '估算已改动，需重新核对' : '与当前估算一致' }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="handover-empty" data-testid="receipt-empty">
      尚无年度交班回执。确认年度汇总后会在此生成，已办结但回执缺失的可用年报号恢复。
    </p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'

import { useHandoverVersion } from '@/data/handover-store'
import { handoverReceiptViews, handoverStats, recoverHandover, type ReceiptView } from '@/domain/handover'

const emit = defineEmits<{ changed: [] }>()
const handoverVersion = useHandoverVersion()

const views = ref<ReceiptView[]>([])
const stats = ref({ total: 0, missingReceipts: 0, changed: 0 })
const reportNo = ref('')
const message = ref('')

function refresh() {
  views.value = handoverReceiptViews()
  stats.value = handoverStats()
}

function recover() {
  const result = recoverHandover(reportNo.value)
  message.value = result.message
  if (result.ok) reportNo.value = ''
  refresh()
  emit('changed')
}

watch(handoverVersion, refresh)
onMounted(refresh)
</script>
