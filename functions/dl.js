/* =====================================================================
 * /dl/<name> —— 镜像下载代理（Cloudflare Pages Function）
 * ---------------------------------------------------------------------
 * 为什么需要它：GitHub Release 的资产地址（release-assets.githubusercontent.com）
 * 不带 Access-Control-Allow-Origin，浏览器里 fetch 会被 CORS 拦掉，v86 拿不到 ISO。
 * 这个函数在同源下代取，补上 CORS 头，并把 Range 原样透传给上游（支持断点/分块）。
 *
 * 用法：文件放 GitHub Release，把 release 直链填进 MAP；
 *       assets/env.js 里 images 用 region: "cn" 走 /dl/（同源），global 留作直连备份。
 * 注意：蓝奏云不能用这条路 —— 它的分享页要跑 JS 挑战才吐直链，服务端代取只会拿回 HTML。
 * ===================================================================== */
const MAP = {
  "alpine-desktop.iso":
    "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/alpine-desktop.iso",
  "alpine-desktop-64.iso":
    "https://github.com/chenshujv/code-debug-runtime/releases/latest/download/alpine-desktop-64.iso"
};

const UA =
  "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const name = decodeURIComponent(url.pathname.replace(/^\/dl\//, ""));
  const target = MAP[name];

  if (!target) {
    return new Response(
      "dl proxy: '" + name + "' 未配置。请在 functions/dl.js 的 MAP 里登记真实直链。",
      { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } }
    );
  }

  /* 把 Range 透传下去：v86 与浏览器都可能在中断后按字节续取 */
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
