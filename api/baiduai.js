/**
 * 百度云 AI 图像识别封装（第6周）
 * -----------------------------------------------------------
 * 本项目使用「动物识别」API 识别海洋生物物种
 *   文档：https://ai.baidu.com/tech/imagerecognition/animal
 *   接口：https://aip.baidubce.com/rest/2.0/image-classify/v1/animal
 *
 * 使用前：
 *   1. 在百度云控制台创建「图像识别」应用，勾选「动物识别」
 *   2. 获取 API Key 与 Secret Key，填入下方常量
 *   3. 识别属于 AI 功能，不走 mock：填好上面两个常量即可直接调用
 *
 * 对接流程（与 OCR 文字识别完全一致）：
 *   获取 AccessToken -> 图片转 Base64 -> POST 请求 -> 解析返回 JSON
 * -----------------------------------------------------------
 */

// TODO：替换为你自己的密钥（切勿上传到公开仓库）
const API_KEY = '8quj46k6DE5fTERH2dxsEC00'
const SECRET_KEY = 'ZcXQT9oPh2uEdqH67muPzEhGUxULS4Xo'

// 动物识别接口地址与 AccessToken 换取地址
// H5 端浏览器有跨域（CORS）限制，百度接口不允许跨域访问，
// 改为请求同源的相对路径，由 devServer 代理转发到百度
// （代理配置见 manifest.json 的 h5.devServer.proxy，npm/HBuilderX 通用）
// #ifdef H5
const ANIMAL_URL = '/rest/2.0/image-classify/v1/animal'
const TOKEN_URL = '/oauth/2.0/token'
// #endif
// 小程序 / App 端无跨域限制，保持直连
// #ifndef H5
const ANIMAL_URL = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/animal'

// AccessToken 换取地址
const TOKEN_URL = 'https://aip.baidubce.com/oauth/2.0/token'
// #endif

/**
 * 获取 AccessToken
 * - token 有效期 30 天，缓存到本地，25 天内直接复用
 * - 避免每次识别都发起一次网络请求换取 token
 * @returns {Promise<string>} accessToken
 */
function getAccessToken() {
  return new Promise((resolve, reject) => {
    // 1. 优先读本地缓存
    const cached = uni.getStorageSync('baidu_access_token')
    const cachedTime = uni.getStorageSync('baidu_token_time')
    const validMs = 25 * 24 * 3600 * 1000 // 25 天
    if (cached && cachedTime && Date.now() - cachedTime < validMs) {
      resolve(cached)
      return
    }

    // 2. 缓存失效，重新请求
    uni.request({
      url: TOKEN_URL,
      method: 'POST',
      data: {
        grant_type: 'client_credentials',
        client_id: API_KEY,
        client_secret: SECRET_KEY
      },
      header: { 'Content-Type': 'application/x-www-form-urlencoded' },
      success: (res) => {
        const token = res.data && res.data.access_token
        if (!token) {
          reject(new Error('获取 token 失败'))
          return
        }
        uni.setStorageSync('baidu_access_token', token)
        uni.setStorageSync('baidu_token_time', Date.now())
        resolve(token)
      },
      fail: (err) => reject(err)
    })
  })
}

/**
 * 图片转 Base64
 * - 小程序端：getFileSystemManager().readFile
 * - H5 端：FileReader（getFileSystemManager 不支持）
 * @param {string} filePath 图片临时路径
 * @returns {Promise<string>} 不含 data:前缀的 base64 字符串
 */
function fileToBase64(filePath) {
  return new Promise((resolve, reject) => {
    // #ifdef MP
    uni.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (res) => resolve(res.data),
      fail: (err) => reject(err)
    })
    // #endif

    // #ifdef H5
    const xhr = new XMLHttpRequest()
    xhr.open('GET', filePath, true)
    xhr.responseType = 'blob'
    xhr.onload = () => {
      const reader = new FileReader()
      reader.onloadend = () => {
        // 去掉 "data:image/xxx;base64," 前缀
        const arr = String(reader.result).split(',')
        resolve(arr[arr.length - 1])
      }
      reader.onerror = (err) => reject(err)
      reader.readAsDataURL(xhr.response)
    }
    xhr.onerror = (err) => reject(err)
    xhr.send()
    // #endif
  })
}

/**
 * 动物识别
 * @param {string} imagePath 图片临时路径
 * @returns {Promise<{results: Array, raw: Object}>}
 *   results: [{ name, score }] score 为百分比字符串，如 "95.3"
 *   raw: 接口原始返回（排查问题用）
 */
async function recognize(imagePath) {
  // 1. 拿 token
  const token = await getAccessToken()
  // 2. 图片转 base64
  const base64 = await fileToBase64(imagePath)
  // 3. 调识别接口
  const res = await new Promise((resolve, reject) => {
    uni.request({
      url: `${ANIMAL_URL}?access_token=${token}`,
      method: 'POST',
      header: { 'Content-Type': 'application/x-www-form-urlencoded' },
      data: {
        image: base64,
        top_num: 5,     // 返回前 5 个候选
        baike_num: 3    // 返回百科信息条数（可选）
      },
      success: resolve,
      fail: reject
    })
  })

  // 4. 解析返回：result 数组 -> [{ name, score }]
  const list = (res.data && res.data.result) || []
  const results = list.map((item) => ({
    name: item.name,
    score: (item.score * 100).toFixed(1) // 0.9532 -> "95.3"
  }))

  return { results, raw: res.data }
}

export default {
  getAccessToken,
  fileToBase64,
  recognize
}
