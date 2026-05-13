/**
 * 蓝牙锁加密工具模块
 * 封装 AES-ECB 和 AES-CCM 加解密操作
 * 参考原始小程序 blueApi.js 实现
 */
const aes = require('./aes.js')

const CryptoUtil = {
  /**
   * AES-ECB 加密
   * @param {string} contentVal - 待加密内容（hex字符串）
   * @param {string} keyVal - 密钥（hex字符串）
   * @returns {Array} 加密结果字节数组
   */
  ecbEncrypt(contentVal, keyVal) {
    const content = aes.hex_to_bytes(contentVal)
    const keys = aes.hex_to_bytes(keyVal)
    return aes.AES_ECB.encrypt(content, keys)
  },

  /**
   * AES-CCM 加密
   * @param {string} hander - 协议头（hex字符串）
   * @param {string} contentVal - 待加密内容（hex字符串）
   * @param {string} keyVal - 密钥（hex字符串）
   * @param {string} nonceVal - nonce（hex字符串）
   * @returns {Array} 加密结果字节数组
   */
  ccmEncrypt(hander, contentVal, keyVal, nonceVal) {
    const h = aes.hex_to_bytes(hander)
    const content = aes.hex_to_bytes(contentVal)
    const keys = aes.hex_to_bytes(keyVal)
    const nonce = aes.hex_to_bytes(nonceVal)
    return aes.AES_CCM.encrypt(content, keys, nonce, h, 4)
  },

  /**
   * AES-CCM 解密
   * @param {string} hander - 协议头（hex字符串）
   * @param {string} contentVal - 密文（hex字符串）
   * @param {string} keyVal - 密钥（hex字符串）
   * @param {string} nonceVal - nonce（hex字符串）
   * @returns {Array|null} 解密结果字节数组，失败返回null
   */
  ccmDecrypt(hander, contentVal, keyVal, nonceVal) {
    try {
      const h = aes.hex_to_bytes(hander)
      const content = aes.hex_to_bytes(contentVal)
      const keys = aes.hex_to_bytes(keyVal)
      const nonce = aes.hex_to_bytes(nonceVal)
      return aes.AES_CCM.decrypt(content, keys, nonce, h, 4)
    } catch (err) {
      console.error('[CryptoUtil] CCM解密异常:', err)
      return null
    }
  },

  /**
   * 字节数组转hex字符串
   */
  bytesToHex(bytes) {
    return aes.bytes_to_hex(bytes)
  },

  /**
   * hex字符串转字节数组
   */
  hexToBytes(hex) {
    return aes.hex_to_bytes(hex)
  },

  /**
   * 从ECB加密结果中提取Nonce
   * 按协议规定的顺序截取拼接12字节nonce
   * @param {string} ecbEncVal - ECB加密结果（hex字符串，32字符=16字节）
   * @returns {string|null} 24字符的nonce hex字符串
   */
  getNonceFromEcbResult(ecbEncVal) {
    if (!ecbEncVal || ecbEncVal.length !== 32) {
      console.warn('[CryptoUtil] ECB结果长度不正确:', ecbEncVal?.length)
      return null
    }
    // 按协议规定顺序截取拼接
    const num1  = ecbEncVal.substring(16, 18)
    const num2  = ecbEncVal.substring(14, 16)
    const num3  = ecbEncVal.substring(22, 24)
    const num4  = ecbEncVal.substring(10, 12)
    const num5  = ecbEncVal.substring(4, 6)
    const num6  = ecbEncVal.substring(20, 22)
    const num7  = ecbEncVal.substring(8, 10)
    const num8  = ecbEncVal.substring(28, 30)
    const num9  = ecbEncVal.substring(0, 2)
    const num10 = ecbEncVal.substring(12, 14)
    const num11 = ecbEncVal.substring(26, 28)
    const num12 = ecbEncVal.substring(18, 20)
    return num1 + num2 + num3 + num4 + num5 + num6 + num7 + num8 + num9 + num10 + num11 + num12
  }
}

module.exports = CryptoUtil
