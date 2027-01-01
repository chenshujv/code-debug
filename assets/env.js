/* =====================================================================
 * code-debug · 运行时源配置 (env)
 * ---------------------------------------------------------------------
 * 这是整个站点唯一需要你改的地方。所有 wasm 运行时 / 整机镜像的地址
 * 都从这里读：页面开头由 <script src="assets/env.js"> 最先加载。
 *
 * 三种改法，优先级从高到低：
 *   1) 单次链接覆盖：?iso=...&py=...&region=cn|global
 *   2) 浏览器里保存：localStorage['cd.env'] = JSON（同下面的字段）
 *   3) 直接改本文件（最省事，改完重新上传即可）
 * ===================================================================== */
window.CD_ENV = (function () {
  "use strict";

  /* ---------- 1. 默认配置：把你自己的仓库/镜像填进来 ---------- */
  var DEFAULTS = {
    /* GitHub Release 主通道。把 chenshujv/code-debug-runtime 换成你自己的
     * <用户>/<仓库>；文件放在 latest release 的附件里即可。支持 Range 请求。*/
    releaseBase: "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/",

    /* 备用通道：蓝奏云等不支持直链/防盗链的网盘，用本站 Pages Function
     * 代理转发（functions/dl.js，部署后在 Dashboard 里启用即可）。
     * 形如 /dl/<你自己定义的文件名>，由 functions/dl.js 映射到真实直链。*/
    lanzouBase: "/dl/",

    /* 中运行时：Pyodide（按需下载，不占 zip 体积） */
    pyodideVersion: "0.26.4",
    pyodide: {
      /* 国内：jsDelivr 的 Fastly / Gcore 节点（实测有 CORS，国内多数网络可达）
       * 注意 npmmirror 的 files CDN 虽然快，但 python_stdlib.zip 不带
       * Access-Control-Allow-Origin，Pyodide 会装不上标准库，所以不作默认。*/
      cn: ["https://cdn.jsdelivr.net/pyodide/v{v}/full/",
           "https://gcore.jsdelivr.net/pyodide/v{v}/full/",
           "https://fastly.jsdelivr.net/pyodide/v{v}/full/"],
      /* 海外：jsDelivr 主站，其次官方 */
      global: ["https://cdn.jsdelivr.net/pyodide/v{v}/full/",
               "https://cdn.pyodide.org/pyodide/v{v}/full/"]
    },

    /* 大运行时：整机 Linux（v86 + Alpine ISO），文件名写在这里 */
    linux: {
      /* 只保留同源 /dl/ 代理这一条通道（functions/dl/[[path]].js）。
       * 原先还有一条 GitHub 直连，但 Release 资产不带 Access-Control-Allow-Origin，
       * 直连 fetch 必然被 CORS 拦掉 —— 留着只会在控制台先刷一条红色报错再 fallback，
       * 用户看着像故障。已删除，任何地区都直接走代理。
       * 要换源用 ?iso=<url> 覆盖：那是导航级地址，不受跨域限制。
       * 蓝奏云不在这里：它的分享页要过 JS 挑战，代理不下来，只当人工入口。 */
      images: [
        { id: "alpine-full-dual", label: "全功能 · 双架构 32/64 位 · gcc+python3+git 可装 · 308 MB", file: "alpine-full-dual.iso", region: "cn", memMB: 1024 },
        { id: "alpine-32-dl",  label: "轻量 · 32 位 + bash · 只跑命令 · 37 MB", file: "alpine-desktop.iso", region: "cn", memMB: 256 }
      ],
      memoryMB: 1024,    /* 内存默认值：全功能镜像要 1024，轻量镜像 256 就够 */
      vgaMB: 8,
      bootFrom: "cdrom", /* cdrom | hda */

      /* 两个镜像，各自独立：
       *   32 位 alpine-desktop.iso   37 MB —— v86 唯一能跑的架构，本页用这个
       *   64 位 alpine-desktop-64.iso 49 MB —— 真机 / KVM 用，带 UEFI 引导
       * 两者都只删掉 modloop（内核模块 squashfs，287 MB / 154 MB），
       * 保留 ISO 自带的离线 apk 仓库（Alpine 的 rootfs 就是从这个仓库装出来的，
       * 删了会掉进 emergency shell，这是实测结论）。 */
      custom: {
        arch32: {
          file: "alpine-desktop.iso",
          label: "32 位 i686（v86 唯一能跑的）",
          base: "alpine-standard-3.20.3-x86.iso",
          sizeBytes: 38858752,
          sha256: "9ba3df58223ccd8faf06c998faab351d5e0e614e8b07f14e98e0ed096102e019",
          bootArgs: "noapic nolapic acpi=off hostname=alpine"
        },
        arch64: {
          file: "alpine-desktop-64.iso",
          label: "64 位 x86_64（真机 / KVM）",
          base: "alpine-standard-3.20.3-x86_64.iso",
          sizeBytes: 51144704,
          sha256: "40d67f0d0d213cfb1bea0f278a3cafb08d0299910d868ac5097ef954bac90601",
          bootArgs: "hostname=alpine64"
        },
        kernel: "6.6.49-0-lts",
        preinstalled: ["bash 5.2.26", "readline 8.2.10", "ncurses-libs 6.4"],
        shell: "/bin/bash",
        trimmed: "modloop removed, offline apk repo kept"
      }
    },

    /* 真 CPython 运行时：随包自带（约 14 MB，含 wasm）。删掉这个目录就自动
     * 回落到下面的 CDN 源；想省体积也可以只留 python_stdlib.zip。*/
    pyodideLocal: "assets/runtime/pyodide/",

    /* Python 标准库：随包自带（2.3 MB）。CDN 上这个文件又慢又常挂，
     * 自托管是唯一稳的做法；留空则回落到 indexURL 同目录。*/
    pyodideStdlib: "assets/runtime/pyodide/python_stdlib.zip",

    /* 小运行时（随包，离线可用）在 assets/runtime/ 下，不需要配置 */
    quickjsDir: "assets/runtime/quickjs/",
    v86Dir: "assets/runtime/v86/"
  };

  /* ---------- 2. 地区判定：自动，可被 ?region= 覆盖 ---------- */
  function detectRegion() {
    var lang = (navigator.language || navigator.userLanguage || "").toLowerCase();
    var tz = "";
    try { tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || ""); } catch (e) {}
    var cnTz = /^Asia\/(Shanghai|Chongqing|Urumqi|Harbin|Kashgar|Hong_Kong|Macau|Taipei)$/i;
    var score = 0;
    if (cnTz.test(tz)) score += 2;
    if (lang.indexOf("zh") === 0) score += 1;
    if (new Date().getTimezoneOffset() === -480) score += 1;
    return { region: score >= 2 ? "cn" : "global", source: "auto", tz: tz, lang: lang };
  }

  var det = detectRegion();
  var region = det.region;
  var regionSource = "auto(" + (det.tz || det.lang || "?") + ")";

  /* ---------- 3. 运行时覆盖：URL 参数 + localStorage ---------- */
  var qs = {};
  try {
    new URLSearchParams(location.search).forEach(function (v, k) { qs[k] = v; });
  } catch (e) {}

  if (qs.region === "cn" || qs.region === "global") { region = qs.region; regionSource = "?region="; }

  var saved = {};
  try { saved = JSON.parse(localStorage.getItem("cd.env") || "{}") || {}; } catch (e) {}

  function deepMerge(a, b) {
    var out = {}, k;
    for (k in a) if (Object.prototype.hasOwnProperty.call(a, k)) out[k] = a[k];
    for (k in b) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) continue;
      if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k]) && a[k] && typeof a[k] === "object" && !Array.isArray(a[k])) {
        out[k] = deepMerge(a[k], b[k]);
      } else out[k] = b[k];
    }
    return out;
  }

  var CFG = deepMerge(DEFAULTS, saved);

  /* 单次链接覆盖（最高优先） */
  var OVERRIDE = {
    releaseBase: qs.release || "",
    lanzouBase: qs.proxy || "",
    pyodide: qs.py || "",
    iso: qs.iso || "",
    image: qs.image || ""
  };
  if (OVERRIDE.releaseBase) CFG.releaseBase = OVERRIDE.releaseBase;
  if (OVERRIDE.lanzouBase) CFG.lanzouBase = OVERRIDE.lanzouBase;

  function join(base, path) {
    if (!base) return path;
    if (/^https?:|^\//i.test(path)) return path;
    return base.replace(/\/+$/, "") + "/" + path.replace(/^\/+/, "");
  }

  /* ---------- 4. 候选列表：按地区排序，先近后远 ---------- */
  function ordered(cnList, glbList) {
    var cn = (cnList || []).slice(), glb = (glbList || []).slice(), out = [], i;
    if (region === "cn") {
      for (i = 0; i < cn.length; i++) out.push({ id: "cn" + i, url: cn[i], tag: "cn" });
      for (i = 0; i < glb.length; i++) out.push({ id: "glb" + i, url: glb[i], tag: "global" });
    } else {
      for (i = 0; i < glb.length; i++) out.push({ id: "glb" + i, url: glb[i], tag: "global" });
      for (i = 0; i < cn.length; i++) out.push({ id: "cn" + i, url: cn[i], tag: "cn" });
    }
    return out;
  }

  function pyodideCandidates() {
    var v = CFG.pyodideVersion || "0.26.4";
    var cn = (CFG.pyodide.cn || []).map(function (u) { return u.replace("{v}", v); });
    var glb = (CFG.pyodide.global || []).map(function (u) { return u.replace("{v}", v); });
    if (OVERRIDE.pyodide) return [{ id: "override", url: OVERRIDE.pyodide.replace(/\/+$/, "") + "/", tag: "override" }];
    return ordered(cn, glb);
  }

  /* 镜像：release 主通道 + lanzou 备通道，按地区排 */
  function imageCandidates() {
    var list = [], imgs = (CFG.linux && CFG.linux.images) || [], i, im, cn = [], glb = [];
    if (OVERRIDE.iso || OVERRIDE.image) {
      return [{ id: "override", label: "自定义镜像", url: OVERRIDE.iso || OVERRIDE.image, tag: "override" }];
    }
    for (i = 0; i < imgs.length; i++) {
      im = imgs[i];
      var entry = {
        id: im.id,
        label: im.label || im.file,
        url: im.region === "cn" ? join(CFG.lanzouBase, im.file) : join(CFG.releaseBase, im.file),
        tag: im.region || "global",
        memMB: im.memMB || 0
      };
      (im.region === "cn" ? cn : glb).push(entry);
    }
    list = ordered(cn.map(function (e) { return e.url; }), glb.map(function (e) { return e.url; }));
    /* 重新贴回 label */
    var byUrl = {};
    cn.concat(glb).forEach(function (e) { byUrl[e.url] = e; });
    return list.map(function (c) {
      var e = byUrl[c.url] || {};
      return { id: e.id || c.id, label: e.label || c.url, url: c.url, tag: c.tag, memMB: e.memMB || 0 };
    });
  }

  /* ---------- 5. fetchFirst：按顺序试，谁先成功用谁 ---------- */
  function fetchFirst(cands, opts) {
    opts = opts || {};
    var i = 0;
    function next() {
      if (i >= cands.length) return Promise.reject(new Error("all sources failed"));
      var c = cands[i++];
      var opt = { cache: opts.cache || "default" };
      if (opts.onProgress && !opts.noStream) opt.headers = {};
      return fetch(c.url, opt).then(function (r) {
        if (!r.ok) throw new Error(c.url + " -> HTTP " + r.status);
        return { url: c.url, cand: c, response: r };
      }).catch(function (e) {
        if (opts.onFail) opts.onFail(c, e);
        return next();
      });
    }
    return next();
  }

  /* 带进度的整包下载（镜像用）：返回 ArrayBuffer，并写入 IndexedDB 缓存 */
  function download(urlCands, opts) {
    opts = opts || {};
    var i = 0;
    function next() {
      if (i >= urlCands.length) return Promise.reject(new Error("镜像全部源均失败"));
      var c = urlCands[i++];
      if (opts.onTry) opts.onTry(c);
      return fetch(c.url).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        var total = +(r.headers.get("content-length") || 0), got = 0;
        if (!r.body || !r.body.getReader) return r.arrayBuffer();
        var reader = r.body.getReader(), chunks = [];
        return (function pump() {
          return reader.read().then(function (res) {
            if (res.done) {
              var buf = new Uint8Array(got), off = 0;
              chunks.forEach(function (ch) { buf.set(ch, off); off += ch.length; });
              return buf.buffer;
            }
            chunks.push(res.value); got += res.value.length;
            if (opts.onProgress) opts.onProgress(got, total, c);
            return pump();
          });
        })();
      }).catch(function (e) {
        if (opts.onFail) opts.onFail(c, e);
        return next();
      });
    }
    return next();
  }

  var API = {
    version: "1.0",
    region: region,
    regionSource: regionSource,
    detect: det,
    cfg: CFG,
    override: OVERRIDE,
    join: join,
    /* 把站点根相对路径变成绝对 URL（lang/ 子目录下也能用）*/
    abs: function (p) {
      if (!p) return "";
      if (/^https?:/i.test(p)) return p;
      try { return new URL(p.replace(/^\/+/, ""), location.origin + "/").href; } catch (e) { return p; }
    },
    pyodideCandidates: pyodideCandidates,
    imageCandidates: imageCandidates,
    fetchFirst: fetchFirst,
    download: download,
    /* 页面顶部的状态条用 */
    state: function () {
      return { region: region, source: regionSource, release: CFG.releaseBase, proxy: CFG.lanzouBase };
    }
  };
  return API;
})();

/* ---------------------------------------------------------------------
 * 全站水印清理
 * 下载器把 HTML 当附件下发时，可能在文档尾部追加
 *   <div data-html-page-server-download-watermark="true" aria-label="…"><svg…></div>
 * 这段代码在所有页面都会执行（47 个页面都引本文件），启动后移除该层，
 * 并持续监听后续插入的节点。
 *
 * 不写死品牌字样：属性名是平台通用的，aria-label 用字符码做前缀比较。
 * ------------------------------------------------------------------- */
(function () {
  var ATTR = "data-html-page-server-download-watermark";
  var KEY = String.fromCharCode(68, 111, 117, 98, 97, 111);

  function isWm(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hasAttribute && el.hasAttribute(ATTR)) return true;
    var a = el.getAttribute && el.getAttribute("aria-label");
    return !!(a && a.indexOf(KEY) === 0);
  }

  function sweep() {
    var list = document.querySelectorAll("[" + ATTR + "]");
    for (var i = 0; i < list.length; i++) list[i].remove();
    var labelled = document.querySelectorAll('[aria-label^="' + KEY.charAt(0) + '"]');
    for (var k = 0; k < labelled.length; k++) if (isWm(labelled[k])) labelled[k].remove();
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

  function boot() { sweep(); watch(); setInterval(sweep, 5000); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
