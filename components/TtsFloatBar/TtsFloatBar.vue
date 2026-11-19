<template>
	<view class="tts-float-bar" v-if="visible" :style="barStyle">
		<view class="float-left">
			<text class="float-icon">{{ state.paused ? '⏸' : '🔊' }}</text>
			<view class="float-texts">
				<text class="float-title">{{ displayTitle }}</text>
				<text class="float-progress" v-if="state.totalChunks > 1">第 {{ state.chunkIndex + 1 }}/{{ state.totalChunks }} 段</text>
				<text class="float-progress" v-else>{{ state.paused ? '已暂停' : '朗读中' }}</text>
			</view>
		</view>

		<view class="float-actions">
			<view class="float-btn" :class="{ disabled: state.chunkIndex <= 0 && state.totalChunks <= 1 }" @click.stop="onReplay">
				<text class="float-btn-text">⏮ 重听</text>
			</view>
			<view class="float-btn" @click.stop="onTogglePause">
				<text class="float-btn-text">{{ state.paused ? '▶ 继续' : '⏸ 暂停' }}</text>
			</view>
			<view class="float-btn danger" @click.stop="onStop">
				<text class="float-btn-text">⏹ 停止</text>
			</view>
		</view>
	</view>
</template>

<script>
	import { subscribe, getState, pause, resume, replayPrev, stop } from '@/utils/tts.js'

	/**
	 * 全局悬浮朗读控制条。
	 *
	 * 解决真机 14.jpg 的问题：长回答/长文章滚到中间时，底部的朗读按钮早滚出屏幕，
	 * 想停停不了、想回退重听也没入口。这里订阅 tts 单例，只要有音频在播
	 * 就在页面顶部吸顶显示一条毛玻璃控制条（重听 / 暂停 / 停止）。
	 */
	export default {
		name: 'TtsFloatBar',
		props: {
			/** 悬浮位置的额外偏移：页面有自定义导航时传入状态栏+导航高度 */
			top: { type: [Number, String], default: 0 },
			/** 底部悬浮模式（如对话页在输入栏上方） */
			bottom: { type: [Number, String], default: '' }
		},
		data() {
			return {
				state: getState(),
				unsubscribe: null
			}
		},
		computed: {
			visible() {
				const s = this.state
				return !!(s.activeId && (s.playing || s.loading || s.paused))
			},
			displayTitle() {
				const s = this.state
				if (s.title) return s.title
				return s.paused ? '已暂停' : '朗读中'
			},
			barStyle() {
				const style = {}
				if (this.bottom !== '' && this.bottom !== null) {
					style.bottom = typeof this.bottom === 'number' ? this.bottom + 'px' : this.bottom
				} else {
					style.top = typeof this.top === 'number' ? this.top + 'px' : this.top
				}
				return style
			}
		},
		created() {
			this.unsubscribe = subscribe((state) => {
				this.state = state
			})
		},
		beforeUnmount() {
			if (this.unsubscribe) this.unsubscribe()
		},
		unmounted() {
			if (this.unsubscribe) this.unsubscribe()
		},
		methods: {
			onReplay() {
				replayPrev()
			},
			onTogglePause() {
				if (this.state.paused) resume()
				else pause()
			},
			onStop() {
				stop()
			}
		}
	}
</script>

<style scoped>
	/*
	 * 悬浮朗读条。
	 * 底色改成主题的"浮层色"，文字跟主题走：caustics / pearl 下是白底深字，
	 * abyss 下自动变成深潜夜光的深底浅字，不再是永远的深色玻璃条。
	 */
	.tts-float-bar {
		position: fixed;
		left: 24rpx;
		right: 24rpx;
		z-index: 900;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12rpx;
		padding: 14rpx 18rpx;
		border-radius: 999rpx;
		background-color: var(--cxk-surface-elevated, #ffffff);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		box-shadow: 0 12rpx 30rpx rgba(3, 14, 22, 0.18);
		backdrop-filter: blur(16rpx);
	}

	.float-left {
		display: flex;
		align-items: center;
		gap: 10rpx;
		flex: 1;
		min-width: 0;
	}

	.float-icon {
		font-size: 24rpx;
	}

	.float-texts {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.float-title {
		font-size: 21rpx;
		font-weight: 600;
		color: var(--cxk-text-main, #0f2942);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 220rpx;
	}

	.float-progress {
		font-size: 17rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.float-actions {
		display: flex;
		align-items: center;
		gap: 8rpx;
		flex-shrink: 0;
	}

	.float-btn {
		padding: 8rpx 14rpx;
		border-radius: 999rpx;
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		border: 1rpx solid var(--cxk-chip-border, rgba(14, 116, 144, 0.16));
	}

	/* 停止是破坏性操作，红底白字在两套主题下都够醒目，不跟主题变色 */
	.float-btn.danger {
		background-color: rgba(217, 45, 32, 0.92);
		border-color: rgba(242, 105, 90, 0.6);
	}

	.float-btn.disabled {
		opacity: 0.4;
	}

	.float-btn-text {
		font-size: 19rpx;
		color: var(--cxk-accent, #0e7490);
		white-space: nowrap;
	}

	.float-btn.danger .float-btn-text {
		color: #FFFFFF;
	}
</style>
