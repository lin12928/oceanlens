<template>
	<view class="legal-page">
		<CxkNavbar title="用户服务协议" theme="dark" />

		<view class="content">
			<view class="legal-card header-card">
				<view class="badge">服务条款与版权协议</view>
				<view class="doc-title">用户服务与知识产权协议</view>
				<view class="doc-meta">版本号：v1.0.0 · 最近更新日期：2026年11月</view>
				<view class="doc-intro">
					欢迎您使用“观海识物”移动应用服务！在使用本应用提供的物种图鉴、拍照识别、智能科普问答等服务前，请您认真阅读本协议，特别是免责条款与版权声明。
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">一、服务内容与范围</view>
				<view class="section-body">
					<view class="paragraph">
						1. 本应用主要面向海洋科普爱好者、学生及公众，提供 150 种常见与福建沿海特色海洋生物的百科资料浏览、智能拍照比对识别以及基于知识库增强的 AI 问答服务。
					</view>
					<view class="paragraph">
						2. 用户无需注册即可使用基础浏览与游客识别；注册用户可享有跨会话历史同步、云端收藏与个人资料个性化等扩展能力。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">二、账号注册与安全规范</view>
				<view class="section-body">
					<view class="paragraph">
						1. 用户在注册账号时应设置合法且符合规范的账号名及密码，不得冒用他人身份或发布违反法律法规的昵称和签名。
					</view>
					<view class="paragraph">
						2. 用户应妥善保管个人账号凭证。如发现账号存在异常使用风险，应及时通过“账号安全”修改密码或注销账号。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">三、知识库与配图版权声明</view>
				<view class="section-body">
					<view class="paragraph">
						1. <text class="highlight">分类学与物种数据：</text>学名与分类阶元严格参照全球生物多样性信息网络（GBIF）核对；保护等级与结构化属性来自 Wikidata（CC0 协议）。
					</view>
					<view class="paragraph">
						2. <text class="highlight">百科文本与配图：</text>科普文本参考维基百科（Wikipedia, CC BY-SA 4.0）并经规范化整理；物种实拍图均采选自 Wikimedia Commons 开放许可库（CC0、CC BY、CC BY-SA 许可），应用内每张物种图片详情均明确标注原作者、许可类型与来源链接。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">四、AI 生成内容免责声明</view>
				<view class="section-body">
					<view class="paragraph">
						1. <text class="highlight">仅供科普与学术参考：</text>拍照物种识别给出的匹配候选（含置信度百分比）及 AI 问答输出的内容由人工智能算法模型生成，受光线、拍摄角度及算法局限影响，结果不能替代专业科研机构、动植物学家的现场实物鉴定。
					</view>
					<view class="paragraph">
						2. <text class="highlight">严禁用于食用与药用安全决策：</text>海洋生物中存在诸如河鲕毒素、刺丝囊毒素等剧毒生物，识别结果绝不可作为野外采食、烹饪食用或药用安全的依据。因自行采食产生的意外风险需由用户自行承担。
					</view>
				</view>
			</view>

			<view class="page-footer">
				<text class="footer-note">如您继续使用本应用，即代表您完全理解并同意本协议各条款。</text>
			</view>
		</view>
	</view>
</template>

<script>
	import { useSettingsStore } from '@/stores/settings.js'

	export default {
		name: 'LegalTerms',
		setup() {
			return { settingsStore: useSettingsStore() }
		},
		onShow() {
			this.settingsStore.applyToDom()
		}
	}
</script>

<style scoped>
	.legal-page {
		min-height: 100vh;
		background: transparent;
		background-color: transparent;
	}

	.content {
		padding: 24rpx 32rpx 60rpx;
	}

	.legal-card {
		padding: 30rpx 28rpx;
		margin-bottom: 24rpx;
		background-color: var(--cxk-surface, rgba(255, 255, 255, 0.94));
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		border-radius: 24rpx;
		box-shadow: var(--cxk-surface-shadow, 0 4rpx 16rpx rgba(20, 48, 74, 0.04));
	}

	.header-card {
		background: var(--cxk-surface-elevated, #ffffff);
		border: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
	}

	.badge {
		display: inline-block;
		padding: 6rpx 18rpx;
		background-color: var(--cxk-accent-soft, rgba(14, 116, 144, 0.10));
		color: var(--cxk-accent, #0e7490);
		font-size: 20rpx;
		font-weight: 600;
		border-radius: 12rpx;
		margin-bottom: 16rpx;
	}

	.doc-title {
		font-size: 36rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		line-height: 1.3;
	}

	.doc-meta {
		margin-top: 10rpx;
		font-size: 22rpx;
		color: var(--cxk-text-muted, #647d96);
	}

	.doc-intro {
		margin-top: 20rpx;
		font-size: 26rpx;
		line-height: 1.7;
		color: var(--cxk-text-sub, #3b5978);
		text-align: justify;
	}

	.section-title {
		font-size: 30rpx;
		font-weight: 700;
		color: var(--cxk-text-main, #0f2942);
		padding-bottom: 14rpx;
		border-bottom: 1rpx solid var(--cxk-surface-border, rgba(14, 116, 144, 0.12));
		margin-bottom: 18rpx;
	}

	.section-body {
		display: flex;
		flex-direction: column;
		gap: 16rpx;
	}

	.paragraph {
		font-size: 26rpx;
		line-height: 1.72;
		color: var(--cxk-text-sub, #3b5978);
		text-align: justify;
	}

	.highlight {
		font-weight: 600;
		color: var(--cxk-highlight-color, #0b4f6c);
	}

	.page-footer {
		text-align: center;
		padding: 20rpx 0 30rpx;
	}

	.footer-note {
		font-size: 22rpx;
		color: var(--cxk-text-muted, #647d96);
	}
</style>
