import { bannerList, speciesList, getSpeciesDetail } from '@/mock/data.js'

// 模拟延迟（模仿真实网络请求的耗时）
const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * 首页轮播数据。
 * 走接口函数而不是页面直接 import mock，接真实后端时只改这里（F1-1）。
 */
export async function fetchBanners() {
  await delay(320)
  return bannerList.slice()
}

/** 首页热门物种：只要标记 isHot 的，接口只发首页要的条数 */
export async function fetchHotSpecies(limit = 6) {
  await delay(420)
  return speciesList.filter(item => item.isHot).slice(0, limit)
}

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

/**
 * 按 id 批量取物种卡片数据（不发请求）。
 * 收藏只存 id，列表要显示名称/图片，用它补全，页面就不用直接 import mock。
 */
export function pickSpeciesByIds(ids) {
  return (ids || [])
    .map(id => speciesList.find(item => String(item.id) === String(id)))
    .filter(Boolean)
}
