<template>
  <view class="container">
    <!-- 状态概览头部 -->
    <view class="status-header">
      <view class="status-header-bg"></view>
      <view class="status-main">
        <text class="status-icon">{{ lockStateIcon }}</text>
        <text class="status-title">{{ lockStateText || '等待读取...' }}</text>
        <text class="status-sub">{{ isConnected ? '设备在线' : '设备未连接' }}</text>
      </view>
    </view>

    <!-- 电量卡片 -->
    <view class="card electric-card" v-if="isConnected || electric !== null">
      <view class="electric-header">
        <text class="electric-label">🔋 电池电量</text>
        <text class="electric-val" :class="electricClass">{{ electric !== null ? electric + '%' : '--' }}</text>
      </view>
      <view class="electric-bar-bg">
        <view class="electric-bar-fill" :style="{ width: (electric || 0) + '%', background: electricBarColor }"></view>
      </view>
      <text class="electric-tip">{{ electricTip }}</text>
    </view>

    <!-- 设备信息卡片 -->
    <view class="card info-card">
      <view class="card-title">📋 设备信息</view>
      <view class="info-grid">
        <view class="info-cell">
          <text class="cell-label">设备MAC</text>
          <text class="cell-val mono">{{ lockInfo.mac || '--' }}</text>
        </view>
        <view class="info-cell">
          <text class="cell-label">硬件版本</text>
          <text class="cell-val">{{ lockInfo.hwVersion || '--' }}</text>
        </view>
        <view class="info-cell">
          <text class="cell-label">固件版本</text>
          <text class="cell-val">{{ lockInfo.fwVersion || '--' }}</text>
        </view>
        <view class="info-cell">
          <text class="cell-label">锁SN</text>
          <text class="cell-val mono">{{ lockInfo.lockSn || '--' }}</text>
        </view>
        <view class="info-cell">
          <text class="cell-label">设备ID</text>
          <text class="cell-val mono small">{{ lockInfo.deviceId || '--' }}</text>
        </view>
        <view class="info-cell">
          <text class="cell-label">连接状态</text>
          <text class="cell-val" :class="{ online: isConnected }">{{ isConnected ? '🟢 已连接' : '🔴 未连接' }}</text>
        </view>
      </view>
    </view>

    <!-- 加密信息 -->
    <view class="card crypto-card">
      <view class="card-title">🔐 加密信息</view>
      <view class="crypto-item">
        <text class="crypto-label">当前Nonce</text>
        <text class="crypto-val mono">{{ lockInfo.nonce || '未生成（连接设备后自动计算）' }}</text>
      </view>
      <view class="crypto-item">
        <text class="crypto-label">广播随机值(randomVal)</text>
        <text class="crypto-val mono">{{ randomVal || '--' }}</text>
      </view>
    </view>

    <!-- 最近收到的完整解密数据 -->
    <view class="card raw-card" v-if="lastReceive">
      <view class="card-title">📡 最近通信数据</view>
      <view class="raw-item">
        <text class="raw-label">收到时间</text>
        <text class="raw-val">{{ receiveTime }}</text>
      </view>
      <view class="raw-item">
        <text class="raw-label">原始数据(Hex)</text>
        <text class="raw-val mono selectable">{{ lastReceive.raw }}</text>
      </view>
      <view class="raw-item" v-if="lastReceive.decrypted">
        <text class="raw-label">解密结果(Hex)</text>
        <text class="raw-val mono selectable">{{ lastReceive.decrypted }}</text>
      </view>
      <view class="raw-item">
        <text class="raw-label">状态码</text>
        <text class="raw-val">0x{{ (lastReceive.lockStateCode || 0).toString(16).toUpperCase().padStart(2,'0') }} ({{ lastReceive.lockStateCode }})</text>
      </view>
    </view>

    <!-- 操作按钮 -->
    <view class="actions">
      <button class="action-btn refresh-btn" @click="doRefresh" :disabled="!isConnected">
        🔄 刷新状态
      </button>
      <button class="action-btn back-btn" @click="goBack">
        ← 返回控制
      </button>
    </view>

    <!-- 历史记录 -->
    <view class="card history-card" v-if="history.length > 0">
      <view class="card-title-row">
        <text class="card-title">📜 历史记录</text>
        <text class="clear-btn" @click="history = []">清空</text>
      </view>
      <scroll-view scroll-y class="history-scroll">
        <view class="history-item" v-for="(item, i) in history" :key="i">
          <view class="history-top">
            <text class="history-time">{{ item.time }}</text>
            <text class="history-state" :class="item.stateClass">{{ item.lockStateText }}</text>
          </view>
          <view class="history-detail">
            <text>电量: {{ item.electric !== null ? item.electric + '%' : '--' }}</text>
            <text>原始: {{ item.raw }}</text>
          </view>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<script>
const BleService = require('../../utils/bleService.js')

export default {
  name: 'StatusPage',
  data() {
    return {
      isConnected: false,
      lockStateText: '',
      lockStateIcon: '🔐',
      electric: null,
      lockInfo: {},
      randomVal: '',
      lastReceive: null,
      receiveTime: '',
      history: [],
    }
  },
  computed: {
    electricClass() {
      if (this.electric === null) return ''
      if (this.electric > 50) return 'high'
      if (this.electric > 20) return 'mid'
      return 'low'
    },
    electricBarColor() {
      if (this.electric === null) return '#ccc'
      if (this.electric > 50) return '#4caf50'
      if (this.electric > 20) return '#ff9800'
      return '#f44336'
    },
    electricTip() {
      if (this.electric === null) return '连接设备后读取电量'
      if (this.electric > 80) return '电量充足'
      if (this.electric > 50) return '电量正常'
      if (this.electric > 20) return '⚠️ 电量偏低，建议充电'
      return '🔴 电量严重不足，请立即充电！'
    }
  },
  onLoad() {
    this.isConnected = BleService.isConnected
    this.lockInfo = BleService.lockInfo || {}
    this.randomVal = this.lockInfo.rawMac ? '' : ''
    // 从 lockInfo 中获取已有数据
    if (this.lockInfo) {
      this.electric = BleService.lockInfo?.electric || null
    }

    BleService.on('receiveData', (data) => {
      this.lastReceive = data
      const now = new Date()
      this.receiveTime = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`
      if (data.electric !== null) this.electric = data.electric
      if (data.lockStateText) {
        this.lockStateText = data.lockStateText
        this.lockStateIcon = data.lockStateText.includes('开锁') ? '🔓' : '🔒'
      }
      this.lockInfo = { ...BleService.lockInfo }

      // 加入历史
      this.history.unshift({
        time: this.receiveTime,
        lockStateText: data.lockStateText || '未知',
        stateClass: data.lockStateText?.includes('开锁') ? 'open' : 'close',
        electric: data.electric,
        raw: data.raw,
      })
      if (this.history.length > 50) this.history.pop()
    })

    BleService.on('disconnected', () => {
      this.isConnected = false
    })
  },
  onShow() {
    this.isConnected = BleService.isConnected
    this.lockInfo = BleService.lockInfo || {}
  },
  methods: {
    async doRefresh() {
      if (!this.isConnected) return
      uni.showLoading({ title: '读取中...' })
      try {
        await BleService.readLockStatus()
      } catch (err) {
        uni.showToast({ title: err.message, icon: 'none' })
      } finally {
        uni.hideLoading()
      }
    },
    goBack() {
      uni.navigateBack()
    }
  }
}
</script>

<style scoped>
.container {
  min-height: 100vh;
  background: #f0f2f5;
  padding-bottom: 60rpx;
}

.status-header {
  position: relative;
  background: linear-gradient(135deg, #1a237e, #283593);
  padding: 60rpx 40rpx;
  overflow: hidden;
}
.status-header-bg {
  position: absolute;
  top: -60rpx;
  right: -60rpx;
  width: 300rpx;
  height: 300rpx;
  border-radius: 50%;
  background: rgba(255,255,255,0.05);
}
.status-main { position: relative; display: flex; flex-direction: column; align-items: center; }
.status-icon { font-size: 100rpx; margin-bottom: 20rpx; }
.status-title { font-size: 44rpx; font-weight: bold; color: #fff; margin-bottom: 10rpx; }
.status-sub { font-size: 26rpx; color: rgba(255,255,255,0.7); }

.card {
  background: #fff;
  border-radius: 20rpx;
  padding: 30rpx;
  margin: 20rpx 24rpx;
  box-shadow: 0 2rpx 16rpx rgba(0,0,0,0.06);
}
.card-title { font-size: 28rpx; font-weight: bold; color: #333; margin-bottom: 20rpx; }
.card-title-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20rpx; }
.clear-btn { font-size: 24rpx; color: #1a73e8; }

.electric-card { }
.electric-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16rpx; }
.electric-label { font-size: 28rpx; color: #333; }
.electric-val { font-size: 36rpx; font-weight: bold; color: #4caf50; }
.electric-val.mid { color: #ff9800; }
.electric-val.low { color: #f44336; }
.electric-bar-bg { width: 100%; height: 20rpx; background: #eee; border-radius: 10rpx; overflow: hidden; margin-bottom: 12rpx; }
.electric-bar-fill { height: 100%; border-radius: 10rpx; transition: width 0.5s; }
.electric-tip { font-size: 24rpx; color: #888; }

.info-grid { display: flex; flex-wrap: wrap; gap: 0; }
.info-cell {
  width: 50%;
  padding: 16rpx 0;
  border-bottom: 1rpx solid #f5f5f5;
  box-sizing: border-box;
}
.info-cell:nth-child(odd) { padding-right: 20rpx; }
.cell-label { font-size: 22rpx; color: #999; display: block; margin-bottom: 6rpx; }
.cell-val { font-size: 26rpx; color: #222; display: block; word-break: break-all; }
.cell-val.mono { font-family: monospace; font-size: 22rpx; }
.cell-val.small { font-size: 18rpx; }
.cell-val.online { color: #4caf50; }

.crypto-item { margin-bottom: 20rpx; }
.crypto-label { font-size: 24rpx; color: #888; display: block; margin-bottom: 6rpx; }
.crypto-val { font-size: 24rpx; color: #333; font-family: monospace; word-break: break-all; display: block; }

.raw-item { margin-bottom: 16rpx; }
.raw-label { font-size: 22rpx; color: #999; display: block; margin-bottom: 4rpx; }
.raw-val { font-size: 24rpx; color: #222; word-break: break-all; display: block; }
.raw-val.mono { font-family: monospace; }
.selectable { user-select: all; }

.actions { display: flex; gap: 20rpx; margin: 10rpx 24rpx; }
.action-btn { flex: 1; height: 80rpx; border-radius: 16rpx; font-size: 28rpx; }
.refresh-btn { background: #1a73e8; color: #fff; }
.refresh-btn:disabled { background: #ccc; }
.back-btn { background: #fff; color: #1a73e8; border: 2rpx solid #1a73e8; }

.history-scroll { max-height: 500rpx; }
.history-item { padding: 16rpx 0; border-bottom: 1rpx solid #f5f5f5; }
.history-top { display: flex; justify-content: space-between; margin-bottom: 8rpx; }
.history-time { font-size: 22rpx; color: #aaa; }
.history-state { font-size: 24rpx; color: #333; }
.history-state.open { color: #4caf50; }
.history-state.close { color: #f44336; }
.history-detail { display: flex; gap: 24rpx; }
.history-detail text { font-size: 20rpx; color: #888; }
</style>
