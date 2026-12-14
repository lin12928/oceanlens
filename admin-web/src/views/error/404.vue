<script setup>
import { useRouter } from 'vue-router'
import { useAuthStore } from '../../stores/auth'

const router = useRouter()
const auth = useAuthStore()

function goHome() {
  router.replace(auth.token ? '/dashboard' : '/login')
}
</script>

<template>
  <div class="error-page">
    <div class="error-page__card">
      <div class="error-page__code">404</div>
      <h1 class="error-page__title">页面不存在</h1>
      <p class="error-page__desc">
        访问的管理端页面不存在或路径已变更，请检查地址后返回控制台继续操作。
      </p>
      <div class="error-page__actions">
        <el-button type="primary" @click="goHome">返回控制台</el-button>
        <el-button @click="router.back()">返回上一页</el-button>
      </div>
    </div>
  </div>
</template>
