/* Code Debug — 导出、命令面板、启动 */
(function(){
'use strict';
var IDE = window.IDE;
var $ = IDE.$, $$ = IDE.$$;

/* ================= 导出 ================= */
function download(name, data, mime){
  var blob = new Blob([data], { type: mime || 'text/plain;charset=utf-8' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
IDE.download = download;

IDE.intelHex = function(bytes, base){
  base = base || 0;
  var out = [], i = 0;
  while (i < bytes.length){
    var len = Math.min(16, bytes.length - i);
    var addr = base + i;
    var rec = [len, (addr >> 8) & 0xff, addr & 0xff, 0];
    for (var k = 0; k < len; k++) rec.push(bytes[i + k]);
    var sum = rec.reduce(function(a, b){ return a + b; }, 0) & 0xff;
    var chk = (0x100 - sum) & 0xff;
    out.push(':' + rec.concat([chk]).map(function(b){ return ('0' + b.toString(16)).slice(-2).toUpperCase(); }).join(''));
    i += len;
  }
  out.push(':00000001FF');
  return out.join('\n') + '\n';
};

IDE.srec = function(bytes, base){
  base = base || 0;
  var out = [];
  for (var i = 0; i < bytes.length; i += 16){
    var chunk = bytes.slice(i, i + 16);
    var addr = base + i;
    var rec = [chunk.length + 5, (addr >> 24) & 0xff, (addr >> 16) & 0xff, (addr >> 8) & 0xff, addr & 0xff];
    var body = rec.concat(Array.prototype.slice.call(chunk));
    var sum = body.reduce(function(a, b){ return a + b; }, 0);
    var chk = (~sum) & 0xff;
    out.push('S3' + body.concat([chk]).map(function(b){ return ('0' + b.toString(16)).slice(-2).toUpperCase(); }).join(''));
  }
  out.push('S70500000000FA');
  return out.join('\n') + '\n';
};

IDE.asmBytes = function(){
  var core = IDE.state.core;
  if (!core) return null;
  var bytes = [];
  (core.listing || []).forEach(function(it){
    (it.bytes || []).forEach(function(b){ bytes.push(b); });
  });
  return bytes;
};

IDE.exportMenu = function(){
  var cmds = [];
  if (IDE.isAsm){
    cmds.push({ t: IDE.T('exportHex'), run: function(){
      var b = IDE.asmBytes(); if (!b) return IDE.toast('run first');
      download('program.hex', IDE.intelHex(b, 0), 'text/plain');
    }});
    cmds.push({ t: IDE.T('exportBin'), run: function(){
      var b = IDE.asmBytes(); if (!b) return IDE.toast('run first');
      download('program.bin', new Uint8Array(b), 'application/octet-stream');
    }});
    cmds.push({ t: IDE.T('exportListing'), run: function(){
      var core = IDE.state.core; if (!core) return IDE.toast('run first');
      var txt = (core.listing || []).map(function(it){
        var by = (it.bytes || []).map(function(x){ return ('0' + x.toString(16)).slice(-2); }).join(' ');
        return it.addr.toString(16).padStart(4, '0') + '  ' + by.padEnd(12, ' ') + '  ' + it.text;
      }).join('\n');
      download('listing.txt', txt + '\n');
    }});
    cmds.push({ t: 'Export Motorola S-record', run: function(){
      var b = IDE.asmBytes(); if (!b) return IDE.toast('run first');
      download('program.s19', IDE.srec(b, 0), 'text/plain');
    }});
  }
  cmds.push({ t: IDE.T('exportSrc'), run: function(){
    download('main.' + (IDE.meta.ext || 'txt'), $('#ta').value);
  }});
  cmds.push({ t: IDE.T('exportOut'), run: function(){
    download('output.txt', (IDE.outLines || []).map(function(l){ return l.t; }).join('\n') + '\n');
  }});
  showCmdList(cmds);
};

/* ================= 命令面板 ================= */
function showCmdList(cmds){
  var ov = $('#overlay');
  ov.classList.add('show');
  var input = $('#cmdInput'), list = $('#cmdList');
  input.value = '';
  input.placeholder = IDE.T('cmdPlaceholder');
  var idx = 0;
  function render(){
    var q = input.value.toLowerCase();
    var items = cmds.filter(function(c){ return c.t.toLowerCase().indexOf(q) >= 0; });
    idx = Math.min(idx, Math.max(0, items.length - 1));
    list.innerHTML = items.map(function(c, i){
      return '<li class="' + (i === idx ? 'on' : '') + '" data-i="' + i + '">' + IDE.esc(c.t) + '</li>';
    }).join('') || '<li class="dim">—</li>';
    list._items = items;
    $$('#cmdList li').forEach(function(el){
      el.onclick = function(){
        var i = parseInt(el.getAttribute('data-i'), 10);
        var it = items[i];
        ov.classList.remove('show');
        if (it && it.run) setTimeout(it.run, 30);
      };
    });
  }
  input.oninput = function(){ idx = 0; render(); };
  input.onkeydown = function(e){
    var items = list._items || [];
    if (e.key === 'ArrowDown'){ e.preventDefault(); idx = Math.min(idx + 1, items.length - 1); render(); }
    else if (e.key === 'ArrowUp'){ e.preventDefault(); idx = Math.max(idx - 1, 0); render(); }
    else if (e.key === 'Enter'){
      e.preventDefault();
      var it = items[idx];
      ov.classList.remove('show');
      if (it && it.run) setTimeout(it.run, 30);
    }
  };
  render();
  setTimeout(function(){ input.focus(); }, 40);
}
IDE.showCmdList = showCmdList;

IDE.openCmd = function(){
  var cmds = [
    { t: IDE.T('run') + '  (F5)', run: IDE.run },
    { t: IDE.T('step') + '  (F10)', run: IDE.step },
    { t: IDE.T('save') + '  (Ctrl+S)', run: function(){ IDE.saveLocal(); IDE.toast(IDE.T('saved')); } },
    { t: IDE.T('reset'), run: function(){
      IDE.state.files.main = IDE.sampleOf(IDE.meta); IDE.state.dirty = false; IDE.setFile('main'); IDE.saveLocal();
    }},
    { t: IDE.T('export') + ' …', run: IDE.exportMenu },
    { t: IDE.T('clear') + ' ' + IDE.T('output'), run: function(){ IDE.outLines = []; IDE._outHTML = ''; IDE.setPanel('output'); } },
    { t: IDE.T('breakpoint') + ': ' + IDE.T('clear'), run: function(){
      IDE.state.bp[IDE.meta.id] = []; localStorage.setItem('cd.bp.' + IDE.meta.id, '[]'); IDE.renderGutter();
    }},
    { t: IDE.T('copy') + ' ' + IDE.T('output'), run: function(){ IDE.copy((IDE.outLines || []).map(function(l){ return l.t; }).join('\n')); } },
    { t: IDE.T('about'), run: function(){ IDE.renderSidebar('about'); $('#sidebar').classList.remove('hide'); } },
    { t: IDE.T('locale') + ': English', run: function(){ localStorage.setItem('cd.locale', 'en'); location.reload(); } },
    { t: IDE.T('locale') + ': 中文', run: function(){ localStorage.setItem('cd.locale', 'zh'); location.reload(); } },
    { t: IDE.T('locale') + ': 日本語', run: function(){ localStorage.setItem('cd.locale', 'ja'); location.reload(); } },
    { t: IDE.T('locale') + ': 한국어', run: function(){ localStorage.setItem('cd.locale', 'ko'); location.reload(); } },
    { t: IDE.T('locale') + ': Español', run: function(){ localStorage.setItem('cd.locale', 'es'); location.reload(); } }
  ];
  IDE.allLangs().forEach(function(o){
    cmds.push({ t: '⇄ ' + o.x.name, run: function(){ location.href = o.x.id === IDE.meta.id ? '#' : 'lang/' + o.x.id + '.html'; } });
  });
  showCmdList(cmds);
};

/* ================= 启动 ================= */
function boot(){
  try {
    IDE.build();
    if (IDE.locale !== 'en' && IDE.state.problems && IDE.state.problems.length) IDE.setPanel('problems');
  } catch (e){
    document.getElementById('app').innerHTML = '<pre style="color:#f48771;padding:16px;white-space:pre-wrap">boot error: ' + (e && e.message) + '\n' + (e && e.stack || '') + '</pre>';
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
})();
