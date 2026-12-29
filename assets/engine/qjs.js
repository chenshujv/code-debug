/* =====================================================================
 * QuickJS 真运行时（wasm）—— 浏览器里跑真正的 JS 引擎
 * ---------------------------------------------------------------------
 * 与自研 JSRUN 的关系：本文件在 javascript.js 之后加载，用 QJSRUNW 把
 * JSRUN.run 包一层——先试真引擎，失败（老设备无 wasm / 加载失败）自动
 * 回退到自研解释器，页面永不白屏。
 *
 * 依赖：assets/runtime/quickjs/{core,variant}，由页面里的 importmap 提供
 * 裸模块名 @jitl/quickjs-wasmfile-release-sync/emscripten-module。
 * ===================================================================== */
(function (global) {
  "use strict";

  var CORE = "../runtime/quickjs/core/index.mjs";
  var VARIANT = "../runtime/quickjs/variant/index.mjs";
  var modPromise = null;
  var coreRef = null;
  var status = "idle";     // idle | loading | ready | failed
  var lastError = "";

  function load() {
    if (modPromise) return modPromise;
    status = "loading";
    modPromise = Promise.all([
      import(CORE),
      import(VARIANT)
    ]).then(function (arr) {
      coreRef = arr[0];
      var variant = arr[1].default || arr[1];
      return coreRef.newQuickJSWASMModuleFromVariant(variant);
    }).then(function (mod) {
      status = "ready";
      return mod;
    }).catch(function (e) {
      status = "failed";
      lastError = (e && e.message) || String(e);
      throw e;
    });
    return modPromise;
  }

  function toStr(v) {
    if (v === undefined) return "undefined";
    if (v === null) return "null";
    if (typeof v === "string") return v;
    if (typeof v === "object") {
      try { return JSON.stringify(v); } catch (e) { return String(v); }
    }
    return String(v);
  }

  function run(src, meta) {
    meta = meta || {};
    var timeout = typeof meta.timeout === "number" ? meta.timeout : 2000;
    return load().then(function (mod) {
      var rt = mod.newRuntime();
      var ctx = null;
      try {
        if (rt.setInterruptHandler && coreRef.shouldInterruptAfterDeadline) {
          rt.setInterruptHandler(coreRef.shouldInterruptAfterDeadline(Date.now() + timeout));
        }
        ctx = rt.newContext();

        var out = [];
        function push(lv, text) { out.push(text); }

        var consoleObj = ctx.newObject();
        ["log", "info", "warn"].forEach(function (k) {
          var fn = ctx.newFunction(k, function () {
            var parts = [];
            for (var i = 0; i < arguments.length; i++) {
              parts.push(toStr(ctx.dump(arguments[i])));
            }
            push("out", parts.join(" "));
          });
          ctx.setProp(consoleObj, k, fn);
          fn.dispose && fn.dispose();
        });
        var errFn = ctx.newFunction("error", function () {
          var parts = [];
          for (var i = 0; i < arguments.length; i++) parts.push(toStr(ctx.dump(arguments[i])));
          push("err", parts.join(" "));
        });
        ctx.setProp(consoleObj, "error", errFn);
        ctx.setProp(ctx.global, "console", consoleObj);
        consoleObj.dispose();
        errFn.dispose();

        var printFn = ctx.newFunction("print", function () {
          var parts = [];
          for (var i = 0; i < arguments.length; i++) parts.push(toStr(ctx.dump(arguments[i])));
          push("out", parts.join(" "));
        });
        ctx.setProp(ctx.global, "print", printFn);
        printFn.dispose();

        var res = ctx.evalCode(src, "main.js");
        var err = null;
        if (res && res.error) {
          var d = ctx.dump(res.error) || {};
          var msg = (d.message || d.name || "Error") + "";
          var ln = 0;
          var m = /main\.js:(\d+)/.exec(d.stack || "");
          if (m) ln = +m[1];
          err = { msg: msg, ln: ln };
          res.error.dispose && res.error.dispose();
        } else if (res && res.value) {
          var v = ctx.dump(res.value);
          if (v !== undefined) out.push(toStr(v));
          res.value.dispose && res.value.dispose();
        }

        ctx.dispose && ctx.dispose();
        rt.dispose && rt.dispose();
        return { out: out, err: err, vars: {}, steps: out.length, engine: "quickjs-wasm" };
      } catch (e) {
        try { ctx && ctx.dispose && ctx.dispose(); } catch (x) {}
        try { rt && rt.dispose && rt.dispose(); } catch (x) {}
        throw e;
      }
    });
  }

  global.QJS = {
    run: run,
    load: load,
    get status() { return status; },
    get error() { return lastError; }
  };

  /* ---- 接管 JSRUN：真引擎优先，失败回退自研 ---- */
  function hijack() {
    if (!global.JSRUN || global.JSRUN.__qjsWrapped) return;
    var fallback = global.JSRUN;
    var wrapped = {
      __qjsWrapped: true,
      run: function (src, meta) {
        return run(src, meta).catch(function (e) {
          if (global.QJS) global.QJS.lastFallback = (e && e.message) || String(e);
          return fallback.run(src, typeof meta === "number" ? meta : 2000);
        });
      }
    };
    if (fallback.meta) wrapped.meta = fallback.meta;
    global.JSRUN = wrapped;
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { hijack(); load().catch(function () {}); });
  } else {
    hijack(); load().catch(function () {});
  }
})(window);
