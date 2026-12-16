import { createApp } from 'vue'
import { createPinia } from 'pinia'
import 'element-plus/dist/index.css'

import App from './App.vue'
import router from './router'
import { useAuthStore } from './stores/auth'
import { registerElementPlus } from './utils/element-plus'
import { setUnauthorizedHandler } from './utils/request'
import './styles/index.css'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)

setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia)
  auth.clearAuth()
  const current = router.currentRoute.value
  if (current.name !== 'login') {
    router.replace({ name: 'login', query: { redirect: current.fullPath } })
  }
})

registerElementPlus(app)
app.use(router)
app.mount('#app')
