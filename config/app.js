/**
 * 应用级常量。
 * 页面、组件、接口层统一从这里取值，避免学号、版本、接口前缀散落各处。
 */
export const APP_INFO = {
	name: '海洋生物识别',
	version: '1.0.0',
	author: '陈宏毅',
	studentId: '2502580009'
}

/**
 * 认证实现：
 * - 'local'：本地 mock，打开就能跑，适合课堂演示；
 * - 'http' ：走 /api（需要先启动 server/，见 README）。
 */
export const AUTH_MODE = 'local'

/** HTTP 模式下所有接口的统一前缀 */
export const API_BASE = '/api'

/** 登录态有效期（7 天），mock 与后端保持一致 */
export const TOKEN_TTL = 7 * 24 * 60 * 60 * 1000

export const HOME_PAGE = '/pages/index/index'
export const AUTH_PAGE = '/pages/login/login'
export const REGISTER_PAGE = '/pages/register/register'
export const PROFILE_PAGE = '/pages/profile/profile'

/** 演示账号：首次启动自动写入本地用户表，方便课堂演示与截图 */
export const DEMO_ACCOUNT = {
	username: '2502580009',
	password: 'cxk123456'
}
