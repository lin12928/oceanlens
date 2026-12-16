<template>
	<view class="security-page">
		<CxkNavbar title="账号安全" theme="dark" />

		<view class="content">
			<view class="account-card">
				<view class="account-avatar">{{ avatarEmoji }}</view>
				<view class="account-main">
					<view class="account-name">{{ user.nickname || '海洋探索者' }}</view>
					<view class="account-sub">账号 {{ user.username || '-' }} · 学号 {{ user.studentId || '-' }}</view>
					<view class="account-sub">注册于 {{ createdText }}</view>
				</view>
			</view>

			<view class="form-card">
				<view class="form-title">修改密码</view>
				<view class="form-tip">修改成功后旧登录会全部失效，需要重新登录。</view>

				<AuthField label="当前密码" v-model="formData.oldPassword" placeholder="请输入当前密码" password
					:visible="showOld" @update:visible="showOld = $event" :error="errors.oldPassword"
					:maxlength="20" confirm-type="next" />

				<AuthField label="新密码" v-model="formData.newPassword" placeholder="6–20 位，含字母和数字" password
					:visible="showNew" @update:visible="showNew = $event" :error="errors.newPassword"
					:maxlength="20" confirm-type="next" />

				<AuthField label="确认新密码" v-model="formData.confirm" placeholder="再次输入新密码" password
					:visible="showConfirm" @update:visible="showConfirm = $event" :error="errors.confirm"
					:maxlength="20" confirm-type="done" @confirm="handleSubmit" />

				<view class="submit-btn" :class="{ 'is-loading': submitting }" @click="handleSubmit">
					<text class="submit-text">{{ submitting ? '提交中…' : '修改密码' }}</text>
				</view>
			</view>

			<view class="danger-card">
				<view class="danger-title">危险操作 · 注销账号</view>
				<view class="danger-tip">
					注销后，您的账号资料、收藏记录与识别历史将被永久清除且无法恢复。
				</view>

				<view v-if="!showDeleteBox">
					<view class="btn-open-delete" @click="showDeleteBox = true">
						注销当前账号
					</view>
				</view>
				<view v-else class="delete-box">
					<AuthField
						label="当前密码"
						v-model="deletePassword"
						placeholder="请输入当前密码以确认注销"
						password
						:visible="showDeletePwd"
						@update:visible="showDeletePwd = $event"
						:error="deleteError"
						:maxlength="20"
						confirm-type="done"
						@confirm="handleConfirmDelete"
					/>
					<view class="delete-actions">
						<view class="delete-btn-cancel" @click="cancelDelete">取消</view>
						<view
							class="delete-btn-confirm"
							:class="{ 'is-loading': deleting }"
							@click="handleConfirmDelete"
						>
							{{ deleting ? '注销中…' : '确认注销' }}
						</view>
					</view>
				</view>
			</view>

			<view class="note-card">
				<text class="note-icon">🔐</text>
				<text class="note-text">密码只保存为 scrypt 散列，服务端不会保存明文。</text>
			</view>
		</view>
	</view>
</template>

<script>
	import { ROUTES } from '@/config/routes.js'
	import { useUserStore } from '@/stores/user.js'
	import { useSettingsStore } from '@/stores/settings.js'
	import { redirect } from '@/utils/router.js'
	import { isPassword, hasLetterAndDigit } from '@/utils/validate.js'
	import { toast, toastError } from '@/utils/toast.js'
	import { resolveAvatar } from '@/utils/avatar.js'
	import { deleteAccount } from '@/api/user.js'
	import { dropLocalFavorites } from '@/utils/favorites.js'
	import { dropLocalHistory } from '@/utils/recognitions.js'

	export default {
		setup() {
			return {
				userStore: useUserStore(),
				settingsStore: useSettingsStore()
			}
		},
		data() {
			return {
				formData: {
					oldPassword: '',
					newPassword: '',
					confirm: ''
				},
				showOld: false,
				showNew: false,
				showConfirm: false,
				submitting: false,
				errors: {},
				showDeleteBox: false,
				deletePassword: '',
				showDeletePwd: false,
				deleteError: '',
				deleting: false,
				deleteTimer: null
			}
		},
		computed: {
			user() {
				return this.userStore.userInfo || {}
			},
			avatarEmoji() {
				return resolveAvatar(this.user.avatar).emoji
			},
			createdText() {
				const createdAt = this.user.createdAt
				if (!createdAt) return '未知'
				const date = new Date(createdAt)
				const pad = (n) => (n < 10 ? '0' + n : '' + n)
				return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
			}
		},
		watch: {
			formData: {
				deep: true,
				handler() {
					if (Object.keys(this.errors).length) this.errors = {}
				}
			},
			deletePassword() {
				if (this.deleteError) this.deleteError = ''
			}
		},
		async onLoad() {
			if (!this.userStore.isLogin) {
				await this.userStore.restore()
			}
			if (!this.userStore.isLogin) {
				redirect(ROUTES.LOGIN + '?redirect=' + encodeURIComponent(ROUTES.PROFILE))
			}
		},
		onShow() {
			this.settingsStore.applyToDom()
		},
		onUnload() {
			if (this.deleteTimer) {
				clearTimeout(this.deleteTimer)
				this.deleteTimer = null
			}
		},
		methods: {
			validate() {
				const errors = {}
				if (!this.formData.oldPassword) {
					errors.oldPassword = '请输入当前密码'
				}
				if (!this.formData.newPassword) {
					errors.newPassword = '请输入新密码'
				} else if (!isPassword(this.formData.newPassword) || !hasLetterAndDigit(this.formData.newPassword)) {
					errors.newPassword = '新密码为 6–20 位，且同时包含字母和数字'
				} else if (this.formData.newPassword === this.formData.oldPassword) {
					errors.newPassword = '新密码不能与当前密码相同'
				}
				if (!this.formData.confirm) {
					errors.confirm = '请再次输入新密码'
				} else if (this.formData.confirm !== this.formData.newPassword) {
					errors.confirm = '两次输入的新密码不一致'
				}
				this.errors = errors
				return Object.keys(errors).length === 0
			},
			async handleSubmit() {
				if (this.submitting) return
				if (!this.validate()) {
					toastError(Object.values(this.errors)[0])
					return
				}

				this.submitting = true
				try {
					await this.userStore.changePassword(this.formData.oldPassword, this.formData.newPassword)
					uni.showModal({
						title: '密码已修改',
						content: '请使用新密码重新登录。',
						showCancel: false,
						confirmText: '去登录',
						success: () => {
							redirect(ROUTES.LOGIN)
						}
					})
				} catch (e) {
					this.submitting = false
					if (e && e.code === 1003) {
						this.errors = { oldPassword: '当前密码不正确' }
						toastError('当前密码不正确')
					} else {
						toastError((e && e.message) || '修改失败，请重试')
					}
				}
			},
			cancelDelete() {
				this.showDeleteBox = false
				this.deletePassword = ''
				this.deleteError = ''
			},
			async handleConfirmDelete() {
				if (this.deleting) return
				const pwd = this.deletePassword.trim()
				if (!pwd) {
					this.deleteError = '请输入当前密码'
					toastError('请输入当前密码')
					return
				}
				this.deleteError = ''

				uni.showModal({
					title: '确认注销账号？',
					content: '注销后，您的账号资料、收藏记录与识别历史将被永久清除且无法恢复。确定继续吗？',
					confirmText: '确认注销',
					confirmColor: '#E65A4B',
					cancelText: '再想想',
					success: async (modalRes) => {
						if (!modalRes.confirm) return

						this.deleting = true
						try {
							const uid = this.userStore.userInfo && this.userStore.userInfo.id ? this.userStore.userInfo.id : ''
							await deleteAccount(pwd)

							if (uid) {
								dropLocalFavorites(uid)
								dropLocalHistory(uid)
							}
							this.userStore.clearSession()
							toast('账号已注销', 'success')

							this.deleteTimer = setTimeout(() => {
								this.deleteTimer = null
								redirect(ROUTES.HOME)
							}, 800)
						} catch (e) {
							this.deleting = false
							if (e && e.code === 1003) {
								this.deleteError = '当前密码不正确'
								toastError('当前密码不正确')
							} else {
								toastError((e && e.message) || '注销失败，请重试')
							}
						}
					}
				})
			}
		}
	}
</script>

<style scoped>
	.security-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
	}

	.content {
		padding: 28rpx 32rpx 60rpx;
	}

	.account-card {
		display: flex;
		align-items: center;
		padding: 28rpx;
		background: var(--cxk-hero-bg, linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 28rpx;
		box-shadow: var(--cxk-surface-shadow, 0 12rpx 30rpx rgba(14, 140, 158, 0.18));
	}

	.account-avatar {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 96rpx;
		height: 96rpx;
		margin-right: 22rpx;
		font-size: 48rpx;
		background-color: rgba(255, 255, 255, 0.16);
		border-radius: 50%;
	}

	.account-main {
		flex: 1;
		min-width: 0;
	}

	.account-name {
		font-size: 34rpx;
		font-weight: 700;
		color: #FFFFFF;
	}

	.account-sub {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: #A3DFEA;
	}

	.form-card {
		margin-top: 24rpx;
		padding: 32rpx 30rpx 28rpx;
		background-color: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 28rpx;
		box-shadow: var(--cxk-surface-shadow, 0 8rpx 24rpx rgba(20, 48, 74, 0.05));
	}

	.form-title {
		font-size: 32rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
	}

	.form-tip {
		margin: 8rpx 0 24rpx;
		font-size: 22rpx;
		line-height: 1.6;
		color: var(--cxk-text-muted, #647d96);
	}

	.submit-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 92rpx;
		margin-top: 18rpx;
		border-radius: 46rpx;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		box-shadow: 0 12rpx 28rpx rgba(14, 140, 158, 0.28);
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

	.danger-card {
		margin-top: 24rpx;
		padding: 30rpx 28rpx;
		background-color: #FFF6F6;
		border: 1rpx solid #FCDEDE;
		border-radius: 28rpx;
	}

	.danger-title {
		font-size: 30rpx;
		font-weight: 700;
		color: #C0392B;
	}

	.danger-tip {
		margin: 8rpx 0 20rpx;
		font-size: 22rpx;
		line-height: 1.6;
		color: #8A4B4B;
	}

	[data-texture="abyss"] .danger-card {
		background-color: rgba(127, 29, 29, 0.28);
		border-color: rgba(248, 113, 113, 0.36);
	}

	[data-texture="abyss"] .danger-title {
		color: #fca5a5;
	}

	[data-texture="abyss"] .danger-tip {
		color: #fecaca;
	}

	.btn-open-delete {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 80rpx;
		border: 2rpx solid #E65A4B;
		border-radius: 40rpx;
		color: #E65A4B;
		font-size: 26rpx;
		font-weight: 600;
		background-color: var(--cxk-surface-elevated, #ffffff);
	}

	.delete-box {
		margin-top: 10rpx;
	}

	.delete-actions {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 20rpx;
		margin-top: 20rpx;
	}

	.delete-btn-cancel {
		flex: 1;
		height: 80rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 40rpx;
		color: var(--cxk-text-sub, #3b5978);
		font-size: 26rpx;
		font-weight: 500;
	}

	.delete-btn-confirm {
		flex: 1;
		height: 80rpx;
		display: flex;
		align-items: center;
		justify-content: center;
		background-color: #E65A4B;
		border-radius: 40rpx;
		color: #FFFFFF;
		font-size: 26rpx;
		font-weight: 600;
		box-shadow: 0 6rpx 18rpx rgba(230, 90, 75, 0.3);
	}

	.delete-btn-confirm.is-loading {
		opacity: 0.7;
	}

	.note-card {
		display: flex;
		align-items: center;
		margin-top: 24rpx;
		padding: 20rpx 24rpx;
		background-color: var(--cxk-surface-sub, #f0f8fb);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 20rpx;
	}

	.note-icon {
		margin-right: 12rpx;
		font-size: 26rpx;
	}

	.note-text {
		flex: 1;
		font-size: 22rpx;
		line-height: 1.6;
		color: var(--cxk-text-sub, #3b5978);
	}
</style>
