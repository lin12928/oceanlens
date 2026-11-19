<template>
	<view class="iucn-badge" :class="['iucn-' + size, 'iucn-tone-' + resolved.tone]" :style="{ backgroundColor: resolved.bg, color: resolved.fg, borderColor: resolved.border }">
		<text class="iucn-text">{{ resolved.text }}</text>
	</view>
</template>

<script>
	/**
	 * IUCN 保护等级色标徽章。
	 *
	 * 两种入参：
	 *   - 新字段 code（CR/EN/VU/NT/LC/DD/NE）+ 可选 label；
	 *   - 旧字段 protectionLevel，例如 '无危 LC'、'濒危 EN'、'国家二级保护'。
	 * 旧字符串里能认出 IUCN 等级的按等级上色，认不出的统一走灰蓝色 DD/NE 样式，
	 * 但文案仍显示原始字符串，保证老数据不会显示成空白。
	 */

	const LEVELS = {
		CR: { label: '极危', bg: '#D92D20', fg: '#FFFFFF', border: '#D92D20', tone: 'danger' },
		EN: { label: '濒危', bg: '#F04438', fg: '#FFFFFF', border: '#F04438', tone: 'danger' },
		VU: { label: '易危', bg: '#F79009', fg: '#FFFFFF', border: '#F79009', tone: 'warning' },
		NT: { label: '近危', bg: '#669F2A', fg: '#FFFFFF', border: '#669F2A', tone: 'caution' },
		LC: { label: '无危', bg: '#12B76A', fg: '#FFFFFF', border: '#12B76A', tone: 'success' },
		DD: { label: '数据缺乏', bg: '#627D98', fg: '#FFFFFF', border: '#627D98', tone: 'neutral' },
		NE: { label: '未评估', bg: '#627D98', fg: '#FFFFFF', border: '#627D98', tone: 'neutral' }
	}

	/** 从旧版保护等级字符串里认出 IUCN 等级代码 */
	const LEGACY = [
		{ code: 'CR', re: /极危|CR\b/i },
		{ code: 'EN', re: /濒危|EN\b/i },
		{ code: 'VU', re: /易危|VU\b/i },
		{ code: 'NT', re: /近危|NT\b/i },
		{ code: 'LC', re: /无危|低危|LC\b/i },
		{ code: 'DD', re: /数据缺乏|DD\b/i },
		{ code: 'NE', re: /未评估|NE\b/i }
	]

	export default {
		name: 'IucnBadge',
		props: {
			code: { type: String, default: '' },
			label: { type: String, default: '' },
			size: { type: String, default: 'sm' },
			protectionLevel: { type: String, default: '' }
		},
		computed: {
			resolved() {
				let code = String(this.code || '').toUpperCase().trim()
				let text = ''

				if (!code && this.protectionLevel) {
					const raw = String(this.protectionLevel)
					const hit = LEGACY.find((item) => item.re.test(raw))
					if (hit) {
						code = hit.code
					} else {
						// 例如"国家二级保护"：认不出 IUCN 等级，按弱提示样式显示原文（跟随主题芯片色）
						return {
							text: raw,
							bg: 'var(--cxk-chip-bg, #EDF2F7)',
							fg: 'var(--cxk-chip-text, #627D98)',
							border: 'var(--cxk-chip-border, #D9E2EC)',
							tone: 'neutral'
						}
					}
				}

				if (!LEVELS[code]) code = 'NE'
				const level = LEVELS[code]
				const name = this.label || level.label
				text = name ? code + ' · ' + name : code
				return { text: text, bg: level.bg, fg: level.fg, border: level.border, tone: level.tone }
			}
		}
	}
</script>

<style scoped>
	.iucn-badge {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 999rpx;
		border-width: 1rpx;
		border-style: solid;
		line-height: 1;
		white-space: nowrap;
	}

	.iucn-sm {
		height: 34rpx;
		padding: 0 14rpx;
		font-size: 20rpx;
	}

	.iucn-md {
		height: 44rpx;
		padding: 0 20rpx;
		font-size: 24rpx;
	}

	.iucn-text {
		line-height: 1;
		font-weight: 600;
		letter-spacing: 0.5rpx;
	}
</style>
