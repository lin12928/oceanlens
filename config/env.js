/**
 * 端相关配置：服务端地址与接口前缀。
 *
 * H5：接口走同源 `/api` —— 本地开发由 manifest.json 的 devServer 代理转发到
 *     127.0.0.1:3000，部署到云服务器后前端与后端同源。
 * App / 小程序：没有同源概念，直连云服务器。
 */
export const SERVER_ORIGIN = 'http://220.160.32.132:3000'

// #ifdef H5
export const API_BASE = '/api'
// #endif

// #ifndef H5
export const API_BASE = SERVER_ORIGIN + '/api'
// #endif
