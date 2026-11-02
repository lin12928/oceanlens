import { speciesList, getSpeciesDetail } from '@/mock/data.js'

// 模拟延迟（模仿真实网络请求的耗时）
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// 1. 模拟获取物种列表的API (支持分页)
export async function fetchSpeciesList(page = 1, pageSize = 10) {
  await delay(500) // 延迟500毫秒
  const start = (page - 1) * pageSize
  const end = start + pageSize
  return {
    data: speciesList.slice(start, end),
    total: speciesList.length,
    hasMore: end < speciesList.length
  }
}

// 2. 模拟获取物种详情的API (按id获取)
export async function fetchSpeciesDetail(id) {
  await delay(600) // 延迟600毫秒
  return getSpeciesDetail(id)
}
