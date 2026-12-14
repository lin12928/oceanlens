<script setup>
import { reactive, shallowRef, useTemplateRef, watch } from 'vue'
import { ElMessage, ElMessageBox } from '@/utils/element-plus'
import { Delete, Edit, Plus, Search } from '@element-plus/icons-vue'
import { createGuide, deleteGuide, fetchGuides, updateGuide } from '../api'
import { usePagedList } from '../composables/usePagedList'
import { formatTime } from '../utils/format'

const props = defineProps({
  spot: {
    type: Object,
    default: null
  }
})

const visible = defineModel('visible', { type: Boolean, default: false })
const emit = defineEmits(['changed'])

const query = reactive({
  spotId: null,
  keyword: '',
  page: 1,
  pageSize: 10
})

const { list, total, loading, load, handleSearch, handlePageChange } = usePagedList({
  query,
  fetcher: fetchGuides
})

watch(
  () => [visible.value, props.spot?.id],
  ([isOpen, spotId]) => {
    if (isOpen && spotId) {
      query.spotId = spotId
      query.keyword = ''
      query.page = 1
      load()
    }
  }
)

/* ---------- 讲解词新增 / 编辑弹窗 ---------- */
const dialogVisible = shallowRef(false)
const submitting = shallowRef(false)
const editingId = shallowRef(null)
const formRef = useTemplateRef('guideFormRef')

const form = reactive({
  title: '',
  source: '',
  sortOrder: 0,
  content: ''
})

const rules = {
  title: [{ required: true, message: '请输入讲解词标题', trigger: 'blur' }],
  content: [{ required: true, message: '请输入讲解词正文', trigger: 'blur' }]
}

function openCreate() {
  editingId.value = null
  form.title = ''
  form.source = ''
  form.sortOrder = 0
  form.content = ''
  dialogVisible.value = true
}

function openEdit(row) {
  editingId.value = row.id
  form.title = row.title || ''
  form.source = row.source || ''
  form.sortOrder = Number(row.sortOrder) || 0
  form.content = row.content || ''
  dialogVisible.value = true
}

function resetGuideForm() {
  editingId.value = null
  form.title = ''
  form.source = ''
  form.sortOrder = 0
  form.content = ''
  formRef.value?.clearValidate()
}

async function submitGuide() {
  if (submitting.value || !props.spot?.id) return
  try {
    await formRef.value.validate()
  } catch {
    return
  }

  submitting.value = true
  try {
    const payload = {
      spotId: props.spot.id,
      title: form.title,
      source: form.source,
      sortOrder: Number(form.sortOrder) || 0,
      content: form.content
    }
    if (editingId.value) {
      await updateGuide(editingId.value, payload)
      ElMessage.success('讲解词已更新')
    } else {
      await createGuide(payload)
      ElMessage.success('讲解词已新增')
    }
    dialogVisible.value = false
    await load()
    emit('changed')
  } catch {
    // 报错由 request.js 统一提示
  } finally {
    submitting.value = false
  }
}

async function removeGuide(row) {
  try {
    await ElMessageBox.confirm(`确定删除讲解词「${row.title}」吗？删除后不可恢复。`, '删除确认', {
      type: 'warning',
      confirmButtonText: '确认删除',
      cancelButtonText: '取消'
    })
  } catch {
    return
  }

  try {
    await deleteGuide(row.id)
    ElMessage.success('讲解词已删除')
    if (list.value.length === 1 && query.page > 1) {
      query.page -= 1
    }
    await load()
    emit('changed')
  } catch {
    // 报错由 request.js 统一提示
  }
}
</script>

<template>
  <el-drawer
    v-model="visible"
    :title="spot ? `生态讲解词管理 · ${spot.name}` : '生态讲解词管理'"
    size="680px"
    destroy-on-close
  >
    <div class="drawer-toolbar">
      <el-input
        v-model.trim="query.keyword"
        placeholder="搜索讲解词标题、正文或来源"
        clearable
        @keyup.enter="handleSearch"
        @clear="handleSearch"
      />
      <el-button :icon="Search" @click="handleSearch">搜索</el-button>
      <el-button type="primary" :icon="Plus" @click="openCreate">新增讲解词</el-button>
    </div>

    <el-table :data="list" v-loading="loading" stripe size="small" empty-text="该观察点暂无讲解词">
      <el-table-column prop="sortOrder" label="排序" width="64" align="center" />
      <el-table-column prop="title" label="标题" min-width="150" show-overflow-tooltip />
      <el-table-column prop="source" label="来源" width="120" show-overflow-tooltip />
      <el-table-column label="更新时间" width="136">
        <template #default="{ row }">{{ formatTime(row.updatedAt) }}</template>
      </el-table-column>
      <el-table-column label="操作" width="130" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" :icon="Edit" @click="openEdit(row)">编辑</el-button>
          <el-button link type="danger" :icon="Delete" @click="removeGuide(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="table-footer">
      <span class="table-total">共 {{ total }} 篇讲解词</span>
      <el-pagination
        v-model:current-page="query.page"
        :page-size="query.pageSize"
        :total="total"
        layout="prev, pager, next"
        small
        @current-change="handlePageChange"
      />
    </div>

    <el-dialog
      v-model="dialogVisible"
      :title="editingId ? '编辑生态讲解词' : '新增生态讲解词'"
      width="560px"
      append-to-body
      :close-on-click-modal="false"
      @closed="resetGuideForm"
    >
      <el-form ref="guideFormRef" :model="form" :rules="rules" label-width="88px">
        <el-form-item label="讲解标题" prop="title">
          <el-input v-model.trim="form.title" maxlength="120" show-word-limit placeholder="如：洛阳桥红树林招潮蟹生态观察" />
        </el-form-item>
        <el-form-item label="来源出处" prop="source">
          <el-input v-model.trim="form.source" maxlength="200" placeholder="如：泉州湾河口湿地自然保护区科普资料" />
        </el-form-item>
        <el-form-item label="排序权重" prop="sortOrder">
          <el-input-number v-model="form.sortOrder" :min="0" :max="99999" />
        </el-form-item>
        <el-form-item label="讲解正文" prop="content">
          <el-input
            v-model="form.content"
            type="textarea"
            :rows="7"
            maxlength="6000"
            show-word-limit
            placeholder="请输入适合移动端导览展示的生态讲解正文"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="submitting" @click="submitGuide">保存讲解词</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.drawer-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}
</style>
