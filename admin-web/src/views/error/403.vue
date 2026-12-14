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
      <div class="error-page__code">403</div>
      <h1 class="error-page__title">无权限访问</h1>
      <p class="error-page__desc">
        当前账号没有管理后台操作权限或会话已被停用，请使用授权管理员账号重新登录。
      </p>
      <div class="error-page__actions">
        <el-button type="primary" @click="goHome">返回控制台</el-button>
        <el-button @click="router.back()">返回上一页</el-button>
      </div>
    </div>
  </div>
</template>
