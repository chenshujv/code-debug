/* Code Debug — 界面构建与编辑器行为 */
(function(){
'use strict';
var IDE = window.IDE;
var $ = function(s, r){ return (r || document).querySelector(s); };
var $$ = function(s, r){ return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
IDE.$ = $; IDE.$$ = $$;

IDE.allLangs = function(){
  var arr = [];
  REG.asm.forEach(function(x){ arr.push({ g: 'asm', x: x }); });
  REG.prog.forEach(function(x){ arr.push({ g: 'prog', x: x }); });
  REG.data.forEach(function(x){ arr.push({ g: 'data', x: x }); });
  REG.tool.forEach(function(x){ arr.push({ g: 'tool', x: x }); });
  return arr;
};
IDE.find = function(id){
  var hit = null;
  IDE.allLangs().forEach(function(o){ if (o.x.id === id) hit = o; });
  return hit;
};
IDE.sampleTable = function(){ return (typeof SAMPLES !== 'undefined') ? SAMPLES : null; };
IDE.sampleOf = function(meta){
  var S = IDE.sampleTable();
  if (meta.core) return (S && S[meta.core]) ? S[meta.core].code : '; no sample\nnop';
  return meta.sample || '';
};
IDE.expectOf = function(meta){
  var S = IDE.sampleTable();
  if (meta.core && S && S[meta.core]) return S[meta.core].expect || '';
  return meta.expect || '';
};
IDE.engineName = function(meta){
  if (meta.core) return 'asm';
  return meta.engine;
};

/* ================= 构建界面 ================= */
IDE.build = function(){
  var cur = IDE.find(document.body.getAttribute('data-lang')) || IDE.find('python');
  IDE.meta = cur.x;
  IDE.group = cur.g;
  IDE.isAsm = !!cur.x.core;

  var opts = '';
  REG.groups.forEach(function(g){
    var list = g.id === 'asm' ? REG.asm : g.id === 'prog' ? REG.prog : g.id === 'data' ? REG.data : REG.tool;
    opts += '<optgroup label="' + g[IDE.locale] + '">';
    list.forEach(function(x){
      opts += '<option value="' + x.id + '"' + (x.id === cur.x.id ? ' selected' : '') + '>' + x.name + '</option>';
    });
    opts += '</optgroup>';
  });

  var locales = I18N.order.map(function(l){
    return '<option value="' + l + '"' + (l === IDE.locale ? ' selected' : '') + '>' + I18N.name[l] + '</option>';
  }).join('');

  document.title = cur.x.name + ' — Code Debug';

  $('#app').innerHTML = [
    '<header class="titlebar">',
      '<div class="brand">',
        '<svg viewBox="0 0 24 24" fill="none" stroke="#4daafc" stroke-width="2"><path d="M8 6 3 12l5 6M16 6l5 6-5 6M13 4l-2 16"/></svg>',
        '<b>Code Debug</b><span data-t="appSub"></span>',
      '</div>',
      '<div class="tb-spacer"></div>',
      '<select class="sel" id="langSel" title="Language">' + opts + '</select>',
      '<select class="sel" id="locSel" title="Interface">' + locales + '</select>',
      '<button class="tb-btn run" id="btnRun"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg><span class="lbl" data-t="run"></span></button>',
      '<button class="tb-btn" id="btnStep" title="Step"><svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5v14l8-7zM16 5h2v14h-2z"/></svg><span class="lbl" data-t="step"></span></button>',
      '<button class="tb-btn" id="btnCmd" title="Command palette"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg></button>',
    '</header>',

    '<div class="body">',
      '<nav class="activitybar">',
        '<button class="act on" data-view="explorer" title="Explorer"><svg viewBox="0 0 24 24"><path d="M3 3h7l2 3h9v15H3z" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>',
        '<button class="act" data-view="search" title="Search"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M15 15l5 5" stroke="currentColor" stroke-width="1.8"/></svg></button>',
        '<button class="act" data-view="run" title="Run"><svg viewBox="0 0 24 24"><path d="M6 4l12 8-12 8z" fill="none" stroke="currentColor" stroke-width="1.8"/></svg><span class="badge" id="bpBadge">0</span></button>',
        '<button class="act" data-view="about" title="About"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 10v6M12 7v.5" stroke="currentColor" stroke-width="2"/></svg></button>',
      '</nav>',

      '<aside class="sidebar" id="sidebar">',
        '<div class="side-title"><span id="sideTitle" data-t="explorer"></span><span style="cursor:pointer" id="sideClose">✕</span></div>',
        '<div class="side-body" id="sideBody"></div>',
      '</aside>',

      '<main class="editorarea">',
        '<div class="tabs" id="tabs"></div>',
        '<div class="editorwrap">',
          '<div class="gutter" id="gutter"></div>',
          '<div class="codearea">',
            '<pre class="hl" id="hl" aria-hidden="true"></pre>',
            '<textarea class="ta" id="ta" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>',
          '</div>',
        '</div>',
        '<section class="panel" id="panel">',
          '<div class="panel-head">',
            '<button class="ptab" data-p="problems"><span data-t="problems"></span><span class="cnt" id="cntProb"></span></button>',
            '<button class="ptab on" data-p="output"><span data-t="output"></span></button>',
            '<button class="ptab" data-p="vars"><span data-t="variables"></span></button>',
            '<button class="ptab" data-p="input"><span data-t="stdin"></span></button>',
            '<button class="ptab" data-p="debug"><span data-t="debugConsole"></span></button>',
            '<div class="panel-tools">',
              '<button class="pbtn" id="btnClear" title="Clear">⌫</button>',
              '<button class="pbtn" id="btnFold" title="Collapse">▾</button>',
            '</div>',
          '</div>',
          '<div class="panel-body" id="panelBody"></div>',
        '</section>',
      '</main>',
    '</div>',

    '<footer class="statusbar">',
      '<span class="item" id="stLang"></span>',
      '<span class="item" id="stState" data-t="ready"></span>',
      '<span class="item" id="stPos"></span>',
      '<span class="right">',
        '<span class="item" data-t="encoding"></span>',
        '<span class="item" data-t="spaces"></span>',
        '<span class="item" id="stSteps"></span>',
      '</span>',
    '</footer>',

    '<div class="overlay" id="overlay"><div class="cmd" id="cmd"><input id="cmdInput" data-t-ph="cmdPlaceholder"><ul id="cmdList"></ul></div></div>',
    '<div class="toast" id="toast"></div>'
  ].join('');

  IDE.applyI18n(document);
  $('#stLang').textContent = cur.x.name;

  /* ---------- 状态 ---------- */
  IDE.state = {
    tab: null,
    files: {},
    bp: {},
    running: false,
    core: null,
    lastVars: null,
    previewHTML: null,
    panel: 'output',
    reqSeq: 0
  };
  IDE.state.bp[cur.x.id] = (function(){
    try { return JSON.parse(localStorage.getItem('cd.bp.' + cur.x.id) || '[]'); } catch (e){ return []; }
  })();
  var saved = localStorage.getItem('cd.code.' + cur.x.id + '.' + (cur.x.core ? 'asm' : cur.x.id));
  IDE.state.files.main = (saved !== null) ? saved : IDE.sampleOf(cur.x);
  IDE.state.files.readme = IDE.readmeText();

  IDE.renderTabs();
  IDE.bind();
  IDE.setFile('main');
  IDE.renderSidebar('explorer');
  IDE.setPanel('output');
  IDE.push('output', IDE.T('noOutput'), 'dim');
  if (saved !== null) IDE.toast(IDE.T('loaded'));
};

IDE.deepText = function(meta){
  if (typeof DEEP === 'undefined' || !meta.fam || !DEEP[meta.fam]) return '';
  var d = DEEP[meta.fam];
  var arr = (IDE.locale === 'zh' && d.zh) ? d.zh : d.en;
  return arr.map(function(p, i){ return '### ' + (i + 1) + '. ' + p; }).join('\n\n');
};

IDE.readmeText = function(){
  var m = IDE.meta;
  var desc = (IDE.locale === 'zh' && m.zh) ? m.zh : (m.en || '');
  var deepTitle = IDE.locale === 'zh' ? '结构：为什么长这样' : 'Structure: why it is shaped this way';
  var deep = IDE.deepText(m);
  var lines = [
    '# ' + m.name, '',
    desc, ''
  ];
  if (deep){
    lines.push('## ' + deepTitle, '', deep, '');
  }
  lines.push(
    '## ' + IDE.T('expect'), '',
    '    ' + (IDE.expectOf(m) || '—'), '',
    '## ' + IDE.T('langInfo'), '',
    m.core ? IDE.T('asmNote') : (m.group === 'data' ? IDE.T('dataNote') : (m.group === 'tool' ? IDE.T('toolNote') : IDE.T('progNote'))), '',
    '## ' + IDE.T('author'), '',
    IDE.T('authorLine'), '',
    '---', '',
    IDE.T('termsShort')
  );
  return lines.join('\n');
};

/* ================= 标签 ================= */
IDE.renderTabs = function(){
  var m = IDE.meta;
  var main = 'main.' + (m.ext || 'txt');
  var list = [{ id: 'main', name: main }, { id: 'readme', name: 'README.md' }];
  if (IDE.state.previewHTML) list.push({ id: 'preview', name: 'PREVIEW' });
  $('#tabs').innerHTML = list.map(function(f){
    var dirty = f.id === 'main' && IDE.state.dirty ? ' dirty' : '';
    return '<div class="tab' + (IDE.state.tab === f.id ? ' on' : '') + dirty + '" data-f="' + f.id + '">' +
      '<span class="dot"></span>' + f.name + '</div>';
  }).join('');
  $$('#tabs .tab').forEach(function(el){
    el.onclick = function(){ IDE.setFile(el.getAttribute('data-f')); };
  });
};

IDE.setFile = function(f){
  var m = IDE.meta;
  var ta = $('#ta'), hl = $('#hl');
  if (IDE.state.tab === 'main' && ta) IDE.state.files.main = ta.value;
  IDE.state.tab = f;
  if (f === 'preview'){
    $('#previewFrame') ? null : null;
    ta.value = ''; ta.readOnly = true;
    hl.innerHTML = '';
    IDE.showPreview();
    IDE.renderTabs();
    return;
  }
  var rd = (f === 'readme');
  ta.readOnly = false;
  ta.value = IDE.state.files[f] || '';
  ta.style.display = 'block';
  ta.classList.toggle('readmode', rd);
  var hlEl = $('#hl'), gut = $('#gutter');
  if (hlEl) hlEl.classList.toggle('readhide', rd);
  if (gut) gut.classList.toggle('readhide', rd);
  IDE.refresh();
  IDE.renderTabs();
};

/* ================= 编辑器 ================= */
IDE.refresh = function(){
  var ta = $('#ta'), hl = $('#hl');
  var code = ta.value;
  hl.innerHTML = IDE.highlight(code, IDE.meta.hl || 'c') + '\n';
  IDE.renderGutter();
  IDE.syncScroll();
  IDE.updatePos();
};

IDE.renderGutter = function(){
  var ta = $('#ta');
  var lines = ta.value.split('\n').length;
  var bp = IDE.state.bp[IDE.meta.id] || [];
  var curLn = ta.value.slice(0, ta.selectionStart).split('\n').length;
  var html = [];
  for (var i = 1; i <= Math.max(lines, 1); i++){
    html.push('<div class="' + (bp.indexOf(i) >= 0 ? 'bp ' : '') + (i === curLn ? 'cur' : '') + '">' + i + '</div>');
  }
  $('#gutter').innerHTML = html.join('');
  $('#bpBadge').textContent = bp.length;
};

IDE.syncScroll = function(){
  var ta = $('#ta'), hl = $('#hl'), g = $('#gutter');
  hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft;
  g.style.transform = 'translateY(' + (-ta.scrollTop) + 'px)';
};

IDE.updatePos = function(){
  var ta = $('#ta');
  var before = ta.value.slice(0, ta.selectionStart).split('\n');
  $('#stPos').textContent = IDE.T('ln') + ' ' + before.length + ', ' + IDE.T('col') + ' ' + (before[before.length - 1].length + 1);
};

/* ================= 交互绑定 ================= */
IDE.bind = function(){
  var ta = $('#ta');
  ta.addEventListener('input', function(){
    IDE.state.files[IDE.state.tab] = ta.value;
    IDE.refresh();
    IDE.state.dirty = true;
    IDE.renderTabs();
    clearTimeout(IDE._sv);
    IDE._sv = setTimeout(IDE.saveLocal, 700);
  });
  ta.addEventListener('scroll', IDE.syncScroll);
  ta.addEventListener('click', function(){ IDE.renderGutter(); IDE.updatePos(); });
  ta.addEventListener('keyup', function(){ IDE.renderGutter(); IDE.updatePos(); });
  ta.addEventListener('keydown', function(e){
    if (e.key === 'Tab'){
      e.preventDefault();
      var s = ta.selectionStart, en = ta.selectionEnd;
      ta.value = ta.value.slice(0, s) + '    ' + ta.value.slice(en);
      ta.selectionStart = ta.selectionEnd = s + 4;
      IDE.state.files[IDE.state.tab] = ta.value;
      IDE.refresh();
    }
  });

  /* 行号：断点 */
  $('#gutter').addEventListener('click', function(e){
    var d = e.target.closest('div');
    if (!d) return;
    var ln = parseInt(d.textContent, 10);
    var bp = IDE.state.bp[IDE.meta.id] || (IDE.state.bp[IDE.meta.id] = []);
    var k = bp.indexOf(ln);
    if (k >= 0) bp.splice(k, 1); else bp.push(ln);
    localStorage.setItem('cd.bp.' + IDE.meta.id, JSON.stringify(bp));
    IDE.renderGutter();
  });

  $('#btnRun').onclick = IDE.run;
  $('#btnStep').onclick = IDE.step;
  $('#btnClear').onclick = function(){ $('#panelBody').innerHTML = ''; IDE.setPanel(IDE.state.panel); IDE.toast(IDE.T('clearDone')); };
  $('#btnFold').onclick = function(){
    $('#panel').classList.toggle('collapsed');
    this.textContent = $('#panel').classList.contains('collapsed') ? '▴' : '▾';
  };
  $('#btnCmd').onclick = IDE.openCmd;
  $('#sideClose').onclick = function(){ $('#sidebar').classList.add('hide'); };

  $('#langSel').onchange = function(){ location.href = 'lang/' + this.value + '.html'; };
  $('#locSel').onchange = function(){
    localStorage.setItem('cd.locale', this.value);
    location.reload();
  };

  $$('.act').forEach(function(b){
    b.onclick = function(){
      $$('.act').forEach(function(x){ x.classList.remove('on'); });
      b.classList.add('on');
      IDE.renderSidebar(b.getAttribute('data-view'));
      $('#sidebar').classList.remove('hide');
      if (window.innerWidth <= 760) $('#sidebar').classList.remove('hide');
    };
  });

  $$('.ptab').forEach(function(b){
    b.onclick = function(){ IDE.setPanel(b.getAttribute('data-p')); };
  });

  window.addEventListener('keydown', function(e){
    var mod = e.ctrlKey || e.metaKey;
    if (mod && e.key === 'Enter'){ e.preventDefault(); IDE.run(); }
    else if (e.key === 'F5'){ e.preventDefault(); IDE.run(); }
    else if (e.key === 'F10'){ e.preventDefault(); IDE.step(); }
    else if (mod && e.shiftKey && (e.key === 'P' || e.key === 'p')){ e.preventDefault(); IDE.openCmd(); }
    else if (mod && (e.key === 's' || e.key === 'S')){ e.preventDefault(); IDE.saveLocal(); IDE.toast(IDE.T('saved')); }
    else if (e.key === 'Escape'){ $('#overlay').classList.remove('show'); }
  });

  window.addEventListener('resize', function(){
    if (window.innerWidth <= 760 && $('#sidebar') && !$('#sidebar').classList.contains('hide')){
      /* 保持用户选择 */
    }
  });

  $('#overlay').addEventListener('click', function(e){
    if (e.target === this) this.classList.remove('show');
  });

  if (window.innerWidth <= 760) $('#sidebar').classList.add('hide');
};

IDE.saveLocal = function(){
  try { localStorage.setItem('cd.code.' + IDE.meta.id + '.' + (IDE.meta.core ? 'asm' : IDE.meta.id), IDE.state.files.main); } catch (e){}
  IDE.state.dirty = false;
  IDE.renderTabs();
};

/* ================= 面板 ================= */
IDE.stdin = function(){
  try { return localStorage.getItem('cd.stdin') || ''; } catch (e){ return IDE._stdin || ''; }
};

IDE.setPanel = function(p){
  IDE.state.panel = p;
  $$('.ptab').forEach(function(b){ b.classList.toggle('on', b.getAttribute('data-p') === p); });
  var body = $('#panelBody');
  if (p === 'input'){
    body.innerHTML = '<textarea id="stdinBox" spellcheck="false" placeholder="stdin" style="width:100%;height:100%;min-height:120px;box-sizing:border-box;resize:none;border:0;outline:0;padding:10px 12px;background:transparent;color:var(--fg,#ddd);font:13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace">' +
      String(IDE.stdin()).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</textarea>';
    var box = $('#stdinBox');
    box.oninput = function(){ IDE._stdin = box.value; try { localStorage.setItem('cd.stdin', box.value); } catch (e){} };
    return;
  }
  if (p === 'vars') IDE.renderVars();
  else if (p === 'problems') IDE.renderProblems();
  else if (p === 'debug') IDE.renderDebug();
  else if (p === 'output') body.innerHTML = IDE._outHTML || '<div class="empty">' + IDE.T('noOutput') + '</div>';
};

IDE.outLines = [];
IDE.push = function(kind, text, cls){
  if (kind === 'output'){
    if (!IDE.outLines) IDE.outLines = [];
    IDE.outLines.push({ t: text, c: cls || '' });
    IDE._outHTML = IDE.outLines.map(function(l){
      return '<div class="row ' + l.c + '">' + String(l.t).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</div>';
    }).join('');
    if (IDE.state.panel === 'output') $('#panelBody').innerHTML = IDE._outHTML;
  }
};

IDE.toast = function(msg){
  var t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(IDE._tt);
  IDE._tt = setTimeout(function(){ t.classList.remove('show'); }, 1800);
};
})();
