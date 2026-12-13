<script setup lang="ts">
import { ref, watch } from 'vue'
import { signatureApi } from '@/api/signature'

const props = defineProps<{ id: string }>()
const url = ref('')
const failed = ref(false)
watch(() => props.id, async (id, _, cleanup) => {
  let active = true
  cleanup(() => {
    active = false
    URL.revokeObjectURL(url.value)
    url.value = ''
  })
  failed.value = false
  try {
    const image = await signatureApi.image(id)
    if (active)
      url.value = URL.createObjectURL(image)
  }
  catch {
    if (active)
      failed.value = true
  }
}, { immediate: true })
</script>

<template>
  <img v-if="url" :src="url" alt="手写签名">
  <span v-else>{{ failed ? '签名图片加载失败' : '图片加载中…' }}</span>
</template>

<style scoped>
img { display: block; width: 100%; max-width: 460px; height: 180px; object-fit: contain; margin: auto; }
</style>
