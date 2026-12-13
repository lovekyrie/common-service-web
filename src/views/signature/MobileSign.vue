<script setup lang="ts">
import axios from 'axios'
import SignaturePad from 'signature_pad'
import { nextTick, onMounted, onUnmounted, ref } from 'vue'
import { completeSigning, startSigning, Status } from '@/api/signature'

const canvas = ref<HTMLCanvasElement>()
const phase = ref<'loading' | 'sign' | 'done' | 'error'>('loading')
const message = ref('')
const busy = ref(false)
const empty = ref(true)
const ticket = new URLSearchParams(location.hash.slice(1)).get('ticket') || ''
let signer = ''
let pad: SignaturePad | undefined
let observer: ResizeObserver | undefined
let width = 0
let height = 0
let disposed = false

function resize() {
  const el = canvas.value
  if (!el || !pad || !el.clientWidth || !el.clientHeight)
    return
  const w = el.clientWidth
  const h = el.clientHeight
  if (w === width && h === height)
    return
  const strokes = pad.toData()
  // 旋转时保持笔迹宽高比，避免竖屏签名被横向拉伸。
  if (strokes.length) {
    const scale = Math.min(w / width, h / height)
    for (const stroke of strokes) {
      for (const point of stroke.points) {
        point.x = (point.x - width / 2) * scale + w / 2
        point.y = (point.y - height / 2) * scale + h / 2
      }
    }
  }
  width = w
  height = h
  const ratio = Math.min(window.devicePixelRatio || 1, 3, 1600 / w, 1600 / h)
  el.width = Math.floor(w * ratio)
  el.height = Math.floor(h * ratio)
  el.getContext('2d')!.scale(ratio, ratio)
  pad.fromData(strokes)
}

function undo(all = false) {
  if (!pad)
    return
  const strokes = all ? [] : pad.toData().slice(0, -1)
  pad.fromData(strokes)
  empty.value = !strokes.length
}

function showError(error: unknown) {
  const response = axios.isAxiosError(error) && error.response
  message.value = response && response.status < 500
    ? response.data?.message || '提交失败，请重新尝试'
    : '网络连接失败，请检查网络后重试'
  if (response && [404, 409, 410].includes(response.status))
    phase.value = 'error'
}

async function start() {
  phase.value = 'loading'
  message.value = ''
  if (!/^[a-f0-9]{64}$/.test(ticket)) {
    phase.value = 'error'
    message.value = '签名链接无效，请重新扫码'
    return
  }
  try {
    const key = `signature:${ticket}`
    signer = sessionStorage.getItem(key) || Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('')
    sessionStorage.setItem(key, signer)
    const { data } = await startSigning(ticket, signer)
    if (disposed)
      return
    phase.value = data.data.status === Status.Completed ? 'done' : 'sign'
    await nextTick()
    if (!canvas.value)
      return
    pad = new SignaturePad(canvas.value, { penColor: '#101827', minWidth: 1.1, maxWidth: 3.2 })
    pad.addEventListener('endStroke', () => {
      empty.value = false
    })
    resize()
    observer = new ResizeObserver(resize)
    observer.observe(canvas.value)
  }
  catch (error) {
    phase.value = 'error'
    showError(error)
  }
}

// 去掉大面积透明留白，让 PC 预览聚焦在签名本身。
function exportImage(source: HTMLCanvasElement) {
  const { width, height } = source
  const pixels = source.getContext('2d')!.getImageData(0, 0, width, height).data
  let left = width
  let top = height
  let right = -1
  let bottom = -1
  for (let i = 3; i < pixels.length; i += 4) {
    if (!pixels[i])
      continue
    const x = (i >> 2) % width
    const y = Math.floor((i >> 2) / width)
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  if (right < left)
    return null
  const cropped = document.createElement('canvas')
  cropped.width = right - left + 33
  cropped.height = bottom - top + 33
  cropped.getContext('2d')!.drawImage(source, 16 - left, 16 - top)
  return new Promise<Blob | null>(resolve => cropped.toBlob(resolve, 'image/png'))
}

async function submit() {
  if (!canvas.value || busy.value || !pad || empty.value)
    return
  busy.value = true
  message.value = ''
  pad.off()
  try {
    const image = await exportImage(canvas.value)
    if (!image || image.size >= 1024 * 1024) {
      message.value = '图片过大或无法生成，请清空后重新书写'
      return
    }
    await completeSigning(ticket, signer, image)
    phase.value = 'done'
  }
  catch (error) {
    showError(error)
  }
  finally {
    busy.value = false
    if (phase.value === 'sign' && !disposed)
      pad.on()
  }
}

function cleanup() {
  width = 0
  height = 0
  observer?.disconnect()
  pad?.off()
  pad = undefined
}

onMounted(start)
onUnmounted(() => {
  disposed = true
  cleanup()
})
</script>

<template>
  <main class="mobile">
    <template v-if="phase === 'sign'">
      <header>
        <h2>手写签名</h2>
        <p>请在下方白色区域书写，确认后将同步至电脑。</p>
      </header>
      <div class="paper">
        <span v-if="empty">在此签名</span>
        <canvas ref="canvas" aria-label="手写签名区域" />
      </div>
      <p v-if="message" class="error" role="alert">
        {{ message }}
      </p>
      <footer>
        <button :disabled="empty || busy" @click="undo()">
          撤销
        </button>
        <button :disabled="empty || busy" @click="undo(true)">
          清空
        </button>
        <button class="primary" :disabled="empty || busy" @click="submit">
          {{ busy ? '正在提交…' : '确认签名' }}
        </button>
      </footer>
    </template>
    <section v-else-if="phase === 'done'">
      <strong>✓</strong>
      <h2>签名成功</h2>
      <p>签名已同步至电脑，可以关闭当前页面。</p>
    </section>
    <section v-else-if="phase === 'error'">
      <h2>无法继续签名</h2>
      <p>{{ message }}</p>
      <button class="primary" @click="cleanup(); start()">
        重试
      </button>
    </section>
    <section v-else>
      正在打开签名板…
    </section>
  </main>
</template>

<style scoped>
.mobile {
  display: flex; flex-direction: column; gap: 18px;
  height: 100vh; height: 100dvh; max-width: 900px; margin: auto;
  padding: 24px 18px calc(16px + env(safe-area-inset-bottom));
  color: #132f54; user-select: none; -webkit-user-select: none;
}
p { margin-top: 4px; color: #62738a; font-size: 14px; }
.paper {
  position: relative; flex: 1; min-height: 130px; overflow: hidden;
  background: white; border: 1px solid #d9e3f2; border-radius: 16px;
}
.paper span { position: absolute; inset: 0; display: grid; place-items: center; color: #c9d4e3; font-size: 28px; letter-spacing: 5px; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
footer { display: flex; gap: 10px; }
button { flex: 1; border: 0; border-radius: 10px; font-size: 16px; padding: 13px; background: #e6ecf6; color: #22549a; }
button.primary { background: #195dc7; color: white; flex: 2; }
button:disabled { opacity: .5; }
section { margin: auto; text-align: center; }
section button { margin-top: 20px; min-width: 160px; }
strong { display: inline-block; padding: 10px 20px; font-size: 36px; border-radius: 50%; color: #138859; background: #ddf6ec; margin-bottom: 18px; }
.error { color: #bb3c20; }
@media (max-height: 500px) {
  .mobile { padding: 8px 20px; gap: 8px; }
  h2 { font-size: 18px; }
  header p { display: none; }
}
</style>
