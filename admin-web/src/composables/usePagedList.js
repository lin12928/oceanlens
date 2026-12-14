import { shallowRef } from 'vue'
import { stripEmptyParams } from '../utils/format'

/**
 * 分页列表请求组合函数：
 * - 内置递增 reqSeq 竞态保护，后发先至的旧响应绝不覆盖新结果；
 * - 搜索/筛选统一通过 handleSearch() 先重置 query.page = 1 再请求；
 * - 对 list/total/loading/errorMessage 统一使用 shallowRef 降低深层代理开销。
 *
 * @param {{ query: { page: number, pageSize: number, [key: string]: any }, fetcher: (params: object) => Promise<any>, buildParams?: (query: object) => object }} options
 */
export function usePagedList({ query, fetcher, buildParams }) {
  const list = shallowRef([])
  const total = shallowRef(0)
  const loading = shallowRef(false)
  const errorMessage = shallowRef('')
  let reqSeq = 0

  async function load() {
    const seq = ++reqSeq
    loading.value = true
    errorMessage.value = ''
    try {
      const rawParams = typeof buildParams === 'function' ? buildParams(query) : query
      const res = await fetcher(stripEmptyParams(rawParams))
      if (seq !== reqSeq) return null
      const rows = Array.isArray(res?.list) ? res.list : Array.isArray(res) ? res : []
      list.value = rows
      total.value = Number(res?.total ?? rows.length) || 0
      return res
    } catch (error) {
      if (seq !== reqSeq) return null
      errorMessage.value = error?.message || '加载数据失败'
      return null
    } finally {
      if (seq === reqSeq) {
        loading.value = false
      }
    }
  }

  function handleSearch() {
    query.page = 1
    return load()
  }

  function handlePageChange(page) {
    query.page = page
    return load()
  }

  function handleSizeChange(pageSize) {
    query.pageSize = pageSize
    query.page = 1
    return load()
  }

  return {
    list,
    total,
    loading,
    errorMessage,
    load,
    handleSearch,
    handlePageChange,
    handleSizeChange
  }
}
