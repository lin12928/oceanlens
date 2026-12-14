<script setup>
import { computed, onMounted, onUnmounted, shallowRef } from 'vue'
import { ElMessage } from '@/utils/element-plus'
import { Refresh, Timer } from '@element-plus/icons-vue'
import { fetchHealth, fetchOverview, fetchTelemetry } from '../../api'
import { formatDurationSec, formatMs } from '../../utils/format'

const loading = shallowRef(false)
const autoRefresh = shallowRef(false)
const errorText = shallowRef('')
const healthData = shallowRef(null)
const overviewData = shallowRef(null)
const telemetryData = shallowRef(null)

let reqSeq = 0
let refreshTimer = null

const KIND_LABELS = {
  chat_ws: 'WS 流式问答',
  chat_http: 'HTTP 问答',
  identify: 'AI 多模态识图',
  tts: '语音合成 TTS',
  provider_test: '网关连通测试'
}

const PROVIDER_LABELS = {
  primary: '主网关',
  fallback: '热备网关',
  'primary+fallback': '主备均异常',
  custom: '自定义 BYOK',
  baidu: '百度识图',
  bailian_vl: '百炼 VL 视觉',
  'baidu+vl': '百度 + VL 融合',
  youdao: '有道语音',
  'baidu-fanyi': '百度翻译语音',
  cache: '内存缓存'
}

const summary = computed(() => telemetryData.value?.summary || {})
const runtime = computed(() => telemetryData.value?.runtime || {})
const llmRuntime = computed(() => runtime.value?.llm || {})
const circuit = computed(() => llmRuntime.value?.primaryCircuit || {})
const byModel = computed(() => (Array.isArray(telemetryData.value?.byModel) ? telemetryData.value.byModel : []))
const byKind = computed(() => (Array.isArray(telemetryData.value?.byKind) ? telemetryData.value.byKind : []))
const byProvider = computed(() => (Array.isArray(telemetryData.value?.byProvider) ? telemetryData.value.byProvider : []))
const topSpecies = computed(() => (Array.isArray(overviewData.value?.topSpecies) ? overviewData.value.topSpecies : []))

const inviteProgress = computed(() => {
  const used = Number(overviewData.value?.inviteUsedCount) || 0
  const total = Number(overviewData.value?.inviteTotalCount) || 0
  if (total <= 0) return 0
  return Math.min(100, Math.round((used / total) * 100))
})

const maxSpeciesCount = computed(() => {
  return topSpecies.value.reduce((max, item) => Math.max(max, Number(item.count) || 0), 1)
})

function kindLabel(kind) {
  return KIND_LABELS[kind] || kind || '其他'
}

function providerLabel(provider) {
  return PROVIDER_LABELS[provider] || provider || '未知'
}

function calcModelRate(row) {
  const ok = Number(row.successCalls) || 0
  const err = Number(row.errorCalls) || 0
  if (ok + err <= 0) return '--'
  return `${Math.round((ok / (ok + err)) * 100)}%`
}

async function loadAll(silent = false) {
  const seq = ++reqSeq
  loading.value = true
  if (!silent) errorText.value = ''

  const [healthRes, overviewRes, telemetryRes] = await Promise.allSettled([
    fetchHealth(),
    fetchOverview(),
    fetchTelemetry()
  ])
  if (seq !== reqSeq) return

  const errors = []
  if (healthRes.status === 'fulfilled') healthData.value = healthRes.value
  else errors.push(healthRes.reason?.message || '健康检查失败')

  if (overviewRes.status === 'fulfilled') overviewData.value = overviewRes.value
  else errors.push(overviewRes.reason?.message || '运营总览获取失败')

  if (telemetryRes.status === 'fulfilled') telemetryData.value = telemetryRes.value
  else errors.push(telemetryRes.reason?.message || 'AI 遥测获取失败')

  errorText.value = errors.join('；')
  loading.value = false
}

function toggleAutoRefresh() {
  if (autoRefresh.value) {
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    autoRefresh.value = false
    ElMessage.info('已关闭 30 秒自动刷新')
    return
  }

  autoRefresh.value = true
  ElMessage.success('已开启 30 秒自动刷新')
  loadAll(true)
  refreshTimer = setInterval(() => {
    if (!loading.value) {
      loadAll(true)
    }
  }, 30000)
}

onMounted(() => {
  loadAll()
})

onUnmounted(() => {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
})
</script>

<template>
  <div class="dashboard-page">
    <div class="page-header">
      <div class="page-header__text">
        <h2>运营总览与 AI 模型遥测大盘</h2>
        <p>实时聚合注册用户、识图与收藏热度、待处理反馈及 AI 主备网关熔断运行态</p>
      </div>
      <div class="page-header__actions">
        <el-tag :type="healthData?.db === 'ok' ? 'success' : 'warning'" effect="light">
          后端 {{ healthData?.version ? `v${healthData.version}` : '探测中' }} · DB {{ healthData?.db || '--' }}
        </el-tag>
        <el-button
          :type="autoRefresh ? 'success' : 'default'"
          :icon="Timer"
          @click="toggleAutoRefresh"
        >
          {{ autoRefresh ? '自动刷新：30s 开' : '自动刷新：关' }}
        </el-button>
        <el-button type="primary" :icon="Refresh" :loading="loading" @click="loadAll(false)">
          刷新数据
        </el-button>
      </div>
    </div>

    <el-alert
      v-if="errorText"
      class="dash-alert"
      :title="`部分监控指标获取异常：${errorText}`"
      type="warning"
      show-icon
      closable
    />

    <!-- 运营核心 KPI -->
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-label">注册用户总数</div>
        <div class="kpi-value">{{ (overviewData?.userCount ?? 0).toLocaleString('zh-CN') }}</div>
        <div class="kpi-sub">
          内测码核销 {{ overviewData?.inviteUsedCount ?? 0 }} / {{ overviewData?.inviteTotalCount ?? 0 }}
        </div>
        <el-progress class="kpi-progress" :percentage="inviteProgress" :stroke-width="6" :show-text="false" />
      </div>

      <div class="kpi-card">
        <div class="kpi-label">AI 识图 &amp; 物种收藏</div>
        <div class="kpi-value">{{ (overviewData?.recognitionCount ?? 0).toLocaleString('zh-CN') }}</div>
        <div class="kpi-sub">
          全站物种收藏累计 {{ (overviewData?.favoriteCount ?? 0).toLocaleString('zh-CN') }} 次
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">待处理意见反馈</div>
        <div class="kpi-value kpi-value--accent">{{ overviewData?.pendingFeedbackCount ?? 0 }}</div>
        <div class="kpi-sub">
          累计反馈 {{ overviewData?.totalFeedbackCount ?? 0 }} 条
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-label">AI 模型总调用</div>
        <div class="kpi-value">{{ (summary.totalCalls ?? 0).toLocaleString('zh-CN') }}</div>
        <div class="kpi-sub">
          近 24h {{ summary.calls24h ?? 0 }} 次 · 成功率
          {{ summary.successRate != null ? `${summary.successRate}%` : '--' }}
        </div>
      </div>
    </div>

    <!-- AI 遥测运行态 & 延时指标 -->
    <div class="runtime-grid">
      <div class="card runtime-card">
        <div class="runtime-card__head">
          <h3>AI 延时与 Token 吞吐</h3>
          <el-tag size="small" effect="plain">TTFT 首字 {{ formatMs(summary.avgFirstTokenMs) }}</el-tag>
        </div>
        <div class="runtime-metrics">
          <div>
            <span>平均总耗时</span>
            <strong>{{ formatMs(summary.avgLatencyMs) }}</strong>
          </div>
          <div>
            <span>累计 Token</span>
            <strong>{{ (summary.totalTokens ?? 0).toLocaleString('zh-CN') }}</strong>
          </div>
          <div>
            <span>容灾 / 缓存 / 异常</span>
            <strong>
              {{ summary.fallbackCalls ?? 0 }} / {{ summary.cacheHitCalls ?? 0 }} / {{ summary.errorCalls ?? 0 }}
            </strong>
          </div>
        </div>
      </div>

      <div class="card runtime-card">
        <div class="runtime-card__head">
          <h3>网关熔断器与服务运行态</h3>
          <el-tag :type="circuit.state === 'open' ? 'danger' : 'success'" size="small">
            {{ circuit.state === 'open' ? `熔断降级中 ${circuit.reopenInSec ?? 0}s` : '主网关熔断器闭合' }}
          </el-tag>
        </div>
        <div class="runtime-metrics">
          <div>
            <span>默认模型</span>
            <strong class="mono-text">{{ llmRuntime.defaultModel || '--' }}</strong>
          </div>
          <div>
            <span>WS 在线 / 运行时长</span>
            <strong>{{ runtime.wsConnections ?? 0 }} 连接 · {{ formatDurationSec(runtime.uptimeSec) }}</strong>
          </div>
          <div>
            <span>进程内存 / 物种库</span>
            <strong>
              {{ runtime.rssMb ?? 0 }} MB · {{ runtime.kbCache?.speciesCount ?? 0 }} 种
            </strong>
          </div>
        </div>
      </div>
    </div>

    <!-- 按模型分布表格 & 热门识图物种 -->
    <div class="panel-grid">
      <section class="card panel-box">
        <div class="panel-box__head">
          <h3>按模型调用分布（byModel）</h3>
          <span class="panel-box__sub">含成功率、容灾与 Token 消耗</span>
        </div>
        <el-table :data="byModel" v-loading="loading" stripe size="small" empty-text="暂无模型调用统计">
          <el-table-column prop="model" label="模型名称" min-width="170" show-overflow-tooltip />
          <el-table-column prop="calls" label="调用次数" width="88" align="right" />
          <el-table-column label="成功率" width="84" align="right">
            <template #default="{ row }">{{ calcModelRate(row) }}</template>
          </el-table-column>
          <el-table-column label="平均耗时" width="100" align="right">
            <template #default="{ row }">{{ formatMs(row.avgLatencyMs) }}</template>
          </el-table-column>
          <el-table-column prop="fallbackCalls" label="热备容灾" width="84" align="right" />
          <el-table-column label="Tokens" width="96" align="right">
            <template #default="{ row }">{{ (row.totalTokens ?? 0).toLocaleString('zh-CN') }}</template>
          </el-table-column>
        </el-table>
      </section>

      <section class="card panel-box">
        <div class="panel-box__head">
          <h3>AI 识图热门物种 TOP 10</h3>
          <span class="panel-box__sub">基于用户识别历史聚合</span>
        </div>
        <div v-if="topSpecies.length === 0" class="empty-block">暂无物种识别排行数据</div>
        <div v-else class="rank-list">
          <div v-for="(item, idx) in topSpecies" :key="item.name" class="rank-row">
            <div class="rank-row__head">
              <span class="rank-name">
                <em class="rank-badge" :class="{ 'is-top': idx < 3 }">{{ idx + 1 }}</em>
                {{ item.name }}
              </span>
              <span class="rank-count">{{ item.count }} 次</span>
            </div>
            <el-progress
              :percentage="Math.max(8, Math.round(((item.count || 0) / maxSpeciesCount) * 100))"
              :stroke-width="6"
              :show-text="false"
            />
          </div>
        </div>
      </section>
    </div>

    <!-- 能力通道与供应商分布 -->
    <div class="panel-grid panel-grid--equal">
      <section class="card panel-box">
        <div class="panel-box__head">
          <h3>能力通道分布（byKind）</h3>
        </div>
        <el-table :data="byKind" size="small" empty-text="暂无通道数据">
          <el-table-column label="能力通道" min-width="130">
            <template #default="{ row }">{{ kindLabel(row.kind) }}</template>
          </el-table-column>
          <el-table-column prop="calls" label="次数" width="80" align="right" />
          <el-table-column prop="cacheHitCalls" label="缓存命中" width="90" align="right" />
          <el-table-column prop="errorCalls" label="异常" width="76" align="right" />
          <el-table-column label="均耗时" width="100" align="right">
            <template #default="{ row }">{{ formatMs(row.avgLatencyMs) }}</template>
          </el-table-column>
        </el-table>
      </section>

      <section class="card panel-box">
        <div class="panel-box__head">
          <h3>模型供应商路由（byProvider）</h3>
        </div>
        <el-table :data="byProvider" size="small" empty-text="暂无供应商数据">
          <el-table-column label="供应商路由" min-width="140">
            <template #default="{ row }">{{ providerLabel(row.provider) }}</template>
          </el-table-column>
          <el-table-column prop="calls" label="次数" width="80" align="right" />
          <el-table-column prop="successCalls" label="成功" width="80" align="right" />
          <el-table-column prop="errorCalls" label="失败" width="76" align="right" />
          <el-table-column label="均耗时" width="100" align="right">
            <template #default="{ row }">{{ formatMs(row.avgLatencyMs) }}</template>
          </el-table-column>
        </el-table>
      </section>
    </div>
  </div>
</template>

<style scoped>
.dash-alert {
  margin-bottom: 16px;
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

.kpi-value--accent {
  color: var(--ocean-coral);
}

.kpi-sub {
  margin-top: 6px;
  color: var(--ocean-secondary);
  font-size: 12px;
}

.kpi-progress {
  margin-top: 10px;
}

.runtime-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-bottom: 18px;
}

.runtime-card {
  padding: 18px 20px;
}

.runtime-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.runtime-card__head h3 {
  color: var(--ocean-deep-900);
  font-size: 15px;
  font-weight: 600;
}

.runtime-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.runtime-metrics span {
  display: block;
  color: var(--ocean-muted);
  font-size: 12px;
}

.runtime-metrics strong {
  display: block;
  margin-top: 5px;
  color: var(--ocean-ink);
  font-size: 14px;
  font-weight: 600;
}

.panel-grid {
  display: grid;
  grid-template-columns: 1.35fr 1fr;
  gap: 16px;
  margin-bottom: 18px;
}

.panel-grid--equal {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-bottom: 0;
}

.panel-box {
  padding: 18px 20px;
}

.panel-box__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 14px;
}

.panel-box__head h3 {
  color: var(--ocean-deep-900);
  font-size: 15px;
  font-weight: 600;
}

.panel-box__sub {
  color: var(--ocean-muted);
  font-size: 12px;
}

.empty-block {
  padding: 36px 0;
  text-align: center;
  color: var(--ocean-muted);
  font-size: 13px;
}

.rank-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rank-row__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 5px;
  font-size: 13px;
}

.rank-name {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ocean-ink);
  font-weight: 500;
}

.rank-badge {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: var(--ocean-secondary);
  background: #e2e8f0;
}

.rank-badge.is-top {
  color: #ffffff;
  background: linear-gradient(135deg, var(--ocean-cyan), var(--ocean-teal));
}

.rank-count {
  color: var(--ocean-muted);
  font-size: 12px;
}
</style>
