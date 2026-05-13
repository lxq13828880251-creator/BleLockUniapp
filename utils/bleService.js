/**
 * 蓝牙锁服务核心模块
 * 基于原始小程序 blueApi1.js 移植到 uni-app
 * 
 * 协议说明：
 * - 服务UUID：0000CCD0-0000-1000-8000-00805F9B34FB
 * - 写特征值：0000CCD2-0000-1000-8000-00805F9B34FB
 * - 读特征值：0000CCD1-0000-1000-8000-00805F9B34FB
 * - 加密方式：AES-CCM
 * - nonce由广播数据ECB加密后按规则截取
 */
const CryptoUtil = require('./cryptoUtil.js')

// ==================== 协议配置（可按实际修改）====================
const CONFIG = {
  // 蓝牙服务 UUID
  serviceUUID: '0000CCD0-0000-1000-8000-00805F9B34FB',
  // 写特征值 UUID
  writeCharUUID: '0000CCD2-0000-1000-8000-00805F9B34FB',
  // 读特征值 UUID
  readCharUUID: '0000CCD1-0000-1000-8000-00805F9B34FB',
  // 默认AES加密key（hex，32字符=16字节），可在控制页面动态修改
  defaultKey: '2B7E1516010101010101010101010101',
  // CCM协议头（hex字符串）
  ccmHander: '61697061646c6f636b3836323331',
  // 扫描时过滤的服务UUID（可为空数组扫描全部）
  scanServices: ['CCD0'],
  // 每包最大字节数*2（hex字符长度）= 20字节
  packetSize: 40,
}

// ==================== 状态存储 ====================
let _deviceId = ''          // 当前连接的设备ID
let _serviceId = ''         // 当前服务ID
let _nonce = ''             // 当前会话nonce
let _electric = 0           // 电量
let _lockState = ''         // 锁状态
let _hwVersion = ''         // 硬件版本
let _fwVersion = ''         // 固件版本
let _lockSn = ''            // 锁SN（广播中截取）
let _randomVal = ''         // 广播随机值
let _mac = ''               // 锁MAC（广播截取）
let _opKey = ''             // 当前使用的开锁key

// 回调注册表
const _callbacks = {
  onScanResult: null,    // 扫描到设备回调
  onConnected: null,     // 连接成功回调
  onDisconnected: null,  // 断开回调
  onReceiveData: null,   // 收到数据回调
  onLockOpened: null,    // 开锁成功回调
  onLockClosed: null,    // 关锁成功回调
  onError: null,         // 错误回调
  onLog: null,           // 日志回调
}

// ==================== 工具函数 ====================
function log(msg) {
  console.log('[BLE]', msg)
  if (_callbacks.onLog) _callbacks.onLog(msg)
}

function emitError(msg) {
  console.error('[BLE Error]', msg)
  if (_callbacks.onError) _callbacks.onError(msg)
}

/**
 * ArrayBuffer 转 hex 字符串
 */
function ab2hex(buffer) {
  return Array.prototype.map.call(
    new Uint8Array(buffer),
    bit => ('00' + bit.toString(16)).slice(-2)
  ).join('')
}

/**
 * hex 字符串转 ArrayBuffer
 */
function hex2ab(hex) {
  const len = hex.length / 2
  const buffer = new ArrayBuffer(len)
  const view = new DataView(buffer)
  for (let i = 0; i < len; i++) {
    view.setUint8(i, parseInt(hex.substring(i * 2, i * 2 + 2), 16))
  }
  return buffer
}

/**
 * hex 转 十进制整数
 */
function hex2int(hex) {
  return parseInt(hex, 16)
}

/**
 * 数据分包（每20字节一包）
 */
function dataSubPck(datahex) {
  const packets = []
  for (let i = 0; i < datahex.length; i += CONFIG.packetSize) {
    packets.push(datahex.substring(i, i + CONFIG.packetSize))
  }
  return packets
}

/**
 * 字符串MAC格式化：加冒号
 */
function str2mac(str) {
  return str.replace(/\w(?=(\w{2})+$)/g, '$&:').toUpperCase()
}

// ==================== Nonce 生成 ====================
/**
 * 根据广播随机值生成nonce
 * @param {string} randomVal - 广播前4字节（8字符hex）
 * @param {string} key - AES密钥
 */
function buildNonce(randomVal, key) {
  const mic = randomVal + '000000000000000000000000'
  const ecbResult = CryptoUtil.bytesToHex(CryptoUtil.ecbEncrypt(mic, key))
  log('ECB加密结果: ' + ecbResult)
  const nonce = CryptoUtil.getNonceFromEcbResult(ecbResult)
  log('生成Nonce: ' + nonce)
  return nonce
}

// ==================== 指令构建 ====================
/**
 * 构建开锁CCM加密指令
 * @param {string} password - 开锁密码（8位数字字符串，转hex）
 */
function buildOpenLockCmd(password, key, nonce) {
  // 命令: 016E04 + 开锁密码(4字节=8hex) + 填充
  const openlockContent = '016E04' + password + '000000000000000000'
  const encrypted = CryptoUtil.ccmEncrypt(CONFIG.ccmHander, openlockContent, key, nonce)
  return CryptoUtil.bytesToHex(encrypted)
}

/**
 * 构建关锁CCM加密指令
 */
function buildCloseLockCmd(password, key, nonce) {
  const content = '016304' + password + '000000000000000000'
  const encrypted = CryptoUtil.ccmEncrypt(CONFIG.ccmHander, content, key, nonce)
  return CryptoUtil.bytesToHex(encrypted)
}

/**
 * 构建读状态指令（读操作触发，通过onBLECharacteristicValueChange接收）
 * 这里发送一个状态查询命令（部分锁型号支持）
 */
function buildStatusCmd(key, nonce) {
  // 状态查询指令 0x0169
  const content = '016904' + '0000000000000000000000'
  const encrypted = CryptoUtil.ccmEncrypt(CONFIG.ccmHander, content, key, nonce)
  return CryptoUtil.bytesToHex(encrypted)
}

// ==================== 蓝牙核心服务对象 ====================
const BleService = {

  // 暴露配置（可在外部修改）
  config: CONFIG,

  // 暴露当前连接状态
  get isConnected() { return !!_deviceId },
  get deviceId() { return _deviceId },
  get lockInfo() {
    return {
      mac: _mac ? str2mac(_mac) : '',
      rawMac: _mac,
      hwVersion: _hwVersion,
      fwVersion: _fwVersion,
      lockSn: _lockSn,
      electric: _electric,
      lockState: _lockState,
      nonce: _nonce,
      deviceId: _deviceId,
    }
  },

  /**
   * 注册回调
   */
  on(event, callback) {
    if (_callbacks.hasOwnProperty('on' + event.charAt(0).toUpperCase() + event.slice(1))) {
      _callbacks['on' + event.charAt(0).toUpperCase() + event.slice(1)] = callback
    }
    return this
  },

  /**
   * 初始化蓝牙模块
   */
  init() {
    return new Promise((resolve, reject) => {
      // 先关闭再打开，确保状态干净
      uni.closeBluetoothAdapter({
        complete: () => {
          uni.openBluetoothAdapter({
            success: () => {
              log('蓝牙适配器初始化成功')
              resolve()
            },
            fail: (err) => {
              log('蓝牙初始化失败: ' + JSON.stringify(err))
              if (err.errCode === 10001 || err.errno === 103) {
                reject(new Error('请打开手机蓝牙后重试'))
              } else {
                reject(new Error('蓝牙初始化失败: ' + (err.errMsg || JSON.stringify(err))))
              }
            }
          })
        }
      })
    })
  },

  /**
   * 开始扫描蓝牙设备
   * @param {number} timeout - 扫描超时（毫秒），默认10秒
   */
  startScan(timeout = 10000) {
    return new Promise((resolve, reject) => {
      log('开始扫描蓝牙设备...')
      uni.startBluetoothDevicesDiscovery({
        services: CONFIG.scanServices,
        allowDuplicatesKey: false,
        powerLevel: 'high',
        success: (res) => {
          log('扫描启动成功')
          // 监听新设备
          uni.onBluetoothDeviceFound((result) => {
            result.devices.forEach(device => {
              const advertisHex = ab2hex(device.advertisData || new ArrayBuffer(0))
              let macStr = ''

              // Android: deviceId 就是 MAC
              // iOS: 从广播数据截取 MAC
              const sysInfo = uni.getSystemInfoSync()
              if (sysInfo.platform === 'ios') {
                macStr = advertisHex.substring(18, 30).toUpperCase()
              } else {
                macStr = (device.deviceId || '').toUpperCase().replace(/:/g, '')
              }

              const deviceInfo = {
                deviceId: device.deviceId,
                name: device.name || device.localName || '未知设备',
                rssi: device.RSSI,
                mac: str2mac(macStr) || device.deviceId,
                rawMac: macStr,
                advertisHex,
                // 解析广播信息
                randomVal: advertisHex.substring(0, 8),
                lockSn: advertisHex.substring(8, 12),
                hwVersion: advertisHex.substring(12, 14),
                fwVersion: advertisHex.substring(14, 18),
              }

              log(`发现设备: ${deviceInfo.name} [${deviceInfo.mac}] RSSI:${deviceInfo.rssi}`)
              if (_callbacks.onScanResult) {
                _callbacks.onScanResult(deviceInfo)
              }
            })
          })
          resolve()
        },
        fail: (err) => {
          reject(new Error('扫描启动失败: ' + (err.errMsg || JSON.stringify(err))))
        }
      })

      // 超时自动停止
      if (timeout > 0) {
        setTimeout(() => {
          this.stopScan()
        }, timeout)
      }
    })
  },

  /**
   * 停止扫描
   */
  stopScan() {
    uni.stopBluetoothDevicesDiscovery({
      success: () => log('停止扫描'),
      fail: () => {}
    })
  },

  /**
   * 连接设备
   * @param {object} device - 设备信息对象（来自扫描结果）
   * @param {string} key - AES密钥（hex字符串），不传则用默认key
   */
  connect(device, key) {
    _opKey = key || CONFIG.defaultKey
    _randomVal = device.randomVal || ''
    _lockSn = device.lockSn || ''
    _hwVersion = device.hwVersion || ''
    _fwVersion = device.fwVersion || ''
    _mac = device.rawMac || ''

    // 先生成nonce
    if (_randomVal) {
      _nonce = buildNonce(_randomVal, _opKey)
    }

    return new Promise((resolve, reject) => {
      this.stopScan()
      log(`连接设备: ${device.deviceId}`)
      uni.createBLEConnection({
        deviceId: device.deviceId,
        success: () => {
          _deviceId = device.deviceId
          log('连接成功: ' + device.deviceId)

          // 监听连接状态变化
          uni.onBLEConnectionStateChange((stateRes) => {
            if (!stateRes.connected) {
              log('蓝牙连接已断开')
              _deviceId = ''
              _serviceId = ''
              if (_callbacks.onDisconnected) _callbacks.onDisconnected()
            }
          })

          // 获取服务列表
          this._getServices(device.deviceId)
            .then(() => {
              if (_callbacks.onConnected) _callbacks.onConnected(this.lockInfo)
              resolve(this.lockInfo)
            })
            .catch(reject)
        },
        fail: (err) => {
          log('连接失败: ' + JSON.stringify(err))
          reject(new Error('连接失败: ' + (err.errMsg || JSON.stringify(err))))
        }
      })
    })
  },

  /**
   * 断开连接
   */
  disconnect() {
    if (!_deviceId) return Promise.resolve()
    return new Promise((resolve) => {
      uni.closeBLEConnection({
        deviceId: _deviceId,
        complete: () => {
          _deviceId = ''
          _serviceId = ''
          log('已断开连接')
          resolve()
        }
      })
    })
  },

  /**
   * 开锁
   * @param {string} password - 开锁密码（8位十进制数字字符串，如 "08080606"）
   */
  openLock(password) {
    if (!_deviceId) return Promise.reject(new Error('设备未连接'))
    if (!_nonce) return Promise.reject(new Error('Nonce未生成，请重新扫描连接'))

    log('执行开锁，密码: ' + password)
    const cmd = buildOpenLockCmd(password, _opKey, _nonce)
    log('开锁指令(hex): ' + cmd)
    return this._writeAndListen(cmd)
  },

  /**
   * 关锁
   * @param {string} password - 密码
   */
  closeLock(password) {
    if (!_deviceId) return Promise.reject(new Error('设备未连接'))
    if (!_nonce) return Promise.reject(new Error('Nonce未生成'))

    log('执行关锁')
    const cmd = buildCloseLockCmd(password, _opKey, _nonce)
    return this._writeAndListen(cmd)
  },

  /**
   * 读取锁状态
   */
  readLockStatus() {
    if (!_deviceId) return Promise.reject(new Error('设备未连接'))
    if (!_nonce) return Promise.reject(new Error('Nonce未生成'))

    log('读取锁状态')
    const cmd = buildStatusCmd(_opKey, _nonce)
    return this._writeAndListen(cmd)
  },

  /**
   * 发送自定义指令（hex字符串，无需加密，直接发送）
   */
  sendRawHex(hexStr) {
    if (!_deviceId) return Promise.reject(new Error('设备未连接'))
    return this._write(hexStr)
  },

  /**
   * 发送自定义明文指令（先CCM加密再发送）
   */
  sendEncryptedCmd(plainHex) {
    if (!_deviceId) return Promise.reject(new Error('设备未连接'))
    if (!_nonce) return Promise.reject(new Error('Nonce未生成'))
    const encrypted = CryptoUtil.ccmEncrypt(CONFIG.ccmHander, plainHex, _opKey, _nonce)
    const cmd = CryptoUtil.bytesToHex(encrypted)
    log('发送加密指令: ' + cmd)
    return this._writeAndListen(cmd)
  },

  // ==================== 内部方法 ====================

  /**
   * 获取服务列表
   */
  _getServices(deviceId) {
    return new Promise((resolve, reject) => {
      // 等待服务发现
      setTimeout(() => {
        uni.getBLEDeviceServices({
          deviceId,
          success: (res) => {
            log('服务列表: ' + res.services.map(s => s.uuid).join(', '))
            let found = false
            for (const svc of res.services) {
              if (svc.uuid.toUpperCase() === CONFIG.serviceUUID.toUpperCase()) {
                _serviceId = svc.uuid
                found = true
                break
              }
            }
            if (!found) {
              // 如果没找到精确匹配，取第一个服务
              if (res.services.length > 0) {
                _serviceId = res.services[0].uuid
                log('未找到目标服务，使用第一个服务: ' + _serviceId)
              }
            }
            log('使用服务: ' + _serviceId)
            this._setupNotify(deviceId)
              .then(resolve)
              .catch(reject)
          },
          fail: (err) => {
            reject(new Error('获取服务失败: ' + (err.errMsg || JSON.stringify(err))))
          }
        })
      }, 600)
    })
  },

  /**
   * 开启通知（监听锁回包）
   */
  _setupNotify(deviceId) {
    return new Promise((resolve, reject) => {
      // 开启特征值通知
      uni.notifyBLECharacteristicValueChange({
        deviceId,
        serviceId: _serviceId,
        characteristicId: CONFIG.readCharUUID,
        state: true,
        success: () => {
          log('通知特征值开启成功')
          // 注册数据接收
          uni.onBLECharacteristicValueChange((notifyRes) => {
            const hexData = ab2hex(notifyRes.value)
            log('收到原始数据: ' + hexData)
            this._handleReceive(hexData)
          })
          resolve()
        },
        fail: (err) => {
          // 通知开启失败不阻断流程（有些锁只支持读轮询）
          log('通知特征值开启失败（非致命）: ' + JSON.stringify(err))
          uni.onBLECharacteristicValueChange((notifyRes) => {
            const hexData = ab2hex(notifyRes.value)
            log('收到原始数据: ' + hexData)
            this._handleReceive(hexData)
          })
          resolve()
        }
      })
    })
  },

  /**
   * 写数据并等待响应
   */
  _writeAndListen(hexStr) {
    return new Promise((resolve, reject) => {
      this._write(hexStr)
        .then(() => {
          // 写成功后1.8秒内监听返回
          setTimeout(() => {
            uni.readBLECharacteristicValue({
              deviceId: _deviceId,
              serviceId: _serviceId,
              characteristicId: CONFIG.readCharUUID,
              success: () => log('主动读取触发'),
              fail: () => {}
            })
          }, 500)
          resolve()
        })
        .catch(reject)
    })
  },

  /**
   * 写数据（自动分包）
   */
  _write(hexStr) {
    const packets = dataSubPck(hexStr)
    log(`发送数据(共${packets.length}包): ${hexStr}`)

    const sendNext = (index) => {
      return new Promise((resolve, reject) => {
        if (index >= packets.length) {
          resolve()
          return
        }
        const buffer = hex2ab(packets[index])
        uni.writeBLECharacteristicValue({
          deviceId: _deviceId,
          serviceId: _serviceId,
          characteristicId: CONFIG.writeCharUUID,
          value: buffer,
          success: () => {
            log(`包[${index + 1}/${packets.length}]发送成功`)
            sendNext(index + 1).then(resolve).catch(reject)
          },
          fail: (err) => {
            reject(new Error('写入失败: ' + (err.errMsg || JSON.stringify(err))))
          }
        })
      })
    }
    return sendNext(0)
  },

  /**
   * 处理接收到的数据
   */
  _handleReceive(hexData) {
    log('处理接收数据: ' + hexData)

    // 尝试CCM解密
    let decrypted = null
    if (_nonce) {
      try {
        const decryptedBytes = CryptoUtil.ccmDecrypt(CONFIG.ccmHander, hexData, _opKey, _nonce)
        if (decryptedBytes) {
          decrypted = CryptoUtil.bytesToHex(decryptedBytes)
          log('CCM解密结果: ' + decrypted)
        }
      } catch (e) {
        log('解密失败，原始数据: ' + hexData)
      }
    }

    const result = {
      raw: hexData,
      decrypted: decrypted,
      electric: null,
      lockStateCode: null,
      lockStateText: '未知',
      hwVersion: _hwVersion,
      fwVersion: _fwVersion,
      mac: _mac ? str2mac(_mac) : '',
      lockSn: _lockSn,
    }

    if (decrypted && decrypted.length >= 10) {
      // 解析电量: 字节4（hex位置8-9）
      const electricHex = decrypted.slice(8, 10)
      _electric = hex2int(electricHex)
      result.electric = _electric

      // 解析锁状态: 字节3（hex位置6-7）
      const lockStateHex = decrypted.slice(6, 8)
      const lockStateCode = hex2int(lockStateHex)
      result.lockStateCode = lockStateCode
      _lockState = lockStateCode

      if (lockStateCode === 0x6E || lockStateCode === 111) {
        result.lockStateText = '已开锁 🔓'
        if (_callbacks.onLockOpened) _callbacks.onLockOpened(result)
      } else if (lockStateCode === 0x63 || lockStateCode === 99) {
        result.lockStateText = '已关锁 🔒'
        if (_callbacks.onLockClosed) _callbacks.onLockClosed(result)
      } else if (lockStateCode === 100) {
        result.lockStateText = '关闭状态'
      } else {
        result.lockStateText = `状态码: 0x${lockStateHex} (${lockStateCode})`
      }

      log(`电量: ${_electric}%, 锁状态: ${result.lockStateText}`)
    }

    if (_callbacks.onReceiveData) {
      _callbacks.onReceiveData(result)
    }
  },

  /**
   * 关闭蓝牙适配器
   */
  close() {
    _deviceId = ''
    _serviceId = ''
    _nonce = ''
    uni.closeBluetoothAdapter({ success: () => log('蓝牙适配器已关闭') })
  }
}

module.exports = BleService
