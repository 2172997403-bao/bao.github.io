'use strict';
/**
 * 离线包运行时适配器（导出服务随包注入 data/js/offline-media.js）。
 *
 * 加载次序：op.js → pagedata.js → 本文件 → 引擎脚本（壳改写器注入，见 lib/shell.js）。
 * 职责（引擎 boot 前完成）：
 *  1. 解包 $OP：op.js 只带 base64（防破解口径，与旧版 bookdata 同级），这里 atob 还原。
 *     重编码值都是 encodeURIComponent 形态（纯 ASCII），引擎随后的 json反转义照常工作。
 *  2. 解包页面载荷：pagedata.js 的 dataB64 = base64(encodeURIComponent(HTML))，解码回
 *     HTML 字符串供引擎 UIRender 直用（$flbookPageData 命中即直用，XHR 不发生）。
 *  3. 载荷媒体离线化：img/img2 图床 URL → ./data/files/<basename>（basename 归一与服务端
 *     imgysname 一致：剥 ?query，取末段）。
 * 引擎侧音频/PDF 源走 $flbookMediaRoot hook（壳 boot 已注入 "./data/files/"）；
 * 天地图/站内留言 API/分享外链离线不可达 = 与旧版离线包同口径的既有降级，不做伪装。
 */
(function () {
  function basename(url) {
    var cleaned = String(url).split('?')[0]
    return cleaned.substring(cleaned.lastIndexOf('/') + 1)
  }

  var MEDIA_URL_RE = /(?:https?:)?\/\/(?:img2?|video)\.flbook\.com\.cn\/[^"'?)\s<>\\]+/g

  // 1. $OP 解包（op.js 的 $OPB = base64(JSON.stringify(逐键重编码 option))）
  if (typeof window.$OPB === 'string' && !window.$OP) {
    try {
      window.$OP = JSON.parse(atob(window.$OPB))
    } catch (e) {
      window.$OP = {}
    }
  }

  // 2+3. 载荷解包 + 媒体离线化（引擎 UIRender 命中 $flbookPageData 即直用）
  var pageData = window.$flbookPageData
  if (pageData && typeof pageData.dataB64 === 'string') {
    var html = ''
    try {
      html = decodeURIComponent(atob(pageData.dataB64))
    } catch (e) {
      html = ''
    }
    var variants = Object.create(null)
    ;(pageData.imageVariants || []).forEach(function (name) { variants[name] = true })
    window.$flbookLocalImage = function (url, fullSize) {
      var raw = String(url).replace(/^url\(["']?/, '').replace(/["']?\)$/, '')
      var localRoot = new URL('./data/files/', window.location.href).href
      if (raw.indexOf(localRoot) === 0) raw = './data/files/' + raw.slice(localRoot.length)
      var clean = raw.split('?')[0].split('/thumbnail/')[0].split('/format/')[0].split('/quality/')[0]
      if (clean.indexOf('./data/files/') !== 0) return url
      var name = basename(clean).replace(/^size-\d+-/, '').replace(/^preview-/, '')
      var match = /\/thumbnail\/(\d*(?:\.\d+)?)x(\d*(?:\.\d+)?)/.exec(raw)
      var requested = fullSize ? 3000 : match ? Math.max(Number(match[1]), Number(match[2])) : 0
      if (!requested && !fullSize && variants[basename(clean)]) return './data/files/' + basename(clean)
      if (requested) {
        var sizes = [500, 1000, 1500, 2000, 2500, 3000]
        for (var i = 0; i < sizes.length; i++) {
          var file = 'size-' + sizes[i] + '-' + name
          if (sizes[i] >= requested && variants[file]) return './data/files/' + file
        }
      }
      return './data/files/' + name
    }
    pageData.data = html.replace(MEDIA_URL_RE, function (matched) {
      return './data/files/' + basename(matched)
    })
  }

  // 引擎在面板打开后延迟预热索引，首次点击或回车可能先于这次预热。
  document.addEventListener('DOMContentLoaded', function () {
    var search = window.searchtext
    if (typeof search !== 'function' || typeof window.searchtextmake !== 'function') return
    window.searchtext = function () {
      var input = document.getElementById('searchinput')
      if (input && input.value && !document.getElementById('searchtext') && window.flipbookallhtml) {
        window.searchtextmake()
      }
      return search.apply(this, arguments)
    }
  }, { once: true })

  // 4. PDF 实时阅读书：pdfsource.js 的 $flbookPdfSourceB64 → 原始字节 $flbookPdfData
  //（引擎 readPdf 的 data hook 直读，绕开 file:// 下 XHR 同源拦截；pdfsource.js 在本文件
  // 之前由壳注入——服务端对 createmethod==2 的书写入）
  if (typeof window.$flbookPdfSourceB64 === 'string' && !window.$flbookPdfData) {
    try {
      var bin = atob(window.$flbookPdfSourceB64)
      var bytes = new Uint8Array(bin.length)
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      window.$flbookPdfData = bytes
    } catch (e) { /* 解码失败时引擎回落 url 直读 */ }
  }

  // 5. pdf.js 假 worker 回退垫片：pdf.js 把非同源 workerSrc 包成 blob（内含
  // importScripts("file://...")），真 Worker 失败回退 loadScript(blob) 时该脚本在
  // window 上下文执行、没有 importScripts 函数 → 直接抛错 → 永久卡加载幕。
  // worker 文件本体已由壳以普通 <script> 注入（window.pdfjsWorker），垫个空实现即可。
  if (typeof window.importScripts !== 'function') {
    window.importScripts = function () {}
  }
})();
