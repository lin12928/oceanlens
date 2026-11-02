/**
 * 统一的轻提示，避免每个页面各写一遍 showToast 参数。
 */
export function toast(title, icon = 'none', duration = 1800) {
	if (!title) return
	uni.showToast({
		title: String(title),
		icon: icon,
		duration: duration
	})
}

export function toastSuccess(title) {
	toast(title, 'success')
}

export function toastError(title) {
	toast(title, 'none', 2200)
}
