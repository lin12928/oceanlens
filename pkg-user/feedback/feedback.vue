<template>
	<view class="feedback-page">
		<CxkNavbar title="意见反馈" theme="dark" />

		<view class="content">
			<view class="form-card">
				<view class="field-title">反馈类型</view>
				<view class="capsule-group">
					<view
						class="capsule-item"
						v-for="item in typeOptions"
						:key="item.value"
						:class="{ active: currentType === item.value }"
						@click="currentType = item.value"
					>
						{{ item.label }}
					</view>
				</view>

				<view class="field-title content-title">
					<text>反馈内容</text>
					<text class="count-badge" :class="{ 'is-limit': content.length >= 500 }">
						{{ content.length }} / 500
					</text>
				</view>
				<view class="textarea-wrap">
					<textarea
						class="content-input"
						v-model="content"
						placeholder="请详细描述您遇到的问题或宝贵建议（不少于 5 个字）…"
						:maxlength="500"
						auto-height
					/>
				</view>
				<view class="field-error" v-if="contentError">{{ contentError }}</view>

				<view class="field-title contact-title">联系方式（选填）</view>
				<view class="input-wrap">
					<input
						class="contact-input"
						type="text"
						v-model="contact"
						placeholder="微信号 / 手机号 / 邮箱，便于我们向您反馈处理进展"
						maxlength="100"
					/>
				</view>

				<view
					class="submit-btn"
					:class="{ 'is-loading': submitting }"
					@click="handleSubmit"
				>
					<text class="submit-text">{{ submitting ? '提交中…' : '提交反馈' }}</text>
				</view>
			</view>

			<view class="note-card">
				<text class="note-icon">💡</text>
				<text class="note-text">
					感谢您对观海识物应用的支持！我们将认真查阅每一条建议，持续完善物种数据库与算法模型。
				</text>
			</view>
		</view>
	</view>
</template>

<script>
	import { submitFeedback } from '@/api/user.js'
	import { back } from '@/utils/router.js'
	import { toast, toastError } from '@/utils/toast.js'
	import { useSettingsStore } from '@/stores/settings.js'

	export default {
		name: 'FeedbackPage',
		setup() {
			return { settingsStore: useSettingsStore() }
		},
		onShow() {
			this.settingsStore.applyToDom()
		},
		data() {
			return {
				typeOptions: [
					{ value: 'suggestion', label: '功能建议' },
					{ value: 'data', label: '物种资料纠错' },
					{ value: 'bug', label: '故障反馈' },
					{ value: 'other', label: '其他' }
				],
				currentType: 'suggestion',
				content: '',
				contact: '',
				submitting: false,
				contentError: '',
				backTimer: null
			}
		},
		watch: {
			content() {
				if (this.contentError && this.content.trim().length >= 5) {
					this.contentError = ''
				}
			}
		},
		onUnload() {
			if (this.backTimer) {
				clearTimeout(this.backTimer)
				this.backTimer = null
			}
		},
		methods: {
			async handleSubmit() {
				if (this.submitting) return

				const trimmed = this.content.trim()
				if (!trimmed) {
					this.contentError = '请输入反馈内容'
					toastError('请输入反馈内容')
					return
				}
				if (trimmed.length < 5) {
					this.contentError = '反馈内容不少于 5 个字'
					toastError('反馈内容不少于 5 个字')
					return
				}
				this.contentError = ''

				this.submitting = true
				try {
					await submitFeedback({
						type: this.currentType,
						content: trimmed,
						contact: this.contact.trim()
					})
					toast('感谢您的反馈！', 'success')
					this.content = ''
					this.contact = ''
					this.backTimer = setTimeout(() => {
						this.backTimer = null
						back()
					}, 1200)
				} catch (e) {
					this.submitting = false
					toastError((e && e.message) || '提交失败，请重试')
				}
			}
		}
	}
</script>

<style scoped>
	.feedback-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
	}

	.content {
		padding: 24rpx 32rpx 60rpx;
	}

	.form-card {
		padding: 32rpx 28rpx;
		background-color: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 28rpx;
		box-shadow: var(--cxk-surface-shadow, 0 4rpx 18rpx rgba(20, 48, 74, 0.04));
	}

	.field-title {
		font-size: 28rpx;
		font-weight: 600;
		color: var(--cxk-text-main, #0f2942);
		margin-bottom: 16rpx;
	}

	.capsule-group {
		display: flex;
		flex-wrap: wrap;
		gap: 16rpx;
		margin-bottom: 28rpx;
	}

	.capsule-item {
		padding: 14rpx 26rpx;
		background-color: var(--cxk-chip-bg, rgba(255, 255, 255, 0.9));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
		color: var(--cxk-chip-text, #0f2942);
		font-size: 24rpx;
		font-weight: 500;
		border-radius: 32rpx;
		transition: all 0.2s ease;
	}

	.capsule-item.active {
		background: var(--cxk-chip-active-bg, linear-gradient(135deg, #0e7490 0%, #0284c7 100%));
		border-color: transparent;
		color: var(--cxk-chip-active-text, #ffffff);
		font-weight: 600;
		box-shadow: 0 4rpx 12rpx rgba(14, 140, 158, 0.25);
	}

	.content-title {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.count-badge {
		font-size: 22rpx;
		color: var(--cxk-text-muted, #647d96);
		font-weight: normal;
	}

	.count-badge.is-limit {
		color: #E65A4B;
	}

	.textarea-wrap {
		background-color: var(--cxk-input-bg, #f4f9fc);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 20rpx;
		padding: 20rpx 24rpx;
		min-height: 220rpx;
		box-sizing: border-box;
	}

	.content-input {
		width: 100%;
		font-size: 26rpx;
		line-height: 1.6;
		color: var(--cxk-text-main, #0f2942);
		min-height: 180rpx;
	}

	.field-error {
		margin-top: 10rpx;
		font-size: 22rpx;
		color: #E65A4B;
	}

	.contact-title {
		margin-top: 30rpx;
	}

	.input-wrap {
		background-color: var(--cxk-input-bg, #f4f9fc);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 20rpx;
		padding: 0 24rpx;
		height: 84rpx;
		display: flex;
		align-items: center;
		box-sizing: border-box;
	}

	.contact-input {
		width: 100%;
		font-size: 26rpx;
		color: var(--cxk-text-main, #0f2942);
	}

	.submit-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 90rpx;
		margin-top: 36rpx;
		border-radius: 45rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		box-shadow: 0 10rpx 24rpx rgba(14, 140, 158, 0.28);
	}

	.submit-btn.is-loading {
		opacity: 0.7;
	}

	.submit-text {
		font-size: 30rpx;
		font-weight: 600;
		color: #FFFFFF;
		letter-spacing: 2rpx;
	}

	.note-card {
		display: flex;
		align-items: flex-start;
		margin-top: 24rpx;
		padding: 20rpx 24rpx;
		background-color: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 20rpx;
	}

	.note-icon {
		margin-right: 14rpx;
		font-size: 26rpx;
		line-height: 1.4;
	}

	.note-text {
		flex: 1;
		font-size: 22rpx;
		line-height: 1.6;
		color: var(--cxk-text-sub, #3b5978);
	}
</style>
