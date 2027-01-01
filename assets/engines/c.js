/* ============================================================
   C 子集解释器（纯前端）
   覆盖：int/char/void、全局与局部变量、数组、指针(& *)、
        if/else、while、for、break/continue、函数与递归、
        printf、算术/比较/逻辑/位运算、++/--、复合赋值、三元
   ============================================================ */
var CLANG = (function(){
'use strict';

function CErr(msg, ln){ var e = new Error(msg); e.c = true; e.ln = ln || 0; return e; }

/* ---------------- 词法 ---------------- */
var KEY = { int:1, char:1, void:1, long:1, short:1, unsigned:1, signed:1, if:1, else:1, while:1, for:1,
            return:1, break:1, continue:1, sizeof:1, struct:1, typedef:1, switch:1, case:1, default:1, do:1, double:1, float:1 };


function preprocess(src){
  var s = String(src).replace(/\r/g, '');
  var defs = {};
  s = s.replace(/^[ \t]*#[ \t]*define[ \t]+([A-Za-z_]\w*)[ \t]+([^\n]*)$/gm, function(_, k, v){
    defs[k] = v.trim(); return '';
  });
  Object.keys(defs).forEach(function(k){
    s = s.replace(new RegExp('\\b' + k + '\\b', 'g'), '(' + defs[k] + ')');
  });
  s = s.replace(/^[ \t]*#[ \t]*[a-zA-Z][^\n]*$/gm, '');
  return s;
}

function extractStructs(src){
  var structs = {};
  src = src.replace(/struct\s+([A-Za-z_]\w*)\s*\{([^}]*)\}\s*;/g, function(_, name, body){
    var fields = [];
    body.split(';').forEach(function(seg){
      seg = seg.trim(); if (!seg) return;
      var m = /^(.*?)\s*([A-Za-z_]\w*)\s*(?:\[\s*([^\]]*)\s*\])?$/.exec(seg);
      if (!m) return;
      var ty = m[1].replace(/\*/g, ' ').replace(/\b(unsigned|signed|long|short)\b/g, ' ').trim() || 'int';
      if (ty.indexOf('char') >= 0) ty = 'char';
      else ty = 'int';
      fields.push({ t: ty, name: m[2], arr: m[3] !== undefined ? (parseInt(m[3], 10) || 0) : null, ptr: /\*/.test(m[1]) ? 1 : 0 });
    });
    structs[name] = fields;
    return '';
  });
  // typedef struct A B;  → 别名
  src = src.replace(/typedef\s+struct\s+([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*;/g, function(_, a, b){
    structs[b] = structs[a] || []; return '';
  });
  return { src: src, structs: structs };
}

function strOf(v){
  if (Array.isArray(v)){
    var bs = [];
    for (var q = 0; q < v.length; q++){ if (v[q] === 0) break; bs.push(v[q]); }
    return String.fromCharCode.apply(null, bs);
  }
  return String(v);
}

function fmtStr(fmt, args, self, ln){
  var out = '';
  var re = /%(-?0?\d*)(?:\.(\d+))?([diuxXcsf%])/g;
  var last = 0, m, ai = 0;
  fmt = String(fmt);
  while ((m = re.exec(fmt))){
    out += fmt.slice(last, m.index);
    last = re.lastIndex;
    if (m[3] === '%'){ out += '%'; continue; }
    var v = args[ai++], t = m[3], prec = m[2];
    if (t === 'd' || t === 'i') out += String(Math.trunc(self ? self.number(v, ln) : Number(v)));
    else if (t === 'u') out += String((self ? self.number(v, ln) : Number(v)) >>> 0);
    else if (t === 'x') out += ((self ? self.number(v, ln) : Number(v)) >>> 0).toString(16);
    else if (t === 'X') out += ((self ? self.number(v, ln) : Number(v)) >>> 0).toString(16).toUpperCase();
    else if (t === 'c') out += String.fromCharCode((self ? self.number(v, ln) : Number(v)) & 255);
    else if (t === 's') out += strOf(v);
    else if (t === 'f') out += (self ? self.number(v, ln) : Number(v)).toFixed(prec !== undefined ? +prec : 6);
  }
  out += fmt.slice(last);
  return out;
}

var C_STDIN = '', C_LINES = [], C_LC = 0, C_CH = '';
function cSetStdin(t){
  C_STDIN = String(t || '');
  C_LINES = C_STDIN.length ? C_STDIN.split(/\r?\n/) : [];
  C_LC = 0; C_CH = '';
}
function cNextLine(ln){
  if (C_LC >= C_LINES.length) throw new CErr('输入已耗尽（在「输入」面板里补几行）', ln);
  return C_LINES[C_LC++];
}
function cWriteTo(arg, val, self, asStr){
  if (arg && arg.ptr !== undefined && self && self.ptrs && self.ptrs[arg.ptr]){
    self.ptrs[arg.ptr].v = asStr ? val : val;
    return true;
  }
  if (asStr && Array.isArray(arg)){
    for (var i = 0; i < val.length; i++) arg[i] = val.charCodeAt(i);
    arg[val.length] = 0;
    return true;
  }
  return false;
}
function cNextChar(){
  if (!C_CH){
    var l = cNextLine(0);
    C_CH = l + '\n';
  }
  var ch = C_CH[0];
  C_CH = C_CH.slice(1);
  return ch.charCodeAt(0);
}

var CBI = {
  strlen: function(a){ return strOf(a[0]).length; },
  strcpy: function(a){ var d = a[0], s2 = strOf(a[1]); if (!Array.isArray(d)) return s2; for (var i = 0; i < s2.length; i++) d[i] = s2.charCodeAt(i); d[s2.length] = 0; return d; },
  strncpy: function(a){ var d = a[0], s2 = strOf(a[1]).slice(0, a[2]); if (!Array.isArray(d)) return s2; for (var i = 0; i < s2.length; i++) d[i] = s2.charCodeAt(i); return d; },
  strcat: function(a){ var d = a[0], s2 = strOf(a[1]), base = strOf(d); for (var i = 0; i < s2.length; i++) d[base.length + i] = s2.charCodeAt(i); d[base.length + s2.length] = 0; return d; },
  strcmp: function(a){ var x = strOf(a[0]), y = strOf(a[1]); return x < y ? -1 : x > y ? 1 : 0; },
  strncmp: function(a){ var x = strOf(a[0]).slice(0, a[2]), y = strOf(a[1]).slice(0, a[2]); return x < y ? -1 : x > y ? 1 : 0; },
  memset: function(a){ var d = a[0], v = a[1], n = a[2]; for (var i = 0; i < n; i++) d[i] = v; return d; },
  sprintf: function(a){ return fmtStr(strOf(a[0]), a.slice(1), null, 0); },
  puts: function(a, self){ self.out.push(strOf(a[0])); return 1; },
  putchar: function(a, self){ if (self.out.length) self.out[self.out.length-1] += String.fromCharCode(a[0] & 255); else self.out.push(String.fromCharCode(a[0] & 255)); return a[0]; },
  sqrt: function(a){ return Math.sqrt(a[0]); },
  pow: function(a){ return Math.pow(a[0], a[1]); },
  fabs: function(a){ return Math.abs(a[0]); },
  abs: function(a){ return Math.abs(a[0] | 0); },
  floor: function(a){ return Math.floor(a[0]); },
  ceil: function(a){ return Math.ceil(a[0]); },
  atoi: function(a){ return parseInt(strOf(a[0]), 10) || 0; },
  malloc: function(a){ return new Array(Math.max(0, a[0] | 0)).fill(0); },
  calloc: function(a){ return new Array(Math.max(0, (a[0] | 0) * (a[1] | 0))).fill(0); },
  free: function(){ return 0; },
  exit: function(a){ throw new ReturnSig(a[0] | 0); },
  getchar: function(){ return cNextChar(); },
  scanf: function(a, self, ln){
    var fmt = strOf(a[0]), args = a.slice(1), ai = 0;
    var re = /%(?:\*)?(?:\d+)?[diouxXfFeEgGsc]/g, m;
    var line = cNextLine(ln);
    var pos = 0;
    var outCount = 0;
    while ((m = re.exec(fmt))){
      var spec = m[0].slice(-1);
      if (spec === 'c'){
        var ch = line.charAt(pos); pos++;
        if (args[ai] !== undefined) cWriteTo(args[ai], ch.charCodeAt(0), self, false);
        ai++; outCount++;
        continue;
      }
      while (pos < line.length && /\s/.test(line.charAt(pos))) pos++;
      var start = pos;
      while (pos < line.length && !/\s/.test(line.charAt(pos))) pos++;
      var tok = line.slice(start, pos);
      if (!tok) break;
      if (spec === 'd' || spec === 'i' || spec === 'o' || spec === 'u' || spec === 'x' || spec === 'X'){
        var v = spec === 'x' || spec === 'X' ? parseInt(tok, 16) : (spec === 'o' ? parseInt(tok, 8) : parseInt(tok, 10));
        if (isNaN(v)) break;
        if (args[ai] !== undefined) cWriteTo(args[ai], v, self, false);
      } else if (spec === 'f' || spec === 'F' || spec === 'e' || spec === 'E' || spec === 'g' || spec === 'G'){
        var f = parseFloat(tok);
        if (isNaN(f)) break;
        if (args[ai] !== undefined) cWriteTo(args[ai], f, self, false);
      } else if (spec === 's'){
        if (args[ai] !== undefined) cWriteTo(args[ai], tok, self, true);
      }
      ai++; outCount++;
    }
    return outCount;
  },
  gets: function(a, self, ln){ var l = cNextLine(ln); cWriteTo(a[0], l, self, true); return a[0]; },
  fgets: function(a, self, ln){ var l2 = cNextLine(ln); cWriteTo(a[0], l2, self, true); cWriteTo(a[1], l2.length, self, false); return a[0]; }
};

function tokenize(src){
  var s = String(src).replace(/\r/g, ''), i = 0, n = s.length, ln = 1, ts = [];
  while (i < n){
    var c = s[i];
    if (c === '\n'){ ln++; i++; continue; }
    if (c === ' ' || c === '\t'){ i++; continue; }
    // 预处理行
    if (c === '#'){
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && s[i+1] === '/'){ while (i < n && s[i] !== '\n') i++; continue; }
    if (c === '/' && s[i+1] === '*'){
      i += 2;
      while (i < n && !(s[i] === '*' && s[i+1] === '/')){ if (s[i] === '\n') ln++; i++; }
      i += 2; continue;
    }
    if (c === '"'){
      var j = i + 1, buf = '';
      while (j < n && s[j] !== '"'){
        if (s[j] === '\\'){ buf += esc(s[j+1]); j += 2; continue; }
        if (s[j] === '\n') ln++;
        buf += s[j++];
      }
      if (j >= n) throw CErr('字符串没有闭合', ln);
      ts.push({ k: 'str', v: buf, ln: ln });
      i = j + 1; continue;
    }
    if (c === "'"){
      var j2 = i + 1, cv = 0;
      if (s[j2] === '\\'){ cv = esc(s[j2+1]).charCodeAt(0); j2 += 2; }
      else { cv = s.charCodeAt(j2); j2++; }
      if (s[j2] !== "'") throw CErr('字符常量没有闭合', ln);
      ts.push({ k: 'num', v: cv, ln: ln });
      i = j2 + 1; continue;
    }
    if (/[0-9]/.test(c)){
      var m = /^(0[xX][0-9a-fA-F]+|\d+)/.exec(s.slice(i, i + 14));
      var raw = m[0];
      var v = /^0[xX]/.test(raw) ? parseInt(raw.slice(2), 16) : parseInt(raw, 10);
      ts.push({ k: 'num', v: v, ln: ln });
      i += raw.length; continue;
    }
    if (/[A-Za-z_]/.test(c)){
      var m2 = /^[A-Za-z_]\w*/.exec(s.slice(i));
      var w = m2[0];
      ts.push({ k: KEY[w] ? 'kw' : 'id', v: w, ln: ln });
      i += w.length; continue;
    }
    var ops = ['<<=', '>>=', '++', '--', '->', '+=', '-=', '*=', '/=', '%=', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>',
               '+', '-', '*', '/', '%', '=', '<', '>', '!', '&', '|', '^', '~', '?', ':', '(', ')', '[', ']', '{', '}', ',', ';', '.'];
    var found = null;
    for (var k = 0; k < ops.length; k++){ if (s.startsWith(ops[k], i)){ found = ops[k]; break; } }
    if (!found) throw CErr('无法识别的字符「' + c + '」', ln);
    ts.push({ k: 'op', v: found, ln: ln });
    i += found.length;
  }
  ts.push({ k: 'eof', v: '', ln: ln });
  return ts;
}

function esc(c){
  return c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c === '0' ? '\0' : c;
}

/* ---------------- 语法 ---------------- */
function Parser(ts){ this.ts = ts; this.i = 0; }
Parser.prototype.pe = function(){ return this.ts[this.i]; };
Parser.prototype.next = function(){ return this.ts[this.i++]; };
Parser.prototype.isOp = function(v){ var p = this.pe(); return p.k === 'op' && p.v === v; };
Parser.prototype.isKw = function(v){ var p = this.pe(); return p.k === 'kw' && p.v === v; };
Parser.prototype.eatOp = function(v){ if (this.isOp(v)){ this.i++; return true; } return false; };
Parser.prototype.needOp = function(v){ if (!this.eatOp(v)) throw CErr('这里需要「' + v + '」', this.pe().ln); };
Parser.prototype.needId = function(){
  var p = this.next();
  if (p.k !== 'id') throw CErr('这里需要一个标识符', p.ln);
  return p.v;
};

Parser.prototype.program = function(){
  var items = [];
  while (this.pe().k !== 'eof'){
    if (this.isOp(';')){ this.i++; continue; }
    items.push(this.topDecl());
  }
  return items;
};

Parser.prototype.typeSpec = function(){
  if (this.isKw('struct')){
    this.i++;
    var sn = this.needId();
    return 'struct ' + sn;
  }
  var t = 'int';
  while (this.pe().k === 'kw' && ['int','char','void','long','short','unsigned','signed','double','float'].indexOf(this.pe().v) >= 0){
    var w = this.next().v;
    if (w === 'char' || w === 'void') t = w;
  }
  return t;
};

Parser.prototype.topDecl = function(){
  var ln = this.pe().ln;
  var ty = this.typeSpec();
  var p = this.pe();
  if (p.k === 'id' && this.ts[this.i+1] && this.ts[this.i+1].k === 'op' && this.ts[this.i+1].v === '('){
    var name = this.next().v;
    this.needOp('(');
    var params = [];
    if (!this.isOp(')')){
      while (true){
        var pt = this.typeSpec();
        var ptr = 0;
        while (this.eatOp('*')) ptr++;
        var pn = this.needId();
        while (this.eatOp('[')) { while (!this.isOp(']')) this.i++; this.needOp(']'); }
        params.push({ t: pt, name: pn, ptr: ptr });
        if (!this.eatOp(',')) break;
      }
    }
    this.needOp(')');
    var body = this.block();
    return { k: 'func', name: name, ret: ty, params: params, body: body, ln: ln };
  }
  // 全局变量
  var vars = this.declarators(ty);
  this.needOp(';');
  return { k: 'gvar', t: ty, vars: vars, ln: ln };
};

Parser.prototype.declarators = function(ty){
  var list = [];
  do {
    var ptr = 0;
    while (this.eatOp('*')) ptr++;
    var p = this.next();
    if (p.k !== 'id') throw CErr('这里需要变量名', p.ln);
    var arr = null;
    if (this.eatOp('[')){
      if (!this.isOp(']')) arr = this.expr();
      this.needOp(']');
      if (arr === null) arr = { k: 'num', v: 0 };
      // 也可能跟初始化字符串
    }
    var init = null;
    if (this.eatOp('=')) init = this.assign();
    if (ptr === 0 && arr === null && init === null) init = null;
    list.push({ name: p.v, ptr: ptr, arr: arr, ty: ty, init: init });
  } while (this.eatOp(','));
  return list;
};

Parser.prototype.block = function(){
  this.needOp('{');
  var body = [];
  while (!this.isOp('}')) body.push(this.stmt());
  this.needOp('}');
  return body;
};

Parser.prototype.stmt = function(){
  var ln = this.pe().ln;
  if (this.isOp('{')) return { k: 'block', body: this.block(), ln: ln };
  if (this.isKw('if')){
    this.i++; this.needOp('(');
    var cond = this.expr(); this.needOp(')');
    var th = this.stmt();
    var el = null;
    if (this.isKw('else')){ this.i++; el = this.stmt(); }
    return { k: 'if', cond: cond, th: th, el: el, ln: ln };
  }
  if (this.isKw('while')){
    this.i++; this.needOp('(');
    var c2 = this.expr(); this.needOp(')');
    return { k: 'while', cond: c2, body: this.stmt(), ln: ln };
  }
  if (this.isKw('for')){
    this.i++; this.needOp('(');
    var init = null;
    if (!this.isOp(';')) init = this.expr();
    this.needOp(';');
    var cond2 = this.isOp(';') ? null : this.expr();
    this.needOp(';');
    var step = this.isOp(')') ? null : this.expr();
    this.needOp(')');
    return { k: 'for', init: init, cond: cond2, step: step, body: this.stmt(), ln: ln };
  }
  if (this.isKw('switch')){
    this.i++; this.needOp('(');
    var se = this.expr(); this.needOp(')'); this.needOp('{');
    var cases = [];
    while (!this.isOp('}')){
      if (this.isKw('case')){ this.i++; var cv = this.expr(); this.needOp(':'); cases.push({ val: cv, body: [] }); continue; }
      if (this.isKw('default')){ this.i++; this.needOp(':'); cases.push({ val: null, body: [] }); continue; }
      if (!cases.length) throw CErr('switch 里 case 之前不能写语句', this.pe().ln);
      cases[cases.length-1].body.push(this.stmt());
    }
    this.needOp('}');
    return { k: 'switch', e: se, cases: cases, ln: ln };
  }
  if (this.isKw('do')){
    this.i++;
    var dbody = this.stmt();
    if (!this.isKw('while')) throw CErr('do 之后需要 while', this.pe().ln);
    this.i++; this.needOp('(');
    var dcond = this.expr(); this.needOp(')'); this.needOp(';');
    return { k: 'do', cond: dcond, body: dbody, ln: ln };
  }
  if (this.isKw('return')){
    this.i++;
    var e2 = this.isOp(';') ? null : this.expr();
    this.needOp(';');
    return { k: 'return', e: e2, ln: ln };
  }
  if (this.isKw('break')){ this.i++; this.needOp(';'); return { k: 'break', ln: ln }; }
  if (this.isKw('continue')){ this.i++; this.needOp(';'); return { k: 'continue', ln: ln }; }
  if (this.isOp(';')){ this.i++; return { k: 'empty', ln: ln }; }
  // 声明
  if (this.pe().k === 'kw' && ['int','char','void','long','short','unsigned','signed','struct','double','float'].indexOf(this.pe().v) >= 0){
    var ty = this.typeSpec();
    var vars = this.declarators(ty);
    this.needOp(';');
    return { k: 'decl', t: ty, vars: vars, ln: ln };
  }
  var ex = this.expr();
  this.needOp(';');
  return { k: 'expr', e: ex, ln: ln };
};

/* 表达式：优先级爬升 */
Parser.prototype.expr = function(){ return this.assign(); };

Parser.prototype.assign = function(){
  var a = this.ternary();
  var p = this.pe();
  if (p.k === 'op' && ['=', '+=', '-=', '*=', '/=', '%=', '<<=', '>>='].indexOf(p.v) >= 0){
    this.i++;
    var b = this.assign();
    return { k: 'assign', op: p.v, a: a, b: b, ln: p.ln };
  }
  return a;
};

Parser.prototype.ternary = function(){
  var a = this.lor();
  if (this.isOp('?')){
    this.i++;
    var b = this.expr(); this.needOp(':');
    var c = this.ternary();
    return { k: 'tern', a: a, b: b, c: c };
  }
  return a;
};

function binLevel(proto, opList, sub){
  proto[sub] = function(){
    var a = this[opList.sub0]();
    for (;;){
      var p = this.pe();
      if (p.k === 'op' && opList.ops.indexOf(p.v) >= 0){
        this.i++;
        a = { k: 'bin', op: p.v, a: a, b: this[opList.sub0](), ln: p.ln };
      } else break;
    }
    return a;
  };
}

Parser.prototype.lor = function(){
  var a = this.land();
  while (this.isOp('||')){ this.i++; a = { k: 'bin', op: '||', a: a, b: this.land() }; }
  return a;
};
Parser.prototype.land = function(){
  var a = this.bor();
  while (this.isOp('&&')){ this.i++; a = { k: 'bin', op: '&&', a: a, b: this.bor() }; }
  return a;
};
Parser.prototype.bor = function(){
  var a = this.bxor();
  while (this.isOp('|')){ this.i++; a = { k: 'bin', op: '|', a: a, b: this.bxor() }; }
  return a;
};
Parser.prototype.bxor = function(){
  var a = this.band();
  while (this.isOp('^')){ this.i++; a = { k: 'bin', op: '^', a: a, b: this.band() }; }
  return a;
};
Parser.prototype.band = function(){
  var a = this.eq();
  while (this.isOp('&')){ this.i++; a = { k: 'bin', op: '&', a: a, b: this.eq() }; }
  return a;
};
Parser.prototype.eq = function(){
  var a = this.rel();
  while (this.isOp('==') || this.isOp('!=')){ var op = this.next().v; a = { k: 'bin', op: op, a: a, b: this.rel() }; }
  return a;
};
Parser.prototype.rel = function(){
  var a = this.shift();
  while (this.isOp('<') || this.isOp('>') || this.isOp('<=') || this.isOp('>=')){
    var op = this.next().v; a = { k: 'bin', op: op, a: a, b: this.shift() };
  }
  return a;
};
Parser.prototype.shift = function(){
  var a = this.additive();
  while (this.isOp('<<') || this.isOp('>>')){ var op = this.next().v; a = { k: 'bin', op: op, a: a, b: this.additive() }; }
  return a;
};
Parser.prototype.additive = function(){
  var a = this.mul();
  while (this.isOp('+') || this.isOp('-')){
    var op = this.next().v;
    a = { k: 'bin', op: op, a: a, b: this.mul() };
  }
  return a;
};
Parser.prototype.mul = function(){
  var a = this.unary();
  while (this.isOp('*') || this.isOp('/') || this.isOp('%')){
    var op = this.next().v;
    a = { k: 'bin', op: op, a: a, b: this.unary() };
  }
  return a;
};
Parser.prototype.unary = function(){
  var p = this.pe();
  if (p.k === 'op' && p.v === '(' && this.ts[this.i+1] && this.ts[this.i+1].k === 'kw'
      && ['int','char','long','short','unsigned','signed','double','float'].indexOf(this.ts[this.i+1].v) >= 0){
    var save = this.i;
    this.i++;
    var ct = this.typeSpec();
    while (this.eatOp('*')){}
    if (this.isOp(')')){
      this.i++;
      return { k: 'cast', t: ct, e: this.unary() };
    }
    this.i = save;
  }
  if (p.k === 'op' && ['-', '+', '!', '~', '&', '*'].indexOf(p.v) >= 0){
    this.i++;
    return { k: 'un', op: p.v, a: this.unary(), ln: p.ln };
  }
  if (p.k === 'op' && (p.v === '++' || p.v === '--')){
    this.i++;
    return { k: 'preinc', op: p.v, a: this.unary(), ln: p.ln };
  }
  if (this.isKw('sizeof')){
    this.i++;
    return { k: 'num', v: 4 };
  }
  return this.postfix();
};
Parser.prototype.postfix = function(){
  var a = this.primary();
  for (;;){
    if (this.isOp('(')){
      this.i++;
      var args = [];
      if (!this.isOp(')')){
        while (true){
          args.push(this.assign());
          if (!this.eatOp(',')) break;
        }
      }
      this.needOp(')');
      a = { k: 'call', fn: a, args: args };
      continue;
    }
    if (this.isOp('[')){
      this.i++;
      var idx = this.expr();
      this.needOp(']');
      a = { k: 'index', obj: a, idx: idx };
      continue;
    }
    if (this.isOp('.')){
      this.i++;
      a = { k: 'member', obj: a, name: this.needId() };
      continue;
    }
    if (this.isOp('->')){
      this.i++;
      a = { k: 'member', obj: { k: 'un', op: '*', a: a }, name: this.needId() };
      continue;
    }
    if (this.isOp('++') || this.isOp('--')){
      var op = this.next().v;
      a = { k: 'postinc', op: op, a: a };
      continue;
    }
    break;
  }
  return a;
};
Parser.prototype.primary = function(){
  var p = this.next();
  if (p.k === 'num') return { k: 'num', v: p.v };
  if (p.k === 'str') return { k: 'str', v: p.v };
  if (p.k === 'id'){
    if (p.v === 'printf') return { k: 'name', n: 'printf' };
    return { k: 'name', n: p.v };
  }
  if (p.k === 'op' && p.v === '('){
    var e = this.expr();
    this.needOp(')');
    return e;
  }
  if (p.k === 'op' && p.v === '{'){
    var items = [];
    if (!this.isOp('}')){
      do { items.push(this.assign()); } while (this.eatOp(','));
    }
    this.needOp('}');
    return { k: 'initlist', items: items };
  }
  throw CErr('表达式里意外的「' + (p.v || p.k) + '」', p.ln);
};

/* ---------------- 运行时 ---------------- */
function Cell(v){ this.v = v; }
function Scope(parent){ this.m = new Map(); this.parent = parent || null; }
Scope.prototype.find = function(n){
  var s = this;
  while (s){
    if (s.m.has(n)) return s.m.get(n);
    s = s.parent;
  }
  throw CErr('未声明的标识符「' + n + '」', 0);
};
Scope.prototype.has = function(n){
  var s = this;
  while (s){ if (s.m.has(n)) return true; s = s.parent; }
  return false;
};
Scope.prototype.declare = function(n, v){ var c = new Cell(v); this.m.set(n, c); return c; };

function BreakSig(){}
function ContinueSig(){}
function ReturnSig(v){ this.v = v; }

function Interp(){
  this.out = [];
  this.ops = 0;
  this.limit = 2000000;
  this.globals = new Scope(null);
  this.funcs = {};
  this.ptrs = {};       // id -> Cell
  this.nextPtr = 1;
  this.line = 0;
  this.main = null;
  this.structs = {};
}
Interp.prototype.tick = function(){
  if (++this.ops > this.limit) throw CErr('执行步数超过上限（可能是死循环）', this.line);
};

Interp.prototype.number = function(v, ln){
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.length === 1) return v.charCodeAt(0);
  if (typeof v === 'string') throw CErr('字符串不能当数字用', ln);
  if (v === null || v === undefined) return 0;
  if (v && v.ptr) return v.ptr;
  return Number(v);
};

Interp.prototype.truth = function(v){
  if (typeof v === 'string') return v.length > 0;
  return !!this.number(v, 0);
};

Interp.prototype.eval = function(node, sc){
  var self = this;
  this.line = node.ln || this.line;
  this.tick();
  switch (node.k){
    case 'num': return node.v;
    case 'str': return node.v;
    case 'name': {
      if (node.n === 'printf') return { builtin: 'printf' };
      if (CBI[node.n]) return { builtin: node.n };
      if (this.funcs[node.n]) return { fn: node.n };
      var c = sc.find(node.n);
      return c.v;
    }
    case 'bin': return this.binop(node.op, node.a, node.b, sc, node.ln);
    case 'un': {
      if (node.op === '&'){
        var lv = this.lval(node.a, sc, node.ln);
        if (lv.cell){
          var id = this.nextPtr++;
          this.ptrs[id] = lv.cell;
          return { ptr: id };
        }
        throw CErr('只能对变量取地址', node.ln);
      }
      if (node.op === '*'){
        var pv = this.eval(node.a, sc);
        if (pv && pv.ptr !== undefined){
          var cell = this.ptrs[pv.ptr];
          if (!cell) throw CErr('无效指针', node.ln);
          return cell.v;
        }
        throw CErr('解引用需要指针', node.ln);
      }
      var v = this.eval(node.a, sc);
      if (node.op === '-') return -this.number(v, node.ln);
      if (node.op === '+') return this.number(v, node.ln);
      if (node.op === '!') return this.truth(v) ? 0 : 1;
      if (node.op === '~') return ~this.number(v, node.ln);
      throw CErr('未知一元运算', node.ln);
    }
    case 'preinc': {
      var lv2 = this.lval(node.a, sc, node.ln);
      var nv = this.number(lv2.get(), node.ln) + (node.op === '++' ? 1 : -1);
      lv2.set(nv);
      return nv;
    }
    case 'postinc': {
      var lv3 = this.lval(node.a, sc, node.ln);
      var old = this.number(lv3.get(), node.ln);
      lv3.set(old + (node.op === '++' ? 1 : -1));
      return old;
    }
    case 'assign': {
      var lv4 = this.lval(node.a, sc, node.ln);
      var val = this.eval(node.b, sc);
      if (node.op !== '='){
        var cur = lv4.get();
        val = this.applyOp(node.op.slice(0, -1), this.number(cur, node.ln), this.number(val, node.ln), node.ln);
      }
      lv4.set(val);
      return val;
    }
    case 'tern': return this.truth(this.eval(node.a, sc)) ? this.eval(node.b, sc) : this.eval(node.c, sc);
    case 'member': {
      var mo = this.eval(node.obj, sc);
      if (mo && typeof mo === 'object' && mo.__struct){
        if (!(node.name in mo.f)) throw CErr('结构体没有成员「' + node.name + '」', node.ln);
        return mo.f[node.name];
      }
      throw CErr('成员访问「' + node.name + '」需要结构体', node.ln);
    }
    case 'initlist': return node.items.map(function(x){ return self.eval(x, sc); });
    case 'cast': {
      var cv = this.eval(node.e, sc);
      if (node.t === 'char') return typeof cv === 'number' ? cv : String(cv).charCodeAt(0);
      return this.number(cv, node.ln);
    }
    case 'index': {
      var arr = this.eval(node.obj, sc);
      var ix = this.number(this.eval(node.idx, sc), node.ln);
      if (!Array.isArray(arr)) throw CErr('这个值不能取下标', node.ln);
      if (ix < 0 || ix >= arr.length) throw CErr('数组越界：' + ix + '（长度 ' + arr.length + '）', node.ln);
      return arr[ix];
    }
    case 'call': return this.call(node, sc);
  }
  throw CErr('无法求值的节点：' + node.k, node.ln);
};

Interp.prototype.lval = function(node, sc, ln){
  var self = this;
  if (node.k === 'name'){
    var c = sc.find(node.n);
    return { get: function(){ return c.v; }, set: function(v){ c.v = v; }, cell: c };
  }
  if (node.k === 'member'){
    var mo = this.eval(node.obj, sc);
    if (mo && typeof mo === 'object' && mo.__struct){
      return {
        get: function(){ return mo.f[node.name]; },
        set: function(v){ mo.f[node.name] = v; },
        cell: { get v(){ return mo.f[node.name]; }, set v(x){ mo.f[node.name] = x; } }
      };
    }
    throw CErr('成员赋值需要结构体', ln);
  }
  if (node.k === 'index'){
    var arr = this.eval(node.obj, sc);
    var ix = this.number(this.eval(node.idx, sc), ln);
    if (!Array.isArray(arr)) throw CErr('这个值不能按下标赋值', ln);
    if (ix < 0 || ix >= arr.length) throw CErr('数组越界：' + ix, ln);
    var proxy = {};
    Object.defineProperty(proxy, 'v', {
      get: function(){ return arr[ix]; }, set: function(v){ arr[ix] = v; }, configurable: true
    });
    return { get: function(){ return arr[ix]; }, set: function(v){ arr[ix] = v; }, cell: proxy };
  }
  if (node.k === 'un' && node.op === '*'){
    var pv = this.eval(node.a, sc);
    if (pv && pv.ptr !== undefined){
      var cell = this.ptrs[pv.ptr];
      if (!cell) throw CErr('无效指针', ln);
      return { get: function(){ return cell.v; }, set: function(v){ cell.v = v; }, cell: cell };
    }
    throw CErr('解引用需要指针', ln);
  }
  throw CErr('左边不是可赋值的对象', ln);
};

Interp.prototype.applyOp = function(op, a, b, ln){
  switch (op){
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/':
      if (b === 0) throw CErr('整数除以 0', ln);
      return Math.trunc(a / b);
    case '%':
      if (b === 0) throw CErr('取模分母为 0', ln);
      return a % b;
    case '<<': return a << b;
    case '>>': return a >> b;
    case '&': return a & b;
    case '|': return a | b;
    case '^': return a ^ b;
  }
  throw CErr('未知运算符「' + op + '」', ln);
};

Interp.prototype.binop = function(op, an, bn, sc, ln){
  if (op === '&&'){
    if (!this.truth(this.eval(an, sc))) return 0;
    return this.truth(this.eval(bn, sc)) ? 1 : 0;
  }
  if (op === '||'){
    if (this.truth(this.eval(an, sc))) return 1;
    return this.truth(this.eval(bn, sc)) ? 1 : 0;
  }
  var a = this.eval(an, sc), b = this.eval(bn, sc);
  if (op === '==' || op === '!='){
    var eq = (typeof a === 'string' || typeof b === 'string') ? (a === b) : this.number(a, ln) === this.number(b, ln);
    return op === '==' ? (eq ? 1 : 0) : (eq ? 0 : 1);
  }
  if (typeof a === 'string' && op === '+' && typeof b === 'string') return a + b;
  a = this.number(a, ln); b = this.number(b, ln);
  if (op === '<') return a < b ? 1 : 0;
  if (op === '>') return a > b ? 1 : 0;
  if (op === '<=') return a <= b ? 1 : 0;
  if (op === '>=') return a >= b ? 1 : 0;
  return this.applyOp(op, a, b, ln);
};

Interp.prototype.call = function(node, sc){
  var fnv = this.eval(node.fn, sc);
  var args = node.args.map(function(a){ return this.eval(a, sc); }, this);

  if (fnv && fnv.builtin === 'printf') return this.printf(args, node.ln);
  if (fnv && fnv.builtin && CBI[fnv.builtin]) return CBI[fnv.builtin](args, this, node.ln);

  if (fnv && fnv.fn){
    var f = this.funcs[fnv.fn];
    if (args.length !== f.params.length)
      throw CErr('函数 ' + f.name + ' 需要 ' + f.params.length + ' 个参数，给了 ' + args.length + ' 个', node.ln);
    var local = new Scope(this.globals);
    f.params.forEach(function(p, i){
      var v = args[i];
      if (p.ptr && v && v.ptr === undefined && !Array.isArray(v)){
        // 传标量做指针参数：包一层 cell
        var c = new Cell(v);
        var id = this.nextPtr++;
        this.ptrs[id] = c;
        v = { ptr: id };
      }
      local.declare(p.name, v);
    }, this);
    try {
      this.execBlock(f.body, local);
    } catch (e){
      if (e instanceof ReturnSig) return e.v;
      throw e;
    }
    return 0;
  }
  throw CErr('不是可调用的函数', node.ln);
};

Interp.prototype.printf = function(args, ln){
  if (!args.length) return 0;
  var out = fmtStr(strOf(args[0]), args.slice(1), this, ln);
  this.out.push(out);
  return out.length;
};

Interp.prototype.mkStruct = function(ty){
  var f = {};
  (this.structs[ty] || []).forEach(function(d){
    f[d.name] = d.arr ? new Array(Math.max(0, d.arr)).fill(0) : 0;
  });
  return { __struct: ty, f: f };
};

Interp.prototype.initVar = function(d, ty, sc, ln){
  var v = 0;
  if (d.arr){
    var len = d.arr.k === 'num' ? d.arr.v : this.number(this.eval(d.arr, sc), ln);
    if (!len && d.init && d.init.k === 'str') len = d.init.v.length + 1;
    v = new Array(Math.max(0, len)).fill(0);
    if (d.init && d.init.k === 'str'){
      for (var i = 0; i < Math.min(len, d.init.v.length); i++) v[i] = d.init.v.charCodeAt(i);
    } else if (d.init && d.init.k === 'initlist'){
      for (var j = 0; j < d.init.items.length && j < len; j++) v[j] = this.eval(d.init.items[j], sc);
    }
  } else if (ty && this.structs[ty] && (!d.init || d.init.k === 'initlist')){
    v = this.mkStruct(ty);
    if (d.init && d.init.k === 'initlist'){
      var fields = this.structs[ty];
      for (var k = 0; k < fields.length && k < d.init.items.length; k++){
        v.f[fields[k].name] = this.eval(d.init.items[k], sc);
      }
    }
  } else if (d.init){
    v = this.eval(d.init, sc);
  }
  if (d.ptr && v && v.ptr === undefined && !Array.isArray(v)){
    var c = new Cell(v);
    var id = this.nextPtr++;
    this.ptrs[id] = c;
    v = { ptr: id };
  }
  return v;
};

Interp.prototype.execBlock = function(body, sc){
  for (var i = 0; i < body.length; i++) this.exec(body[i], sc);
};

Interp.prototype.exec = function(st, sc){
  var self = this;
  this.line = st.ln || this.line;
  this.tick();
  switch (st.k){
    case 'empty': return;
    case 'block': this.execBlock(st.body, new Scope(sc)); return;
    case 'expr': this.eval(st.e, sc); return;
    case 'decl': {
      st.vars.forEach(function(d){
        var ty = d.ty && d.ty.indexOf('struct ') === 0 ? d.ty.slice(7) : d.ty;
        sc.declare(d.name, this.initVar(d, ty, sc, st.ln));
      }, this);
      return;
    }
    case 'if':
      if (this.truth(this.eval(st.cond, sc))) this.exec(st.th, sc);
      else if (st.el) this.exec(st.el, sc);
      return;
    case 'while': {
      while (this.truth(this.eval(st.cond, sc))){
        this.tick();
        try { this.exec(st.body, sc); }
        catch (e){
          if (e instanceof BreakSig) break;
          if (e instanceof ContinueSig) continue;
          throw e;
        }
      }
      return;
    }
    case 'for': {
      var loop = new Scope(sc);
      if (st.init) this.eval(st.init, loop);
      while (!st.cond || this.truth(this.eval(st.cond, loop))){
        this.tick();
        try { this.exec(st.body, loop); }
        catch (e){
          if (e instanceof BreakSig) break;
          if (e instanceof ContinueSig){ /* fallthrough to step */ }
          else throw e;
        }
        if (st.step) this.eval(st.step, loop);
      }
      return;
    }
    case 'switch': {
      var sv = this.number(this.eval(st.e, sc), st.ln);
      var hit = -1, def = -1;
      for (var ci = 0; ci < st.cases.length; ci++){
        if (st.cases[ci].val === null) def = ci;
        else if (hit < 0 && this.number(this.eval(st.cases[ci].val, sc), st.ln) === sv) hit = ci;
      }
      var startI = hit >= 0 ? hit : def;
      if (startI < 0) return;
      try {
        for (var cj = startI; cj < st.cases.length; cj++) this.execBlock(st.cases[cj].body, sc);
      } catch (e){ if (!(e instanceof BreakSig)) throw e; }
      return;
    }
    case 'do': {
      do {
        this.tick();
        try { this.exec(st.body, sc); }
        catch (e){ if (e instanceof BreakSig) break; if (e instanceof ContinueSig) continue; throw e; }
      } while (this.truth(this.eval(st.cond, sc)));
      return;
    }
    case 'return': throw new ReturnSig(st.e ? this.eval(st.e, sc) : 0);
    case 'break': throw new BreakSig();
    case 'continue': throw new ContinueSig();
  }
  throw CErr('未知语句', st.ln);
};

/* ---------------- 入口 ---------------- */
function run(src, meta){
  cSetStdin((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
  var out = [], err = null, varsOut = {};
  var ip = new Interp();
  ip.out = out;
  try {
    var ex = extractStructs(preprocess(src));
    var ts = tokenize(ex.src);
    ip.structs = ex.structs;
    var ast = new Parser(ts).program();
    // 先登记全局变量与函数
    ast.forEach(function(it){
      if (it.k === 'gvar'){
        it.vars.forEach(function(d){
          var v = 0;
          if (d.arr){
            var len = d.arr.k === 'num' ? d.arr.v : 0;
            v = new Array(Math.max(0, len)).fill(0);
          }
          ip.globals.declare(d.name, v);
        });
      } else if (it.k === 'func'){
        ip.funcs[it.name] = it;
        if (it.name === 'main') ip.main = it;
      }
    });
    // 全局初始化
    ast.forEach(function(it){
      if (it.k === 'gvar'){
        it.vars.forEach(function(d){
          if (!d.init && !ip.structs[(d.ty || '').slice(7)]) return;
          var c = ip.globals.find(d.name);
          var ty = d.ty && d.ty.indexOf('struct ') === 0 ? d.ty.slice(7) : d.ty;
          c.v = ip.initVar(d, ty, ip.globals, it.ln);
        });
      }
    });
    if (ip.main){
      try { ip.execBlock(ip.main.body, new Scope(ip.globals)); }
      catch (e){ if (!(e instanceof ReturnSig)) throw e; }
    } else {
      throw CErr('没有找到 main() 函数', 0);
    }
    ip.globals.m.forEach(function(c, k){
      if (Array.isArray(c.v)) varsOut[k] = '[array ' + c.v.length + ']';
      else if (c.v && c.v.ptr !== undefined) varsOut[k] = 'ptr#' + c.v.ptr;
      else if (typeof c.v === 'string') varsOut[k] = JSON.stringify(c.v);
      else varsOut[k] = String(c.v);
    });
  } catch (e){
    if (e && e.c) err = { msg: e.message, ln: e.ln || 0 };
    else err = { msg: String(e && e.message || e), ln: 0 };
  }
  return { out: out, err: err, vars: varsOut, steps: ip.ops };
}

return { run: run, lang: 'c' };
})();
