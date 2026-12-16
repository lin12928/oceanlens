<script setup>
import { computed, onMounted, reactive, shallowRef, useTemplateRef } from 'vue'
import { ElMessage } from '@/utils/element-plus'
import { CopyDocument, Download, Refresh, Search, View, WarningFilled } from '@element-plus/icons-vue'
import {
  exportAiLogs,
  fetchAiLogs,
  fetchChatLogDetail,
  fetchChatLogs,
  fetchRecentAiLogs,
  fetchRecentChatLogs,
  fetchSpots,
  markChatLogBad
} from '../../api'
import { usePagedList } from '../../composables/usePagedList'
import { buildAgentMetrics, startOfLocalDay } from '../../utils/ai-metrics'
import { copyText } from '../../utils/clipboard'
import { formatMs, formatTime } from '../../utils/format'
import { downloadResponse } from '../../utils/request'

const activeTab = shallowRef('chat-logs')
const spotOptions = shallowRef([])

/* ==================== Tab 1: AI 完整问答质检 ==================== */
const CHAT_WINDOW_PAGE_SIZE = 100
const CHAT_WINDOW_MAX_PAGES = 5
const CHAT_WINDOW_SIZE = CHAT_WINDOW_PAGE_SIZE * CHAT_WINDOW_MAX_PAGES

const chatQuery = reactive({
  keyword: '',
  isBad: '',
  spotId: '',
  hasError: false,
  startDate: '',
  endDate: '',
  page: 1,
  pageSize: 20
})
const chatDateRange = shallowRef([])
const chatWindow = shallowRef({ active: false, sampled: 0, truncated: false, windowSize: CHAT_WINDOW_SIZE })

function parseLocalDayMs(text, endOfDay = false) {
  const value = String(text || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 0
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (Number.isNaN(date.getTime())) return 0
  if (endOfDay) {
    date.setHours(23, 59, 59, 999)
  } else {
    date.setHours(0, 0, 0, 0)
  }
  return date.getTime()
}

function toTimestamp(value) {
  const num = Number(value) || 0
  if (num <= 0) return 0
  return num < 1e12 ? num * 1000 : num
}

/**
 * 后端 /api/admin/chat-logs 当前仅支持 keyword / isBad / spotId 过滤；
 * 「有报错」「时间段」在管理端基于最近窗口记录做本地过滤，不改动后端接口。
 */
async function fetchChatLogsFiltered(params) {
  const { hasError, startDate, endDate, ...rest } = params
  const page = Math.max(1, Number(rest.page) || 1)
  const pageSize = Math.max(1, Number(rest.pageSize) || 20)
  const serverParams = {
    keyword: rest.keyword || '',
    isBad: rest.isBad,
    spotId: rest.spotId
  }
  const useLocalFilter = Boolean(hasError) || Boolean(startDate || endDate)

  if (!useLocalFilter) {
    chatWindow.value = { active: false, sampled: 0, truncated: false, windowSize: CHAT_WINDOW_SIZE }
    return fetchChatLogs({ ...serverParams, page, pageSize })
  }

  const startMs = startDate ? parseLocalDayMs(startDate, false) : 0
  const endMs = endDate ? parseLocalDayMs(endDate, true) : 0
  const batch = await fetchRecentChatLogs(serverParams, {
    pageSize: CHAT_WINDOW_PAGE_SIZE,
    maxPages: CHAT_WINDOW_MAX_PAGES,
    stopBeforeMs: startMs
  })

  let rows = batch.list
  if (hasError) {
    rows = rows.filter((row) => String(row.errorMsg || '').trim() !== '')
  }
  if (startMs > 0 || endMs > 0) {
    rows = rows.filter((row) => {
      const ts = toTimestamp(row.createdAt)
      if (startMs > 0 && ts < startMs) return false
      if (endMs > 0 && ts > endMs) return false
      return true
    })
  }

  chatWindow.value = {
    active: true,
    sampled: batch.list.length,
    truncated: batch.truncated,
    windowSize: CHAT_WINDOW_SIZE
  }

  const offset = (page - 1) * pageSize
  return {
    list: rows.slice(offset, offset + pageSize),
    total: rows.length
  }
}

const {
  list: chatList,
  total: chatTotal,
  loading: chatLoading,
  load: loadChatLogs,
  handleSearch: searchChatLogs,
  handlePageChange: pageChangeChatLogs,
  handleSizeChange: sizeChangeChatLogs
} = usePagedList({
  query: chatQuery,
  fetcher: fetchChatLogsFiltered
})

function todayText(offsetDays = 0) {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function handleChatDateChange(value) {
  const range = Array.isArray(value) ? value : []
  chatDateRange.value = range
  chatQuery.startDate = range[0] || ''
  chatQuery.endDate = range[1] || ''
  searchChatLogs()
}

function applyRecentDays(days) {
  const span = Math.max(1, Number(days) || 1)
  chatDateRange.value = [todayText(-(span - 1)), todayText(0)]
  handleChatDateChange(chatDateRange.value)
}

function clearChatDate() {
  chatDateRange.value = []
  chatQuery.startDate = ''
  chatQuery.endDate = ''
  searchChatLogs()
}

function toggleBadQuick() {
  chatQuery.isBad = Number(chatQuery.isBad) === 1 ? '' : 1
  searchChatLogs()
}

function toggleErrorQuick() {
  chatQuery.hasError = !chatQuery.hasError
  searchChatLogs()
}

function isRecentDays(days) {
  if (!chatQuery.startDate || !chatQuery.endDate) return false
  return chatQuery.startDate === todayText(-(days - 1)) && chatQuery.endDate === todayText(0)
}

/* 详情抽屉 */
const detailVisible = shallowRef(false)
const detailLoading = shallowRef(false)
const detailItem = shallowRef(null)
let detailReqSeq = 0

async function openChatDetail(row) {
  detailVisible.value = true
  detailItem.value = row
  detailLoading.value = true
  const seq = ++detailReqSeq
  try {
    const full = await fetchChatLogDetail(row.id)
    if (seq === detailReqSeq && full) {
      detailItem.value = full
    }
  } catch {
    // 保留列表中已有的截断信息兜底
  } finally {
    if (seq === detailReqSeq) {
      detailLoading.value = false
    }
  }
}

/* 差评标定弹窗 */
const BAD_REASON_PRESETS = ['回答编造库外物种', '事实与图鉴矛盾', '答非所问', '语言不规范/截断', '上游模型异常']
const badDialogVisible = shallowRef(false)
const badSubmitting = shallowRef(false)
const badFormRef = useTemplateRef('badFormRef')
const badForm = reactive({
  id: null,
  question: '',
  isBad: true,
  badReason: ''
})

function openBadDialog(row) {
  badForm.id = row.id
  badForm.question = row.question || ''
  badForm.isBad = !row.isBad
  badForm.badReason = row.isBad ? '' : (row.badReason || '')
  badDialogVisible.value = true
}

function resetBadForm() {
  badForm.id = null
  badForm.question = ''
  badForm.isBad = true
  badForm.badReason = ''
  badFormRef.value?.clearValidate()
}

async function submitBadMark() {
  if (badSubmitting.value || !badForm.id) return
  if (badForm.isBad && !badForm.badReason.trim()) {
    ElMessage.warning('标为差评时请填写或选择差评原因')
    return
  }

  badSubmitting.value = true
  try {
    await markChatLogBad(badForm.id, {
      isBad: badForm.isBad,
      badReason: badForm.isBad ? badForm.badReason.trim() : ''
    })
    ElMessage.success(badForm.isBad ? '已标记为质检差评' : '已恢复为正常状态')
    badDialogVisible.value = false
    await loadChatLogs()
    if (detailVisible.value && detailItem.value?.id === badForm.id) {
      openChatDetail({ id: badForm.id })
    }
  } catch {
    // 报错由 request.js 统一提示
  } finally {
    badSubmitting.value = false
  }
}

function resetChatFilters() {
  chatQuery.keyword = ''
  chatQuery.isBad = ''
  chatQuery.spotId = ''
  chatQuery.hasError = false
  chatQuery.startDate = ''
  chatQuery.endDate = ''
  chatDateRange.value = []
  searchChatLogs()
}

/* 排障标识复制 */
function resolveReqId(row) {
  return String(row?.reqId || row?.req_id || '').trim()
}

function shortId(value) {
  const text = String(value || '')
  if (!text) return '—'
  return text.length > 14 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text
}

async function copyField(value, label) {
  const ok = await copyText(value)
  if (ok) {
    ElMessage.success(`${label} 已复制`)
  } else {
    ElMessage.warning(`复制失败，请手动选择 ${label} 复制`)
  }
}

async function copyTroubleshootIds(row) {
  const parts = []
  const reqId = resolveReqId(row)
  if (reqId) parts.push(`reqId=${reqId}`)
  if (row?.conversationId) parts.push(`conversationId=${row.conversationId}`)
  if (!parts.length) {
    ElMessage.warning('该记录暂无可复制的排障标识')
    return
  }
  await copyField(parts.join('\n'), '排障标识')
}

/* ==================== Tab 2: AI 遥测明细流 & CSV 导出 ==================== */
const aiLogsLoaded = shallowRef(false)
const aiExporting = shallowRef(false)
const aiExportDateRange = shallowRef([])

const aiQuery = reactive({
  kind: '',
  status: '',
  model: '',
  page: 1,
  pageSize: 20
})

const {
  list: aiList,
  total: aiTotal,
  loading: aiLoading,
  load: loadAiLogs,
  handleSearch: searchAiLogs,
  handlePageChange: pageChangeAiLogs,
  handleSizeChange: sizeChangeAiLogs
} = usePagedList({
  query: aiQuery,
  fetcher: fetchAiLogs
})

const KIND_TAG_MAP = {
  chat_ws: 'WS 问答',
  chat_http: 'HTTP 问答',
  identify: 'AI 识图',
  tts: '语音 TTS',
  provider_test: '连通测试'
}

const STATUS_TAG_MAP = {
  ok: { label: '正常', type: 'success' },
  fallback_ok: { label: '热备容灾', type: 'warning' },
  cache_hit: { label: '缓存命中', type: 'info' },
  aborted: { label: '已中断', type: 'info' },
  error: { label: '异常', type: 'danger' }
}

function resetAiFilters() {
  aiQuery.kind = ''
  aiQuery.status = ''
  aiQuery.model = ''
  aiExportDateRange.value = []
  searchAiLogs()
}

async function handleExportAiLogs() {
  if (aiExporting.value) return
  aiExporting.value = true
  try {
    const startDate = Array.isArray(aiExportDateRange.value) ? aiExportDateRange.value[0] || '' : ''
    const endDate = Array.isArray(aiExportDateRange.value) ? aiExportDateRange.value[1] || '' : ''
    const response = await exportAiLogs({
      kind: aiQuery.kind,
      status: aiQuery.status,
      model: aiQuery.model,
      startDate,
      endDate
    })
    const filename = downloadResponse(response, 'AI模型调用遥测日志.csv')
    ElMessage.success(`已导出安全 CSV：${filename}`)
  } catch (err) {
    ElMessage.error(err?.message || '导出 AI 遥测日志 CSV 失败')
  } finally {
    aiExporting.value = false
  }
}

/* ==================== Tab 3: AI 智能体监控（近 7 日） ==================== */
const MONITOR_MAX_PAGES = 10
const MONITOR_WINDOW_PAGE_SIZE = 100
const MONITOR_WINDOW_SIZE = MONITOR_MAX_PAGES * MONITOR_WINDOW_PAGE_SIZE

const monitorLoaded = shallowRef(false)
const monitorLoading = shallowRef(false)
const monitorError = shallowRef('')
const monitorLogs = shallowRef([])
const monitorMeta = shallowRef({ total: 0, sampled: 0, truncated: false })
const monitorNow = shallowRef(Date.now())
let monitorSeq = 0

const monitorMetrics = computed(() => buildAgentMetrics(monitorLogs.value, monitorNow.value, 7))
const monitorSummary = computed(() => monitorMetrics.value.summary)
const monitorTrend = computed(() => monitorMetrics.value.trend)
const monitorMaxCalls = computed(() =>
  monitorTrend.value.reduce((max, day) => Math.max(max, Number(day.calls) || 0), 1)
)

function monitorBarHeight(calls) {
  if (!calls) return 0
  return Math.max(8, Math.round((calls / monitorMaxCalls.value) * 100))
}

function monitorProblemHeight(day) {
  if (!day?.calls || !day?.problemCalls) return 0
  return Math.max(8, Math.min(100, Math.round((day.problemCalls / day.calls) * 100)))
}

function formatCount(value) {
  return (Number(value) || 0).toLocaleString('zh-CN')
}

async function loadAgentMonitor() {
  const seq = ++monitorSeq
  monitorLoading.value = true
  monitorError.value = ''
  try {
    const now = Date.now()
    monitorNow.value = now
    const windowStartMs = startOfLocalDay(now) - 6 * 24 * 60 * 60 * 1000
    const res = await fetchRecentAiLogs({
      pageSize: MONITOR_WINDOW_PAGE_SIZE,
      maxPages: MONITOR_MAX_PAGES,
      stopBeforeMs: windowStartMs
    })
    if (seq !== monitorSeq) return
    monitorLogs.value = Array.isArray(res?.list) ? res.list : []
    monitorMeta.value = {
      total: Number(res?.total) || 0,
      sampled: monitorLogs.value.length,
      truncated: Boolean(res?.truncated)
    }
    monitorLoaded.value = true
  } catch (err) {
    if (seq !== monitorSeq) return
    monitorError.value = err?.message || 'AI 智能体监控数据加载失败'
  } finally {
    if (seq === monitorSeq) {
      monitorLoading.value = false
    }
  }
}

function handleTabChange(tabName) {
  if (tabName === 'ai-logs' && !aiLogsLoaded.value) {
    aiLogsLoaded.value = true
    loadAiLogs()
  }
  if (tabName === 'agent-monitor') {
    if (!monitorLoaded.value) {
      loadAgentMonitor()
    } else {
      monitorNow.value = Date.now()
    }
  }
}

async function loadSpotOptions() {
  try {
    const res = await fetchSpots({ page: 1, pageSize: 100 })
    spotOptions.value = Array.isArray(res?.list) ? res.list : []
  } catch {
    // 筛选辅助下拉失败不影响主表
  }
}

onMounted(() => {
  loadSpotOptions()
  loadChatLogs()
})
</script>

<template>
  <div class="ai-quality-page">
    <div class="page-header">
      <div class="page-header__text">
        <h2>AI 问答质检与智能体监控</h2>
        <p>近 7 日智能体调用量 / TTFT / Token / 异常降级监控，升级差评、报错、关键字与时间段快捷筛选及一键复制排障标识</p>
      </div>
      <div class="page-header__actions">
        <el-button
          v-if="activeTab === 'chat-logs'"
          :icon="Refresh"
          :loading="chatLoading"
          @click="loadChatLogs"
        >
          刷新问答记录
        </el-button>
        <el-button
          v-if="activeTab === 'ai-logs'"
          :icon="Refresh"
          :loading="aiLoading"
          @click="loadAiLogs"
        >
          刷新遥测流
        </el-button>
        <el-button
          v-if="activeTab === 'ai-logs'"
          type="success"
          :icon="Download"
          :loading="aiExporting"
          @click="handleExportAiLogs"
        >
          导出遥测 CSV
        </el-button>
        <el-button
          v-if="activeTab === 'agent-monitor'"
          type="primary"
          :icon="Refresh"
          :loading="monitorLoading"
          @click="loadAgentMonitor"
        >
          刷新监控
        </el-button>
      </div>
    </div>

    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <!-- Tab 1: AI 完整问答质检 -->
      <el-tab-pane label="AI 问答质检（ai_chat_logs）" name="chat-logs">
        <div class="filter-card">
          <div class="quick-filter-bar">
            <span class="quick-filter-label">快捷筛选</span>
            <el-button
              size="small"
              :type="Number(chatQuery.isBad) === 1 ? 'danger' : 'default'"
              :plain="Number(chatQuery.isBad) !== 1"
              @click="toggleBadQuick"
            >
              有差评
            </el-button>
            <el-button
              size="small"
              :type="chatQuery.hasError ? 'warning' : 'default'"
              :plain="!chatQuery.hasError"
              @click="toggleErrorQuick"
            >
              有报错
            </el-button>
            <el-button
              size="small"
              :type="isRecentDays(7) ? 'primary' : 'default'"
              :plain="!isRecentDays(7)"
              @click="applyRecentDays(7)"
            >
              近 7 天
            </el-button>
            <el-button
              size="small"
              :type="isRecentDays(1) ? 'primary' : 'default'"
              :plain="!isRecentDays(1)"
              @click="applyRecentDays(1)"
            >
              今日
            </el-button>
            <el-button
              v-if="chatQuery.startDate || chatQuery.endDate"
              size="small"
              @click="clearChatDate"
            >
              清空时间
            </el-button>
            <span class="quick-filter-hint">关键字可在下方输入框组合筛选</span>
          </div>

          <el-form :inline="true" @submit.prevent="searchChatLogs">
            <el-form-item label="关键字">
              <el-input
                v-model.trim="chatQuery.keyword"
                placeholder="提问 / 回答 / 差评原因 / 模型"
                clearable
                style="width: 230px"
                @clear="searchChatLogs"
                @keyup.enter="searchChatLogs"
              />
            </el-form-item>
            <el-form-item label="差评状态">
              <el-select v-model="chatQuery.isBad" placeholder="全部" clearable style="width: 120px" @change="searchChatLogs">
                <el-option label="正常样本" :value="0" />
                <el-option label="已标差评" :value="1" />
              </el-select>
            </el-form-item>
            <el-form-item label="时间段">
              <el-date-picker
                v-model="chatDateRange"
                type="daterange"
                range-separator="至"
                start-placeholder="开始日期"
                end-placeholder="结束日期"
                value-format="YYYY-MM-DD"
                style="width: 240px"
                @change="handleChatDateChange"
              />
            </el-form-item>
            <el-form-item label="关联观察点">
              <el-select v-model="chatQuery.spotId" placeholder="全部观察点" clearable filterable style="width: 190px" @change="searchChatLogs">
                <el-option v-for="s in spotOptions" :key="s.id" :label="s.name" :value="s.id" />
              </el-select>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :icon="Search" @click="searchChatLogs">查询</el-button>
              <el-button @click="resetChatFilters">重置</el-button>
            </el-form-item>
          </el-form>
          <el-alert
            v-if="chatWindow.active"
            class="quick-tip"
            :title="`「有报错 / 时间段」由管理端本地筛选：基于最近 ${chatWindow.windowSize} 条匹配记录采样（本次采样 ${chatWindow.sampled} 条${chatWindow.truncated ? '，可能未覆盖更早数据' : ''}）`"
            type="info"
            :closable="false"
            show-icon
          />
        </div>

        <div class="table-card">
          <el-table :data="chatList" v-loading="chatLoading" stripe empty-text="暂无 AI 完整问答记录">
            <el-table-column prop="id" label="ID" width="50" align="center" />
            <el-table-column label="提问人 / 场景" min-width="110">
              <template #default="{ row }">
                <div>{{ row.nickname || row.username || '游客' }}</div>
                <div class="sub-line">
                  {{ row.spotName || row.speciesName || '通用科普问答' }}
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="question" label="用户提问" min-width="140" show-overflow-tooltip />
            <el-table-column label="模型回答摘要" min-width="150" show-overflow-tooltip>
              <template #default="{ row }">
                <span>{{ row.answer || row.errorMsg || '--' }}</span>
              </template>
            </el-table-column>
            <el-table-column label="模型 / 状态" width="124">
              <template #default="{ row }">
                <div>{{ row.model || '--' }}</div>
                <div v-if="row.errorMsg" class="err-line">有报错：{{ row.errorMsg }}</div>
                <div v-else class="sub-line">无异常标记</div>
              </template>
            </el-table-column>
            <el-table-column label="质检状态" width="86" align="center">
              <template #default="{ row }">
                <el-tag :type="row.isBad ? 'danger' : 'success'" size="small">
                  {{ row.isBad ? '差评样本' : '正常' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="排障标识" width="140">
              <template #default="{ row }">
                <div class="trouble-line">
                  <span class="mono-text trouble-id" :title="row.conversationId || '无 conversationId'">
                    {{ shortId(row.conversationId) }}
                  </span>
                  <el-button
                    v-if="row.conversationId"
                    link
                    type="primary"
                    size="small"
                    :icon="CopyDocument"
                    aria-label="复制 conversationId"
                    @click="copyField(row.conversationId, 'conversationId')"
                  />
                </div>
                <div v-if="resolveReqId(row)" class="trouble-line">
                  <span class="mono-text trouble-id" :title="resolveReqId(row)">
                    {{ shortId(resolveReqId(row)) }}
                  </span>
                  <el-button
                    link
                    type="primary"
                    size="small"
                    :icon="CopyDocument"
                    aria-label="复制 reqId"
                    @click="copyField(resolveReqId(row), 'reqId')"
                  />
                </div>
              </template>
            </el-table-column>
            <el-table-column label="时间" width="130">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="136" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" :icon="View" @click="openChatDetail(row)">详情</el-button>
                <el-button
                  link
                  :type="row.isBad ? 'success' : 'warning'"
                  :icon="WarningFilled"
                  @click="openBadDialog(row)"
                >
                  {{ row.isBad ? '取消差评' : '标为差评' }}
                </el-button>
              </template>
            </el-table-column>
          </el-table>

          <div class="table-footer">
            <span class="table-total">
              共 {{ chatTotal }} 条问答明细{{ chatWindow.active ? '（窗口内筛选结果）' : '' }}
            </span>
            <el-pagination
              v-model:current-page="chatQuery.page"
              v-model:page-size="chatQuery.pageSize"
              :page-sizes="[20, 40, 80]"
              :total="chatTotal"
              layout="sizes, prev, pager, next"
              @current-change="pageChangeChatLogs"
              @size-change="sizeChangeChatLogs"
            />
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 2: AI 遥测明细流 -->
      <el-tab-pane label="AI 遥测明细流（ai_call_logs）" name="ai-logs">
        <div class="filter-card">
          <el-form :inline="true" @submit.prevent="searchAiLogs">
            <el-form-item label="调用类型">
              <el-select v-model="aiQuery.kind" placeholder="全部类型" clearable style="width: 130px" @change="searchAiLogs">
                <el-option v-for="(label, key) in KIND_TAG_MAP" :key="key" :label="label" :value="key" />
              </el-select>
            </el-form-item>
            <el-form-item label="状态">
              <el-select v-model="aiQuery.status" placeholder="全部状态" clearable style="width: 120px" @change="searchAiLogs">
                <el-option v-for="(info, key) in STATUS_TAG_MAP" :key="key" :label="info.label" :value="key" />
              </el-select>
            </el-form-item>
            <el-form-item label="模型关键词">
              <el-input
                v-model.trim="aiQuery.model"
                placeholder="如 deepseek / qwen"
                clearable
                style="width: 170px"
                @clear="searchAiLogs"
                @keyup.enter="searchAiLogs"
              />
            </el-form-item>
            <el-form-item label="导出日期范围">
              <el-date-picker
                v-model="aiExportDateRange"
                type="daterange"
                range-separator="至"
                start-placeholder="开始日期"
                end-placeholder="结束日期"
                value-format="YYYY-MM-DD"
                style="width: 240px"
              />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :icon="Search" @click="searchAiLogs">查询</el-button>
              <el-button @click="resetAiFilters">重置</el-button>
            </el-form-item>
          </el-form>
        </div>

        <div class="table-card">
          <el-table :data="aiList" v-loading="aiLoading" stripe empty-text="暂无遥测调用记录">
            <el-table-column label="时间" width="142">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="类型" width="110">
              <template #default="{ row }">
                <el-tag size="small" effect="plain">{{ KIND_TAG_MAP[row.kind] || row.kind }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="用户" width="120" show-overflow-tooltip>
              <template #default="{ row }">{{ row.nickname || row.username || '游客' }}</template>
            </el-table-column>
            <el-table-column label="模型与路由" min-width="170" show-overflow-tooltip>
              <template #default="{ row }">
                <div>{{ row.model || row.requestedModel || '--' }}</div>
                <div class="sub-line">{{ row.provider || 'primary' }}</div>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="100" align="center">
              <template #default="{ row }">
                <el-tag :type="(STATUS_TAG_MAP[row.status] || { type: 'info' }).type" size="small">
                  {{ (STATUS_TAG_MAP[row.status] || { label: row.status }).label }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="耗时 / 首字" width="136" align="right">
              <template #default="{ row }">
                <div>{{ formatMs(row.latencyMs) }}</div>
                <div v-if="row.firstTokenMs > 0" class="sub-line">TTFT {{ formatMs(row.firstTokenMs) }}</div>
              </template>
            </el-table-column>
            <el-table-column label="用量" width="150">
              <template #default="{ row }">
                <span class="sub-line">
                  Tokens {{ row.totalTokens || 0 }} · RAG {{ row.ragHits || 0 }}
                </span>
              </template>
            </el-table-column>
            <el-table-column label="摘要 / 异常" min-width="200" show-overflow-tooltip>
              <template #default="{ row }">
                <span v-if="row.errorMessage" class="err-line">{{ row.errorMessage }}</span>
                <span v-else>{{ row.summary || '--' }}</span>
              </template>
            </el-table-column>
          </el-table>

          <div class="table-footer">
            <span class="table-total">共 {{ aiTotal }} 条遥测日志</span>
            <el-pagination
              v-model:current-page="aiQuery.page"
              v-model:page-size="aiQuery.pageSize"
              :page-sizes="[20, 40, 80]"
              :total="aiTotal"
              layout="sizes, prev, pager, next"
              @current-change="pageChangeAiLogs"
              @size-change="sizeChangeAiLogs"
            />
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 3: AI 智能体监控 -->
      <el-tab-pane label="AI 智能体监控" name="agent-monitor">
        <el-alert
          v-if="monitorError"
          class="monitor-alert"
          :title="`AI 智能体监控数据加载异常：${monitorError}`"
          type="warning"
          show-icon
          :closable="false"
        />

        <div class="kpi-grid" v-loading="monitorLoading">
          <div class="kpi-card">
            <div class="kpi-label">近 7 日 AI 调用总量</div>
            <div class="kpi-value">{{ formatCount(monitorSummary.totalCalls) }}</div>
            <div class="kpi-sub">
              问答 {{ formatCount(monitorSummary.chatCalls) }} · 识图 {{ formatCount(monitorSummary.identifyCalls) }}
            </div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">平均 TTFT 首字耗时</div>
            <div class="kpi-value">{{ formatMs(monitorSummary.avgTtftMs) }}</div>
            <div class="kpi-sub">有效首字样本 {{ monitorSummary.ttftSamples }} 次</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Token 消耗估算</div>
            <div class="kpi-value">{{ formatCount(monitorSummary.tokensEstimated) }}</div>
            <div class="kpi-sub">覆盖 {{ monitorSummary.tokenSamples }} 次含用量调用</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">异常 / 降级占比</div>
            <div class="kpi-value" :class="{ 'kpi-value--warn': monitorSummary.problemCalls > 0 }">
              {{ monitorSummary.totalCalls > 0 ? `${monitorSummary.problemRatio}%` : '--' }}
            </div>
            <div class="kpi-sub">
              异常 {{ monitorSummary.errorCalls }} · 降级 {{ monitorSummary.degradedCalls }} · 中断 {{ monitorSummary.abortedCalls }}
            </div>
          </div>
        </div>

        <el-alert
          v-if="monitorMeta.truncated"
          class="monitor-alert"
          :title="`近 7 日调用量超出采样上限：本次仅采样最近 ${formatCount(monitorMeta.sampled)} / ${formatCount(monitorMeta.total)} 条记录，结果按采样数据计算`"
          type="info"
          :closable="false"
          show-icon
        />

        <section class="card monitor-section">
          <div class="monitor-section__head">
            <h3>近 7 日调用趋势</h3>
            <span class="monitor-section__sub">按自然日聚合 · 柱高 = 调用量 · 橙色段 = 异常 / 降级</span>
          </div>
          <div class="trend-grid">
            <div v-for="day in monitorTrend" :key="day.dateKey" class="trend-col">
              <div class="trend-count">{{ day.calls }}</div>
              <div class="trend-bar-track">
                <div
                  v-if="day.calls > 0"
                  class="trend-bar"
                  :style="{ height: `${monitorBarHeight(day.calls)}%` }"
                  :title="`${day.dateKey}：调用 ${day.calls} 次，异常/降级 ${day.problemCalls} 次，Token ${day.tokens}`"
                >
                  <span
                    v-if="day.problemCalls > 0"
                    class="trend-bar-problem"
                    :style="{ height: `${monitorProblemHeight(day)}%` }"
                  />
                </div>
                <span v-else class="trend-empty">0</span>
              </div>
              <div class="trend-label">{{ day.label }}</div>
              <div class="trend-sub">
                {{ day.problemCalls > 0 ? `异常/降级 ${day.problemCalls}` : '无异常' }}
              </div>
            </div>
          </div>
        </section>

        <div class="monitor-grid">
          <section class="card monitor-panel">
            <div class="monitor-section__head">
              <h3>调用类型分布（近 7 日）</h3>
              <span class="monitor-section__sub">按 kind 聚合</span>
            </div>
            <el-table
              :data="monitorMetrics.byKind"
              v-loading="monitorLoading"
              size="small"
              stripe
              empty-text="近 7 日暂无调用记录"
            >
              <el-table-column prop="label" label="能力通道" min-width="120" show-overflow-tooltip />
              <el-table-column prop="calls" label="调用数" width="76" align="right" />
              <el-table-column label="异常/降级" width="92" align="right">
                <template #default="{ row }">{{ row.errorCalls }} / {{ row.degradedCalls }}</template>
              </el-table-column>
              <el-table-column label="平均 TTFT" width="104" align="right">
                <template #default="{ row }">{{ formatMs(row.avgTtftMs) }}</template>
              </el-table-column>
              <el-table-column label="Tokens" width="92" align="right">
                <template #default="{ row }">{{ formatCount(row.tokens) }}</template>
              </el-table-column>
            </el-table>
          </section>

          <section class="card monitor-panel">
            <div class="monitor-section__head">
              <h3>调用状态分布（近 7 日）</h3>
              <span class="monitor-section__sub">共 {{ formatCount(monitorSummary.totalCalls) }} 次</span>
            </div>
            <div v-if="monitorMetrics.byStatus.length === 0" class="monitor-empty">近 7 日暂无调用状态数据</div>
            <div v-else class="status-list">
              <div v-for="item in monitorMetrics.byStatus" :key="item.status" class="status-row">
                <el-tag :type="(STATUS_TAG_MAP[item.status] || { type: 'info' }).type" size="small">
                  {{ STATUS_TAG_MAP[item.status]?.label || item.label }}
                </el-tag>
                <div class="status-row__bar">
                  <el-progress
                    :percentage="item.ratio"
                    :stroke-width="6"
                    :show-text="false"
                    :color="item.status === 'error' ? '#dc2626' : undefined"
                  />
                </div>
                <span class="status-row__count">{{ item.count }} 次 · {{ item.ratio }}%</span>
              </div>
            </div>
          </section>
        </div>

        <div class="monitor-grid monitor-grid--equal">
          <section class="card monitor-panel">
            <div class="monitor-section__head">
              <h3>工具调用与检索观测</h3>
              <span class="monitor-section__sub">基于现有只读调用字段</span>
            </div>
            <div class="observation-grid">
              <div>
                <span>工具调用总次数</span>
                <strong>{{ monitorSummary.toolFieldSeen ? formatCount(monitorSummary.toolCalls) : '—' }}</strong>
              </div>
              <div>
                <span>知识引用命中（ragHits）</span>
                <strong>{{ formatCount(monitorSummary.ragHits) }}</strong>
              </div>
              <div>
                <span>首字样本覆盖</span>
                <strong>{{ monitorSummary.ttftSamples }} / {{ formatCount(monitorSummary.totalCalls) }}</strong>
              </div>
            </div>
            <p class="monitor-hint">
              {{
                monitorSummary.toolFieldSeen
                  ? '已检测到调用日志中的工具调用字段，按记录汇总 toolTrace / toolCallCount。'
                  : '当前 /api/admin/ai-logs 尚未返回 toolTrace / toolCallCount 字段，工具调用明细暂无法统计；接口补充该只读字段后本面板会自动汇总，无需再改前端。'
              }}
            </p>
          </section>

          <section class="card monitor-panel">
            <div class="monitor-section__head">
              <h3>统计口径说明</h3>
              <span class="monitor-section__sub">数据源：/api/admin/ai-logs</span>
            </div>
            <ul class="monitor-rules">
              <li>窗口为含今天的近 7 个自然日（本地时区），单次最多采样最近 {{ MONITOR_WINDOW_SIZE }} 条调用记录。</li>
              <li>异常 = status 为 error；降级 = fallback_ok / cache_hit 或 fallbackUsed 为真；两者互斥计数。</li>
              <li>平均 TTFT 仅统计 firstTokenMs &gt; 0 的有效样本；Token 优先取 totalTokens，缺失时按 promptTokens + completionTokens 估算。</li>
              <li>本页只读统计，不修改任何调用日志；所有请求统一走 request.js 并受 401 登录守卫保护。</li>
            </ul>
          </section>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 问答详情抽屉 -->
    <el-drawer v-model="detailVisible" title="AI 问答详情与质检信息" size="640px">
      <div v-loading="detailLoading" class="detail-box" v-if="detailItem">
        <div class="detail-actions">
          <el-button
            type="primary"
            plain
            size="small"
            :icon="CopyDocument"
            @click="copyTroubleshootIds(detailItem)"
          >
            一键复制 reqId / conversationId
          </el-button>
        </div>

        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="记录 ID">#{{ detailItem.id }}</el-descriptions-item>
          <el-descriptions-item label="时间">{{ formatTime(detailItem.createdAt) }}</el-descriptions-item>
          <el-descriptions-item label="提问用户">{{ detailItem.nickname || detailItem.username || '游客' }}</el-descriptions-item>
          <el-descriptions-item label="脱敏设备号">{{ detailItem.deviceIdMasked || '--' }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ detailItem.provider || '--' }}</el-descriptions-item>
          <el-descriptions-item label="模型">{{ detailItem.model || '--' }}</el-descriptions-item>
          <el-descriptions-item label="conversationId">
            <span v-if="detailItem.conversationId" class="mono-text">{{ detailItem.conversationId }}</span>
            <span v-else class="sub-line">接口未返回</span>
            <el-button
              v-if="detailItem.conversationId"
              link
              type="primary"
              size="small"
              @click="copyField(detailItem.conversationId, 'conversationId')"
            >
              复制
            </el-button>
          </el-descriptions-item>
          <el-descriptions-item label="reqId">
            <span v-if="resolveReqId(detailItem)" class="mono-text">{{ resolveReqId(detailItem) }}</span>
            <span v-else class="sub-line">接口未返回</span>
            <el-button
              v-if="resolveReqId(detailItem)"
              link
              type="primary"
              size="small"
              @click="copyField(resolveReqId(detailItem), 'reqId')"
            >
              复制
            </el-button>
          </el-descriptions-item>
          <el-descriptions-item label="关联观察点">{{ detailItem.spotName || '--' }}</el-descriptions-item>
          <el-descriptions-item label="关联物种">{{ detailItem.speciesName || '--' }}</el-descriptions-item>
        </el-descriptions>

        <div class="detail-section">
          <h4>用户提问</h4>
          <pre class="detail-pre">{{ detailItem.question }}</pre>
        </div>
        <div class="detail-section">
          <h4>AI 完整答复（共 {{ detailItem.answerLength ?? (detailItem.answer || '').length }} 字）</h4>
          <pre class="detail-pre">{{ detailItem.answer || detailItem.errorMsg || '（无内容）' }}</pre>
        </div>
        <div v-if="detailItem.errorMsg" class="detail-section">
          <h4>异常信息</h4>
          <pre class="detail-pre error-pre">{{ detailItem.errorMsg }}</pre>
        </div>
        <div v-if="detailItem.isBad" class="detail-section">
          <el-alert :title="`已标记为差评：${detailItem.badReason || '未填原因'}`" type="error" :closable="false" show-icon />
        </div>
      </div>
    </el-drawer>

    <!-- 差评标定弹窗 -->
    <el-dialog
      v-model="badDialogVisible"
      :title="badForm.isBad ? '标记 AI 问答为差评' : '取消差评标记'"
      width="520px"
      :close-on-click-modal="false"
      @closed="resetBadForm"
    >
      <el-form ref="badFormRef" :model="badForm" label-width="86px">
        <el-form-item label="用户提问">
          <div class="bad-question">{{ badForm.question }}</div>
        </el-form-item>
        <el-form-item v-if="badForm.isBad" label="快捷标签">
          <div class="reason-tags">
            <el-tag
              v-for="tag in BAD_REASON_PRESETS"
              :key="tag"
              class="reason-tag"
              effect="plain"
              @click="badForm.badReason = tag"
            >
              {{ tag }}
            </el-tag>
          </div>
        </el-form-item>
        <el-form-item v-if="badForm.isBad" label="差评原因">
          <el-input
            v-model="badForm.badReason"
            type="textarea"
            :rows="3"
            maxlength="500"
            show-word-limit
            placeholder="说明 AI 答复幻觉、越界或错误之处"
          />
        </el-form-item>
        <el-alert
          v-else
          title="确认将该条问答恢复为「正常样本」并清空原差评原因吗？"
          type="info"
          :closable="false"
          show-icon
        />
      </el-form>
      <template #footer>
        <el-button @click="badDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="badSubmitting" @click="submitBadMark">
          {{ badForm.isBad ? '确认标为差评' : '确认恢复正常' }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.sub-line {
  margin-top: 2px;
  color: var(--ocean-muted);
  font-size: 12px;
}

.err-line {
  margin-top: 2px;
  overflow: hidden;
  color: var(--ocean-danger);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding-bottom: 14px;
  margin-bottom: 4px;
  border-bottom: 1px dashed var(--ocean-border);
}

.quick-filter-label {
  color: var(--ocean-secondary);
  font-size: 13px;
  font-weight: 600;
}

.quick-filter-hint {
  margin-left: auto;
  color: var(--ocean-muted);
  font-size: 12px;
}

.quick-tip {
  margin-bottom: 14px;
}

.trouble-line {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.trouble-id {
  overflow: hidden;
  color: var(--ocean-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-box {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.detail-actions {
  display: flex;
  justify-content: flex-end;
}

.detail-section h4 {
  margin-bottom: 8px;
  color: var(--ocean-deep-900);
  font-size: 14px;
  font-weight: 600;
}

.detail-pre {
  margin: 0;
  padding: 12px 14px;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  color: var(--ocean-ink);
  background: #f8fbfe;
  border: 1px solid var(--ocean-border);
  border-radius: 8px;
}

.error-pre {
  color: var(--ocean-danger);
  background: #fef2f2;
  border-color: #fecaca;
}

.bad-question {
  color: var(--ocean-secondary);
  font-size: 13px;
  line-height: 1.5;
}

.reason-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.reason-tag {
  cursor: pointer;
}

/* ---------- AI 智能体监控 ---------- */
.monitor-alert {
  margin-bottom: 14px;
}

.monitor-section {
  padding: 18px 20px;
  margin-bottom: 16px;
}

.monitor-section__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.monitor-section__head h3 {
  color: var(--ocean-deep-900);
  font-size: 15px;
  font-weight: 600;
}

.monitor-section__sub {
  color: var(--ocean-muted);
  font-size: 12px;
}

.kpi-label {
  color: var(--ocean-muted);
  font-size: 13px;
}

.kpi-value {
  margin-top: 8px;
  color: var(--ocean-deep-900);
  font-size: 28px;
  font-weight: 700;
}

.kpi-value--warn {
  color: var(--ocean-coral);
}

.kpi-sub {
  margin-top: 6px;
  color: var(--ocean-secondary);
  font-size: 12px;
}

.trend-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 12px;
}

.trend-col {
  min-width: 0;
  text-align: center;
}

.trend-count {
  margin-bottom: 6px;
  color: var(--ocean-ink);
  font-size: 14px;
  font-weight: 600;
}

.trend-bar-track {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  height: 150px;
  padding: 8px 0 0;
  background: linear-gradient(180deg, #f8fbfe, #eef5fb);
  border: 1px solid var(--ocean-border-soft);
  border-radius: 10px;
}

.trend-bar {
  position: relative;
  width: 42px;
  max-width: 70%;
  overflow: hidden;
  background: linear-gradient(180deg, var(--ocean-cyan), var(--ocean-teal));
  border-radius: 6px 6px 2px 2px;
  box-shadow: 0 4px 12px rgba(14, 165, 233, 0.25);
}

.trend-bar-problem {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  display: block;
  background: var(--ocean-coral);
}

.trend-empty {
  color: var(--ocean-muted);
  font-size: 12px;
}

.trend-label {
  margin-top: 8px;
  color: var(--ocean-secondary);
  font-size: 12px;
}

.trend-sub {
  margin-top: 2px;
  overflow: hidden;
  color: var(--ocean-muted);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.monitor-grid {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
  gap: 16px;
  margin-bottom: 16px;
}

.monitor-grid--equal {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-bottom: 0;
}

.monitor-panel {
  padding: 18px 20px;
}

.monitor-empty {
  padding: 30px 0;
  color: var(--ocean-muted);
  font-size: 13px;
  text-align: center;
}

.status-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.status-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.status-row__bar {
  flex: 1;
  min-width: 0;
}

.status-row__count {
  flex: 0 0 auto;
  color: var(--ocean-secondary);
  font-size: 12px;
}

.observation-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.observation-grid span {
  display: block;
  color: var(--ocean-muted);
  font-size: 12px;
}

.observation-grid strong {
  display: block;
  margin-top: 5px;
  color: var(--ocean-ink);
  font-size: 16px;
  font-weight: 600;
}

.monitor-hint {
  margin-top: 14px;
  padding: 10px 12px;
  color: var(--ocean-secondary);
  font-size: 12px;
  line-height: 1.7;
  background: #f8fbfe;
  border: 1px solid var(--ocean-border-soft);
  border-radius: 8px;
}

.monitor-rules {
  margin: 0;
  padding-left: 18px;
  color: var(--ocean-secondary);
  font-size: 12px;
  line-height: 1.9;
}
</style>
