// 微实验 01 · Haversine 地理围栏：一个参数顺序写反，距离能差出上万公里。
// 对应源码：server/lib/geo.js（WP18b 新增）。零依赖、不连库、不联网。
// 跑法：node labs-v3/01-haversine.mjs

const EARTH_R = 6371000 // 地球平均半径（米），后端 geo.js 用的是同一个常数
const RADIUS_M = 500 // 打卡半径，对应 server/.env 的 CHECKIN_RADIUS_M

const toRad = (deg) => (deg * Math.PI) / 180

/** 球面距离：参数顺序必须是 (lat1, lng1, lat2, lng2)，返回四舍五入的整数米。 */
function haversine(lat1, lng1, lat2, lng2) {
	const dLat = toRad(lat2 - lat1)
	const dLng = toRad(lng2 - lng1)
	const a =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
	return Math.round(2 * EARTH_R * Math.asin(Math.sqrt(a)))
}

// 泉州洛阳桥观察点，和站在桥头约 50 米开外的一位游客
const spot = { lat: 24.957, lng: 118.674 }
const visitor = { lat: 24.95745, lng: 118.6742 }

const asMeters = (n) => `${n.toLocaleString('en-US')} 米`

export default async function run() {
	const checks = []
	const record = (name, ok, detail) => {
		checks.push({ name, ok, detail })
		console.log(`  [${ok ? 'PASS' : 'FAIL'}] ${name} -> ${detail}`)
	}

	console.log('【微实验 01】Haversine 地理围栏：一个参数顺序，差出上万公里')
	console.log('-'.repeat(70))

	// 1) 自己到自己的距离必须是 0，这是最便宜的自测
	const zero = haversine(spot.lat, spot.lng, spot.lat, spot.lng)
	record('同一点自算距离', zero === 0, asMeters(zero))

	// 2) 参数顺序正确：人就在围栏里
	const right = haversine(spot.lat, spot.lng, visitor.lat, visitor.lng)
	record('正确顺序 (lat,lng)', right > 10 && right < 200, `${asMeters(right)}，约 50 米`)

	// 3) 参数顺序反了：把经度当纬度塞进去，GPS 当场飞到千里之外
	const swapped = haversine(spot.lat, spot.lng, visitor.lng, visitor.lat)
	record('反传顺序 (lng,lat)', swapped > 1_000_000, asMeters(swapped))

	console.log(`\n  同一趟打卡，顺序一换，距离被放大 ${Math.round(swapped / right)} 倍。`)
	console.log('  后端只会认为“你离观察点很远”，游客永远打不上卡。\n')

	// 4) 半径围栏：后端只信自己算出来的米数，前端传来的 distance 一律不采信
	const gate = (meters) => (meters <= RADIUS_M ? { code: 200, within: true } : { code: 400, within: false })
	const near = gate(right)
	const far = gate(swapped)
	record(`半径 ${RADIUS_M} 米 · 正确顺序`, near.within && near.code === 200, `HTTP ${near.code}，允许打卡`)
	record(`半径 ${RADIUS_M} 米 · 反传顺序`, !far.within && far.code === 400, `HTTP ${far.code}，超半径拒绝`)

	console.log('\n  试着改坏一行：把 haversine 的两个入参对调，')
	console.log('  第 2 条立刻从 PASS 变成 FAIL —— 这就是上线前必须跑微实验的原因。')
	return checks
}

// 直接 `node labs-v3/01-haversine.mjs` 时自己跑一遍；被 run.mjs 导入时只导出 run
if (import.meta.filename === process.argv[1]) await run()
