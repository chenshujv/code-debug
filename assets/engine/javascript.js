/* ============================================================
   JavaScript 沙箱：Web Worker 里执行，console 捕获，超时终止
   ============================================================ */
var JSRUN = (function(){
  'use strict';
  var WORKER = [
    'self.onmessage = function(e){',
    '  var logs = [];',
    '  function fmt(v){',
    '    if (typeof v === "string") return v;',
    '    try { return JSON.stringify(v); } catch (err) { return String(v); }',
    '  }',
    '  var console = {',
    '    log: function(){ logs.push([].slice.call(arguments).map(fmt).join(" ")); },',
    '    warn: function(){ logs.push("[warn] " + [].slice.call(arguments).map(fmt).join(" ")); },',
    '    error: function(){ logs.push("[error] " + [].slice.call(arguments).map(fmt).join(" ")); }',
    '  };',
    '  try {',
    '    var fn = new Function("console", e.data);',
    '    var r = fn(console);',
    '    if (r !== undefined) logs.push("=> " + fmt(r));',
    '    self.postMessage({ logs: logs });',
    '  } catch (err) {',
    '    self.postMessage({ logs: logs, err: String(err && err.message || err) });',
    '  }',
    '};'
  ].join('\n');

  function runMain(src){
    var logs = [];
    function fmt(v){
      if (typeof v === 'string') return v;
      try { return JSON.stringify(v); } catch (err) { return String(v); }
    }
    var con = {
      log: function(){ logs.push([].slice.call(arguments).map(fmt).join(' ')); },
      warn: function(){ logs.push('[warn] ' + [].slice.call(arguments).map(fmt).join(' ')); },
      error: function(){ logs.push('[error] ' + [].slice.call(arguments).map(fmt).join(' ')); }
    };
    try {
      var fn = new Function('console', src);
      var r = fn(con);
      if (r !== undefined) logs.push('=> ' + fmt(r));
      return { out: logs.length ? logs : ['（没有输出）'], err: null, vars: {}, mode: 'main' };
    } catch (err){ return { out: logs, err: { msg: String(err && err.message || err), ln: 0 }, vars: {} }; }
  }

  function run(src, ms){
    if (typeof ms !== 'number') ms = 2000;
    return new Promise(function(resolve){
      var url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
      var w;
      try { w = new Worker(url); }
      catch (e){ URL.revokeObjectURL(url); resolve(runMain(src)); return; }
      var done = false;
      function finish(r){
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { w.terminate(); } catch (e){}
        URL.revokeObjectURL(url);
        resolve(r);
      }
      var timer = setTimeout(function(){
        finish({ out: ['（执行超过 ' + (ms || 2000) + 'ms，已强制终止）'], err: { msg: '可能死循环，Worker 已终止', ln: 0 }, vars: {} });
      }, ms || 2000);
      w.onmessage = function(ev){
        var d = ev.data || {};
        finish({ out: d.logs && d.logs.length ? d.logs : ['（没有输出）'], err: d.err ? { msg: d.err, ln: 0 } : null, vars: {} });
      };
      w.onerror = function(e){
        finish({ out: [], err: { msg: e.message || 'Worker 错误', ln: 0 }, vars: {} });
      };
      w.postMessage(String(src));
    });
  }

  return { run: run, lang: 'js' };
})();
