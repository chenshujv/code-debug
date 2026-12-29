/* ============================================================
   Tiny BASIC：行号式解释器（PRINT / LET / IF / GOTO / GOSUB / FOR）
   ============================================================ */
var BASIC = (function(){
  'use strict';
  function BErr(m, ln){ var e = new Error(m); e.ln = ln || 0; return e; }

  var OPS = ['<>', '<=', '>=', '=', '<', '>', '+', '-', '*', '/', '^', '(', ')', ',', ';', ':'];

  function lex(src, ln){
    var t = [], i = 0;
    while (i < src.length){
      var c = src[i];
      if (c === ' ' || c === '\t'){ i++; continue; }
      if (c === '"'){
        var j = i + 1, s = '';
        while (j < src.length && src[j] !== '"'){ s += src[j]; j++; }
        t.push({ k: 'str', v: s }); i = j + 1; continue;
      }
      if (/[0-9]/.test(c)){
        var n = '';
        while (i < src.length && /[0-9.]/.test(src[i])){ n += src[i]; i++; }
        t.push({ k: 'num', v: parseFloat(n) }); continue;
      }
      if (/[A-Za-z_]/.test(c)){
        var w = '';
        while (i < src.length && /[A-Za-z0-9_]/.test(src[i])){ w += src[i]; i++; }
        if (src[i] === '$'){ w += '$'; i++; }
        t.push({ k: 'id', v: w.toUpperCase() }); continue;
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++){
        if (src.substr(i, OPS[k].length) === OPS[k]){ op = OPS[k]; break; }
      }
      if (op){ t.push({ k: 'op', v: op }); i += op.length; continue; }
      i++;
    }
    return t;
  }

  function Parser(t, vars, ln){
    this.t = t; this.i = 0; this.vars = vars; this.ln = ln;
  }
  Parser.prototype.peek = function(){ return this.t[this.i]; };
  Parser.prototype.take = function(v){
    var x = this.t[this.i];
    if (!x) return null;
    if (v && x.v !== v) return null;
    this.i++;
    return x;
  };
  Parser.prototype.expr = function(){ return this.or(); };
  Parser.prototype.or = function(){
    var a = this.and();
    while (this.peek() && this.peek().k === 'id' && this.peek().v === 'OR'){
      this.take();
      var b = this.and();
      a = { op: 'or', a: a, b: b };
    }
    return a;
  };
  Parser.prototype.and = function(){
    var a = this.not();
    while (this.peek() && this.peek().k === 'id' && this.peek().v === 'AND'){
      this.take();
      var b = this.not();
      a = { op: 'and', a: a, b: b };
    }
    return a;
  };
  Parser.prototype.not = function(){
    if (this.peek() && this.peek().k === 'id' && this.peek().v === 'NOT'){
      this.take();
      return { op: 'not', a: this.not() };
    }
    return this.cmp();
  };
  Parser.prototype.cmp = function(){
    var a = this.add();
    var p = this.peek();
    if (p && p.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].indexOf(p.v) >= 0){
      this.take();
      var b = this.add();
      return { op: p.v, a: a, b: b };
    }
    return a;
  };
  Parser.prototype.add = function(){
    var a = this.mul();
    while (this.peek() && this.peek().k === 'op' && (this.peek().v === '+' || this.peek().v === '-')){
      var o = this.take().v;
      a = { op: o, a: a, b: this.mul() };
    }
    return a;
  };
  Parser.prototype.mul = function(){
    var a = this.pow();
    while (this.peek() && this.peek().k === 'op' && (this.peek().v === '*' || this.peek().v === '/')){
      var o = this.take().v;
      a = { op: o, a: a, b: this.pow() };
    }
    return a;
  };
  Parser.prototype.pow = function(){
    var a = this.unary();
    if (this.peek() && this.peek().k === 'op' && this.peek().v === '^'){
      this.take();
      return { op: '^', a: a, b: this.pow() };
    }
    return a;
  };
  Parser.prototype.unary = function(){
    if (this.peek() && this.peek().k === 'op' && this.peek().v === '-'){ this.take(); return { op: 'neg', a: this.unary() }; }
    return this.primary();
  };
  Parser.prototype.primary = function(){
    var p = this.take();
    if (!p) throw BErr('表达式不完整', this.ln);
    if (p.k === 'num') return { op: 'lit', v: p.v };
    if (p.k === 'str') return { op: 'lit', v: p.v };
    if (p.k === 'op' && p.v === '('){ var e = this.expr(); this.take(')'); return e; }
    if (p.k === 'id'){
      if (this.peek() && this.peek().k === 'op' && this.peek().v === '('){
        this.take();
        var idx = this.expr();
        this.take(')');
        return { op: 'idx', name: p.v, idx: idx };
      }
      return { op: 'var', name: p.v };
    }
    throw BErr('无法解析的记号「' + p.v + '」', this.ln);
  };

  function val(v){
    if (v === undefined || v === null) return 0;
    if (typeof v === 'boolean') return v ? 1 : 0;
    return v;
  }
  function ev(node, vars, ln){
    switch (node.op){
      case 'lit': return node.v;
      case 'var': return vars[node.name] === undefined ? 0 : vars[node.name];
      case 'idx': {
        var a = vars[node.name];
        if (!Array.isArray(a)) throw BErr('「' + node.name + '」不是数组（先用 DIM 声明）', ln);
        var ix = Math.round(val(ev(node.idx, vars, ln)));
        if (ix < 0 || ix >= a.length) throw BErr('数组越界 A(' + ix + ')', ln);
        return a[ix];
      }
      case 'neg': return -val(ev(node.a, vars, ln));
      case 'not': return val(ev(node.a, vars, ln)) === 0 ? 1 : 0;
      case 'and': return (val(ev(node.a, vars, ln)) !== 0 && val(ev(node.b, vars, ln)) !== 0) ? 1 : 0;
      case 'or': return (val(ev(node.a, vars, ln)) !== 0 || val(ev(node.b, vars, ln)) !== 0) ? 1 : 0;
      case '=': return eq(ev(node.a, vars, ln), ev(node.b, vars, ln)) ? 1 : 0;
      case '<>': return eq(ev(node.a, vars, ln), ev(node.b, vars, ln)) ? 0 : 1;
      case '<': return cmpv(ev(node.a, vars, ln), ev(node.b, vars, ln)) < 0 ? 1 : 0;
      case '>': return cmpv(ev(node.a, vars, ln), ev(node.b, vars, ln)) > 0 ? 1 : 0;
      case '<=': return cmpv(ev(node.a, vars, ln), ev(node.b, vars, ln)) <= 0 ? 1 : 0;
      case '>=': return cmpv(ev(node.a, vars, ln), ev(node.b, vars, ln)) >= 0 ? 1 : 0;
      case '+': return ev(node.a, vars, ln) + ev(node.b, vars, ln);
      case '-': return val(ev(node.a, vars, ln)) - val(ev(node.b, vars, ln));
      case '*': return val(ev(node.a, vars, ln)) * val(ev(node.b, vars, ln));
      case '/': {
        var d = val(ev(node.b, vars, ln));
        if (d === 0) throw BErr('除以 0', ln);
        return val(ev(node.a, vars, ln)) / d;
      }
      case '^': return Math.pow(val(ev(node.a, vars, ln)), val(ev(node.b, vars, ln)));
    }
    throw BErr('未知求值节点 ' + node.op, ln);
  }
  function eq(a, b){ return String(a) === String(b); }
  function cmpv(a, b){
    if (typeof a === 'string' || typeof b === 'string') return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);
    return a - b < 0 ? -1 : (a - b > 0 ? 1 : 0);
  }

  function parse(src){
    var lines = src.split('\n');
    var prog = [];
    for (var i = 0; i < lines.length; i++){
      var raw = lines[i];
      var m = /^\s*(\d+)\s*(.*)$/.exec(raw);
      if (!m){ if (raw.trim() === '') continue; throw BErr('每行都要以行号开头', i + 1); }
      prog.push({ no: parseInt(m[1], 10), stmt: m[2].trim(), ln: i + 1, raw: raw });
    }
    prog.sort(function(a, b){ return a.no - b.no; });
    return prog;
  }

  function run(src, meta){
    var prog = parse(src);
    var vars = {};
    var B_IN = String((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
    var B_LINES = B_IN.length ? B_IN.split(/\r?\n/) : [];
    var B_LC = 0;
    function bNextLine(){
      if (B_LC >= B_LINES.length) throw BErr('输入已耗尽（在「输入」面板里补几行）', 0);
      return B_LINES[B_LC++];
    }
    var out = [], line = '';
    var i = 0, steps = 0;
    var gosub = [], fors = [];
    var idxOf = {};
    prog.forEach(function(l, k){ idxOf[l.no] = k; });

    function findLine(no){ if (idxOf[no] === undefined) throw BErr('没有第 ' + no + ' 行', 0); return idxOf[no]; }

    while (i >= 0 && i < prog.length){
      if (++steps > 3000000) throw BErr('步数超限（可能死循环）', prog[i].ln);
      var L = prog[i], s = L.stmt;
      var ln = L.ln;
      if (!s) { i++; continue; }
      var up = s.toUpperCase();

      if (up.indexOf('REM') === 0 || s[0] === "'"){ i++; continue; }
      if (up === 'END' || up === 'STOP') break;
      if (up === 'CLS' || up === 'CLEAR'){ out = []; line = ''; i++; continue; }

      if (up.indexOf('PRINT') === 0){
        var rest = s.slice(5).trim();
        var parts = rest.split(/;/).map(function(x){ return x.trim(); }).filter(function(x){ return x !== ''; });
        var trailSemi = /;\s*$/.test(rest);
        var text = '';
        parts.forEach(function(part, k){
          var items = splitTop(part, ',');
          items.forEach(function(it, m){
            var P = new Parser(lex(it, ln), vars, ln);
            var v = ev(P.expr(), vars, ln);
            text += (typeof v === 'number') ? fmtNum(v) : v;
            if (m < items.length - 1) text += '\t';
          });
          if (k < parts.length - 1) text += '';
        });
        line += text;
        if (!trailSemi){ out.push(line); line = ''; }
        i++; continue;
      }

      if (up.indexOf('DIM') === 0){
        var dm = /DIM\s+([A-Za-z][A-Za-z0-9]*)\s*\(\s*(\d+)\s*\)/i.exec(s);
        if (!dm) throw BErr('DIM 语法：DIM A(10)', ln);
        vars[dm[1].toUpperCase()] = new Array(parseInt(dm[2], 10) + 1).fill(0);
        i++; continue;
      }

      if (up.indexOf('FOR') === 0){
        var fm = /^FOR\s+([A-Za-z][A-Za-z0-9]*)\s*=\s*(.+?)\s+TO\s+(.+?)(?:\s+STEP\s+(.+))?$/i.exec(s);
        if (!fm) throw BErr('FOR 语法：FOR I = 1 TO 10 [STEP 1]', ln);
        var name = fm[1].toUpperCase();
        var start = ev(new Parser(lex(fm[2], ln), vars, ln).expr(), vars, ln);
        var stop = ev(new Parser(lex(fm[3], ln), vars, ln).expr(), vars, ln);
        var stepv = fm[4] ? ev(new Parser(lex(fm[4], ln), vars, ln).expr(), vars, ln) : 1;
        vars[name] = start;
        fors.push({ name: name, stop: stop, step: stepv, body: i + 1 });
        i++; continue;
      }

      if (up.indexOf('NEXT') === 0){
        var nm = up.replace('NEXT', '').trim();
        var fr = null;
        for (var z = fors.length - 1; z >= 0; z--){
          if (!nm || fors[z].name === nm){ fr = fors[z]; break; }
        }
        if (!fr) throw BErr('NEXT 没有对应的 FOR', ln);
        var cv = val(vars[fr.name]) + fr.step;
        vars[fr.name] = cv;
        if ((fr.step > 0 && cv <= fr.stop) || (fr.step < 0 && cv >= fr.stop)){ i = fr.body; }
        else { fors.pop(); i++; }
        continue;
      }

      if (up.indexOf('IF') === 0){
        var rest2 = s.slice(2).trim();
        var thenPos = findTop(rest2, 'THEN');
        if (thenPos < 0) throw BErr('IF 缺少 THEN', ln);
        var condSrc = rest2.slice(0, thenPos).trim();
        var after = rest2.slice(thenPos + 4).trim();
        var c = ev(new Parser(lex(condSrc, ln), vars, ln).expr(), vars, ln);
        var truth = (typeof c === 'string') ? c.length > 0 : c !== 0;
        var elsePos = findTop(after, 'ELSE');
        var thenPart = elsePos >= 0 ? after.slice(0, elsePos).trim() : after;
        var elsePart = elsePos >= 0 ? after.slice(elsePos + 4).trim() : null;
        var target = truth ? thenPart : elsePart;
        if (target === null || target === ''){ i++; continue; }
        if (!/^\d+$/.test(target)) throw BErr('THEN/ELSE 后面请写行号（例：THEN 100）', ln);
        i = findLine(parseInt(target, 10)); continue;
      }

      if (up.indexOf('GOTO') === 0){
        i = findLine(parseInt(s.slice(4).trim(), 10)); continue;
      }
      if (up.indexOf('GOSUB') === 0){
        gosub.push(i + 1);
        i = findLine(parseInt(s.slice(5).trim(), 10)); continue;
      }
      if (up === 'RETURN'){
        if (!gosub.length) throw BErr('RETURN 没有对应的 GOSUB', ln);
        i = gosub.pop(); continue;
      }
      if (up.indexOf('INPUT') === 0){
        var restIn = s.slice(5).trim();
        restIn = restIn.replace(/^["'][^"']*["']\s*;?\s*/, '');
        var namesIn = restIn.split(',').map(function(x){ return x.trim().toUpperCase(); }).filter(Boolean);
        var inLine = bNextLine();
        var inToks = inLine.split(',');
        if (inToks.length < namesIn.length) inToks = inLine.split(/\s+/);
        namesIn.forEach(function(nm, k){
          var rawIn = (inToks[k] === undefined ? '' : inToks[k]).trim();
          vars[nm] = /\$$/.test(nm) ? rawIn : (Number(rawIn) || 0);
        });
        i++; continue;
      }
      if (up.indexOf('LET') === 0){ s = s.slice(3).trim(); up = s.toUpperCase(); }

      // 赋值：A = expr  /  A(i) = expr
      var am = /^([A-Za-z][A-Za-z0-9]*\$?)\s*(?:\(\s*(.+?)\s*\))?\s*=\s*(.+)$/.exec(s);
      if (am){
        var vn = am[1].toUpperCase();
        var rhs = ev(new Parser(lex(am[3], ln), vars, ln).expr(), vars, ln);
        if (am[2] !== undefined){
          var arr = vars[vn];
          if (!Array.isArray(arr)) throw BErr('「' + vn + '」不是数组（先用 DIM 声明）', ln);
          var ai = Math.round(ev(new Parser(lex(am[2], ln), vars, ln).expr(), vars, ln));
          if (ai < 0 || ai >= arr.length) throw BErr('数组越界', ln);
          arr[ai] = rhs;
        } else {
          vars[vn] = rhs;
        }
        i++; continue;
      }

      throw BErr('看不懂这句：' + s, ln);
    }
    if (line) out.push(line);
    return { out: out, err: null, vars: vars, steps: steps };
  }

  function fmtNum(v){
    if (typeof v !== 'number') return String(v);
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 1e10) / 1e10);
  }
  function splitTop(s, sep){
    var out = [], d = 0, cur = '', q = false;
    for (var i = 0; i < s.length; i++){
      var c = s[i];
      if (c === '"') q = !q;
      if (!q && c === '(') d++;
      if (!q && c === ')') d--;
      if (!q && d === 0 && c === sep){ out.push(cur); cur = ''; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }
  function findTop(s, word){
    var d = 0, q = false;
    for (var i = 0; i < s.length; i++){
      var c = s[i];
      if (c === '"') q = !q;
      if (q) continue;
      if (c === '(') d++;
      if (c === ')') d--;
      if (d === 0 && s.substr(i, word.length).toUpperCase() === word &&
          (i === 0 || /\s/.test(s[i-1])) && (i + word.length === s.length || /\s/.test(s[i + word.length]))){
        return i;
      }
    }
    return -1;
  }

  return { run: function(src, meta){
    try { return run(src, meta); }
    catch (e){
      if (e && e.ln !== undefined) return { out: [], err: { msg: e.message, ln: e.ln }, vars: {} };
      return { out: [], err: { msg: String(e && e.message || e), ln: 0 }, vars: {} };
    }
  }, lang: 'basic' };
})();
