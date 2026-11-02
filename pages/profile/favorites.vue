<template>
	<view class="favorites-page">
		<cxk-navbar title="我的收藏" theme="light" />

		<view class="content">
			<view class="login-tip" v-if="!isLoggedIn">
				<view class="tip-icon">🔒</view>
				<view class="tip-text">登录后可以收藏喜欢的物种</view>
				<view class="tip-btn" @click="goLogin">去登录</view>
			</view>

			<view class="empty" v-else-if="!list.length">
				<view class="empty-icon">⭐</view>
				<view class="empty-text">还没有收藏任何物种</view>
				<view class="empty-btn" @click="goList">去物种百科看看</view>
			</view>

			<view class="fav-list" v-else>
				<view class="fav-item" v-for="item in list" :key="item.id" @click="goDetail(item)">
					<image class="fav-img" :src="item.image" mode="aspectFill"></image>
					<view class="fav-main">
						<view class="fav-name">{{ item.name }}</view>
						<view class="fav-cat">{{ item.category }}</view>
						<view class="fav-desc">{{ item.desc }}</view>
					</view>
					<view class="fav-remove" @click.stop="remove(item)">取消</view>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
	import { speciesList } from '@/mock/data.js'
	import { useUserStore } from '@/store/user.js'
	import { listFavorites, toggleFavorite } from '@/utils/favorites.js'
	import { toast } from '@/utils/toast.js'

	export default {
		setup() {
			return { userStore: useUserStore() }
		},
		data() {
			return {
				list: []
			}
		},
		computed: {
			isLoggedIn() {
				return this.userStore.isLogin
			},
			uid() {
				return this.userStore.userInfo ? this.userStore.userInfo.id : ''
			}
		},
		onShow() {
			this.load()
		},
		methods: {
			load() {
				if (!this.isLoggedIn || !this.uid) {
					this.list = []
					return
				}
				const ids = listFavorites(this.uid)
				this.list = ids
					.map((id) => speciesList.find((item) => String(item.id) === id))
					.filter(Boolean)
			},
			remove(item) {
				toggleFavorite(this.uid, item.id)
				toast('已取消收藏', 'none')
				this.load()
			},
			goDetail(item) {
				uni.navigateTo({ url: '/pages/detail/detail?id=' + item.id })
			},
			goList() {
				uni.navigateTo({ url: '/pages/list/list' })
			},
			goLogin() {
				uni.navigateTo({ url: '/pages/login/login?redirect=' + encodeURIComponent('/pages/profile/favorites') })
			}
		}
	}
</script>

<style scoped>
	.favorites-page {
		min-height: 100vh;
		background-color: #F4F7F9;
	}

	.content {
		padding: 28rpx 32rpx 60rpx;
	}

	.login-tip,
	.empty {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 90rpx 40rpx;
		background-color: #FFFFFF;
		border-radius: 28rpx;
		box-shadow: 0 8rpx 24rpx rgba(20, 48, 74, 0.06);
	}

	.tip-icon,
	.empty-icon {
		font-size: 80rpx;
		margin-bottom: 20rpx;
	}

	.tip-text,
	.empty-text {
		font-size: 28rpx;
		color: #5B7280;
		margin-bottom: 28rpx;
	}

	.tip-btn,
	.empty-btn {
		padding: 18rpx 48rpx;
		font-size: 28rpx;
		color: #FFFFFF;
		background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%);
		border-radius: 40rpx;
	}

	.fav-list {
		display: flex;
		flex-direction: column;
	}

	.fav-item {
		display: flex;
		align-items: center;
		padding: 24rpx;
		margin-bottom: 20rpx;
		background-color: #FFFFFF;
		border-radius: 24rpx;
		box-shadow: 0 6rpx 18rpx rgba(20, 48, 74, 0.05);
	}

	.fav-img {
		width: 120rpx;
		height: 120rpx;
		border-radius: 20rpx;
		background-color: #EEF4F6;
	}

	.fav-main {
		flex: 1;
		min-width: 0;
		margin: 0 20rpx;
	}

	.fav-name {
		font-size: 32rpx;
		font-weight: 600;
		color: #14304A;
	}

	.fav-cat {
		margin-top: 4rpx;
		font-size: 22rpx;
		color: #0E8C9E;
	}

	.fav-desc {
		margin-top: 6rpx;
		font-size: 22rpx;
		color: #8EA3AC;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.fav-remove {
		flex-shrink: 0;
		padding: 10rpx 20rpx;
		font-size: 22rpx;
		color: #E86A5E;
		border: 2rpx solid rgba(232, 106, 94, 0.4);
		border-radius: 30rpx;
	}
</style>
