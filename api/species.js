import { speciesList, getSpeciesDetail } from '@/mock/data.js'

// 模拟延迟（模仿真实网络请求的耗时）
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * 获取物种列表（支持分页 + 关键词过滤）。
 * keyword 由列表页 / 首页搜索传入，服务端模式下对应 ?keyword=。
 */
export async function fetchSpeciesList(page = 1, pageSize = 10, keyword = '') {
  await delay(500)
  const key = String(keyword || '').trim()
  const source = key
    ? speciesList.filter(item =>
        item.name.indexOf(key) >= 0 ||
        item.category.indexOf(key) >= 0 ||
        String(item.desc || '').indexOf(key) >= 0
      )
    : speciesList
  const start = (page - 1) * pageSize
  const end = start + pageSize
  return {
    data: source.slice(start, end),
    total: source.length,
    hasMore: end < source.length
  }
}

// 获取物种详情（按 id）
export async function fetchSpeciesDetail(id) {
  await delay(600)
  return getSpeciesDetail(id)
}
