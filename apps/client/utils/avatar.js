/**
 * 预设头像。
 * avatar 存 presets 的 id（如 preset:dolphin）；空值 / 未知值回退到默认海豚。
 * 以后要支持上传时，这里可以扩展 image data URL。
 */
export const AVATARS = [
	{ id: 'preset:dolphin', emoji: '🐬', bg: '#E7F4F7', name: '海豚' },
	{ id: 'preset:whale', emoji: '🐋', bg: '#E8F0FF', name: '蓝鲸' },
	{ id: 'preset:turtle', emoji: '🐢', bg: '#EAF7EC', name: '海龟' },
	{ id: 'preset:octopus', emoji: '🐙', bg: '#FFF0F3', name: '章鱼' },
	{ id: 'preset:shark', emoji: '🦈', bg: '#EEF2F5', name: '鲨鱼' },
	{ id: 'preset:penguin', emoji: '🐧', bg: '#F3F0FF', name: '企鹅' }
]

const DEFAULT_AVATAR = AVATARS[0]

export function resolveAvatar(value) {
	if (!value) return DEFAULT_AVATAR
	if (String(value).indexOf('data:image/') === 0) {
		return { id: 'custom', emoji: '', bg: '#EAF4F6', image: value, name: '自定义' }
	}
	const preset = AVATARS.find((item) => item.id === value)
	return preset || DEFAULT_AVATAR
}
