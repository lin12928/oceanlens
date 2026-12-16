import { API } from '../contracts/api'
import { stripEmptyParams } from '../utils/format'
import request from '../utils/request'

/* ==================== 健康与认证 ==================== */

export function fetchHealth() {
  return request.get(API.health, { suppressError: true })
}

export function login(data) {
  return request.post(API.adminLogin, data)
}

export function fetchMe() {
  return request.get(API.adminMe)
}

export function logout() {
  return request.post(API.adminLogout, null, { suppressError: true })
}

export function changePassword(data) {
  return request.put(API.adminPassword, data)
}

/* ==================== 总览与 AI 遥测 ==================== */

export function fetchOverview() {
  return request.get(API.adminOverview, { suppressError: true })
}

export function fetchTelemetry() {
  return request.get(API.adminTelemetry, { suppressError: true })
}

export function fetchAiLogs(params) {
  return request.get(API.adminAiLogs, { params: stripEmptyParams(params) })
}

export function exportAiLogs(params) {
  return request.get(API.adminAiLogsExport, {
    params: stripEmptyParams(params),
    responseType: 'blob',
    suppressError: true
  })
}

/* ==================== 反馈、用户与邀请码 ==================== */

export function fetchFeedbacks(params) {
  return request.get(API.adminFeedbacks, { params: stripEmptyParams(params) })
}

export function updateFeedback(id, data) {
  return request.patch(API.adminFeedbackById(id), data)
}

export function fetchUsers(params) {
  return request.get(API.adminUsers, { params: stripEmptyParams(params) })
}

export function updateUserStatus(id, status) {
  return request.patch(API.adminUserStatus(id), { status })
}

export function fetchInvites() {
  return request.get(API.adminInvites)
}

/* ==================== 图片四道关上传 ==================== */

export function uploadImage(file) {
  const formData = new FormData()
  formData.append('file', file)
  return request.post(API.adminUpload, formData)
}

/* ==================== 海岸生态观察点与讲解词 ==================== */

export function fetchSpots(params) {
  return request.get(API.adminSpots, { params: stripEmptyParams(params) })
}

export function createSpot(data) {
  return request.post(API.adminSpots, data)
}

export function updateSpot(id, data) {
  return request.put(API.adminSpotById(id), data)
}

export function updateSpotStatus(id, status) {
  return request.patch(API.adminSpotStatus(id), { status })
}

export function updateSpotSort(id, sortOrder) {
  return request.patch(API.adminSpotSort(id), { sortOrder })
}

export function deleteSpot(id) {
  return request.delete(API.adminSpotById(id), { suppressError: true })
}

export function fetchGuides(params) {
  return request.get(API.adminGuides, { params: stripEmptyParams(params) })
}

export function createGuide(data) {
  return request.post(API.adminGuides, data)
}

export function updateGuide(id, data) {
  return request.put(API.adminGuideById(id), data)
}

export function deleteGuide(id) {
  return request.delete(API.adminGuideById(id))
}

/* ==================== 物种图鉴与科普专栏 ==================== */

export function fetchSpecies(params) {
  return request.get(API.adminSpecies, { params: stripEmptyParams(params) })
}

export function createSpecies(data) {
  return request.post(API.adminSpecies, data)
}

export function updateSpecies(id, data) {
  return request.put(API.adminSpeciesById(id), data)
}

export function updateSpeciesStatus(id, status) {
  return request.patch(API.adminSpeciesStatus(id), { status })
}

export function updateSpeciesSort(id, sortOrder) {
  return request.patch(API.adminSpeciesSort(id), { sortOrder })
}

export function deleteSpecies(id) {
  return request.delete(API.adminSpeciesById(id), { suppressError: true })
}

export function fetchArticles(params) {
  return request.get(API.adminArticles, { params: stripEmptyParams(params) })
}

export function createArticle(data) {
  return request.post(API.adminArticles, data)
}

export function updateArticle(id, data) {
  return request.put(API.adminArticleById(id), data)
}

export function updateArticleStatus(id, status) {
  return request.patch(API.adminArticleStatus(id), { status })
}

export function deleteArticle(id) {
  return request.delete(API.adminArticleById(id))
}

/* ==================== GPS 打卡记录与 CSV 导出 ==================== */

export function fetchCheckins(params) {
  return request.get(API.adminCheckins, { params: stripEmptyParams(params) })
}

export function exportCheckins(params) {
  return request.get(API.adminCheckinsExport, {
    params: stripEmptyParams(params),
    responseType: 'blob',
    suppressError: true
  })
}

/* ==================== AI 完整问答质检 ==================== */

export function fetchChatLogs(params) {
  return request.get(API.adminChatLogs, { params: stripEmptyParams(params) })
}

export function fetchChatLogDetail(id) {
  return request.get(API.adminChatLogById(id))
}

export function markChatLogBad(id, data) {
  return request.patch(API.adminChatLogBad(id), data)
}
