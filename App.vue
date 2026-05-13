<script>
export default {
  onLaunch: function() {
    console.log('App Launch - 蓝牙锁检测工具')
  },
  onShow: function() {
    console.log('App Show')
  },
  onHide: function() {
    console.log('App Hide')
  }
}
</script>

<style>
/* 全局样式 */
* {
  box-sizing: border-box;
}
page {
  background-color: #f0f2f5;
  font-family: -apple-system, 'PingFang SC', 'Helvetica Neue', sans-serif;
}
button {
  border: none;
  outline: none;
}
button::after {
  border: none;
}
</style>
