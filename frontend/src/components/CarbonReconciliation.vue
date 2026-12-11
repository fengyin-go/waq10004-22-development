<template>
  <section class="handover-panel" data-testid="carbon-reconciliation">
    <header class="handover-head">
      <div>
        <h3>碳库对账 · 年度交班回执</h3>
        <p class="handover-desc">
          对账只读年度交班回执记载的采用版本 C1；更正 C2 不覆盖 C1，本轮差额与原年报确认互不影响。
        </p>
      </div>
      <div class="handover-stats">
        <span data-testid="carbon-current-version">当前估算 {{ currentVersion || '尚未采用' }}</span>
      </div>
    </header>

    <div v-if="views.length" class="handover-list">
      <table class="data-table handover-table">
        <thead>
          <tr>
            <th>年报号</th>
            <th>汇总年份</th>
            <th>采用回执 C1</th>
            <th>当前估算 C2</th>
            <th>本轮差额处置</th>
            <th>登记处置</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="item in views"
            :key="item.receipt.id"
            :data-testid="`reconcile-${item.annualReportNo}`"
            :data-carbon-version="item.receipt.carbonVersion"
            :data-difference-action="item.decision"
          >
            <td>{{ item.annualReportNo }}</td>
            <td>{{ item.summaryYear || '—' }}</td>
            <td>{{ item.receipt.carbonVersion }}</td>
            <td :class="{ warn: item.changed }">{{ item.currentCarbonVersion || '—' }}</td>
            <td :class="{ warn: item.changed && !item.decision }">
              {{ item.decision || (item.changed ? '待决定' : '无需核销') }}
            </td>
            <td>
              <select
                v-if="item.changed"
                v-model="choices[item.receipt.id]"
                :data-testid="`difference-choice-${item.annualReportNo}`"
              >
                <option value="">请选择差额处置</option>
                <option v-for="option in DIFFERENCE_ACTIONS" :key="option" :value="option">
                  {{ option }}
                </option>
              </select>
              <button
                v-if="item.changed"
                class="link"
                type="button"
                :data-testid="`difference-apply-${item.annualReportNo}`"
                @click="applyDecision(item)"
              >
                {{ item.decision ? '更新处置' : '登记处置' }}
              </button>
              <span v-if="!item.changed" class="muted">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="handover-empty" data-testid="carbon-reconcile-empty">
      暂无年度交班回执，碳库对账无可核销的年度差额。
    </p>

    <p v-if="message" class="handover-message" data-testid="carbon-reconcile-message">{{ message }}</p>
  </section>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue'

import { useHandoverVersion } from '@/data/handover-store'
import {
  DIFFERENCE_ACTIONS,
  decideHandoverDifference,
  handoverReceiptViews,
  type ReceiptView,
} from '@/domain/handover'

const emit = defineEmits<{ changed: [] }>()
const handoverVersion = useHandoverVersion()

const views = ref<ReceiptView[]>([])
const currentVersion = ref('')
const choices = reactive<Record<string, string>>({})
const message = ref('')

function refresh() {
  views.value = handoverReceiptViews()
  currentVersion.value = views.value[0]?.currentCarbonVersion ?? ''
  for (const item of views.value) {
    choices[item.receipt.id] = item.decision || choices[item.receipt.id] || ''
  }
}

function applyDecision(item: ReceiptView) {
  const decision = choices[item.receipt.id] || ''
  const result = decideHandoverDifference(item.receipt.id, decision)
  message.value = result.message
  if (result.ok) refresh()
  emit('changed')
}

watch(handoverVersion, refresh)
onMounted(refresh)
</script>
