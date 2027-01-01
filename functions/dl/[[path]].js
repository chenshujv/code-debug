/* =====================================================================
 * /dl/<name> —— 镜像下载代理（Cloudflare Pages Function）
 * ---------------------------------------------------------------------
 * 【为什么是这个奇怪的路径】
 * Pages 的路由是按文件名约定的：
 *   functions/dl.js        → 只匹配 /dl        （不含子路径！）
 *   functions/dl/index.js  → 匹配 /dl 与 /dl/*
 *   functions/dl/[[path]].js → 匹配 /dl、/dl/x、/dl/x/y（任意段数）
 * 之前放在 functions/dl.js，所以 /dl 本身有反应（返回 404 文本），
 * 但 /dl/alpine-desktop.iso 根本没进函数，被站点兜底规则交回 index.html。
 * 挪到 functions/dl/[[path]].js 后子路径才会被这个函数接管。
 *
 * 为什么需要代理：GitHub Release 资产地址不带 Access-Control-Allow-Origin，
 * 浏览器 fetch 会被 CORS 拦掉，v86 拿不到 ISO。这里同源代取，补 CORS 头，
 * 并把 Range 原样透传给上游（支持断点/分块）。
 * 注意：蓝奏云不能走这条路 —— 它的分享页要跑 JS 挑战才吐直链，服务端只拿回 HTML。
 * ===================================================================== */
const MAP = {
  "alpine-desktop.iso":
    "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/alpine-desktop.iso",
  "alpine-desktop-64.iso":
    "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/alpine-desktop-64.iso",
  "alpine-full-dual.iso":
    "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/alpine-full-dual.iso"
};

const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const name = decodeURIComponent(url.pathname.replace(/^\/dl\/?/, ""));
  const target = MAP[name];

  if (!target) {
    return new Response(
      "dl proxy: '" + name + "' 未配置。请在 functions/dl/[[path]].js 的 MAP 里登记真实直链。",
      { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }

  const upstreamHeaders = { "User-Agent": UA, "Accept": "*/*" };
  const range = context.request.headers.get("range");
  if (range) upstreamHeaders["Range"] = range;

  let upstream;
  try {
    upstream = await fetch(target, { headers: upstreamHeaders, redirect: "follow" });
  } catch (e) {
    return new Response("upstream error: " + e.message, { status: 502 });
  }

  if (!upstream.ok && upstream.status !== 206) {
    return new Response("upstream " + upstream.status, { status: 502 });
  }

  const h = new Headers();
  h.set("content-type", upstream.headers.get("content-type") || "application/octet-stream");
  const cr = upstream.headers.get("content-range");
  if (cr) h.set("content-range", cr);
  const len = upstream.headers.get("content-length");
  if (len) h.set("content-length", len);
  h.set("accept-ranges", "bytes");
  h.set("access-control-allow-origin", "*");
  h.set("access-control-expose-headers", "Content-Range, Content-Length, Accept-Ranges");
  h.set("cache-control", "public, max-age=3600");

  return new Response(upstream.body, { status: upstream.status, headers: h });
}
