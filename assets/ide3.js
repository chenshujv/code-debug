/* Code Debug — 运行时：执行、面板、导出、命令面板 */
(function(){
'use strict';
var IDE = window.IDE;
var $ = IDE.$, $$ = IDE.$$;

/* ================= 侧栏 ================= */
IDE.renderSidebar = function(view){
  var m = IDE.meta;
  var T = IDE.T;
  var title = { explorer: T('explorer'), search: T('search'), run: T('runPanel'), about: T('about') }[view];
  $('#sideTitle').textContent = title;
  var body = $('#sideBody');

  if (view === 'explorer'){
    var main = 'main.' + (m.ext || 'txt');
    body.innerHTML = [
      '<div class="tree-group">' + T('files').toUpperCase() + '</div>',
      '<div class="tree"><div class="tree-item' + (IDE.state.tab === 'main' ? ' on' : '') + '" data-f="main"><span class="ico">◈</span>' + main + '</div>',
      '<div class="tree-item' + (IDE.state.tab === 'readme' ? ' on' : '') + '" data-f="readme"><span class="ico">≡</span>README.md</div>',
      IDE.state.previewHTML ? '<div class="tree-item' + (IDE.state.tab === 'preview' ? ' on' : '') + '" data-f="preview"><span class="ico">◐</span>PREVIEW</div>' : '',
      '</div>',
      '<div class="tree-group">' + T('samples').toUpperCase() + '</div>',
      '<div class="tree"><div class="tree-item" id="itemReset"><span class="ico">↺</span>' + T('reset') + '</div>' +
      '<div class="tree-item" id="itemCopy"><span class="ico">⧉</span>' + T('copy') + '</div></div>',
      '<div class="side-note">' + esc(m.core ? T('asmNote') : (IDE.group === 'data' ? T('dataNote') : IDE.group === 'tool' ? T('toolNote') : T('progNote'))) + '</div>'
    ].join('');
    $$('#sideBody .tree-item[data-f]').forEach(function(el){
      el.onclick = function(){ IDE.setFile(el.getAttribute('data-f')); IDE.renderSidebar('explorer'); };
    });
    $('#itemReset').onclick = function(){
      IDE.state.files.main = IDE.sampleOf(m);
      IDE.state.dirty = false;
      IDE.setFile('main');
      IDE.saveLocal();
      IDE.toast(T('resetDone'));
    };
    $('#itemCopy').onclick = function(){ IDE.copy(IDE.state.files.main); };
  } else if (view === 'search'){
    body.innerHTML = [
      '<div class="searchbox"><input id="q" data-t-ph="searchPlaceholder"></div>',
      '<div class="side-note" id="qHint">' + T('searchHint') + '</div>',
      '<div class="tree" id="qres"></div>'
    ].join('');
    IDE.applyI18n(body);
    var q = $('#q');
    q.oninput = function(){
      var kw = q.value.trim();
      var res = $('#qres');
      if (!kw){ res.innerHTML = ''; return; }
      var lines = ($('#ta').value || '').split('\n');
      var hit = [];
      lines.forEach(function(l, i){ if (l.toLowerCase().indexOf(kw.toLowerCase()) >= 0) hit.push({ n: i + 1, t: l.trim() }); });
      $('#qHint').textContent = hit.length + ' ' + T('matches');
      res.innerHTML = hit.slice(0, 80).map(function(h){
        return '<div class="tree-item" data-ln="' + h.n + '"><span class="ico">' + h.n + '</span>' + esc(h.t.slice(0, 40)) + '</div>';
      }).join('');
      $$('#qres .tree-item').forEach(function(el){
        el.onclick = function(){ IDE.gotoLine(parseInt(el.getAttribute('data-ln'), 10)); };
      });
    };
  } else if (view === 'run'){
    var bp = IDE.state.bp[m.id] || [];
    body.innerHTML = [
      '<div class="side-note"><b>' + T('bp') + '</b> · ' + (bp.length ? bp.join(', ') : T('noBp')) + '</div>',
      IDE.isAsm ? '<div class="side-note">' + T('stepOnlyAsm') + '</div>' : '<div class="side-note">' + T('stepOnlyAsm') + '</div>',
      '<button class="side-btn" id="sbRun">' + T('run') + '</button>',
      '<button class="side-btn" id="sbExport">' + T('export') + '</button>'
    ].join('');
    $('#sbRun').onclick = IDE.run;
    $('#sbExport').onclick = function(){ IDE.exportMenu(); };
  } else if (view === 'about'){
    body.innerHTML = [
      '<div class="about">',
      '<h3>' + T('aboutTitle') + '</h3>',
      '<p><span class="tag">' + T('author') + '</span>chenshujv · GitHub</p>',
      '<p><span class="tag">' + T('madeBy') + '</span>AI</p>',
      '<p>' + T('aboutBody') + '</p>',
      '<h3>' + T('license') + '</h3>',
      '<ul>',
      '<li>' + T('termsShort') + '</li>',
      '<li>' + T('watermarkNote') + '</li>',
      '<li>' + T('docsNote') + '</li>',
      '</ul>',
      '<p style="color:#888;font-size:11px">Code Debug · 45 benches · single static bundle</p>',
      '</div>'
    ].join('');
  }
};

function esc(s){ return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
IDE.esc = esc;

IDE.gotoLine = function(ln){
  var ta = $('#ta');
  var lines = ta.value.split('\n');
  var pos = 0;
  for (var i = 0; i < ln - 1 && i < lines.length; i++) pos += lines[i].length + 1;
  ta.focus();
  ta.selectionStart = ta.selectionEnd = pos;
  var lh = 20.8;
  ta.scrollTop = Math.max(0, (ln - 6) * lh);
  IDE.syncScroll();
  IDE.renderGutter();
  IDE.updatePos();
};

IDE.copy = function(text){
  if (navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(function(){ IDE.toast(IDE.T('copied')); }, function(){ IDE.toast('copy failed'); });
  } else {
    var t = document.createElement('textarea');
    t.value = text; document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); IDE.toast(IDE.T('copied')); } catch (e){}
    document.body.removeChild(t);
  }
};

/* ================= 执行 ================= */
IDE.run = function(){
  if (IDE.state.running) return;
  IDE.outLines = [];
  IDE._outHTML = '';
  IDE.state.previewHTML = null;
  $('#cntProb').textContent = '';
  IDE.clearMarks();
  if (IDE.isAsm) return IDE.runAsm();
  return IDE.runEngine();
};

IDE.clearMarks = function(){
  var ta = $('#ta');
  ta.classList.remove('errline');
};

IDE.runEngine = function(){
  var m = IDE.meta;
  var src = $('#ta').value;
  IDE.state.running = true;
  IDE.setState('running');
  var eng = m.engine.indexOf('MISC:') === 0 ? window.MISC[m.engine.slice(5)] : window[m.engine];
  if (!eng){ IDE.push('output', 'engine not loaded: ' + m.engine, 'err'); IDE.setState('error'); IDE.state.running = false; return; }
  var settle = function(r){
    IDE.state.running = false;
    if (r.err){
      IDE.push('output', '✖ ' + r.err.msg + (r.err.ln ? '  (line ' + r.err.ln + ')' : ''), 'err');
      IDE.state.problems = [{ msg: r.err.msg, ln: r.err.ln || 1 }];
      IDE.setState('error');
    } else {
      IDE.state.problems = [];
      (r.out || []).forEach(function(line){ IDE.push('output', line); });
      IDE.setState('done');
    }
    IDE.state.lastVars = r.vars || {};
    IDE.state.lastSteps = r.steps || 0;
    $('#stSteps').textContent = IDE.state.lastSteps ? (IDE.state.lastSteps + ' ' + IDE.T('steps')) : '';
    if (IDE.state.panel === 'output' || IDE.state.panel === 'input') IDE.setPanel('output');
    if (r.html){
      IDE.state.previewHTML = r.html;
      IDE.renderTabs();
    }
    IDE.state.running = false;
  };

  try {
    if (typeof window !== 'undefined') window.__STDIN = IDE.stdin();
    var p = eng.run(src, { stdin: IDE.stdin() });
    if (p && typeof p.then === 'function'){
      p.then(function(r){ settle(r); }, function(e){ settle({ out: [], err: { msg: String(e), ln: 1 } }); });
    } else settle(p);
  } catch (e){
    settle({ out: [], err: { msg: e.message || String(e), ln: 1 }, vars: {} });
  }
};

IDE.setState = function(k){
  var el = $('#stState');
  el.textContent = IDE.T(k);
  el.style.opacity = k === 'running' ? '.7' : '1';
};

/* ---------- 汇编 ---------- */
IDE.coreOf = function(){
  var m = IDE.meta;
  for (var i = 0; i < ALLCORES.length; i++) if (ALLCORES[i].id === m.core) return ALLCORES[i];
  return null;
};

IDE.loadAsm = function(){
  var core = IDE.coreOf();
  var src = $('#ta').value;
  var r = core.load(src);
  IDE.state.core = core;
  IDE.state.problems = (r.errs || []).map(function(e){ return { msg: e.msg, ln: e.ln + 1, txt: e.txt }; });
  $('#cntProb').textContent = IDE.state.problems.length ? '(' + IDE.state.problems.length + ')' : '';
  return r;
};

IDE.runAsm = function(){
  IDE.state.running = true;
  IDE.setState('running');
  var r = IDE.loadAsm();
  var core = IDE.state.core;

  r.errs.slice(0, 6).forEach(function(e){
    IDE.push('output', '✖ line ' + (e.ln + 1) + ': ' + e.msg + '  ' + (e.txt || ''), 'err');
  });

  if (!r.errs.length){
    var bp = (IDE.state.bp[IDE.meta.id] || []).slice();
    var bpAddr = {};
    (core.listing || []).forEach(function(it){ if (bp.indexOf(it.ln + 1) >= 0) bpAddr[it.addr] = 1; });
    var log = [];
    var guard = 0, hit = false;
    while (!core.halted && guard++ < 200000){
      if (bpAddr[core.pc] && core.steps > 0){ hit = true; break; }
      var st = core.step();
      if (st && st.out) log.push(st.out);
      if (st && st.err){ IDE.push('output', '✖ ' + st.err, 'err'); break; }
      if (st && st.done) break;
      core.steps++;
    }
    log.slice(0, 40).forEach(function(l){ IDE.push('output', l); });
    IDE.push('output', hit ? '■ ' + IDE.T('bp') + ' @0x' + core.pc.toString(16) : (core.halted ? '■ ' + IDE.T('halted') : '■ ' + IDE.T('done')), hit ? 'warn' : 'dim');
    IDE.push('output', IDE.T('result') + ': ' + IDE.regSummary(core), 'dim');
    IDE.setState(hit ? 'ready' : 'halted');
  } else {
    IDE.setState('error');
  }
  IDE.state.lastVars = IDE.varsOf(core);
  IDE.state.lastSteps = core.steps;
  $('#stSteps').textContent = core.steps + ' ' + IDE.T('steps');
  if (IDE.state.panel === 'output') IDE.setPanel('output');
  if (IDE.state.panel === 'vars') IDE.renderVars();
  IDE.state.running = false;
};

IDE.regSummary = function(core){
  var sh = core.show();
  return sh.regs.slice(0, 4).map(function(p){ return p[0] + '=' + p[1]; }).join('  ');
};

IDE.varsOf = function(core){
  var sh = core.show();
  var o = {};
  sh.regs.forEach(function(p){ o[p[0]] = p[1]; });
  sh.flags.forEach(function(p){ o['flag.' + p[0]] = p[1]; });
  if (sh.extra && typeof sh.extra === 'object'){
    Object.keys(sh.extra).forEach(function(k){ o[k] = sh.extra[k]; });
  }
  o.pc = '0x' + core.pc.toString(16);
  o.steps = core.steps;
  return o;
};

IDE.step = function(){
  if (!IDE.isAsm){ IDE.toast(IDE.T('stepOnlyAsm')); return; }
  var core = IDE.state.core;
  if (!core || !core.listing || !core.listing.length || core.halted){
    IDE.loadAsm();
    core = IDE.state.core;
    if (core.halted && IDE.state.problems.length) { IDE.setPanel('problems'); return; }
  }
  var st = core.step();
  if (st && st.out) IDE.push('output', st.out);
  if (st && st.err) IDE.push('output', '✖ ' + st.err, 'err');
  if (st && st.done) IDE.push('output', '■ ' + (st.msg || IDE.T('halted')), 'dim');
  core.steps++;
  $('#stSteps').textContent = core.steps + ' ' + IDE.T('steps');
  IDE.state.lastVars = IDE.varsOf(core);
  IDE.setState('ready');
  IDE.setPanel('vars');
  if (IDE.state.tab === 'main') IDE.renderGutter();
};

/* ================= 面板渲染 ================= */
IDE.renderProblems = function(){
  var ps = IDE.state.problems || [];
  if (!ps.length){ $('#panelBody').innerHTML = '<div class="empty">' + IDE.T('noProblems') + '</div>'; return; }
  $('#panelBody').innerHTML = ps.map(function(p){
    return '<div class="row err" data-ln="' + (p.ln || 1) + '">✖ line ' + (p.ln || 1) + ': ' + esc(p.msg) + (p.txt ? '  <span style="opacity:.6">' + esc(p.txt) + '</span>' : '') + '</div>';
  }).join('');
  $$('#panelBody .row').forEach(function(el){
    el.onclick = function(){ IDE.gotoLine(parseInt(el.getAttribute('data-ln'), 10)); };
  });
};

IDE.renderVars = function(){
  var v = IDE.state.lastVars || {};
  var keys = Object.keys(v);
  if (!keys.length){ $('#panelBody').innerHTML = '<div class="empty">' + IDE.T('noOutput') + '</div>'; return; }
  var body = $('#panelBody');
  body.innerHTML = '<div class="kv"><b>' + IDE.T('language') + '</b>' + esc(IDE.meta.name) + '</div>' +
    keys.map(function(k){ return '<div class="kv"><b>' + esc(k) + '</b>' + esc(String(v[k])) + '</div>'; }).join('');
  if (IDE.isAsm) body.innerHTML += IDE.memHTML() + IDE.disasmHTML();
};

IDE.memHTML = function(){
  var core = IDE.state.core; if (!core) return '';
  var rows = [];
  [0x0000, 0x4000].forEach(function(base){
    for (var r = 0; r < 4; r++){
      var addr = base + r * 16, cells = [];
      for (var i = 0; i < 16; i++){
        var b = HW.M[(addr + i) & 0xffff];
        cells.push(('0' + b.toString(16)).slice(-2));
      }
      rows.push('<div class="row dim">' + addr.toString(16).padStart(4, '0') + '  ' + cells.join(' ') + '</div>');
    }
    rows.push('<div class="row">&nbsp;</div>');
  });
  return '<div class="kv" style="margin-top:8px"><b>' + IDE.T('memory') + '</b></div>' + rows.join('');
};

IDE.disasmHTML = function(){
  var core = IDE.state.core; if (!core || !core.listing) return '';
  var rows = core.listing.slice(0, 30).map(function(it){
    var bytes = (it.bytes || []).map(function(b){ return ('0' + b.toString(16)).slice(-2); }).join(' ');
    var cur = it.addr === core.pc ? ' style="color:#4daafc"' : '';
    return '<div class="row"' + cur + '>' + it.addr.toString(16).padStart(4, '0') + '  ' + bytes.padEnd(11, ' ') + '  ' + esc(it.text) + '</div>';
  });
  return '<div class="kv" style="margin-top:8px"><b>' + IDE.T('disasm') + '</b></div>' + rows.join('');
};

IDE.renderDebug = function(){
  $('#panelBody').innerHTML = '<div class="empty">' + IDE.T('debugConsole') + ' · ' + esc(IDE.meta.name) + '</div>';
};

/* ================= 预览 ================= */
IDE.showPreview = function(){
  var wrap = $('#hl');
  wrap.style.overflow = 'auto';
  wrap.innerHTML = '';
  var old = $('#previewFrame');
  if (old) old.parentNode.removeChild(old);
  var f = document.createElement('iframe');
  f.id = 'previewFrame';
  f.setAttribute('sandbox', 'allow-scripts');
  f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;background:#fff;z-index:3';
  f.srcdoc = IDE.state.previewHTML || '<p style="font-family:system-ui;padding:20px">no preview</p>';
  $('.codearea').appendChild(f);
  $('#gutter').style.visibility = 'hidden';
  $('#ta').style.display = 'none';
};

})();
