<template>
	<view class="recognize-container">
		<!-- 顶部说明卡片 + 历史按钮 -->
		<view class="info-card">
			<view class="info-text">
				<view class="info-title">拍照识别海洋生物</view>
				<view class="info-desc">拍摄或上传一张海洋生物照片，AI 帮你识别它的种类</view>
			</view>
			<view class="history-btn" @click="goToHistory">
				<text class="history-icon">🕒</text>
				<text>历史</text>
			</view>
		</view>

		<!-- 图片预览区 -->
		<view class="preview-box" @click="chooseImage" v-if="!resultData">
			<image v-if="imagePath" class="preview-img" :src="imagePath" mode="aspectFit"></image>
			<view v-else class="preview-placeholder">
				<text class="icon">📷</text>
				<text class="text">点击拍照或上传图片</text>
			</view>
		</view>

		<!-- 操作区域 -->
		<view class="action-area" v-if="!resultData">
			<view class="status-tip warning" v-if="!imagePath"><text>⚠️ 请先选择一张海洋生物的照片</text></view>
			<view class="status-tip success" v-else-if="imagePath && !isRecognizing"><text>✅ 图片已准备就绪</text></view>
			<view class="status-tip recognizing" v-else-if="isRecognizing"><text>🔄 AI 正在努力识别中...</text></view>

			<view class="btn-group">
				<view class="btn primary" v-if="!imagePath" @click="chooseImage">选择图片</view>
				<view class="btn recognize-btn" v-else-if="!isRecognizing" @click="startRecognize">
					<text class="sparkle">✨</text> 开始识别
				</view>
				<view class="btn secondary" v-if="imagePath && !isRecognizing" @click="resetImage">重新选择</view>
			</view>
		</view>

		<!-- ================= 识别结果区域 ================= -->
		<view class="result-area" v-if="resultData && !isRecognizing">
			<!-- 最佳匹配 -->
			<view class="best-match-card" @click="goToSpeciesDetail(resultData.best.id)">
				<view class="best-title"><text class="tag-icon">🎯</text> 最佳匹配</view>
				<view class="best-content">
					<view class="best-left">
						<image class="best-img" :src="resultData.best.image" mode="aspectFill"></image>
						<view class="best-info">
							<view class="best-name">{{ resultData.best.name }}</view>
							<view class="best-cat">{{ resultData.best.category }}</view>
						</view>
					</view>
					<view class="best-score">
						<view class="score-num">{{ resultData.best.score }}</view>
						<view class="score-label">% 置信度</view>
					</view>
				</view>
				<view class="check-detail">{{ resultData.best.unknown ? '该物种暂未收录，已记录识别名称' : '点击查看物种详情 >' }}</view>
			</view>

			<!-- 其他可能 -->
			<view class="other-title" v-if="resultData.others.length > 0"><text class="list-icon">📊</text> 其他可能</view>
			<view class="other-list" v-if="resultData.others.length > 0">
				<view class="other-item" v-for="(item, index) in resultData.others" :key="item.id" @click="goToSpeciesDetail(item.id)">
					<text class="item-index">{{ index + 2 }}</text>
					<image class="item-img" :src="item.image" mode="aspectFill"></image>
					<text class="item-name">{{ item.name }}</text>
					<view class="item-progress">
						<view class="progress-bar" :style="{ width: item.score + '%' }"></view>
					</view>
					<text class="item-score">{{ item.score }}%</text>
				</view>
			</view>

			<view class="btn-group retry-group">
				<view class="btn secondary" @click="resetImage">重新选择</view>
			</view>
		</view>

		<!-- 识别失败：说明原因并可直接重试，不白屏 -->
		<view class="error-card" v-if="errorMessage && !isRecognizing">
			<view class="error-text">⚠️ {{ errorMessage }}</view>
			<view class="btn-group retry-group">
				<view class="btn primary" v-if="imagePath" @click="startRecognize">重试识别</view>
				<view class="btn secondary" @click="resetImage">重新选择</view>
			</view>
		</view>

		<!-- 底部温馨提示 -->
		<view class="tips-box" v-if="!resultData">
			<view class="tips-title">温馨提示</view>
			<view class="tips-item">· 请尽量拍摄清晰的生物照片</view>
			<view class="tips-item">· 照片需包含完整的物种特征</view>
		</view>
	</view>
</template>

<script>
	import { speciesList } from '@/mock/data.js'
	import { AUTH_MODE } from '@/config/app.js'
	import { ROUTES } from '@/config/routes.js'
	import { go } from '@/utils/router.js'
	import { useUserStore } from '@/stores/user.js'
	import { createRecognition } from '@/api/user.js'
	import { identify } from '@/api/ai.js'

	export default {
		setup() {
			return { userStore: useUserStore() }
		},
		data() {
			return {
				imagePath: '',
				thumbData: '', // 缩略图 dataURL（持久，供识别历史列表显示）
				base64Data: '',
				isRecognizing: false,
				errorMessage: '',
				resultData: null
			}
		},
		methods: {
			chooseImage() {
				if (this.isRecognizing) return;
				uni.chooseImage({
					count: 1,
					sizeType: ['compressed'],
					sourceType: ['camera', 'album'],
					success: (res) => {
						const tempFilePath = res.tempFilePaths[0];
						const fileObj = res.tempFiles && res.tempFiles[0];
						this.imagePath = tempFilePath;
						this.thumbData = ''; // 换图后先清空，等编码完成再写入
						this.base64Data = '';
						this.errorMessage = '';
						this.resultData = null;
						this.prepareImage(tempFilePath, fileObj);
					}
				});
			},

			// 选图后按端转成 base64：H5 用 FileReader，App 用 plus.io，小程序用文件系统 API
			prepareImage(filePath, fileObj) {
				uni.showLoading({ title: '处理图片中...' });

				// #ifdef H5
				if (!fileObj) {
					uni.hideLoading();
					this.fail('图片读取失败');
					return;
				}
				const reader = new FileReader();
				reader.onload = async (e) => {
					this.base64Data = String((e && e.target && e.target.result) || '');
					// 生成持久缩略图（H5 的 blob 地址刷新即失效，不能存历史）
					this.thumbData = await this.makeThumb(fileObj);
					uni.hideLoading();
				};
				reader.onerror = () => {
					uni.hideLoading();
					this.fail('图片读取失败');
				};
				reader.readAsDataURL(fileObj);
				// #endif

				// #ifdef APP-PLUS
				this.compressAndRead(filePath, (compressedPath, dataUrl) => {
					this.imagePath = compressedPath;
					this.base64Data = dataUrl;
					// 240px 缩略图：历史列表里的 data URL 必须足够小
					uni.compressImage({
						src: compressedPath,
						compressedWidth: 240,
						quality: 70,
						success: (thumbRes) => {
							this.readAsFileUrl(thumbRes.tempFilePath, (thumbUrl) => {
								this.thumbData = thumbUrl;
								uni.hideLoading();
							}, () => {
								this.thumbData = '';
								uni.hideLoading();
							});
						},
						fail: () => {
							this.thumbData = '';
							uni.hideLoading();
						}
					});
				}, () => {
					uni.hideLoading();
					this.fail('图片读取失败');
				});
				// #endif

				// #ifdef MP
				this.compressAndRead(filePath, (compressedPath, dataUrl) => {
					this.imagePath = compressedPath;
					this.base64Data = dataUrl;
					this.thumbData = '';
					uni.hideLoading();
				}, () => {
					uni.hideLoading();
					this.fail('图片读取失败');
				});
				// #endif
			},

			// #ifndef H5
			// App / 小程序：先压缩，再按端读成 data URL
			compressAndRead(filePath, onSuccess, onFail) {
				uni.compressImage({
					src: filePath,
					quality: 80,
					success: (res) => {
						const compressedPath = res.tempFilePath;
						// #ifdef APP-PLUS
						this.readAsFileUrl(compressedPath, (dataUrl) => onSuccess(compressedPath, dataUrl), onFail);
						// #endif
						// #ifdef MP
						uni.getFileSystemManager().readFile({
							filePath: compressedPath,
							encoding: 'base64',
							success: (r) => onSuccess(compressedPath, 'data:image/jpeg;base64,' + r.data),
							fail: onFail
						});
						// #endif
					},
					fail: onFail
				});
			},
			// #endif

			// #ifdef APP-PLUS
			// App：plus.io 读文件并转成 data URL
			readAsFileUrl(filePath, onSuccess, onFail) {
				plus.io.resolveLocalFileSystemURL(filePath, (entry) => {
					entry.file((file) => {
						const reader = new plus.io.FileReader();
						reader.onloadend = (event) => {
							const result = String((event && event.target && event.target.result) || '');
							if (result) onSuccess(result);
							else if (onFail) onFail();
						};
						reader.onerror = () => {
							if (onFail) onFail();
						};
						reader.readAsDataURL(file);
					}, () => {
						if (onFail) onFail();
					});
				}, () => {
					if (onFail) onFail();
				});
			},
			// #endif

			// #ifdef H5
			// H5 用 canvas 生成 240px 缩略图 dataURL
			makeThumb(fileObj) {
				return new Promise((resolve) => {
					if (!fileObj) return resolve('');
					const objUrl = URL.createObjectURL(fileObj);
					const img = new Image();
					img.onload = () => {
						const max = 240;
						const scale = Math.min(1, max / Math.max(img.width, img.height));
						const canvas = document.createElement('canvas');
						canvas.width = Math.max(1, Math.round(img.width * scale));
						canvas.height = Math.max(1, Math.round(img.height * scale));
						canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
						URL.revokeObjectURL(objUrl);
						resolve(canvas.toDataURL('image/jpeg', 0.7));
					};
					img.onerror = () => {
						URL.revokeObjectURL(objUrl);
						resolve('');
					};
					img.src = objUrl;
				});
			},
			// #endif

			fail(message) {
				this.errorMessage = message || '识别失败，请重试';
				uni.showToast({ title: this.errorMessage, icon: 'none' });
			},

			// 调后端识别接口（百度 Key 只在服务端）
			async startRecognize() {
				if (!this.imagePath || this.isRecognizing) return;
				if (!this.base64Data) {
					uni.showToast({ title: '图片还没处理好，请稍候', icon: 'none' });
					return;
				}
				this.isRecognizing = true;
				this.errorMessage = '';
				this.resultData = null;
				uni.showLoading({ title: 'AI 识别中...', mask: true });

				try {
					const data = await identify(this.base64Data);
					const list = (data && data.results) || [];

					if (list.length > 0) {
						const best = this.matchSpecies(list[0]);
						const others = list.slice(1).map(item => this.matchSpecies(item));

						this.resultData = { best, others };
						// 识别成功后才写历史，避免"选过图"被当成"识别过"
						await this.saveHistory(this.resultData);
						uni.hideLoading();
						uni.showToast({ title: '识别完成', icon: 'success' });
					} else {
						uni.hideLoading();
						this.errorMessage = '没有识别出海洋生物，换一张清晰的照片试试';
					}
				} catch (error) {
					uni.hideLoading();
					this.fail((error && error.message) || '识别失败，请重试');
				} finally {
					this.isRecognizing = false;
				}
			},

			// 将百度识别的名字匹配到本地 mock 数据
			matchSpecies(resultItem) {
				const name = String((resultItem && resultItem.name) || '');
				const local = speciesList.find(s =>
					s.name.includes(name) || name.includes(s.name)
				);

				if (local) {
					return {
						id: local.id,
						name: local.name,
						category: local.category,
						image: local.image,
						score: resultItem.score
					};
				}

				// 本地未收录：不伪造 id，避免点进错误的物种详情
				return {
					id: null,
					name: name || '未知物种',
					category: '暂未收录',
					image: '/static/species/placeholder-1.png',
					score: resultItem ? resultItem.score : '',
					unknown: true
				};
			},

			goToSpeciesDetail(id) {
				if (!id) {
					uni.showToast({ title: '该物种暂未收录，无法查看详情', icon: 'none' });
					return;
				}
				go(ROUTES.DETAIL + '?id=' + id);
			},

			// 写入识别历史（local 写 Storage；http 额外同步服务端）
			async saveHistory(resultData) {
				if (!this.imagePath && !this.base64Data) return;

				let historyList = uni.getStorageSync('recognize_history');
				if (!Array.isArray(historyList)) historyList = [];

				const best = (resultData && resultData.best) || {};
				const newRecord = {
					id: Date.now(),
					// #ifdef H5
					imagePath: '', // H5 临时地址不落盘
					// #endif
					// #ifndef H5
					imagePath: this.imagePath, // 小程序 / App 临时路径，端内可用
					// #endif
					thumb: this.thumbData || '', // 缩略图 dataURL（持久，历史列表显示用）
					base64Data: this.base64Data,
					time: new Date().toLocaleString(),
					resultId: best.id || null,
					resultName: best.name || '',
					resultScore: best.score || ''
				};

				historyList.unshift(newRecord);
				if (historyList.length > 10) historyList = historyList.slice(0, 10);
				this.persistHistory(historyList);

				if (AUTH_MODE === 'http' && this.userStore.isLogin) {
					const thumb = this.thumbData && this.thumbData.length <= 48 * 1024 ? this.thumbData : '';
					try {
						await createRecognition({
							clientId: String(newRecord.id),
							speciesId: best.id ? String(best.id) : '',
							speciesName: String(best.name || '未知物种').slice(0, 40),
							score: String(best.score || ''),
							thumb: thumb
						});
					} catch (error) {
						console.warn('[recognitions] 云端同步失败:', error);
						uni.showToast({ title: '已保存本机，云端同步失败', icon: 'none' });
					}
				}
			},

			// 写入 Storage：超配额时逐级降级，避免静默失败
			persistHistory(list) {
				const plans = [
					{ data: list, tip: '' },
					{ data: list.map(item => Object.assign({}, item, { base64Data: '' })), tip: '存储空间不足，已仅保留缩略图' },
					{ data: list.slice(0, 5).map(item => Object.assign({}, item, { base64Data: '' })), tip: '存储空间不足，已清理旧记录' }
				];
				for (let i = 0; i < plans.length; i++) {
					try {
						uni.setStorageSync('recognize_history', plans[i].data);
						if (plans[i].tip) uni.showToast({ title: plans[i].tip, icon: 'none' });
						return true;
					} catch (err) {
						console.warn('识别历史写入失败，降级重试', err);
					}
				}
				uni.showToast({ title: '历史记录保存失败', icon: 'none' });
				return false;
			},

			goToHistory() {
				go(ROUTES.HISTORY);
			},

			resetImage() {
				if (this.isRecognizing) return;
				// 释放上一个 blob 临时地址，避免内存泄漏
				// #ifdef H5
				if (this.imagePath && this.imagePath.indexOf('blob:') === 0) {
					try { URL.revokeObjectURL(this.imagePath); } catch (err) {}
				}
				// #endif
				this.imagePath = '';
				this.base64Data = '';
				this.thumbData = '';
				this.errorMessage = '';
				this.resultData = null;
				this.isRecognizing = false;
				uni.showToast({ title: '已清空，请重新选择', icon: 'none' });
			}
		}
	}
</script>

<style scoped>
	/* 样式保持不变，直接沿用你之前的 */
	.recognize-container { padding: 30rpx; background-color: #f4f7f9; min-height: 100vh; }
	.info-card { background: linear-gradient(135deg, #0E8C9E 0%, #1A4B5C 100%); padding: 40rpx; border-radius: 20rpx; margin-bottom: 30rpx; box-shadow: 0 8rpx 20rpx rgba(14, 140, 158, 0.2); display: flex; justify-content: space-between; align-items: center; }
	.info-text { flex: 1; padding-right: 20rpx; }
	.info-title { font-size: 36rpx; font-weight: bold; color: #fff; margin-bottom: 15rpx; }
	.info-desc { font-size: 26rpx; color: #A3DFEA; }
	.history-btn { display: flex; align-items: center; background-color: rgba(255, 255, 255, 0.2); padding: 10rpx 24rpx; border-radius: 40rpx; color: #fff; font-size: 26rpx; }
	.history-icon { margin-right: 8rpx; font-size: 28rpx; }
	.preview-box { width: 100%; height: 500rpx; background-color: #fff; border: 2rpx dashed #b3d8ff; border-radius: 20rpx; display: flex; justify-content: center; align-items: center; margin-bottom: 30rpx; overflow: hidden; }
	.preview-img { width: 100%; height: 100%; }
	.preview-placeholder { display: flex; flex-direction: column; align-items: center; color: #999; }
	.preview-placeholder .icon { font-size: 80rpx; margin-bottom: 20rpx; }
	.preview-placeholder .text { font-size: 28rpx; }
	.action-area { display: flex; flex-direction: column; align-items: center; margin-bottom: 40rpx; }
	.status-tip { font-size: 26rpx; padding: 15rpx 30rpx; border-radius: 40rpx; margin-bottom: 30rpx; width: 100%; text-align: center; }
	.status-tip.success { background-color: #e6f7e6; color: #28a745; }
	.status-tip.warning { background-color: #fff3cd; color: #856404; }
	.status-tip.recognizing { background-color: #e6f0ff; color: #007aff; }
	.btn-group { width: 100%; display: flex; flex-direction: column; gap: 20rpx; }
	.btn { height: 88rpx; border-radius: 44rpx; display: flex; justify-content: center; align-items: center; font-size: 30rpx; font-weight: bold; }
	.btn.primary { background-color: #1A4B5C; color: #fff; }
	.btn.secondary { background-color: #E8F0F2; color: #1A4B5C; }
	.btn.recognize-btn { background-color: #0E8C9E; color: #fff; }
	.sparkle { margin-right: 10rpx; font-size: 34rpx; }
	.result-area { margin-top: 20rpx; }
	.best-match-card { background-color: #fff; border-radius: 20rpx; padding: 30rpx; margin-bottom: 30rpx; box-shadow: 0 8rpx 20rpx rgba(0, 0, 0, 0.05); position: relative; }
	.best-title { display: inline-flex; align-items: center; background-color: #1A4B5C; color: #fff; font-size: 24rpx; padding: 6rpx 16rpx; border-radius: 20rpx; margin-bottom: 20rpx; }
	.tag-icon { margin-right: 6rpx; }
	.best-content { display: flex; justify-content: space-between; align-items: center; }
	.best-left { display: flex; align-items: center; }
	.best-img { width: 100rpx; height: 100rpx; border-radius: 50%; margin-right: 20rpx; }
	.best-name { font-size: 40rpx; font-weight: bold; color: #1A4B5C; }
	.best-cat { font-size: 26rpx; color: #888; margin-top: 6rpx; }
	.best-score { text-align: right; color: #1A4B5C; }
	.score-num { font-size: 50rpx; font-weight: bold; }
	.score-label { font-size: 24rpx; color: #888; }
	.check-detail { text-align: center; font-size: 24rpx; color: #1A4B5C; margin-top: 20rpx; padding-top: 20rpx; border-top: 1rpx solid #eee; }
	.other-title { font-size: 30rpx; font-weight: bold; color: #333; margin-bottom: 20rpx; display: flex; align-items: center; }
	.list-icon { margin-right: 10rpx; }
	.other-list { background-color: #fff; border-radius: 20rpx; padding: 10rpx 20rpx; margin-bottom: 30rpx; box-shadow: 0 4rpx 12rpx rgba(0, 0, 0, 0.03); }
	.other-item { display: flex; align-items: center; padding: 20rpx 0; border-bottom: 1rpx solid #f0f0f0; }
	.other-item:last-child { border-bottom: none; }
	.item-index { width: 40rpx; font-size: 28rpx; color: #999; }
	.item-img { width: 60rpx; height: 60rpx; border-radius: 50%; margin-right: 20rpx; }
	.item-name { flex: 1; font-size: 30rpx; color: #333; }
	.item-progress { width: 100rpx; height: 8rpx; background-color: #eee; border-radius: 4rpx; margin-right: 20rpx; overflow: hidden; }
	.progress-bar { height: 100%; background-color: #0E8C9E; border-radius: 4rpx; }
	.item-score { width: 80rpx; text-align: right; font-size: 26rpx; color: #666; }
	.retry-group { margin-top: 40rpx; }
	.error-card { margin-top: 20rpx; padding: 30rpx; background-color: #fef3f2; border: 1rpx solid #fecdca; border-radius: 20rpx; }
	.error-text { font-size: 28rpx; line-height: 1.7; color: #b42318; }
	.tips-box { background-color: #fff; padding: 30rpx; border-radius: 20rpx; }
	.tips-title { font-size: 28rpx; font-weight: bold; color: #1A4B5C; margin-bottom: 15rpx; }
	.tips-item { font-size: 24rpx; color: #888; line-height: 1.8; }
</style>
