/* ============================================================
   杂项引擎：Brainfuck / 正则 / JSON / YAML / TOML / CSV / XML /
            Markdown / HTML+CSS / 表达式计算
   每个引擎都是 run(src) -> {out, html?, err, vars}
   ============================================================ */
var MISC = (function(){
'use strict';

/* ---------------- Brainfuck ---------------- */
var BF = {
  lang: 'bf',
  run: function(src){
    var code = String(src).replace(/[^+\-<>.,\[\]]/g, '');
    var tape = new Uint8Array(30000), ptr = 0, pc = 0, out = [], steps = 0;
    var stack = [], jumps = {};
    for (var i = 0; i < code.length; i++){
      if (code[i] === '[') stack.push(i);
      else if (code[i] === ']'){ var j = stack.pop(); if (j === undefined) return { out: [], err: { msg: '括号不匹配', ln: 1 } }; jumps[j] = i; jumps[i] = j; }
    }
    if (stack.length) return { out: [], err: { msg: '括号不匹配', ln: 1 } };
    try {
      while (pc < code.length){
        if (++steps > 3000000) throw new Error('执行步数超过上限');
        switch (code[pc]){
          case '+': tape[ptr] = (tape[ptr] + 1) & 255; break;
          case '-': tape[ptr] = (tape[ptr] - 1) & 255; break;
          case '>': ptr = (ptr + 1) % 30000; break;
          case '<': ptr = (ptr + 29999) % 30000; break;
          case '.': out.push(String.fromCharCode(tape[ptr])); break;
          case ',': break;
          case '[': if (!tape[ptr]) pc = jumps[pc]; break;
          case ']': if (tape[ptr]) pc = jumps[pc]; break;
        }
        pc++;
      }
    } catch (e){ return { out: [out.join('')], err: { msg: e.message, ln: 1 }, steps: steps }; }
    return { out: [out.join('')], err: null, vars: {}, steps: steps };
  }
};

/* ---------------- 正则 ---------------- */
var REGEX = {
  lang: 'regex',
  run: function(src){
    var lines = String(src).split('\n');
    var pat = lines[0] || '', flags = (lines[1] || '').trim();
    var text = lines.slice(2).join('\n');
    if (!pat) return { out: [], err: { msg: '第一行写正则，第二行写 flags（g i m s u），之后是待匹配文本', ln: 1 } };
    try {
      var re = new RegExp(pat, flags);
      var ms = [], m;
      if (flags.indexOf('g') >= 0){ while ((m = re.exec(text)) !== null){ ms.push(m); if (m[0] === '') re.lastIndex++; if (ms.length > 500) break; } }
      else { m = re.exec(text); if (m) ms.push(m); }
      var out = [];
      out.push('匹配 ' + ms.length + ' 处' + (flags.indexOf('g') < 0 ? '（无 g 标志只取第一处）' : ''));
      ms.slice(0, 60).forEach(function(mm, i){
        var groups = mm.slice(1).map(function(g, k){ return '$' + (k+1) + '=' + (g === undefined ? '∅' : g); }).join(' ');
        out.push('#' + (i+1) + '  pos=' + mm.index + '  「' + mm[0] + '」' + (groups ? '  ' + groups : ''));
      });
      var marked = text.replace(re, function(m0){ return '⟦' + m0 + '⟧'; });
      out.push('');
      out.push('标记后：');
      out.push(marked);
      return { out: out, err: null, vars: {} };
    } catch (e){
      return { out: [], err: { msg: e.message, ln: 1 } };
    }
  }
};

/* ---------------- JSON ---------------- */
var JSONE = {
  lang: 'json',
  run: function(src){
    try {
      var v = JSON.parse(src);
      var pretty = JSON.stringify(v, null, 2);
      var out = [pretty, ''];
      out.push('类型：' + (Array.isArray(v) ? '数组' : typeof v));
      if (v && typeof v === 'object' && !Array.isArray(v)) out.push('顶层键：' + Object.keys(v).length + ' 个');
      return { out: out, err: null, vars: {} };
    } catch (e){
      var m = /position (\d+)/.exec(e.message);
      var pos = m ? +m[1] : -1;
      var ln = 1, col = 1;
      if (pos >= 0){
        for (var i = 0; i < pos && i < src.length; i++){ if (src[i] === '\n'){ ln++; col = 1; } else col++; }
      }
      return { out: [], err: { msg: e.message + (pos >= 0 ? '（第 ' + ln + ' 行第 ' + col + ' 列）' : ''), ln: ln } };
    }
  }
};

/* ---------------- YAML（子集） ---------------- */
function yamlParse(src){
  var lines = String(src).replace(/\r/g, '').split('\n').filter(function(l){ return l.trim() && !/^\s*#/.test(l); });
  var idx = 0;
  function indentOf(l){ return /^ */.exec(l)[0].length; }
  function parseBlock(ind){
    var first = lines[idx];
    if (/^\s*-/.test(first) && indentOf(first) === ind){
      var arr = [];
      while (idx < lines.length && indentOf(lines[idx]) === ind && /^\s*-/.test(lines[idx])){
        var rest = lines[idx].slice(ind + 1).trim();
        idx++;
        if (!rest) arr.push(parseBlock(indentOf(lines[idx])));
        else if (/^[^:\s]+:\s/.test(rest) || /^[^:\s]+:$/.test(rest)){
          var obj = {}, key = rest.slice(0, rest.indexOf(':')).trim(), v = rest.slice(rest.indexOf(':') + 1).trim();
          if (v) obj[key] = scalar(v);
          else obj[key] = parseBlock(indentOf(lines[idx]));
          while (idx < lines.length && indentOf(lines[idx]) > ind && !/^\s*-/.test(lines[idx])){
            var l2 = lines[idx].trim(), k2 = l2.slice(0, l2.indexOf(':')).trim(), v2 = l2.slice(l2.indexOf(':') + 1).trim();
            obj[k2] = v2 ? scalar(v2) : (idx++, parseBlock(indentOf(lines[idx])));
            if (!v2) continue;
            idx++;
          }
          arr.push(obj);
        } else arr.push(scalar(rest));
      }
      return arr;
    }
    var obj = {};
    while (idx < lines.length && indentOf(lines[idx]) === ind){
      var line = lines[idx].trim();
      var ci = line.indexOf(':');
      if (ci < 0) throw new Error('YAML 行缺少冒号：' + line);
      var key = line.slice(0, ci).trim();
      var rest2 = line.slice(ci + 1).trim();
      idx++;
      if (rest2) obj[key] = scalar(rest2);
      else {
        if (idx < lines.length && indentOf(lines[idx]) > ind) obj[key] = parseBlock(indentOf(lines[idx]));
        else obj[key] = null;
      }
    }
    return obj;
  }
  function scalar(s){
    s = s.trim();
    if (/^".*"$/.test(s) || /^'.*'$/.test(s)) return s.slice(1, -1);
    if (s === 'true') return true;
    if (s === 'false') return false;
    if (s === 'null' || s === '~') return null;
    if (/^-?\d+$/.test(s)) return parseInt(s, 10);
    if (/^-?\d+\.\d+$/.test(s)) return parseFloat(s);
    if (/^\[.*\]$/.test(s)) return s.slice(1, -1).split(',').map(function(x){ return scalar(x); });
    return s;
  }
  if (!lines.length) return null;
  return parseBlock(indentOf(lines[0]));
}

var YAML = {
  lang: 'yaml',
  run: function(src){
    try {
      var v = yamlParse(src);
      return { out: [JSON.stringify(v, null, 2)], err: null, vars: {} };
    } catch (e){ return { out: [], err: { msg: e.message, ln: 0 } }; }
  }
};

/* ---------------- TOML（子集） ---------------- */
var TOML = {
  lang: 'toml',
  run: function(src){
    try {
      var root = {}, cur = root;
      String(src).replace(/\r/g, '').split('\n').forEach(function(line, i){
        var l = line.trim();
        if (!l || l[0] === '#') return;
        var mh = /^\[([^\]]+)\]$/.exec(l);
        if (mh){
          var path = mh[1].split('.').map(function(x){ return x.trim(); });
          cur = root;
          path.forEach(function(p){ if (!cur[p]) cur[p] = {}; cur = cur[p]; });
          return;
        }
        var eq = l.indexOf('=');
        if (eq < 0) throw new Error('第 ' + (i+1) + ' 行缺少 =');
        var k = l.slice(0, eq).trim(), vs = l.slice(eq + 1).trim();
        cur[k] = tomlVal(vs, i + 1);
      });
      return { out: [JSON.stringify(root, null, 2)], err: null, vars: {} };
    } catch (e){ return { out: [], err: { msg: e.message, ln: 0 } }; }
  }
};

function tomlVal(s, ln){
  s = s.trim();
  if (/^".*"$/.test(s)) return s.slice(1, -1).replace(/\\n/g, '\n');
  if (/^'.*'$/.test(s)) return s.slice(1, -1);
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^\[.*\]$/.test(s)){
    var inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map(function(x){ return tomlVal(x.trim(), ln); });
  }
  if (/^-?\d+$/.test(s)) return parseInt(s, 10);
  if (/^-?\d+\.\d+$/.test(s)) return parseFloat(s);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s;
  throw new Error('无法解析的值「' + s + '」');
}

/* ---------------- CSV ---------------- */
var CSV = {
  lang: 'csv',
  run: function(src){
    var rows = [], row = [], cell = '', q = false;
    var s = String(src);
    for (var i = 0; i < s.length; i++){
      var c = s[i];
      if (q){
        if (c === '"' && s[i+1] === '"'){ cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
        continue;
      }
      if (c === '"'){ q = true; continue; }
      if (c === ','){ row.push(cell); cell = ''; continue; }
      if (c === '\n' || c === '\r'){
        if (c === '\r' && s[i+1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.length > 1 || row[0] !== '') rows.push(row);
        row = []; continue;
      }
      cell += c;
    }
    if (cell !== '' || row.length){ row.push(cell); rows.push(row); }
    if (!rows.length) return { out: [], err: { msg: '没有数据', ln: 1 } };

    var ncol = Math.max.apply(null, rows.map(function(r){ return r.length; }));
    rows.forEach(function(r){ while (r.length < ncol) r.push(''); });
    var widths = [];
    for (var j = 0; j < ncol; j++){
      var w = 1;
      rows.forEach(function(r){ w = Math.max(w, String(r[j]).length); });
      widths.push(Math.min(w, 40));
    }
    var out = [];
    rows.forEach(function(r, ri){
      out.push(r.map(function(c, k){
        var t = String(c).slice(0, widths[k]);
        return t + ' '.repeat(Math.max(0, widths[k] - t.length));
      }).join(ri === 0 ? ' | ' : ' | '));
      if (ri === 0) out.push(widths.map(function(w){ return '-'.repeat(w); }).join('-+-'));
    });
    out.push('');
    out.push(rows.length + ' 行 × ' + ncol + ' 列');
    return { out: out, err: null, vars: {} };
  }
};

/* ---------------- XML ---------------- */
var XML = {
  lang: 'xml',
  run: function(src){
    try {
      var doc = new DOMParser().parseFromString(String(src), 'application/xml');
      var pe = doc.querySelector('parsererror');
      if (pe) return { out: [], err: { msg: pe.textContent.split('\n').slice(0, 3).join(' ').trim(), ln: 0 } };
      function ser(n, d){
        var pad = '  '.repeat(d);
        if (n.nodeType === 3){ var t = n.nodeValue.trim(); return t ? pad + t + '\n' : ''; }
        if (n.nodeType !== 1) return '';
        var attrs = Array.from(n.attributes || []).map(function(a){ return ' ' + a.name + '="' + a.value + '"'; }).join('');
        var kids = Array.from(n.childNodes).filter(function(x){ return x.nodeType === 1 || (x.nodeType === 3 && x.nodeValue.trim()); });
        if (!kids.length) return pad + '<' + n.nodeName + attrs + '/>\n';
        var out = pad + '<' + n.nodeName + attrs + '>\n';
        kids.forEach(function(k){ out += ser(k, d + 1); });
        return out + pad + '</' + n.nodeName + '>\n';
      }
      var text = Array.from(doc.childNodes).map(function(n){ return ser(n, 0); }).join('');
      return { out: [text.trim()], err: null, vars: {} };
    } catch (e){ return { out: [], err: { msg: e.message, ln: 0 } }; }
  }
};

/* ---------------- Markdown ---------------- */
var MD = {
  lang: 'md',
  run: function(src){
    var s = String(src).replace(/\r/g, '');
    var esc = function(t){ return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var html = '', inCode = false, listOpen = false;
    s.split('\n').forEach(function(line){
      if (/^```/.test(line)){
        if (!inCode){ html += '<pre><code>'; inCode = true; }
        else { html += '</code></pre>'; inCode = false; }
        return;
      }
      if (inCode){ html += esc(line) + '\n'; return; }
      if (listOpen && !/^\s*[-*]\s+/.test(line)){ html += '</ul>'; listOpen = false; }
      if (/^#{1,6}\s+/.test(line)){
        var lv = /^(#+)/.exec(line)[1].length;
        html += '<h' + lv + '>' + inline(line.replace(/^#+\s+/, '')) + '</h' + lv + '>';
      } else if (/^\s*[-*]\s+/.test(line)){
        if (!listOpen){ html += '<ul>'; listOpen = true; }
        html += '<li>' + inline(line.replace(/^\s*[-*]\s+/, '')) + '</li>';
      } else if (/^>\s?/.test(line)){
        html += '<blockquote>' + inline(line.replace(/^>\s?/, '')) + '</blockquote>';
      } else if (/^(-{3,}|\*{3,})$/.test(line.trim())){
        html += '<hr>';
      } else if (line.trim() === ''){
        html += '';
      } else {
        html += '<p>' + inline(line) + '</p>';
      }
    });
    if (inCode) html += '</code></pre>';
    if (listOpen) html += '</ul>';
    function inline(t){
      return esc(t)
        .replace(/`([^`]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^*]+)\*/g, '<em>$1</em>')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    }
    return { out: [html.replace(/></g, '>\n<')], html: html, err: null, vars: {} };
  }
};

/* ---------------- HTML + CSS ---------------- */
var HTMLX = {
  lang: 'html',
  run: function(src){
    var s = String(src);
    var err = null;
    // 粗略检查未闭合的标签
    var open = [], re = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>/g, m;
    var VOID = { br:1, img:1, input:1, meta:1, link:1, hr:1, area:1, base:1, col:1, embed:1, param:1, source:1, track:1, wbr:1 };
    while ((m = re.exec(s))){
      var closing = m[1] === '/', tag = m[2].toLowerCase(), selfC = /\/\s*$/.test(m[3]);
      if (VOID[tag] || selfC || tag === '!doctype') continue;
      if (!closing) open.push(tag);
      else {
        var at = open.lastIndexOf(tag);
        if (at >= 0) open.length = at;
      }
    }
    if (open.length) err = { msg: '可能有未闭合的标签：<' + open.join('> <') + '>', ln: 0 };
    return { out: err ? [err.msg] : ['预览已生成'], html: s, err: err, vars: {} };
  }
};

/* ---------------- 表达式计算 ---------------- */
var CALC = {
  lang: 'calc',
  run: function(src){
    var s = String(src).replace(/\s+/g, '');
    if (!s) return { out: [], err: { msg: '写一个表达式，例如 (1+2)*3', ln: 1 } };
    var i = 0;
    var FUN = {
      sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, abs: Math.abs,
      floor: Math.floor, ceil: Math.ceil, round: Math.round, log: Math.log, exp: Math.exp,
      pow: Math.pow, max: Math.max, min: Math.min
    };
    function peek(){ return s[i]; }
    function expr(){ return add(); }
    function add(){
      var a = mul();
      while (peek() === '+' || peek() === '-'){ var op = s[i++]; a = op === '+' ? a + mul() : a - mul(); }
      return a;
    }
    function mul(){
      var a = power();
      while (peek() === '*' || peek() === '/' || peek() === '%'){
        var op = s[i++], b = power();
        if (op === '*') a = a * b;
        else if (op === '/') a = a / b;
        else a = a % b;
      }
      return a;
    }
    function power(){
      var a = unary();
      if (peek() === '^'){ i++; return Math.pow(a, power()); }
      return a;
    }
    function unary(){
      if (peek() === '-'){ i++; return -unary(); }
      if (peek() === '+'){ i++; return unary(); }
      return atom();
    }
    function atom(){
      var c = peek();
      if (c === '('){ i++; var v = expr(); if (peek() !== ')') throw new Error('缺少右括号'); i++; return v; }
      var m = /^\d+(\.\d+)?/.exec(s.slice(i));
      if (m){ i += m[0].length; return parseFloat(m[0]); }
      var m2 = /^[a-zA-Z_]+\d*/.exec(s.slice(i));
      if (m2){
        var name = m2[0];
        i += name.length;
        if (name === 'pi') return Math.PI;
        if (name === 'e') return Math.E;
        if (peek() === '('){
          i++;
          var args = [expr()];
          while (peek() === ','){ i++; args.push(expr()); }
          if (peek() !== ')') throw new Error('函数缺少右括号');
          i++;
          if (!FUN[name]) throw new Error('未知函数 ' + name);
          return FUN[name].apply(null, args);
        }
        throw new Error('未知符号 ' + name);
      }
      throw new Error('无法解析：' + s.slice(i, i + 8));
    }
    try {
      var v = expr();
      if (i < s.length) throw new Error('多余的输入：' + s.slice(i));
      return { out: ['= ' + (Number.isInteger(v) ? v : v.toFixed(10).replace(/0+$/, '').replace(/\.$/, ''))], err: null, vars: { result: String(v) } };
    } catch (e){ return { out: [], err: { msg: e.message, ln: 1 } }; }
  }
};

return { bf: BF, regex: REGEX, json: JSONE, yaml: YAML, toml: TOML, csv: CSV, xml: XML, md: MD, html: HTMLX, calc: CALC };
})();
