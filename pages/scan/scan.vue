<template>
  <view class="container">
    <!-- 头部 -->
    <view class="header">
      <view class="header-icon">🔍</view>
      <text class="header-title">蓝牙锁检测工具</text>
      <text class="header-sub">扫描周围的蓝牙锁设备</text>
    </view>

    <!-- 配置区域 -->
    <view class="card config-card">
      <view class="card-title">⚙️ 连接配置</view>
      <view class="form-item">
        <text class="label">AES密钥(32位Hex)</text>
        <input
          class="input"
          v-model="aesKey"
          placeholder="2B7E1516010101010101010101010101"
          maxlength="32"
        />
      </view>
      <view class="form-item">
        <text class="label">设备名称过滤（留空扫描全部）</text>
        <input
          class="input"
          v-model="filterName"
          placeholder="如: LinkpowerLock"
        />
      </view>
    </view>

    <!-- 扫描按钮 -->
    <view class="scan-btn-wrap">
      <button
        class="scan-btn"
        :class="{ scanning: isScanning }"
        @click="toggleScan"
      >
        <text class="scan-btn-icon">{{ isScanning ? '⏹' : '📡' }}</text>
        <text class="scan-btn-text">{{ isScanning ? '停止扫描' : '开始扫描' }}</text>
      </button>
      <text class="scan-tip" v-if="isScanning">扫描中... 请唤醒蓝牙锁（按一下锁体按键）</text>
    </view>

    <!-- 设备列表 -->
    <view class="card device-list-card" v-if="devices.length > 0">
      <view class="card-title">📋 发现设备 ({{ devices.length }})</view>
      <view
        class="device-item"
        v-for="(device, index) in devices"
        :key="device.deviceId"
        @click="connectDevice(device)"
      >
        <view class="device-signal">
          <text class="signal-icon">{{ getSignalIcon(device.rssi) }}</text>
          <text class="signal-val">{{ device.rssi }}dBm</text>
        </view>
        <view class="device-info">
          <text class="device-name">{{ device.name || '未知设备' }}</text>
          <text class="device-mac">MAC: {{ device.mac }}</text>
          <view class="device-detail" v-if="device.hwVersion || device.fwVersion">
            <text class="device-ver">HW: {{ device.hwVersion || '--' }}  FW: {{ device.fwVersion || '--' }}</text>
            <text class="device-sn" v-if="device.lockSn">SN: {{ device.lockSn }}</text>
          </view>
          <text class="device-adv" v-if="device.advertisHex">广播: {{ device.advertisHex }}</text>
        </view>
        <view class="device-connect-btn">
          <text>连接 ›</text>
        </view>
      </view>
    </view>

    <!-- 空状态 -->
    <view class="empty-state" v-else-if="!isScanning && scanDone">
      <text class="empty-icon">📵</text>
      <text class="empty-text">未发现蓝牙锁设备</text>
      <text class="empty-sub">请确保：①锁已通电 ②手机蓝牙已开启 ③已唤醒锁（按锁体按键）</text>
    </view>

    <!-- 日志区域 -->
    <view class="card log-card" v-if="logs.length > 0">
      <view class="card-title-row">
        <text class="card-title">📜 操作日志</text>
        <text class="clear-btn" @click="clearLogs">清空</text>
      </view>
      <scroll-view scroll-y class="log-scroll" :scroll-top="logScrollTop">
        <view class="log-item" v-for="(item, i) in logs" :key="i">
          <text class="log-time">{{ item.time }}</text>
          <text class="log-msg">{{ item.msg }}</text>
        </view>
      </scroll-view>
    </view>
  </view>
</template>

<script>
const BleService = require('../../utils/bleService.js')

export default {
  name: 'ScanPage',
  data() {
    return {
      aesKey: '2B7E1516010101010101010101010101',
      filterName: '',
      isScanning: false,
      scanDone: false,
      devices: [],
      logs: [],
      logScrollTop: 0,
    }
  },
  onLoad() {
    this.setupCallbacks()
  },
  onUnload() {
    BleService.stopScan()
  },
  methods: {
    setupCallbacks() {
      BleService.on('scanResult', (device) => {
        // 名称过滤
        if (this.filterName && !device.name.includes(this.filterName)) return
        // 去重
        const idx = this.devices.findIndex(d => d.deviceId === device.deviceId)
        if (idx >= 0) {
          this.$set(this.devices, idx, device)
        } else {
          this.devices.push(device)
          this.addLog(`发现: ${device.name} [${device.mac}] RSSI:${device.rssi}`)
        }
      })

      BleService.on('log', (msg) => {
        this.addLog(msg)
      })

      BleService.on('error', (msg) => {
        uni.showToast({ title: msg, icon: 'none', duration: 3000 })
        this.addLog('❌ ' + msg)
      })
    },

    async toggleScan() {
      if (this.isScanning) {
        BleService.stopScan()
        this.isScanning = false
        return
      }

      this.devices = []
      this.scanDone = false

      try {
        uni.showLoading({ title: '初始化蓝牙...' })
        await BleService.init()
        uni.hideLoading()

        // 更新key配置
        if (this.aesKey && this.aesKey.length === 32) {
          BleService.config.defaultKey = this.aesKey
        }

        this.isScanning = true
        this.addLog('开始扫描...')
        await BleService.startScan(15000)

        // 15秒后自动结束
        setTimeout(() => {
          this.isScanning = false
          this.scanDone = true
          this.addLog(`扫描结束，共发现 ${this.devices.length} 个设备`)
        }, 15000)

      } catch (err) {
        uni.hideLoading()
        this.isScanning = false
        uni.showModal({
          title: '提示',
          content: err.message || '初始化失败',
          showCancel: false
        })
        this.addLog('❌ ' + err.message)
      }
    },

    async connectDevice(device) {
      uni.showLoading({ title: '连接中...' })
      try {
        this.addLog(`连接设备: ${device.name} [${device.mac}]`)
        await BleService.connect(device, this.aesKey || undefined)
        uni.hideLoading()
        this.addLog('✅ 连接成功，跳转控制页')
        // 跳转到控制页
        uni.navigateTo({
          url: `/pages/control/control?deviceName=${encodeURIComponent(device.name)}&mac=${encodeURIComponent(device.mac)}`
        })
      } catch (err) {
        uni.hideLoading()
        uni.showModal({
          title: '连接失败',
          content: err.message,
          showCancel: false
        })
        this.addLog('❌ 连接失败: ' + err.message)
      }
    },

    getSignalIcon(rssi) {
      if (rssi >= -60) return '📶'
      if (rssi >= -75) return '🔶'
      return '🔴'
    },

    addLog(msg) {
      const now = new Date()
      const time = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`
      this.logs.unshift({ time, msg })
      if (this.logs.length > 100) this.logs.pop()
    },

    clearLogs() {
      this.logs = []
    }
  }
}
</script>

<style scoped>
.container {
  min-height: 100vh;
  background: #f0f2f5;
  padding-bottom: 40rpx;
}

.header {
  background: linear-gradient(135deg, #1a73e8, #0d47a1);
  padding: 60rpx 40rpx 50rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.header-icon { font-size: 80rpx; margin-bottom: 16rpx; }
.header-title { font-size: 44rpx; font-weight: bold; color: #fff; margin-bottom: 8rpx; }
.header-sub { font-size: 26rpx; color: rgba(255,255,255,0.8); }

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

.config-card { margin-top: 24rpx; }
.form-item { margin-bottom: 20rpx; }
.label { font-size: 24rpx; color: #666; display: block; margin-bottom: 8rpx; }
.input {
  width: 100%;
  height: 72rpx;
  border: 1rpx solid #ddd;
  border-radius: 10rpx;
  padding: 0 20rpx;
  font-size: 26rpx;
  box-sizing: border-box;
  background: #fafafa;
}

.scan-btn-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 10rpx 24rpx 20rpx;
}
.scan-btn {
  width: 100%;
  height: 100rpx;
  border-radius: 50rpx;
  background: #1a73e8;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 16rpx;
  box-shadow: 0 8rpx 24rpx rgba(26,115,232,0.4);
}
.scan-btn.scanning {
  background: #e53935;
  box-shadow: 0 8rpx 24rpx rgba(229,57,53,0.4);
}
.scan-btn-icon { font-size: 40rpx; }
.scan-btn-text { font-size: 34rpx; color: #fff; font-weight: bold; }
.scan-tip { font-size: 24rpx; color: #1a73e8; margin-top: 16rpx; }

.device-list-card { padding: 30rpx 20rpx; }
.device-item {
  display: flex;
  align-items: center;
  padding: 24rpx 16rpx;
  border-bottom: 1rpx solid #f0f0f0;
  gap: 16rpx;
}
.device-item:last-child { border-bottom: none; }
.device-signal { width: 90rpx; text-align: center; }
.signal-icon { font-size: 40rpx; display: block; }
.signal-val { font-size: 20rpx; color: #888; }
.device-info { flex: 1; }
.device-name { font-size: 30rpx; font-weight: bold; color: #222; display: block; margin-bottom: 6rpx; }
.device-mac { font-size: 22rpx; color: #666; display: block; margin-bottom: 4rpx; font-family: monospace; }
.device-detail { display: flex; gap: 20rpx; margin-bottom: 4rpx; }
.device-ver { font-size: 22rpx; color: #888; }
.device-sn { font-size: 22rpx; color: #888; }
.device-adv { font-size: 20rpx; color: #aaa; font-family: monospace; }
.device-connect-btn { color: #1a73e8; font-size: 28rpx; }

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 40rpx;
}
.empty-icon { font-size: 100rpx; margin-bottom: 24rpx; }
.empty-text { font-size: 32rpx; color: #333; margin-bottom: 16rpx; }
.empty-sub { font-size: 24rpx; color: #888; text-align: center; line-height: 1.6; }

.log-card { }
.log-scroll { max-height: 400rpx; }
.log-item {
  display: flex;
  gap: 12rpx;
  padding: 8rpx 0;
  border-bottom: 1rpx solid #f5f5f5;
}
.log-time { font-size: 20rpx; color: #aaa; min-width: 120rpx; }
.log-msg { font-size: 22rpx; color: #555; flex: 1; line-height: 1.5; }
</style>
