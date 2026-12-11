import { ref } from 'vue'

// 回执面板的刷新信号放在独立响应式源里：
// 工作台本身不读取它，动作后更新回执面板不会连带重渲染上千行记录表。
const handoverVersion = ref(0)

export function bumpHandoverVersion(): void {
  handoverVersion.value += 1
}

export function useHandoverVersion() {
  return handoverVersion
}
