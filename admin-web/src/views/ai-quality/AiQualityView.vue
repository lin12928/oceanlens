<script setup>
import { onMounted, reactive, shallowRef, useTemplateRef } from 'vue'
import { ElMessage } from '@/utils/element-plus'
import { Download, Refresh, Search, View, WarningFilled } from '@element-plus/icons-vue'
import {
  exportAiLogs,
  fetchAiLogs,
  fetchChatLogDetail,
  fetchChatLogs,
  fetchSpots,
  markChatLogBad
} from '../../api'
import { usePagedList } from '../../composables/usePagedList'
import { formatMs, formatTime } from '../../utils/format'
import { downloadResponse } from '../../utils/request'

const activeTab = shallowRef('chat-logs')
const spotOptions = shallowRef([])

/* ==================== Tab 1: AI 完整问答质检 ==================== */
const chatQuery = reactive({
  keyword: '',
  isBad: '',
  spotId: '',
  page: 1,
  pageSize: 20
})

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
  fetcher: fetchChatLogs
})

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
  searchChatLogs()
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

function handleTabChange(tabName) {
  if (tabName === 'ai-logs' && !aiLogsLoaded.value) {
    aiLogsLoaded.value = true
    loadAiLogs()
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
        <h2>AI 问答质检与遥测明细</h2>
        <p>审查大模型完整问答记录并标定差评样本，支持遥测调用流筛选与防公式注入 CSV 导出</p>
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
      </div>
    </div>

    <el-tabs v-model="activeTab" @tab-change="handleTabChange">
      <!-- Tab 1: AI 完整问答质检 -->
      <el-tab-pane label="AI 问答质检（ai_chat_logs）" name="chat-logs">
        <div class="filter-card">
          <el-form :inline="true" @submit.prevent="searchChatLogs">
            <el-form-item label="关键词">
              <el-input
                v-model.trim="chatQuery.keyword"
                placeholder="提问 / 回答 / 差评原因 / 模型"
                clearable
                style="width: 230px"
                @clear="searchChatLogs"
                @keyup.enter="searchChatLogs"
              />
            </el-form-item>
            <el-form-item label="质检状态">
              <el-select v-model="chatQuery.isBad" placeholder="全部" clearable style="width: 120px" @change="searchChatLogs">
                <el-option label="正常样本" :value="0" />
                <el-option label="已标差评" :value="1" />
              </el-select>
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
        </div>

        <div class="table-card">
          <el-table :data="chatList" v-loading="chatLoading" stripe empty-text="暂无 AI 完整问答记录">
            <el-table-column prop="id" label="ID" width="64" align="center" />
            <el-table-column label="提问人 / 场景" min-width="150">
              <template #default="{ row }">
                <div>{{ row.nickname || row.username || '游客' }}</div>
                <div class="sub-line">
                  {{ row.spotName || row.speciesName || '通用科普问答' }}
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="question" label="用户提问" min-width="210" show-overflow-tooltip />
            <el-table-column label="模型回答摘要" min-width="240" show-overflow-tooltip>
              <template #default="{ row }">
                <span>{{ row.answer || row.errorMsg || '--' }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="model" label="模型" width="140" show-overflow-tooltip />
            <el-table-column label="质检状态" width="130" align="center">
              <template #default="{ row }">
                <el-tag :type="row.isBad ? 'danger' : 'success'" size="small">
                  {{ row.isBad ? '差评样本' : '正常' }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="时间" width="142">
              <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column label="操作" width="180" fixed="right">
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
            <span class="table-total">共 {{ chatTotal }} 条问答明细</span>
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
    </el-tabs>

    <!-- 问答详情抽屉 -->
    <el-drawer v-model="detailVisible" title="AI 问答详情与质检信息" size="640px">
      <div v-loading="detailLoading" class="detail-box" v-if="detailItem">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="记录 ID">#{{ detailItem.id }}</el-descriptions-item>
          <el-descriptions-item label="时间">{{ formatTime(detailItem.createdAt) }}</el-descriptions-item>
          <el-descriptions-item label="提问用户">{{ detailItem.nickname || detailItem.username || '游客' }}</el-descriptions-item>
          <el-descriptions-item label="脱敏设备号">{{ detailItem.deviceIdMasked || '--' }}</el-descriptions-item>
          <el-descriptions-item label="供应商">{{ detailItem.provider || '--' }}</el-descriptions-item>
          <el-descriptions-item label="模型">{{ detailItem.model || '--' }}</el-descriptions-item>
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
  color: var(--ocean-danger);
  font-size: 12px;
}

.detail-box {
  display: flex;
  flex-direction: column;
  gap: 16px;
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
</style>
