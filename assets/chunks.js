/* =====================================================================
 * 逐块加载（chunked loading）
 * ---------------------------------------------------------------------
 * 页面只发一次 HTML（外壳 + 骨架屏），其余内容按块取、逐块替换：
 *   1) 每块到达就立刻渲染，不等别的块；
 *   2) 块内 <script> 会被重新执行（innerHTML 插入的脚本不会自动跑）；
 *   3) 全部完成后触发 chunk:done，可做收尾。
 *
 * 用法：
 *   CHUNKS.load({ el:'#slot-hero', src:'blocks/hero.html', label:'hero' })
 *   CHUNKS.pipeline([{src:'a.html',el:'#a'}, ...])      // 顺序
 *   CHUNKS.scripts(['assets/i18n.js', ...])              // 按序注入脚本
 * ===================================================================== */
window.CHUNKS = (function () {
  "use strict";

  var state = { total: 0, done: 0, failed: [] };

  function emit(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) {}
  }

  function progress() {
    var bar = document.querySelector("[data-chunks-bar]");
    if (bar) bar.style.width = (state.total ? (state.done / state.total * 100) : 0) + "%";
    var txt = document.querySelector("[data-chunks-text]");
    if (txt) txt.textContent = state.done + "/" + state.total + (state.failed.length ? "（" + state.failed.length + " 块失败）" : "");
    var wrap = document.querySelector(".cf-progress");
    if (wrap && state.total && state.done >= state.total) {
      setTimeout(function () { wrap.classList.add("done"); }, 900);
    }
  }

  /** 把含 <script> 的 HTML 插进容器，并让其中的脚本真的执行 */
  function inject(html, target) {
    target.innerHTML = html;
    var scripts = target.querySelectorAll("script");
    var queue = [];
    scripts.forEach(function (old) {
      var s = document.createElement("script");
      for (var i = 0; i < old.attributes.length; i++) {
        s.setAttribute(old.attributes[i].name, old.attributes[i].value);
      }
      if (old.src) {
        s.src = old.src;
        queue.push(s);
      } else {
        s.text = old.textContent;
      }
      old.parentNode.replaceChild(s, old);
    });
    /* 外链脚本按出现顺序自然串行（浏览器保证），这里只等它们结束 */
    return queue.length ? Promise.all(queue.map(function (s) {
      return new Promise(function (res) {
        s.addEventListener("load", res);
        s.addEventListener("error", res);
      });
    })) : Promise.resolve();
  }

  /** 单块加载 */
  function load(opt) {
    var target = typeof opt.el === "string" ? document.querySelector(opt.el) : opt.el;
    var url = opt.src;
    if (opt.label) emit("chunk:start", { label: opt.label, src: url });

    var p = fetch(url, { cache: opt.cache || "default" })
      .then(function (r) {
        if (!r.ok) throw new Error(url + " " + r.status);
        return r.text();
      })
      .then(function (html) {
        if (!target) throw new Error("目标容器不存在：" + (opt.el || "?"));
        return inject(html, target);
      })
      .then(function () {
        state.done++;
        progress();
        emit("chunk:done", { label: opt.label, src: url });
      })
      .catch(function (e) {
        state.failed.push({ src: url, err: e.message });
        progress();
        emit("chunk:fail", { src: url, err: e.message });
        if (target && !opt.keepSkeleton) {
          target.innerHTML = '<div class="cf-block-err">这块没加载出来：' + e.message +
            ' <button onclick="CHUNKS.retry(this)" data-src="' + url + '">重试</button></div>';
        }
      });
    return p;
  }

  /** 多块：默认并行（谁先到谁先渲染），顺序模式可串行 */
  function loadMany(list, opts) {
    opts = opts || {};
    state.total += list.length;
    progress();
    if (!opts.sequential) return Promise.all(list.map(load)).then(function () { emit("chunks:all"); });
    return list.reduce(function (acc, item) {
      return acc.then(function () { return load(item); });
    }, Promise.resolve()).then(function () { emit("chunks:all"); });
  }

  /** 按顺序注入脚本文件（用于把 IDE 的脚本也拆成阶段） */
  function scripts(list, onEach) {
    return list.reduce(function (acc, item) {
      var src = typeof item === "string" ? item : item.src;
      var label = typeof item === "string" ? src.split("/").pop() : (item.label || src.split("/").pop());
      return acc.then(function () {
        if (onEach) onEach(label);
        return new Promise(function (res) {
          var s = document.createElement("script");
          s.src = src;
          s.onload = function () { res(); };
          s.onerror = function () { state.failed.push({ src: src, err: "script" }); res(); };
          document.head.appendChild(s);
        });
      });
    }, Promise.resolve());
  }

  function retry(btn) {
    var src = btn.getAttribute("data-src");
    var box = btn.closest(".cf-block-err");
    if (!src || !box) return;
    box.textContent = "重试中…";
    fetch(src).then(function (r) { return r.text(); }).then(function (h) {
      var holder = box.parentNode;
      box.remove();
      inject(h, holder);
    }).catch(function (e) { box.textContent = "还是失败：" + e.message; });
  }

  return { load: load, loadMany: loadMany, scripts: scripts, inject: inject, retry: retry, state: state };
})();

/* 骨架屏的简单动画（不依赖外部 CSS 也能用） */
(function () {
  var st = document.createElement("style");
  st.textContent =
    ".cf-skel{background:linear-gradient(90deg,#f2f2f2 25%,#e9e9e9 37%,#f2f2f2 63%);background-size:400% 100%;animation:cfs 1.4s ease infinite;border-radius:6px}" +
    "@keyframes cfs{0%{background-position:100% 50%}100%{background-position:0 50%}}" +
    ".cf-block-err{border:1px dashed #d9d9d9;border-radius:6px;padding:14px;color:#6b6b6b;font-size:13px}" +
    ".cf-block-err button{margin-left:8px;border:1px solid #d9d9d9;background:#fff;border-radius:4px;padding:2px 10px;cursor:pointer}";
  document.head.appendChild(st);
})();
