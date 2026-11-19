<template>
	<view class="privacy-popup-mask" v-if="visible" @touchmove.stop.prevent>
		<view class="privacy-popup-card">
			<view class="popup-header">
				<view class="popup-icon">🛡️</view>
				<view class="popup-title">欢迎使用观海识物</view>
			</view>
			<view class="popup-content">
				<text class="content-text">
					感谢您信任并使用“观海识物”！为向您提供拍照识物、AI问答、物种收藏与历史同步等核心功能，在您主动使用相关功能时，我们会向您申请相机、相册读取及网络访问权限，并严格保护您的账号与隐私数据安全。
				</text>
				<view class="link-paragraph">
					请您在使用前仔细阅读并充分理解
					<text class="popup-link" @click="handleOpenTerms">《用户服务协议》</text>
					与
					<text class="popup-link" @click="handleOpenPrivacy">《隐私政策》</text>
					各条款。点击“同意并继续”即表示您已阅读并同意上述协议。
				</view>
			</view>
			<view class="popup-actions">
				<view class="btn btn-refuse" @click="handleRefuse">暂不同意</view>
				<view class="btn btn-agree" @click="handleAgree">同意并继续</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { ROUTES } from '@/config/routes.js'
	import { KEYS, read, write } from '@/utils/storage.js'
	import { go } from '@/utils/router.js'

	export default {
		name: 'PrivacyPopup',
		emits: ['agree', 'refuse'],
		data() {
			return {
				visible: false
			}
		},
		mounted() {
			this.checkAgreement()
		},
		methods: {
			checkAgreement() {
				const agreed = read(KEYS.PRIVACY_AGREED, '')
				this.visible = agreed !== '1'
			},
			handleOpenTerms() {
				go(ROUTES.TERMS)
			},
			handleOpenPrivacy() {
				go(ROUTES.PRIVACY)
			},
			handleAgree() {
				write(KEYS.PRIVACY_AGREED, '1')
				this.visible = false
				this.$emit('agree')
			},
			handleRefuse() {
				uni.showToast({
					title: '需同意隐私政策后方可使用完整功能',
					icon: 'none'
				})
				this.$emit('refuse')
			}
		}
	}
</script>

<style scoped>
	.privacy-popup-mask {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		left: 0;
		z-index: 999;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 48rpx;
		background-color: rgba(10, 25, 38, 0.65);
		backdrop-filter: blur(4px);
	}

	.privacy-popup-card {
		width: 100%;
		max-width: 620rpx;
		padding: 40rpx 36rpx 36rpx;
		background-color: var(--cxk-surface-elevated, #ffffff);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 32rpx;
		box-shadow: var(--cxk-surface-shadow, 0 16rpx 48rpx rgba(10, 35, 55, 0.22));
		box-sizing: border-box;
	}

	.popup-header {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.popup-icon {
		font-size: 56rpx;
		margin-bottom: 12rpx;
	}

	.popup-title {
		font-size: 34rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		letter-spacing: 1rpx;
	}

	.popup-content {
		margin-top: 24rpx;
		max-height: 480rpx;
		overflow-y: auto;
	}

	.content-text {
		font-size: 26rpx;
		line-height: 1.68;
		color: var(--cxk-text-sub, #3b5978);
		text-align: justify;
	}

	.link-paragraph {
		margin-top: 16rpx;
		font-size: 24rpx;
		line-height: 1.6;
		color: var(--cxk-text-muted, #647d96);
	}

	.popup-link {
		color: var(--cxk-accent, #0e7490);
		font-weight: 600;
	}

	.popup-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 36rpx;
		gap: 20rpx;
	}

	.btn {
		flex: 1;
		height: 84rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		border-radius: 42rpx;
		font-size: 28rpx;
		font-weight: 600;
		box-sizing: border-box;
	}

	.btn-refuse {
		background-color: var(--cxk-surface-sub, #f0f8fb);
		color: var(--cxk-text-sub, #3b5978);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
	}

	.btn-agree {
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		color: #FFFFFF;
		box-shadow: 0 8rpx 20rpx rgba(14, 140, 158, 0.28);
	}
</style>
