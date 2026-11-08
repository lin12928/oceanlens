<template>
	<view class="legal-page">
		<CxkNavbar title="隐私政策" theme="light" />

		<view class="content">
			<view class="legal-card header-card">
				<view class="badge">合规与隐私保护指南</view>
				<view class="doc-title">海洋生物识别隐私政策</view>
				<view class="doc-meta">版本号：v1.0.0 · 最近更新日期：2026年11月</view>
				<view class="doc-intro">
					“海洋生物识别”（以下简称“本应用”）高度重视用户的隐私保护与个人信息安全。本隐私政策旨在向您说明我们在您使用拍照识别、AI问答及个人中心等服务时，如何收集、使用、存储及保护您的信息，以及您享有的权利。
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">一、我们如何收集与使用信息</view>
				<view class="section-body">
					<view class="paragraph">
						1. <text class="highlight">账号与资料信息：</text>当您注册或登录账号时，我们会收集您的账号名、昵称、个性签名及自选头像。学号信息用于演示与作业身份对照。
					</view>
					<view class="paragraph">
						2. <text class="highlight">物种识别历史与收藏：</text>在您使用拍照识别和收藏物种时，系统会记录物种名称、识别时间、置信度以及生成的小尺寸缩略图，便于您在个人中心回顾；这些记录严格绑定在您的用户标识下，不会公开给第三方。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">二、设备权限调用说明</view>
				<view class="section-body">
					<view class="paragraph">
						1. <text class="highlight">相机权限（CAMERA）：</text>仅在您主动点击拍照识别按钮时触发系统申请，用于实时拍摄海洋生物照片。我们绝不会在后台静默调用相机。
					</view>
					<view class="paragraph">
						2. <text class="highlight">相册/存储读取权限：</text>仅在您主动从手机相册挑选已有照片进行物种识别时申请，仅读取您选定的该张图片。
					</view>
					<view class="paragraph">
						3. <text class="highlight">网络访问权限：</text>用于与本地/云端知识库服务通信、请求识别接口与 AI 问答模型。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">三、AI 识别与智能问答数据处理说明</view>
				<view class="section-body">
					<view class="paragraph">
						1. 您上传的物种图像将经过本地或接口侧缩放与特征提取，仅用于当前物种特征比对，不会用于生物特征人脸识别或其他未经授权的商业训练。
					</view>
					<view class="paragraph">
						2. 在 AI 问答功能中，您的提问文本会结合海洋知识库检索并传输给大语言模型生成回答，对话历史保存在本地客户端会话中。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">四、本地存储与安全保护措施</view>
				<view class="section-body">
					<view class="paragraph">
						1. <text class="highlight">密码安全加固：</text>用户密码在客户端与服务端均不以明文存储，采用加盐 scrypt 单向散列算法保护，无法反向解密。
					</view>
					<view class="paragraph">
						2. <text class="highlight">Token 鉴权：</text>会话认证使用具备有效期的 Token 机制，退出登录或修改密码后旧凭证立即失效。
					</view>
					<view class="paragraph">
						3. <text class="highlight">本地隔离：</text>游客模式与登录用户的数据在客户端本地 Storage 均采用按 UID 隔离的键名存储，防止多账号混淆。
					</view>
				</view>
			</view>

			<view class="legal-card section-card">
				<view class="section-title">五、您的权利与账号注销</view>
				<view class="section-body">
					<view class="paragraph">
						1. 您可以在个人中心随时查询、更正您的昵称与头像，随时清空或单条删除识别记录与收藏。
					</view>
					<view class="paragraph">
						2. <text class="highlight">彻底注销账号：</text>您可以通过“个人中心 → 账号信息（账号安全）→ 注销当前账号”，输入当前登录密码进行双重确认后，彻底注销账号。注销后，您的个人资料、云端/本地关联的收藏与识别历史将被永久清除且不可逆恢复。
					</view>
				</view>
			</view>

			<view class="page-footer">
				<text class="footer-note">如对本政策有任何疑问或建议，可通过“意见反馈”与我们联系。</text>
			</view>
		</view>
	</view>
</template>

<script>
	export default {
		name: 'LegalPrivacy'
	}
</script>

<style scoped>
	.legal-page {
		min-height: 100vh;
		background-color: #F4F7F9;
	}

	.content {
		padding: 24rpx 32rpx 60rpx;
	}

	.legal-card {
		padding: 30rpx 28rpx;
		margin-bottom: 24rpx;
		background-color: #FFFFFF;
		border-radius: 24rpx;
		box-shadow: 0 4rpx 16rpx rgba(20, 48, 74, 0.04);
	}

	.header-card {
		background: linear-gradient(145deg, #FFFFFF 0%, #F0F8FA 100%);
		border: 1rpx solid #E0EEF2;
	}

	.badge {
		display: inline-block;
		padding: 6rpx 18rpx;
		background-color: #E2F3F5;
		color: #0E8C9E;
		font-size: 20rpx;
		font-weight: 600;
		border-radius: 12rpx;
		margin-bottom: 16rpx;
	}

	.doc-title {
		font-size: 36rpx;
		font-weight: 700;
		color: #14304A;
		line-height: 1.3;
	}

	.doc-meta {
		margin-top: 10rpx;
		font-size: 22rpx;
		color: #8CA0AB;
	}

	.doc-intro {
		margin-top: 20rpx;
		font-size: 26rpx;
		line-height: 1.7;
		color: #4B6370;
		text-align: justify;
	}

	.section-title {
		font-size: 30rpx;
		font-weight: 700;
		color: #14304A;
		padding-bottom: 14rpx;
		border-bottom: 1rpx solid #EEF3F5;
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
		color: #4D6471;
		text-align: justify;
	}

	.highlight {
		font-weight: 600;
		color: #1A4B5C;
	}

	.page-footer {
		text-align: center;
		padding: 20rpx 0 30rpx;
	}

	.footer-note {
		font-size: 22rpx;
		color: #9AABB3;
	}
</style>
