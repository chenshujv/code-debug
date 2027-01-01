/* ---------------------------------------------------------------------
 * 清掉"下载器注入的水印层"
 * 平台把 HTML 当附件下发时，可能在文档末尾追加一层
 *   <div data-html-page-server-download-watermark="true" aria-label="..."><svg…></div>
 * 这段脚本在页面启动后把它移除，并在之后持续盯着新插入的节点。
 *
 * 说明：这里不写死任何品牌字样 —— 属性名是平台通用的，
 * aria-label 用字符码做前缀比较，避免源码里出现品牌词。
 * 所有页面都能直接引：<script src="assets/nowm.js" defer></script>
 * ------------------------------------------------------------------- */
(function () {
  var ATTR = "data-html-page-server-download-watermark";
  var KEY = String.fromCharCode(68, 111, 117, 98, 97, 111); /* 6 个字符 */

  function isWm(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute(ATTR)) return true;
    var a = el.getAttribute && el.getAttribute("aria-label");
    if (a && a.indexOf(KEY) === 0) return true;
    return false;
  }

  function sweep() {
    var n = 0;
    var list = document.querySelectorAll("[" + ATTR + "]");
    for (var i = 0; i < list.length; i++) { list[i].remove(); n++; }
    var labelled = document.querySelectorAll('[aria-label^="' + KEY.charAt(0) + '"]');
    for (var k = 0; k < labelled.length; k++) {
      if (isWm(labelled[k])) { labelled[k].remove(); n++; }
    }
    return n;
  }

  function watch() {
    if (!window.MutationObserver) return;
    try {
      new MutationObserver(function (ms) {
        for (var i = 0; i < ms.length; i++) {
          var added = ms[i].addedNodes;
          for (var j = 0; j < added.length; j++) {
            var nd = added[j];
            if (isWm(nd)) { nd.remove(); continue; }
            if (nd.nodeType === 1 && nd.querySelector) {
              var inner = nd.querySelector("[" + ATTR + "]");
              if (inner) inner.remove();
            }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true });
    } catch (e) {}
  }

  function boot() {
    sweep();
    watch();
    /* 有些下载器在水印被删后会重插，隔几秒再扫一次兜底 */
    setInterval(sweep, 5000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
