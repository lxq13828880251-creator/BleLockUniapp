<template>
  <view class="container">
    <!-- 设备信息头部 -->
    <view class="device-header" :class="{ connected: isConnected, disconnected: !isConnected }">
      <view class="device-header-inner">
        <text class="lock-icon">{{ isConnected ? '🔐' : '🔓' }}</text>
        <view class="device-header-info">
          <text class="device-name-title">{{ deviceName || '蓝牙锁' }}</text>
          <text class="device-mac-text">{{ mac }}</text>
        </view>
        <view class="conn-status-badge" :class="{ online: isConnected }">
          <text>{{ isConnected ? '已连接' : '未连接' }}</text>
        </view>
      </view>
      <!-- 锁状态大字显示 -->
      <view class="lock-state-display" v-if="lockStateText">
        <text class="lock-state-text">{{ lockStateText }}</text>
        <text class="lock-electric" v-if="electric !== null">🔋 电量: {{ electric }}%</text>
      </view>
    </view>

    <!-- 主操作区 -->
    <view class="card action-card">
      <view class="card-title">🔑 开锁密码</view>
      <view class="form-item">
        <text class="label">开锁密码（8位十进制数字）</text>
        <view class="psw-row">
          <input
            class="input"
            v-model="password"
            placeholder="08080606"
            maxlength="8"
            type="number"
          />
          <text class="rand-btn" @click="genRandPsw">随机</text>
        </view>
      </view>

      <!-- 开/关锁按钮 -->
      <view class="op-btns">
        <button class="op-btn open-btn" @click="doOpenLock" :disabled="!isConnected || loading">
          <text class="op-btn-icon">🔓</text>
          <text class="op-btn-text">开锁</text>
        </button>
        <button class="op-btn close-btn" @click="doCloseLock" :disabled="!isConnected || loading">
          <text class="op-btn-icon">🔒</text>
          <text class="op-btn-text">关锁</text>
        </button>
      </view>

      <!-- 读状态按钮 -->
      <button class="status-btn" @click="doReadStatus" :disabled="!isConnected || loading">
        <text class="op-btn-icon">📊</text>
        <text class="op-btn-text">读取锁状态</text>
      </button>
    </view>

    <!-- 自定义指令 -->
    <view class="card cmd-card">
      <view class="card-title">🛠 自定义指令（调试）</view>
      <view class="form-item">
        <text class="label">明文指令（Hex，将自动CCM加密后发送）</text>
        <input class="input mono" v-model="customCmd" placeholder="如: 016904000000000000000000" />
      </view>
      <view class="form-item">
        <text class="label">或直接发送原始Hex（不加密）</text>
        <input class="input mono" v-model="rawCmd" placeholder="原始hex字符串" />
      </view>
      <view class="cmd-btns">
        <button class="cmd-btn enc-btn" @click="sendEncryptedCmd" :disabled="!isConnected">加密发送</button>
        <button class="cmd-btn raw-btn" @click="sendRawCmd" :disabled="!isConnected">原始发送</button>
      </view>
    </view>

    <!-- 连接控制 -->
    <view class="card conn-card">
      <view class="card-title">🔗 连接管理</view>
      <view class="conn-info" v-if="lockInfo">
        <view class="info-row" v-if="lockInfo.nonce">
          <text class="info-label">Nonce:</text>
          <text class="info-val mono">{{ lockInfo.nonce }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">硬件版本:</text>
          <text class="info-val">{{ lockInfo.hwVersion || '--' }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">固件版本:</text>
          <text class="info-val">{{ lockInfo.fwVersion || '--' }}</text>
        </view>
        <view class="info-row">
          <text class="info-label">锁SN:</text>
          <text class="info-val mono">{{ lockInfo.lockSn || '--' }}</text>
        </view>
      </view>
      <view class="conn-btns">
        <button class="conn-btn disconnect-btn" @click="doDisconnect" v-if="isConnected">断开连接</button>
        <button class="conn-btn status-page-btn" @click="goStatusPage">查看完整状态 ›</button>
      </view>
    </view>

    <!-- 收到数据 -->
    <view class="card recv-card" v-if="lastReceive">
      <view class="card-title">📥 最近收到的数据</view>
      <view class="recv-item">
        <text class="recv-label">原始(Hex):</text>
        <text class="recv-val mono">{{ lastReceive.raw }}</text>
      </view>
      <view class="recv-item" v-if="lastReceive.decrypted">
        <text class="recv-label">解密结果:</text>
        <text class="recv-val mono">{{ lastReceive.decrypted }}</text>
      </view>
      <view class="recv-item" v-if="lastReceive.electric !== null">
        <text class="recv-label">电量:</text>
        <text class="recv-val">{{ lastReceive.electric }}%</text>
      </view>
      <view class="recv-item" v-if="lastReceive.lockStateText">
        <text class="recv-label">锁状态:</text>
        <text class="recv-val">{{ lastReceive.lockStateText }}</text>
      </view>
    </view>

    <!-- 日志 -->
    <view class="card log-card" v-if="logs.length > 0">
      <view class="card-title-row">
        <text class="card-title">📜 操作日志</text>
        <text class="clear-btn" @click="logs = []">清空</text>
      </view>
      <scroll-view scroll-y class="log-scroll">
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
  name: 'ControlPage',
  data() {
    return {
      deviceName: '',
      mac: '',
      isConnected: false,
      loading: false,
      password: '08080606',
      customCmd: '',
      rawCmd: '',
      lockStateText: '',
      electric: null,
      lockInfo: null,
      lastReceive: null,
      logs: [],
    }
  },
  onLoad(options) {
    this.deviceName = decodeURIComponent(options.deviceName || '蓝牙锁')
    this.mac = decodeURIComponent(options.mac || '')
    this.isConnected = BleService.isConnected
    this.lockInfo = BleService.lockInfo

    // 注册回调
    BleService.on('receiveData', (data) => {
      this.lastReceive = data
      if (data.electric !== null) this.electric = data.electric
      if (data.lockStateText) this.lockStateText = data.lockStateText
      this.addLog(`收到: 状态=${data.lockStateText || '?'}, 电量=${data.electric ?? '?'}%`)
      this.lockInfo = BleService.lockInfo
    })

    BleService.on('lockOpened', (data) => {
      this.lockStateText = '已开锁 🔓'
      uni.showToast({ title: '开锁成功！', icon: 'success', duration: 2000 })
      this.addLog('✅ 开锁成功！')
    })

    BleService.on('lockClosed', (data) => {
      this.lockStateText = '已关锁 🔒'
      uni.showToast({ title: '关锁成功！', icon: 'success', duration: 2000 })
      this.addLog('✅ 关锁成功！')
    })

    BleService.on('disconnected', () => {
      this.isConnected = false
      this.lockStateText = ''
      uni.showToast({ title: '蓝牙已断开', icon: 'none' })
      this.addLog('❌ 蓝牙连接断开')
    })

    BleService.on('error', (msg) => {
      this.addLog('❌ ' + msg)
      uni.showToast({ title: msg, icon: 'none', duration: 3000 })
    })

    BleService.on('log', (msg) => {
      this.addLog(msg)
    })
  },

  methods: {
    async doOpenLock() {
      if (!this.password || this.password.length < 4) {
        uni.showToast({ title: '请输入开锁密码', icon: 'none' })
        return
      }
      this.loading = true
      uni.showLoading({ title: '开锁中...' })
      try {
        await BleService.openLock(this.password)
        this.addLog('开锁指令已发送，等待响应...')
      } catch (err) {
        uni.showModal({ title: '开锁失败', content: err.message, showCancel: false })
        this.addLog('❌ 开锁失败: ' + err.message)
      } finally {
        uni.hideLoading()
        this.loading = false
      }
    },

    async doCloseLock() {
      this.loading = true
      uni.showLoading({ title: '关锁中...' })
      try {
        await BleService.closeLock(this.password)
        this.addLog('关锁指令已发送，等待响应...')
      } catch (err) {
        uni.showModal({ title: '关锁失败', content: err.message, showCancel: false })
        this.addLog('❌ 关锁失败: ' + err.message)
      } finally {
        uni.hideLoading()
        this.loading = false
      }
    },

    async doReadStatus() {
      this.loading = true
      uni.showLoading({ title: '读取中...' })
      try {
        await BleService.readLockStatus()
        this.addLog('状态读取指令已发送...')
      } catch (err) {
        this.addLog('❌ 读取状态失败: ' + err.message)
      } finally {
        uni.hideLoading()
        this.loading = false
      }
    },

    async sendEncryptedCmd() {
      if (!this.customCmd) return
      try {
        await BleService.sendEncryptedCmd(this.customCmd)
        this.addLog('加密指令已发送: ' + this.customCmd)
      } catch (err) {
        this.addLog('❌ 发送失败: ' + err.message)
      }
    },

    async sendRawCmd() {
      if (!this.rawCmd) return
      try {
        await BleService.sendRawHex(this.rawCmd)
        this.addLog('原始指令已发送: ' + this.rawCmd)
      } catch (err) {
        this.addLog('❌ 发送失败: ' + err.message)
      }
    },

    async doDisconnect() {
      await BleService.disconnect()
      this.isConnected = false
      uni.showToast({ title: '已断开', icon: 'none' })
    },

    goStatusPage() {
      uni.navigateTo({ url: '/pages/status/status' })
    },

    genRandPsw() {
      this.password = String(Math.floor(Math.random() * 100000000)).padStart(8, '0')
    },

    addLog(msg) {
      const now = new Date()
      const time = `${now.getHours().toString().padStart(2,'0')}:${now.getMinutes().toString().padStart(2,'0')}:${now.getSeconds().toString().padStart(2,'0')}`
      this.logs.unshift({ time, msg })
      if (this.logs.length > 100) this.logs.pop()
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
.device-header {
  padding: 40rpx;
  background: linear-gradient(135deg, #2e7d32, #1b5e20);
  transition: background 0.3s;
}
.device-header.disconnected {
  background: linear-gradient(135deg, #757575, #424242);
}
.device-header-inner {
  display: flex;
  align-items: center;
  gap: 20rpx;
  margin-bottom: 20rpx;
}
.lock-icon { font-size: 60rpx; }
.device-header-info { flex: 1; }
.device-name-title { font-size: 34rpx; font-weight: bold; color: #fff; display: block; }
.device-mac-text { font-size: 22rpx; color: rgba(255,255,255,0.75); font-family: monospace; }
.conn-status-badge {
  padding: 8rpx 20rpx;
  border-radius: 30rpx;
  background: rgba(255,255,255,0.2);
  font-size: 22rpx;
  color: #fff;
}
.conn-status-badge.online { background: rgba(76,175,80,0.8); }
.lock-state-display { text-align: center; padding: 16rpx 0 0; }
.lock-state-text { font-size: 40rpx; color: #fff; font-weight: bold; display: block; }
.lock-electric { font-size: 26rpx; color: rgba(255,255,255,0.85); display: block; margin-top: 8rpx; }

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

.form-item { margin-bottom: 24rpx; }
.label { font-size: 24rpx; color: #666; display: block; margin-bottom: 8rpx; }
.input {
  width: 100%;
  height: 72rpx;
  border: 1rpx solid #ddd;
  border-radius: 10rpx;
  padding: 0 20rpx;
  font-size: 28rpx;
  box-sizing: border-box;
  background: #fafafa;
}
.mono { font-family: monospace; font-size: 24rpx; }
.psw-row { display: flex; gap: 16rpx; align-items: center; }
.psw-row .input { flex: 1; }
.rand-btn {
  padding: 0 28rpx;
  height: 72rpx;
  line-height: 72rpx;
  background: #e8f0fe;
  color: #1a73e8;
  border-radius: 10rpx;
  font-size: 24rpx;
  white-space: nowrap;
}

.op-btns { display: flex; gap: 20rpx; margin-bottom: 20rpx; }
.op-btn {
  flex: 1;
  height: 100rpx;
  border-radius: 16rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6rpx;
}
.open-btn { background: #4caf50; }
.close-btn { background: #f44336; }
.op-btn:disabled { background: #ccc; }
.op-btn-icon { font-size: 36rpx; color: #fff; }
.op-btn-text { font-size: 26rpx; color: #fff; font-weight: bold; }

.status-btn {
  width: 100%;
  height: 80rpx;
  border-radius: 16rpx;
  background: #1a73e8;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
}
.status-btn:disabled { background: #ccc; }
.status-btn .op-btn-icon { color: #fff; }
.status-btn .op-btn-text { color: #fff; }

.cmd-btns { display: flex; gap: 16rpx; }
.cmd-btn {
  flex: 1;
  height: 72rpx;
  border-radius: 10rpx;
  font-size: 26rpx;
}
.enc-btn { background: #7b1fa2; color: #fff; }
.raw-btn { background: #ef6c00; color: #fff; }
.cmd-btn:disabled { background: #ccc; }

.conn-info { margin-bottom: 20rpx; }
.info-row { display: flex; margin-bottom: 12rpx; gap: 16rpx; }
.info-label { font-size: 24rpx; color: #888; min-width: 120rpx; }
.info-val { font-size: 24rpx; color: #333; }

.conn-btns { display: flex; gap: 16rpx; }
.conn-btn {
  flex: 1;
  height: 72rpx;
  border-radius: 10rpx;
  font-size: 26rpx;
}
.disconnect-btn { background: #e53935; color: #fff; }
.status-page-btn { background: #1a73e8; color: #fff; }

.recv-item { margin-bottom: 12rpx; }
.recv-label { font-size: 24rpx; color: #888; display: block; margin-bottom: 4rpx; }
.recv-val { font-size: 26rpx; color: #222; word-break: break-all; }

.log-scroll { max-height: 400rpx; }
.log-item { display: flex; gap: 12rpx; padding: 8rpx 0; border-bottom: 1rpx solid #f5f5f5; }
.log-time { font-size: 20rpx; color: #aaa; min-width: 120rpx; }
.log-msg { font-size: 22rpx; color: #555; flex: 1; line-height: 1.5; }
</style>
