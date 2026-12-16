/**
 * 纯函数格式化与安全校验工具集。
 */

export function formatTime(value) {
  if (!value) return '--'
  const num = Number(value)
  const date = Number.isFinite(num) && num > 0
    ? new Date(num < 1e12 ? num * 1000 : num)
    : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  return `${y}-${m}-${d} ${hh}:${mm}`
}

export function formatDurationSec(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  if (total < 60) return `${total} 秒`
  const mins = Math.floor(total / 60)
  if (mins < 60) return `${mins} 分 ${total % 60} 秒`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} 小时 ${mins % 60} 分`
  const days = Math.floor(hours / 24)
  return `${days} 天 ${hours % 24} 小时`
}

export function formatMs(ms) {
  const val = Number(ms) || 0
  return val > 0 ? `${Math.round(val).toLocaleString('zh-CN')} ms` : '--'
}

/**
 * 清理查询参数中的空字符串、null 和 undefined，避免无效 query 干扰后端校验。
 * @param {Record<string, any>} raw
 * @returns {Record<string, any>}
 */
export function stripEmptyParams(raw = {}) {
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (value === undefined || value === null || value === '') continue
    out[key] = value
  }
  return out
}

const RELATION_LABELS = {
  guides: '讲解词',
  favorites: '收藏记录',
  checkins: '打卡记录',
  chats: 'AI 问答记录',
  recognitions: '识图记录'
}

/**
 * 把 409 Conflict 返回的关联子表计数对象格式化为可读中文列表。
 * @param {Record<string, number>|null|undefined} data
 * @returns {string}
 */
export function formatConflictRelations(data) {
  if (!data || typeof data !== 'object') return ''
  const parts = []
  for (const [key, label] of Object.entries(RELATION_LABELS)) {
    const count = Number(data[key]) || 0
    if (count > 0) parts.push(`${label} ${count} 条`)
  }
  return parts.join('、')
}

/**
 * 只允许站内相对资源路径（/uploads/、/media/、/static/）或 http(s) 地址，拦截危险协议。
 * @param {string} raw
 * @returns {string}
 */
export function resolveMediaUrl(raw) {
  const val = String(raw || '').trim()
  if (!val) return ''
  if (/^(?:javascript|vbscript|data):/i.test(val)) return ''
  if (/^(?:\/(?:uploads|media|static)\/|https?:\/\/)/i.test(val)) return val
  return ''
}

export function parseIdListText(text) {
  return Array.from(
    new Set(
      String(text || '')
        .split(/[,，\s]+/)
        .map((item) => Number(item.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  )
}

export function formatIdList(list) {
  if (!Array.isArray(list) || !list.length) return ''
  return list.join(', ')
}
