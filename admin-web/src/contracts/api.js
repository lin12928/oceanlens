/**
 * 管理端与后端统一接口路径常量（均相对 VITE_API_BASE=/api）。
 * 100% 对齐《实训 v3.0 高标准升级方案与接口契约》第四节。
 */
export const API = {
  // 健康检查
  health: '/health',

  // A. 管理员认证与账号安全
  adminLogin: '/admin/login',
  adminMe: '/admin/me',
  adminLogout: '/admin/logout',
  adminPassword: '/admin/me/password',

  // 运营总览与 AI 遥测监控
  adminOverview: '/admin/overview',
  adminTelemetry: '/admin/telemetry',
  adminAiLogs: '/admin/ai-logs',
  adminAiLogsExport: '/admin/ai-logs/export',

  // 意见反馈与用户/邀请码风控
  adminFeedbacks: '/admin/feedbacks',
  adminFeedbackById: (id) => `/admin/feedbacks/${id}`,
  adminUsers: '/admin/users',
  adminUserStatus: (id) => `/admin/users/${encodeURIComponent(id)}/status`,
  adminInvites: '/admin/invites',

  // B/C. 四道关上传与海岸生态 CMS
  adminUpload: '/admin/upload',

  adminSpots: '/admin/spots',
  adminSpotById: (id) => `/admin/spots/${id}`,
  adminSpotStatus: (id) => `/admin/spots/${id}/status`,
  adminSpotSort: (id) => `/admin/spots/${id}/sort`,

  adminGuides: '/admin/guides',
  adminGuideById: (id) => `/admin/guides/${id}`,

  adminSpecies: '/admin/species',
  adminSpeciesById: (id) => `/admin/species/${id}`,
  adminSpeciesStatus: (id) => `/admin/species/${id}/status`,
  adminSpeciesSort: (id) => `/admin/species/${id}/sort`,

  adminArticles: '/admin/articles',
  adminArticleById: (id) => `/admin/articles/${id}`,
  adminArticleStatus: (id) => `/admin/articles/${id}/status`,

  // GPS 打卡记录与 CSV 安全导出
  adminCheckins: '/admin/checkins',
  adminCheckinsExport: '/admin/checkins/export',

  // AI 完整问答质检日志
  adminChatLogs: '/admin/chat-logs',
  adminChatLogById: (id) => `/admin/chat-logs/${id}`,
  adminChatLogBad: (id) => `/admin/chat-logs/${id}/bad`
}
