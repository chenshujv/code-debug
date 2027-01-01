/* =====================================================================
 * Pyodide 真运行时（按需下载）—— 把 Python 换成真 CPython(wasm)
 * ---------------------------------------------------------------------
 * 策略：
 *   · 首次运行 → 按地区从 env 的候选源下载 Pyodide（约 10 MB，之后走
 *     浏览器 HTTP 缓存，不重复下载）；
 *   · 任何失败（无网 / 老设备 / 被墙）→ 自动回退到站内自研解释器；
 *   · 想一直用轻量版：localStorage['cd.py.runtime'] = 'lite'，或链接加
 *     ?py=lite。
 * 依赖：assets/env.js 的 pyodide 候选列表。
 * ===================================================================== */
(function (global) {
  "use strict";

  var pyodide = null, loading = null, status = "idle", lastError = "";
  var MODE = (function () {
    try {
      var q = (location.search.match(/[?&]py=(\w+)/) || [])[1];
      if (q === "lite" || q === "full") return q;
      return localStorage.getItem("cd.py.runtime") === "lite" ? "lite" : "full";
    } catch (e) { return "full"; }
  })();

  function note(msg) {
    var host = document.querySelector("#panelBody");
    if (!host) return;
    host.innerHTML = "";
    var d = document.createElement("div");
    d.style.cssText = "color:#8b93a1;font-size:12px;padding:6px 2px";
    d.textContent = "⏳ " + msg;
    host.appendChild(d);
  }

  function load(indexURL) {
    return import(indexURL + "pyodide.mjs").then(function (m) {
      var loader = m.loadPyodide || (m.default && m.default.loadPyodide);
      if (!loader) throw new Error("pyodide.mjs 未导出 loadPyodide");
      var opts = { indexURL: indexURL };
      /* 标准库优先用本站自带的那份：同源、快、不依赖 CDN 的 CORS/限速 */
      var localStd = global.CD_ENV && CD_ENV.cfg && CD_ENV.cfg.pyodideStdlib;
      if (localStd && global.CD_ENV.abs) opts.stdLibURL = CD_ENV.abs(localStd);
      return loader(opts);
    });
  }

  function ensure() {
    if (pyodide) return Promise.resolve(pyodide);
    if (loading) return loading;
    var cands = [];
    /* 1) 随包自带的完整运行时（同源，最稳，无跨域/限速问题） */
    if (global.CD_ENV && CD_ENV.cfg && CD_ENV.cfg.pyodideLocal) {
      cands.push({ id: "local", url: CD_ENV.abs(CD_ENV.cfg.pyodideLocal), tag: "local" });
    }
    /* 2) 再按地区试 CDN（删掉本地目录时用得上） */
    if (global.CD_ENV) cands = cands.concat(CD_ENV.pyodideCandidates());
    if (!cands.length) return Promise.reject(new Error("env 未配置 Pyodide 源"));

    note("正在准备 Python 真运行时（首次约 10 MB，之后走缓存）");
    var SOURCE_TIMEOUT = 90000;
    loading = (function next(i) {
      if (i >= cands.length) {
        status = "failed";
        return Promise.reject(new Error("所有 Pyodide 源均失败"));
      }
      var c = cands[i];
      note("正在加载 " + c.tag + " 源（" + c.url + "），最多等 90 秒…");
      var attempt = load(c.url);
      var guard = new Promise(function (_, rej) {
        setTimeout(function () { rej(new Error("源超时：" + c.url)); }, SOURCE_TIMEOUT);
      });
      return Promise.race([attempt, guard]).then(function (p) {
        pyodide = p; status = "ready";
        return p;
      }).catch(function (e) {
        lastError = (e && e.message) || String(e);
        return next(i + 1);
      });
    })(0);
    return loading;
  }

  function run(src, meta) {
    meta = meta || {};
    if (MODE === "lite") return Promise.reject(new Error("lite mode"));
    return ensure().then(function (py) {
      var out = [], errText = [];
      var stdinLines = String(meta.stdin || "").split("\n");
      var si = 0;

      if (py.setStdout) py.setStdout({ batched: function (s) { out.push(s); } });
      if (py.setStderr) py.setStderr({ batched: function (s) { errText.push(s); } });
      if (py.setStdin) {
        py.setStdin({
          stdin: function () {
            if (si < stdinLines.length) return stdinLines[si++] + "\n";
            return "";
          }
        });
      }

      return Promise.resolve().then(function () {
        return py.runPythonAsync(src);
      }).then(function (res) {
        var last = "" + (res === undefined ? "" : res);
        if (last && last !== "undefined") out.push(last);
        var err = errText.length ? { msg: errText.join("").trim().split("\n").slice(-1)[0], ln: 0 } : null;
        return { out: out, err: err, vars: {}, steps: out.length, engine: "pyodide" };
      }).catch(function (e) {
        var msg = (e && e.message) || String(e);
        var ln = 0;
        var m = /line (\d+)/i.exec(msg);
        if (m) ln = +m[1];
        return { out: out, err: { msg: msg.split("\n").slice(-1)[0], ln: ln }, vars: {}, steps: out.length, engine: "pyodide" };
      });
    });
  }

  global.PYODIDE = {
    run: run,
    ensure: ensure,
    get mode() { return MODE; },
    get status() { return status; },
    get error() { return lastError; },
    /** 预加载（页面上的「预热」按钮用） */
    warm: function () { return ensure().catch(function (e) { return e; }); }
  };

  /* ---- 接管 PY：真 CPython 优先，失败回退自研 ---- */
  function hijack() {
    if (!global.PY || global.PY.__pyWrapped) return;
    var fallback = global.PY;
    var wrapped = {
      __pyWrapped: true,
      run: function (src, meta) {
        return run(src, meta).catch(function (e) {
          if (global.PYODIDE) global.PYODIDE.lastFallback = (e && e.message) || String(e);
          return fallback.run(src, meta);
        });
      }
    };
    if (fallback.meta) wrapped.meta = fallback.meta;
    global.PY = wrapped;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", hijack);
  else hijack();
})(window);
