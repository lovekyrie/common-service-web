<script setup lang="ts">
import type { Signature, Task } from '@/api/signature'
import { ElMessage } from 'element-plus'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { signatureApi, Status } from '@/api/signature'
import SignatureImage from './SignatureImage.vue'

const latest = ref<Signature | null>(null)
const rows = ref<Signature[]>([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const failed = ref(false)
const preview = ref<Signature>()
const open = ref(false)
const creating = ref(false)
const task = ref<Task>()
const connectionLost = ref(false)
const remaining = ref(0)
const countdown = computed(() => `${Math.floor(remaining.value / 60)}:${String(remaining.value % 60).padStart(2, '0')}`)
const labels = ['等待微信扫码', '已扫码，正在签名', '签名完成', '二维码已失效']
let timer: number | undefined
let clock: number | undefined
let revision = 0
let requestId = 0

function format(value: string) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

async function refresh(target = 1) {
  const id = ++requestId
  loading.value = true
  failed.value = false
  try {
    const [last, history] = await Promise.all([signatureApi.latest(), signatureApi.history(target)])
    if (id !== requestId)
      return
    latest.value = last.data
    rows.value = history.data.list
    total.value = history.data.total
    page.value = target
  }
  catch {
    if (id === requestId)
      failed.value = true
  }
  finally {
    if (id === requestId)
      loading.value = false
  }
}

function stop() {
  revision++
  window.clearTimeout(timer)
  window.clearInterval(clock)
}

function close() {
  stop()
  task.value = undefined
  creating.value = false
  open.value = false
}

async function poll(version: number) {
  const current = task.value
  if (!current || version !== revision)
    return
  try {
    const { data } = await signatureApi.status(current.id)
    if (version !== revision)
      return
    connectionLost.value = false
    current.status = data.status
    if (data.status === Status.Completed) {
      close()
      ElMessage.success('签名已保存')
      await refresh()
      return
    }
    if (data.status === Status.Expired) {
      stop()
      return
    }
  }
  catch {
    if (version !== revision)
      return
    connectionLost.value = true
  }
  timer = window.setTimeout(() => poll(version), connectionLost.value ? 5000 : 2000)
}

async function create() {
  stop()
  const version = revision
  creating.value = true
  connectionLost.value = false
  try {
    const { data } = await signatureApi.create()
    if (version !== revision)
      return
    task.value = data
    open.value = true
    const tick = () => {
      remaining.value = Math.max(0, Math.ceil((Date.parse(data.expiresAt) - Date.now()) / 1000))
    }
    tick()
    clock = window.setInterval(tick, 1000)
    timer = window.setTimeout(() => poll(version), 2000)
  }
  catch {
    // 请求拦截器已显示错误，保留重试入口。
  }
  finally {
    if (version === revision)
      creating.value = false
  }
}

onMounted(() => refresh())
onUnmounted(stop)
</script>

<template>
  <div class="signatures">
    <header>
      <div>
        <h2>扫码签名</h2>
        <p>使用微信扫一扫，在手机上手写签名。</p>
      </div>
      <el-button type="primary" size="large" :loading="creating" @click="create">
        {{ latest ? '重新签名' : '发起签名' }}
      </el-button>
    </header>
    <div v-if="failed" class="empty">
      加载签名失败
      <el-button link type="primary" @click="refresh(page)">
        重新加载
      </el-button>
    </div>
    <template v-else>
      <section class="latest">
        <template v-if="latest">
          <span>最近一次签名</span>
          <SignatureImage :id="latest.id" />
          <p>签于 {{ format(latest.completedAt) }}</p>
        </template>
        <div v-else class="empty">
          {{ loading ? '正在加载…' : '还没有签名，点击「发起签名」开始' }}
        </div>
      </section>
      <header>
        <h3>签名历史 · {{ total }}</h3>
        <el-button link type="primary" :loading="loading" @click="refresh()">
          刷新
        </el-button>
      </header>
      <el-table :data="rows" empty-text="暂无签名记录">
        <el-table-column label="记录编号" prop="id" />
        <el-table-column label="签名时间" min-width="180">
          <template #default="{ row }">
            {{ format(row.completedAt) }}
          </template>
        </el-table-column>
        <el-table-column label="状态">
          <el-tag type="success">
            已完成
          </el-tag>
        </el-table-column>
        <el-table-column label="操作" align="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="preview = row">
              查看签名
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination v-if="total > 10" :total="total" :current-page="page" layout="prev, pager, next" @current-change="refresh" />
    </template>
    <el-dialog v-model="open" title="微信扫码签名" width="400px" align-center @close="close">
      <div v-if="task" class="scan">
        <img v-if="task.status === Status.Pending" :src="task.qrCode" alt="微信签名二维码">
        <h3>{{ labels[task.status] }}</h3>
        <p v-if="connectionLost">
          连接中断，正在重试…
        </p>
        <p v-else-if="task.status !== Status.Expired">
          请在 {{ countdown }} 内完成签名
        </p>
        <el-button :loading="creating" @click="create">
          重新生成二维码
        </el-button>
        <p>重新生成后，原二维码立即失效</p>
      </div>
    </el-dialog>
    <el-dialog :model-value="!!preview" title="历史签名" width="500px" align-center @close="preview = undefined">
      <SignatureImage v-if="preview" :id="preview.id" />
    </el-dialog>
  </div>
</template>

<style scoped>
.signatures { padding: 28px 32px; height: 100%; overflow: auto; }
header { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 16px; }
h2, h3 { color: #173558; }
p { font-size: 14px; color: #627186; margin-top: 6px; }
.latest, .empty, .scan { display: grid; justify-items: center; gap: 12px; }
.latest, .empty { align-content: center; min-height: 220px; }
.latest { margin: 24px 0 30px; border: 1px dashed #c7d6ed; background: #fafcff; border-radius: 12px; padding: 20px; }
.latest span { color: #275996; font-weight: 600; }
.empty { color: #76869a; }
.scan img { width: 260px; }
.el-pagination { justify-content: flex-end; margin-top: 16px; }
</style>
