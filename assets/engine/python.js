/* ============================================================
   Python 子集解释器（纯前端，无外部依赖）
   覆盖：变量、算术/比较/逻辑、if/elif/else、while、for-in、
        def/return/递归、list/dict/str、切片、常用方法与内建函数、
        f-string、print(sep/end)
   ============================================================ */
var PY = (function(){
'use strict';

function PErr(msg, ln, exc){ var e = new Error(msg); e.py = true; e.ln = ln; e.exc = exc || 'RuntimeError'; return e; }

/* ---------- 预处理：去注释、算缩进 ---------- */
function stripComment(line){
  var q = null, out = '';
  for (var i = 0; i < line.length; i++){
    var c = line[i];
    if (q){
      out += c;
      if (c === '\\' && i + 1 < line.length){ out += line[++i]; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'"){ q = c; out += c; continue; }
    if (c === '#') break;
    out += c;
  }
  return out;
}

function lexLines(src){
  var s = String(src).replace(/\r/g, '').replace(/\t/g, '    ');
  var raw = s.split('\n'), out = [];
  for (var i = 0; i < raw.length; i++){
    var t = stripComment(raw[i]);
    if (!t.trim()) continue;
    var ind = /^ */.exec(t)[0].length;
    out.push({ ind: ind, txt: t.trim(), ln: i + 1 });
  }
  return out;
}

/* ---------- 表达式词法 ---------- */
var OPS = ['**', '//', '==', '!=', '<=', '>=', '+=', '-=', '*=', '/=', '%=',
           '+', '-', '*', '/', '%', '<', '>', '=', '(', ')', '[', ']', '{', '}',
           ',', ':', '.', ';'];

function tokExpr(src, ln){
  var t = [], i = 0, n = src.length;
  while (i < n){
    var c = src[i];
    if (c === ' ' || c === '\t'){ i++; continue; }
    // 字符串
    if (c === '"' || c === "'" || ((c === 'f' || c === 'F') && (src[i+1] === '"' || src[i+1] === "'"))){
      var prefix = '';
      if (c === 'f' || c === 'F'){ prefix = 'f'; i++; c = src[i]; }
      var q = c, j = i + 1, buf = '';
      while (j < n){
        if (src[j] === '\\'){ buf += src[j] + (src[j+1] || ''); j += 2; continue; }
        if (src[j] === q) break;
        buf += src[j++];
      }
      if (j >= n) throw PErr('字符串没有闭合', ln);
      t.push({ k: prefix ? 'fstr' : 'str', v: unescapeStr(buf) });
      i = j + 1;
      continue;
    }
    // 数字
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i+1] || ''))){
      var m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+\.\d*|\.\d+|\d+)/.exec(src.slice(i));
      var raw = m[0];
      var v = /^0[xX]/.test(raw) ? parseInt(raw.slice(2), 16)
            : /^0[bB]/.test(raw) ? parseInt(raw.slice(2), 2)
            : parseFloat(raw);
      t.push({ k: 'num', v: v });
      i += raw.length;
      continue;
    }
    // 名字 / 关键字
    if (/[A-Za-z_]/.test(c)){
      var m2 = /^[A-Za-z_]\w*/.exec(src.slice(i));
      t.push({ k: 'name', v: m2[0] });
      i += m2[0].length;
      continue;
    }
    // 运算符（最长匹配）
    var found = null;
    for (var k = 0; k < OPS.length; k++){ if (src.startsWith(OPS[k], i)){ found = OPS[k]; break; } }
    if (!found) throw PErr('无法识别的字符「' + c + '」', ln);
    t.push({ k: 'op', v: found });
    i += found.length;
  }
  t.push({ k: 'eof', v: '' });
  return t;
}

function unescapeStr(s){
  return s.replace(/\\(n|t|r|\\|"|'|0)/g, function(_, c){
    return c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c === '0' ? '\0' : c;
  });
}

/* ---------- 表达式语法 ---------- */
function ExprParser(src, ln){
  this.ts = tokExpr(src, ln);
  this.i = 0;
  this.ln = ln;
}
ExprParser.prototype.pe = function(){ return this.ts[this.i]; };
ExprParser.prototype.next = function(){ return this.ts[this.i++]; };
ExprParser.prototype.isOp = function(v){ var p = this.pe(); return p.k === 'op' && p.v === v; };
ExprParser.prototype.isName = function(v){ var p = this.pe(); return p.k === 'name' && p.v === v; };
ExprParser.prototype.eat = function(v){
  if (this.isOp(v) || this.isName(v)){ this.i++; return true; }
  return false;
};
ExprParser.prototype.need = function(v){
  if (!this.eat(v)) throw PErr('这里需要「' + v + '」', this.ln);
};
ExprParser.prototype.parse = function(){
  var e = this.ternary();
  if (this.isOp(',')){
    var items = [e];
    while (this.eat(',')){
      if (this.pe().k === 'eof') break;
      items.push(this.ternary());
    }
    e = { k: 'tuple', items: items };
  }
  if (this.pe().k !== 'eof') throw PErr('表达式里多余的「' + this.pe().v + '」', this.ln);
  return e;
};
ExprParser.prototype.or = function(){
  var a = this.and();
  while (this.isName('or')){
    this.i++;
    a = { k: 'bin', op: 'or', a: a, b: this.and() };
  }
  return a;
};
ExprParser.prototype.ternary = function(){
  var a = this.or();
  if (this.isName('if')){
    this.i++;
    var c = this.or();
    if (!this.isName('else')) throw PErr('三元表达式缺 else', this.ln);
    this.i++;
    var b = this.ternary();
    return { k: 'tern', c: c, a: a, b: b };
  }
  return a;
};
ExprParser.prototype.and = function(){
  var a = this.not();
  while (this.isName('and')){
    this.i++;
    a = { k: 'bin', op: 'and', a: a, b: this.not() };
  }
  return a;
};
ExprParser.prototype.not = function(){
  if (this.isName('not')){ this.i++; return { k: 'un', op: 'not', a: this.not() }; }
  return this.cmp();
};
ExprParser.prototype.cmp = function(){
  var a = this.add();
  for (;;){
    var p = this.pe();
    if (p.k === 'op' && ['==','!=','<','<=','>','>='].indexOf(p.v) >= 0){
      this.i++;
      a = { k: 'cmp', op: p.v, a: a, b: this.add() };
    } else if (this.isName('in')){ this.i++; a = { k: 'cmp', op: 'in', a: a, b: this.add() }; }
    else if (this.isName('not') && this.ts[this.i+1] && this.ts[this.i+1].k === 'name' && this.ts[this.i+1].v === 'in'){
      this.i += 2; a = { k: 'cmp', op: 'notin', a: a, b: this.add() };
    } else if (this.isName('is')){ this.i++; var neg = this.isName('not'); if (neg) this.i++; a = { k: 'cmp', op: neg ? 'isnot' : 'is', a: a, b: this.add() }; }
    else break;
  }
  return a;
};
ExprParser.prototype.add = function(){
  var a = this.mul();
  while (this.isOp('+') || this.isOp('-')){
    var op = this.next().v;
    a = { k: 'bin', op: op, a: a, b: this.mul() };
  }
  return a;
};
ExprParser.prototype.mul = function(){
  var a = this.unary();
  while (this.isOp('*') || this.isOp('/') || this.isOp('//') || this.isOp('%')){
    var op = this.next().v;
    a = { k: 'bin', op: op, a: a, b: this.unary() };
  }
  return a;
};
ExprParser.prototype.unary = function(){
  if (this.isOp('-') || this.isOp('+')){
    var op = this.next().v;
    return { k: 'un', op: op, a: this.unary() };
  }
  return this.power();
};
ExprParser.prototype.power = function(){
  var a = this.postfix();
  if (this.isOp('**')){
    this.i++;
    return { k: 'bin', op: '**', a: a, b: this.unary() };
  }
  return a;
};
ExprParser.prototype.postfix = function(){
  var a = this.atom();
  for (;;){
    if (this.isOp('(')){
      this.i++;
      var args = [], kw = {};
      if (!this.isOp(')')){
        for (;;){
          // 关键字参数 name=value
          if (this.pe().k === 'name' && this.ts[this.i+1] && this.ts[this.i+1].k === 'op' && this.ts[this.i+1].v === '='){
            var nm = this.next().v; this.i++;
            kw[nm] = this.ternary();
          } else args.push(this.ternary());
          if (this.eat(',')) continue;
          break;
        }
      }
      this.need(')');
      a = { k: 'call', fn: a, args: args, kw: kw };
      continue;
    }
    if (this.isOp('[')){
      this.i++;
      var idx = null, sl = null, sl2 = null;
      if (!this.isOp(':') && !this.isOp(']')) idx = this.ternary();
      if (this.isOp(':')){
        this.i++;
        if (!this.isOp(']') && !this.isOp(':')) sl = this.ternary();
        if (this.isOp(':')){ this.i++; if (!this.isOp(']')) sl2 = this.ternary(); }
        this.need(']');
        a = { k: 'slice', obj: a, a: idx, b: sl, c: sl2 };
      } else {
        this.need(']');
        a = { k: 'idx', obj: a, idx: idx };
      }
      continue;
    }
    if (this.isOp('.')){
      this.i++;
      var nm2 = this.next();
      if (nm2.k !== 'name') throw PErr('点号后面需要名字', this.ln);
      a = { k: 'attr', obj: a, name: nm2.v };
      continue;
    }
    break;
  }
  return a;
};
ExprParser.prototype.atom = function(){
  var p = this.next();
  if (p.k === 'num') return { k: 'num', v: p.v };
  if (p.k === 'str') return { k: 'str', v: p.v };
  if (p.k === 'fstr') return { k: 'fstr', v: p.v };
  if (p.k === 'name'){
    if (p.v === 'True') return { k: 'bool', v: true };
    if (p.v === 'False') return { k: 'bool', v: false };
    if (p.v === 'None') return { k: 'none' };
    if (p.v === 'lambda'){
      var lamParams = [];
      while (!this.isOp(':')){
        var tk = this.next();
        if (tk.k === 'name'){ if (tk.v !== 'lambda') lamParams.push(tk.v); }
        else if (tk.k === 'op' && tk.v === ','){ /* skip */ }
        else throw PErr('lambda 参数列表写法有误', this.ln);
        if (tk.k === 'eof') throw PErr('lambda 缺少冒号', this.ln);
      }
      this.i++; // 跳过 ':'
      var lamBody = this.ternary();
      return { k: 'lambda', params: lamParams, body: lamBody };
    }
    return { k: 'name', n: p.v };
  }
  if (p.k === 'op' && p.v === '('){
    if (this.isOp(')')){ this.i++; return { k: 'tuple', items: [] }; }
    var first = this.ternary();
    if (this.isOp(',')){
      var items = [first];
      while (this.eat(',')){
        if (this.isOp(')')) break;
        items.push(this.ternary());
      }
      this.need(')');
      return { k: 'tuple', items: items };
    }
    this.need(')');
    return first;
  }
  if (p.k === 'op' && p.v === '['){
    if (this.isOp(']')){ this.i++; return { k: 'list', items: [] }; }
    var first = this.ternary();
    if (this.isName('for')){
      var clauses = [];
      while (this.isName('for')){
        this.i++;
        var cvs = [];
        while (cvs.length === 0 || this.isOp(',')){
          var vt = this.next();
          if (vt.k === 'name' && vt.v !== 'in') cvs.push(vt.v);
          else if (vt.k === 'op' && vt.v === ','){ /* skip */ }
          else throw PErr('推导式的 for 后面需要变量名', this.ln);
          if (vt.k === 'name'){ if (!this.eat(',')) break; }
        }
        if (!this.isName('in')) throw PErr('推导式缺少 in', this.ln);
        this.i++;
        var citer = this.or();
        var ccond = null;
        if (this.isName('if')){ this.i++; ccond = this.or(); }
        clauses.push({ vars: cvs, iter: citer, cond: ccond });
      }
      this.need(']');
      return { k: 'comp', expr: first, clauses: clauses };
    }
    var arr = [first];
    while (this.eat(',')){
      if (this.isOp(']')) break;
      arr.push(this.ternary());
    }
    this.need(']');
    return { k: 'list', items: arr };
  }
  if (p.k === 'op' && p.v === '{'){
    if (this.isOp('}')){ this.i++; return { k: 'dict', pairs: [] }; }
    var k0 = this.ternary();
    this.need(':');
    var v0 = this.ternary();
    if (this.isName('for')){
      var dcl = [];
      while (this.isName('for')){
        this.i++;
        var dvs = [];
        while (dvs.length === 0 || this.isOp(',')){
          var dvt = this.next();
          if (dvt.k === 'name' && dvt.v !== 'in') dvs.push(dvt.v);
          else if (dvt.k === 'op' && dvt.v === ','){ /* skip */ }
          else throw PErr('字典推导式的 for 后面需要变量名', this.ln);
          if (dvt.k === 'name'){ if (!this.eat(',')) break; }
        }
        if (!this.isName('in')) throw PErr('字典推导式缺少 in', this.ln);
        this.i++;
        var diter = this.or();
        var dcond = null;
        if (this.isName('if')){ this.i++; dcond = this.or(); }
        dcl.push({ vars: dvs, iter: diter, cond: dcond });
      }
      this.need('}');
      return { k: 'dcomp', key: k0, val: v0, clauses: dcl };
    }
    var pairs = [[k0, v0]];
    while (this.eat(',')){
      if (this.isOp('}')) break;
      var kx = this.ternary();
      this.need(':');
      var vx = this.ternary();
      pairs.push([kx, vx]);
    }
    this.need('}');
    return { k: 'dict', pairs: pairs };
  }
  throw PErr('表达式里意外的「' + (p.v || p.k) + '」', this.ln);
};

function parseExpr(src, ln){
  return new ExprParser(src, ln).parse();
}

/* ---------- 语句解析 ---------- */
function StmtParser(ls){ this.ls = ls; this.i = 0; }
StmtParser.prototype.cur = function(){ return this.ls[this.i]; };
StmtParser.prototype.blockAt = function(ind){
  var body = [];
  while (this.i < this.ls.length){
    var l = this.ls[this.i];
    if (l.ind < ind) break;
    if (l.ind > ind) throw PErr('缩进不一致', l.ln);
    this.i++;
    body.push(this.stmt(l, ind));
  }
  return body;
};
StmtParser.prototype.suite = function(ind, ln){
  var n = this.cur();
  if (!n || n.ind <= ind) throw PErr('这里需要一个缩进块（语句块）', ln);
  return this.blockAt(n.ind);
};
StmtParser.prototype.stmt = function(l, ind){
  var t = l.txt, m;

  if ((m = /^if\s+(.+):\s*$/.exec(t))){
    var node = { t: 'if', cond: parseExpr(m[1], l.ln), body: this.suite(ind, l.ln), elifs: [], els: null, ln: l.ln };
    while (this.i < this.ls.length){
      var n = this.cur();
      if (!n || n.ind !== ind) break;
      var nt = n.txt;
      if ((m = /^elif\s+(.+):\s*$/.exec(nt))){
        this.i++;
        node.elifs.push({ cond: parseExpr(m[1], n.ln), body: this.suite(ind, n.ln) });
      } else if (/^else\s*:\s*$/.test(nt)){
        this.i++;
        node.els = this.suite(ind, n.ln);
        break;
      } else break;
    }
    return node;
  }

  if ((m = /^while\s+(.+):\s*$/.exec(t))){
    return { t: 'while', cond: parseExpr(m[1], l.ln), body: this.suite(ind, l.ln), ln: l.ln };
  }

  if ((m = /^for\s+([A-Za-z_][\w\s,]*?)\s+in\s+(.+):\s*$/.exec(t))){
    var vars = m[1].split(',').map(function(x){ return x.trim(); }).filter(Boolean);
    return { t: 'for', v: vars, iter: parseExpr(m[2], l.ln), body: this.suite(ind, l.ln), ln: l.ln };
  }

  if ((m = /^def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*:\s*$/.exec(t))){
    var raw = m[2].trim();
    var params = raw ? raw.split(',').map(function(s){
      s = s.trim();
      var eq = s.indexOf('=');
      if (eq >= 0) return { n: s.slice(0, eq).trim(), d: s.slice(eq + 1).trim() };
      return { n: s, d: null };
    }).filter(function(x){ return x.n; }) : [];
    return { t: 'def', name: m[1], params: params, body: this.suite(ind, l.ln), ln: l.ln };
  }

  if (/^return\b/.test(t)){
    var rest = t.slice(6).trim();
    return { t: 'return', e: rest ? parseExpr(rest, l.ln) : null, ln: l.ln };
  }
  // import math / import math as m / import a, b as c
  if ((m = /^import\s+(.+)$/.exec(t))){
    var its = [];
    m[1].split(',').forEach(function(part){
      var pm = /^\s*([\w.]+)(?:\s+as\s+([A-Za-z_]\w*))?\s*$/.exec(part);
      if (!pm) throw PErr('import 后面写法不对：' + part, l.ln);
      its.push({ mod: pm[1], alias: pm[2] || null });
    });
    return { t: 'import', items: its, ln: l.ln };
  }
  if ((m = /^from\s+([\w.]+)\s+import\s+(.+)$/.exec(t))){
    var star = m[2].trim() === '*';
    var names = [];
    if (!star){
      m[2].split(',').forEach(function(part){
        var pm = /^\s*([A-Za-z_]\w*)(?:\s+as\s+([A-Za-z_]\w*))?\s*$/.exec(part);
        if (!pm) throw PErr('from-import 后面写法不对：' + part, l.ln);
        names.push({ name: pm[1], alias: pm[2] || null });
      });
    }
    return { t: 'from', mod: m[1], names: names, star: star, ln: l.ln };
  }
  if (t === 'raise' || /^raise\s+/.test(t)){
    var re = t.slice(5).trim();
    return { t: 'raise', e: re ? parseExpr(re, l.ln) : null, ln: l.ln };
  }
  if ((m = /^class\s+([A-Za-z_]\w*)\s*(?:\(\s*([^)]*?)\s*\))?\s*:\s*$/.exec(t))){
    var bases = m[2] ? m[2].split(',').map(function(x){ return x.trim(); }).filter(Boolean) : [];
    return { t: 'class', name: m[1], bases: bases, body: this.suite(ind, l.ln), ln: l.ln };
  }

  if (/^global\s+/.test(t)){
    var gn = t.slice(6).split(',').map(function(x){ return x.trim(); }).filter(Boolean);
    return { t: 'global', names: gn, ln: l.ln };
  }
  if (/^try\s*:\s*$/.test(t)){
    var tnode = { t: 'try', body: this.suite(ind, l.ln), handlers: [], fin: null, ln: l.ln };
    while (this.i < this.ls.length){
      var hn = this.cur();
      if (!hn || hn.ind !== ind) break;
      if (!/^except\b/.test(hn.txt) && !/^finally\b/.test(hn.txt)) break;
      if (/^finally\b/.test(hn.txt)){
        this.i++;
        tnode.fin = this.suite(ind, hn.ln);
        break;
      }
      var spec = hn.txt.replace(/^except\s*/, '').replace(/:\s*$/, '').trim();
      var asVar = null;
      var am = /\s+as\s+([A-Za-z_]\w*)$/.exec(spec);
      if (am){ asVar = am[1]; spec = spec.slice(0, am.index).trim(); }
      var types = null;
      if (spec){
        spec = spec.replace(/^\(/, '').replace(/\)$/, '');
        types = spec.split(',').map(function(x){ return x.trim(); }).filter(Boolean);
      }
      this.i++;
      tnode.handlers.push({ types: types, v: asVar, body: this.suite(ind, hn.ln) });
    }
    return tnode;
  }

  if (t === 'break') return { t: 'break', ln: l.ln };
  if (t === 'continue') return { t: 'continue', ln: l.ln };
  if (t === 'pass') return { t: 'pass', ln: l.ln };

  // 赋值 / 复合赋值
  var ai = findAssign(t);
  if (ai >= 0){
    var cop = null, lhsEnd = ai;
    if ('+-*/%'.indexOf(t[ai - 1] || '') >= 0 && depthIsZero(t, ai - 1)){
      cop = t[ai - 1] + '=';
      lhsEnd = ai - 1;
    }
    var lhsS = t.slice(0, lhsEnd).trim();
    var rhsS = t.slice(ai + 1).trim();
    if (!rhsS) throw PErr('赋值号后面缺表达式', l.ln);
    if (!lhsS) throw PErr('赋值号前面缺目标', l.ln);
    var lhs = parseExpr(lhsS, l.ln);
    return { t: 'assign', lhs: lhs, op: cop, e: parseExpr(rhsS, l.ln), ln: l.ln };
  }

  return { t: 'expr', e: parseExpr(t, l.ln), ln: l.ln };
};

/* 找到赋值号（排除 == != <= >= 以及字符串内） */
function findAssign(s){
  var q = null, depth = 0;
  for (var i = 0; i < s.length; i++){
    var c = s[i];
    if (q){
      if (c === '\\'){ i++; continue; }
      if (c === q) q = null;
      continue;
    }
    if (c === '"' || c === "'"){ q = c; continue; }
    if ('([{'.indexOf(c) >= 0) depth++;
    else if (')]}'.indexOf(c) >= 0) depth--;
    else if (c === '=' && depth === 0){
      var prev = s[i-1] || '', next = s[i+1] || '';
      if (next === '=') continue;
      if ('=!<>'.indexOf(prev) >= 0) continue;
      return i;
    }
  }
  return -1;
}

function depthIsZero(){ return true; }

/* ---------- 运行时 ---------- */
function Env(parent){
  this.v = Object.create(null);
  this.parent = parent || null;
}
Env.prototype.get = function(n){
  var e = this;
  while (e){
    if (n in e.v) return e.v[n];
    e = e.parent;
  }
  throw PErr('名字「' + n + '」未定义', 0, 'NameError');
};
Env.prototype.has = function(n){
  var e = this;
  while (e){ if (n in e.v) return true; e = e.parent; }
  return false;
};
Env.prototype.set = function(n, val){
  var e = this;
  while (e){
    if (n in e.v){ e.v[n] = val; return; }
    e = e.parent;
  }
  this.v[n] = val;
};
Env.prototype.define = function(n, val){ this.v[n] = val; };

function BreakSig(){}
function ContinueSig(){}
function ReturnSig(v){ this.v = v; }

function typeName(v){
  if (v === null || v === undefined) return 'NoneType';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
  if (typeof v === 'string') return 'str';
  if (Array.isArray(v)) return 'list';
  if (typeof v === 'object'){
    if (v.__inst) return v.cls.name;
    if (v.__class) return 'type';
    return v.__fn ? 'function' : 'dict';
  }
  return typeof v;
}

function pyStr(v){
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return '[' + v.map(pyRepr).join(', ') + ']';
  if (typeof v === 'object'){
    if (v.__excName) return v.msg;
    if (v.__inst) return '<' + v.cls.name + ' object>';
    if (v.__class) return "<class '" + v.name + "'>";
    if (v.__fn) return "<function>";
    return '{' + Object.keys(v).map(function(k){ return pyRepr(k) + ': ' + pyRepr(v[k]); }).join(', ') + '}';
  }
  return String(v);
}
function pyRepr(v){
  if (typeof v === 'string') return "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  return pyStr(v);
}

/* ---------- 求值 ---------- */
function Interp(){
  this.out = [];
  this.ops = 0;
  this.limit = 3000000;
  this.globals = new Env(null);
  this.line = 0;
}

Interp.prototype.tick = function(){
  if (++this.ops > this.limit) throw PErr('执行步数超过上限（可能是死循环）', this.line);
};

Interp.prototype.eval = function(node, env){
  var self = this;
  switch (node.k){
    case 'num': return node.v;
    case 'str': return node.v;
    case 'bool': return node.v;
    case 'none': return null;
    case 'fstr': return this.fstring(node.v, env, node.ln);
    case 'name':
      return env.get(node.n);
    case 'list': return node.items.map(function(x){ return self.eval(x, env); });
    case 'tuple': return node.items.map(function(x){ return self.eval(x, env); });
    case 'dict': {
      var o = {};
      node.pairs.forEach(function(p){ o[pyStr(self.eval(p[0], env))] = self.eval(p[1], env); });
      return o;
    }
    case 'un': {
      var v = this.eval(node.a, env);
      if (node.op === 'not') return !truthy(v);
      if (node.op === '-') return -num(v, node.ln);
      return +num(v, node.ln);
    }
    case 'bin': return this.binop(node.op, node.a, node.b, env, node.ln);
    case 'cmp': {
      var a = this.eval(node.a, env), b = this.eval(node.b, env);
      switch (node.op){
        case '==': return eq(a, b);
        case '!=': return !eq(a, b);
        case '<': return cmp(a, b) < 0;
        case '<=': return cmp(a, b) <= 0;
        case '>': return cmp(a, b) > 0;
        case '>=': return cmp(a, b) >= 0;
        case 'in': return contains(b, a);
        case 'notin': return !contains(b, a);
        case 'is': return a === b;
        case 'isnot': return a !== b;
      }
      throw PErr('未知比较「' + node.op + '」', node.ln);
    }
    case 'tern': return truthy(this.eval(node.c, env)) ? this.eval(node.a, env) : this.eval(node.b, env);
    case 'idx': {
      var obj = this.eval(node.obj, env), key = this.eval(node.idx, env);
      if (Array.isArray(obj)){
        var i2 = int(key, node.ln);
        if (i2 < 0) i2 += obj.length;
        if (i2 < 0 || i2 >= obj.length) throw PErr('列表下标越界：' + i2 + '（长度 ' + obj.length + '）', node.ln, 'IndexError');
        return obj[i2];
      }
      if (typeof obj === 'string'){
        var j = int(key, node.ln);
        if (j < 0) j += obj.length;
        if (j < 0 || j >= obj.length) throw PErr('字符串下标越界：' + j, node.ln);
        return obj[j];
      }
      if (obj && typeof obj === 'object'){
        var k = pyStr(key);
        if (!(k in obj)) throw PErr('字典里没有键「' + k + '」', node.ln, 'KeyError');
        return obj[k];
      }
      throw PErr('这种类型不能取下标', node.ln, 'TypeError');
    }
    case 'slice': {
      var so = this.eval(node.obj, env);
      var len = Array.isArray(so) ? so.length : String(so).length;
      var a2 = node.a ? int(this.eval(node.a, env), node.ln) : 0;
      var b2 = node.b ? int(this.eval(node.b, env), node.ln) : len;
      if (a2 < 0) a2 += len;
      if (b2 < 0) b2 += len;
      a2 = Math.max(0, Math.min(len, a2));
      b2 = Math.max(0, Math.min(len, b2));
      if (Array.isArray(so)) return so.slice(a2, b2);
      return String(so).slice(a2, b2);
    }
    case 'attr': {
      var av = this.eval(node.obj, env);
      if (av && typeof av === 'object' && av.__fn) throw PErr('函数没有属性「' + node.name + '」', node.ln, 'AttributeError');
      if (av && av.__inst){
        if (node.name in av.attrs) return av.attrs[node.name];
        var am = this.findMethod(av.cls, node.name);
        if (am && !am.__fn) return am;
        return { k: 'bound', obj: av, name: node.name };
      }
      if (av && av.__class){
        var ac = this.findMethod(av, node.name);
        if (ac && !ac.__fn) return ac;
        return { k: 'bound', obj: av, name: node.name };
      }
      if (av && av.__mod){
        if (!(node.name in av)) throw PErr('模块「' + av.__mod + '」没有属性「' + node.name + '」', node.ln, 'AttributeError');
        var mv = av[node.name];
        if (mv && typeof mv === 'object' && mv.builtin) return { k: 'bound', obj: av, name: node.name };
        return mv;
      }
      return { k: 'bound', obj: av, name: node.name };
    }
    case 'lambda': return { __fn: true, name: '<lambda>', params: node.params, exprBody: node.body, env: env };
    case 'comp': {
      var cres = [];
      var rec = function(ci, scope){
        if (ci === node.clauses.length){ cres.push(this.eval(node.expr, scope)); return; }
        var cl = node.clauses[ci];
        var it = this.eval(cl.iter, scope);
        if (typeof it === 'string') it = it.split('');
        if (!it || typeof it.length !== 'number') throw PErr('推导式只能遍历序列', node.ln);
        for (var qi = 0; qi < it.length; qi++){
          var sc = new Env(scope);
          if (cl.vars.length === 1) sc.define(cl.vars[0], it[qi]);
          else {
            if (!Array.isArray(it[qi])) throw PErr('推导式解包失败', node.ln);
            for (var vj = 0; vj < cl.vars.length; vj++) sc.define(cl.vars[vj], it[qi][vj]);
          }
          if (cl.cond && !truthy(this.eval(cl.cond, sc))) continue;
          rec.call(this, ci + 1, sc);
        }
      };
      rec.call(this, 0, env);
      return cres;
    }
    case 'dcomp': {
      var dres = {};
      var drec = function(ci, scope){
        if (ci === node.clauses.length){ dres[pyStr(this.eval(node.key, scope))] = this.eval(node.val, scope); return; }
        var cl = node.clauses[ci];
        var it = this.eval(cl.iter, scope);
        if (typeof it === 'string') it = it.split('');
        if (!it || typeof it.length !== 'number') throw PErr('推导式只能遍历序列', node.ln);
        for (var qi = 0; qi < it.length; qi++){
          var sc = new Env(scope);
          if (cl.vars.length === 1) sc.define(cl.vars[0], it[qi]);
          else {
            if (!Array.isArray(it[qi])) throw PErr('推导式解包失败', node.ln);
            for (var vj = 0; vj < cl.vars.length; vj++) sc.define(cl.vars[vj], it[qi][vj]);
          }
          if (cl.cond && !truthy(this.eval(cl.cond, sc))) continue;
          drec.call(this, ci + 1, sc);
        }
      };
      drec.call(this, 0, env);
      return dres;
    }
    case 'call': return this.call(node, env);
  }
  throw PErr('无法求值的节点：' + node.k, node.ln);
};

Interp.prototype.fstring = function(tpl, env, ln){
  var self = this;
  return tpl.replace(/\{([^}]+)\}/g, function(_, expr){
    try { return pyStr(self.eval(parseExpr(expr, ln), env)); }
    catch (e){ return '{' + expr + '}'; }
  });
};

Interp.prototype.binop = function(op, an, bn, env, ln){
  var a = this.eval(an, env);
  if (op === 'and') return truthy(a) ? this.eval(bn, env) : a;
  if (op === 'or') return truthy(a) ? a : this.eval(bn, env);
  var b = this.eval(bn, env);
  return binValues(op, a, b, ln);
};

function binValues(op, a, b, ln){
  var sa = typeof a === 'string', sb = typeof b === 'string';
  if (op === '+'){
    if (sa && sb) return a + b;
    if (sa || sb) throw PErr('str 和 number 不能相加（先 str(...) 或 int(...)）', ln, 'TypeError');
  }
  if (op === '*' && (sa || sb)){
    var s = sa ? a : b;
    var n = Math.trunc(sa ? num(b, ln) : num(a, ln));
    if (n < 0) n = 0;
    if (n * s.length > 4000000) throw PErr('字符串重复过大', ln);
    return s.repeat(n);
  }
  a = num(a, ln); b = num(b, ln);
  switch (op){
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/':
      if (b === 0) throw PErr('除以 0', ln, 'ZeroDivisionError');
      return a / b;
    case '//':
      if (b === 0) throw PErr('整除分母为 0', ln, 'ZeroDivisionError');
      return Math.floor(a / b);
    case '%':
      if (b === 0) throw PErr('取模分母为 0', ln, 'ZeroDivisionError');
      return ((a % b) + b) % b;
    case '**': return Math.pow(a, b);
  }
  throw PErr('未知运算符「' + op + '」', ln);
};

function truthy(v){
  if (v === null || v === undefined || v === false) return false;
  if (v === 0 || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  if (typeof v === 'object' && !v.__fn) return Object.keys(v).length > 0;
  return true;
}
function num(v, ln){
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw PErr('需要数字，这里是 ' + typeName(v), ln, 'TypeError');
}
function int(v, ln){
  if (typeof v === 'number') return Math.trunc(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  throw PErr('需要整数，这里是 ' + typeName(v), ln);
}
function eq(a, b){
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (typeof a === 'string' && typeof b === 'string') return a === b;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every(function(x, i){ return eq(x, b[i]); });
  return a === b;
}
function cmp(a, b){
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  var x = num(a, 0), y = num(b, 0);
  return x < y ? -1 : x > y ? 1 : 0;
}
function contains(container, item){
  if (typeof container === 'string') return container.indexOf(pyStr(item)) >= 0;
  if (Array.isArray(container)) return container.some(function(x){ return eq(x, item); });
  if (container && typeof container === 'object') return pyStr(item) in container;
  throw PErr('这个类型不支持 in', 0);
}

Interp.prototype.call = function(node, env){
  var fn = this.eval(node.fn, env);
  var args = node.args.map(function(a){ return this.eval(a, env); }, this);
  var kw = {};
  for (var k in node.kw) kw[k] = this.eval(node.kw[k], env);

  if (fn && fn.__class){
    var inst = { __inst: true, cls: fn, attrs: {} };
    var initFn = this.findMethod(fn, '__init__');
    if (initFn) this.callFn(initFn, [inst].concat(args), node.ln);
    return inst;
  }

  if (fn && fn.__fn === true){
    var f = fn;
    if (args.length > f.params.length)
      throw PErr('函数 ' + f.name + ' 最多 ' + f.params.length + ' 个参数，收到 ' + args.length + ' 个', node.ln, 'TypeError');
    var local = new Env(f.env);
    var self2 = this;
    f.params.forEach(function(p, i){
      var pname = (p && p.n) || p;
      var pv = i < args.length ? args[i] : ((p && p.d) ? self2.eval(parseExpr(p.d, 0), local) : null);
      local.define(pname, pv);
    });
    if (f.exprBody) return this.eval(f.exprBody, local);
    try {
      this.execBlock(f.body, local);
    } catch (e){
      if (e instanceof ReturnSig) return e.v;
      throw e;
    }
    return null;
  }

  if (fn && fn.k === 'bound') return this.method(fn.obj, fn.name, args, node.ln, kw);
  if (fn && fn.builtin) return fn.builtin.call(this, args, kw, node.ln);

  throw PErr('不是可调用的对象', node.ln, 'TypeError');
};

Interp.prototype.findMethod = function(cls, name){
  var c = cls, guard = 0;
  while (c && guard++ < 32){
    if (c.methods && c.methods[name]) return c.methods[name];
    if (c.attrs && (name in c.attrs)) return c.attrs[name];
    c = (c.bases && c.bases.length) ? c.bases[0] : null;
  }
  return null;
};

Interp.prototype.callFn = function(f, args, ln){
  if (f && f.__fn === true){
    var local = new Env(f.env);
    var self3 = this;
    f.params.forEach(function(p, i){
      var pname = (p && p.n) || p;
      var pv = i < args.length ? args[i] : ((p && p.d) ? self3.eval(parseExpr(p.d, 0), local) : null);
      local.define(pname, pv);
    });
    if (f.exprBody) return this.eval(f.exprBody, local);
    try { this.execBlock(f.body, local); }
    catch (e){ if (e instanceof ReturnSig) return e.v; throw e; }
    return null;
  }
  if (f && f.builtin) return f.builtin.call(this, args, {}, ln);
  throw PErr('需要函数，这里是 ' + typeName(f), ln, 'TypeError');
};

Interp.prototype.method = function(obj, name, args, ln, kw){
  var self = this;
  if (obj && obj.__inst){
    if (name in obj.attrs) return obj.attrs[name];
    var mf = this.findMethod(obj.cls, name);
    if (!mf) throw PErr('实例没有属性「' + name + '」', ln, 'AttributeError');
    if (mf.__fn) return this.callFn(mf, [obj].concat(args), ln);
    if (mf.builtin) return mf.builtin.call(this, [obj].concat(args), kw || {}, ln);
    return mf;
  }
  if (obj && obj.__class){
    var cf = this.findMethod(obj, name);
    if (!cf) throw PErr('类没有属性「' + name + '」', ln, 'AttributeError');
    if (cf.__fn) return this.callFn(cf, args, ln);
    return cf;
  }
  if (obj && obj.__mod){
    if (!(name in obj)) throw PErr('模块「' + obj.__mod + '」没有属性「' + name + '」', ln, 'AttributeError');
    var mv = obj[name];
    if (mv && typeof mv === 'object' && mv.builtin) return mv.builtin.call(this, args, kw || {}, ln);
    return mv;
  }
  if (typeof obj === 'string'){
    var S = {
      upper: function(){ return obj.toUpperCase(); },
      lower: function(){ return obj.toLowerCase(); },
      strip: function(){ return obj.trim(); },
      split: function(sep){ return sep === undefined ? obj.trim().split(/\s+/) : obj.split(String(sep)); },
      replace: function(a, b){ return obj.split(String(a)).join(String(b)); },
      startswith: function(p){ return obj.startsWith(String(p)); },
      endswith: function(p){ return obj.endsWith(String(p)); },
      find: function(p){ return obj.indexOf(String(p)); },
      count: function(p){ return obj.split(String(p)).length - 1; },
      join: function(arr){ return arr.map(pyStr).join(obj); },
      format: function(){ var i = 0; return obj.replace(/\{\}/g, function(){ return pyStr(args[i++]); }); },
      zfill: function(n){ var s = obj; while (s.length < n) s = '0' + s; return s; },
      capitalize: function(){ return obj.charAt(0).toUpperCase() + obj.slice(1).toLowerCase(); },
      title: function(){ return obj.replace(/\w\S*/g, function(t){ return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); }); },
      ljust: function(n, c){ var s = obj, f = (c === undefined ? ' ' : String(c)); while (s.length < n) s = s + f; return s; },
      rjust: function(n, c){ var s = obj, f = (c === undefined ? ' ' : String(c)); while (s.length < n) s = f + s; return s; },
      center: function(n, c){ var s = obj, f = (c === undefined ? ' ' : String(c)); while (s.length < n){ s = f + s; if (s.length < n) s = s + f; } return s; },
      splitlines: function(){ return obj.split(/\r?\n/); },
      isdigit: function(){ return obj.length > 0 && /^[0-9]+$/.test(obj); },
      isalpha: function(){ return obj.length > 0 && /^[A-Za-z\u4e00-\u9fa5]+$/.test(obj); },
      isnumeric: function(){ return obj.length > 0 && /^[0-9.]+$/.test(obj); },
      isspace: function(){ return obj.length > 0 && /^\s+$/.test(obj); },
    };
    if (S[name]) return S[name].apply(null, args);
  }
  if (Array.isArray(obj)){
    var L = {
      append: function(v){ obj.push(v); return null; },
      pop: function(i){ return i === undefined ? obj.pop() : obj.splice(i, 1)[0]; },
      insert: function(i, v){ obj.splice(i, 0, v); return null; },
      remove: function(v){ var i = obj.indexOf(v); if (i >= 0) obj.splice(i, 1); return null; },
      sort: function(){ obj.sort(function(a, b){ return cmp(a, b); }); return null; },
      reverse: function(){ obj.reverse(); return null; },
      count: function(v){ return obj.filter(function(x){ return eq(x, v); }).length; },
      index: function(v){ return obj.findIndex(function(x){ return eq(x, v); }); },
      extend: function(a){ a.forEach(function(x){ obj.push(x); }); return null; },
      copy: function(){ return obj.slice(); },
      clear: function(){ obj.length = 0; return null; },
    };
    if (L[name]) return L[name].apply(null, args);
  }
  if (obj && typeof obj === 'object' && !obj.__fn){
    var D = {
      keys: function(){ return Object.keys(obj); },
      values: function(){ return Object.keys(obj).map(function(k){ return obj[k]; }); },
      items: function(){ return Object.keys(obj).map(function(k){ return [k, obj[k]]; }); },
      update: function(o){ var src = o || {}; Object.keys(src).forEach(function(k){ obj[k] = src[k]; }); return null; },
      setdefault: function(k, d){ var kk = pyStr(k); if (!(kk in obj)) obj[kk] = (d === undefined ? null : d); return obj[kk]; },
      copy: function(){ var out = {}; Object.keys(obj).forEach(function(k){ out[k] = obj[k]; }); return out; },
      clear: function(){ Object.keys(obj).forEach(function(k){ delete obj[k]; }); return null; },
      get: function(k, d){ return (pyStr(k) in obj) ? obj[pyStr(k)] : (d === undefined ? null : d); },
      pop: function(k){ var v = obj[pyStr(k)]; delete obj[pyStr(k)]; return v; }
    };
    if (D[name]) return D[name].apply(null, args);
  }
  throw PErr('类型 ' + typeName(obj) + ' 没有方法「' + name + '」', ln, 'AttributeError');
};

/* ---------- 语句执行 ---------- */
Interp.prototype.execBlock = function(body, env){
  for (var i = 0; i < body.length; i++){ this.exec(body[i], env); }
};

Interp.prototype.exec = function(st, env){
  var self = this;
  this.line = st.ln || this.line;
  this.tick();
  switch (st.t){
    case 'expr':
      this.eval(st.e, env);
      return;
    case 'assign': {
      var val = this.eval(st.e, env);
      var lhs = st.lhs;
      if (st.op){
        var cur = this.eval(lhs, env);
        val = binValues(st.op[0], cur, val, st.ln);
      }
      this.assignTo(lhs, val, env, st.ln);
      return;
    }
    case 'if': {
      if (truthy(this.eval(st.cond, env))){ this.execBlock(st.body, env); return; }
      for (var j = 0; j < st.elifs.length; j++){
        if (truthy(this.eval(st.elifs[j].cond, env))){ this.execBlock(st.elifs[j].body, env); return; }
      }
      if (st.els) this.execBlock(st.els, env);
      return;
    }
    case 'while': {
      while (truthy(this.eval(st.cond, env))){
        this.tick();
        try { this.execBlock(st.body, env); }
        catch (e){
          if (e instanceof BreakSig) break;
          if (e instanceof ContinueSig) continue;
          throw e;
        }
      }
      return;
    }
    case 'for': {
      var it = this.eval(st.iter, env);
      if (typeof it === 'string') it = it.split('');
      if (typeof it !== 'object' || it === null || typeof it.length !== 'number' && !Array.isArray(it))
        throw PErr('for 只能遍历列表/字符串/range', st.ln);
      for (var q = 0; q < it.length; q++){
        this.tick();
        if (Array.isArray(st.v) && st.v.length > 1){
          var item = it[q];
          if (!Array.isArray(item) || item.length < st.v.length)
            throw PErr('解包失败：需要 ' + st.v.length + ' 个值', st.ln, 'ValueError');
          for (var vi = 0; vi < st.v.length; vi++) env.set(st.v[vi], item[vi]);
        } else env.set(Array.isArray(st.v) ? st.v[0] : st.v, it[q]);
        try { this.execBlock(st.body, env); }
        catch (e){
          if (e instanceof BreakSig) break;
          if (e instanceof ContinueSig) continue;
          throw e;
        }
      }
      return;
    }
    case 'import': {
      for (var ii = 0; ii < st.items.length; ii++){
        var iit = st.items[ii];
        var mod = MODULES[iit.mod];
        if (!mod) throw PErr('没有内置模块「' + iit.mod + '」，可用：' + Object.keys(MODULES).join('、'), st.ln, 'ModuleNotFoundError');
        env.set(iit.alias || iit.mod, mod);
      }
      return;
    }
    case 'from': {
      var fmod = MODULES[st.mod];
      if (!fmod) throw PErr('没有内置模块「' + st.mod + '」，可用：' + Object.keys(MODULES).join('、'), st.ln, 'ModuleNotFoundError');
      if (st.star){
        Object.keys(fmod).forEach(function(kk){ if (kk.charAt(0) !== '_') env.set(kk, fmod[kk]); });
        return;
      }
      for (var ni = 0; ni < st.names.length; ni++){
        var nn = st.names[ni];
        if (!(nn.name in fmod))
          throw PErr('模块 ' + st.mod + ' 里没有「' + nn.name + '」', st.ln, 'ImportError');
        env.set(nn.alias || nn.name, fmod[nn.name]);
      }
      return;
    }
    case 'global': {
      for (var gi = 0; gi < st.names.length; gi++){
        var gname = st.names[gi];
        if (!(gname in env.v)){
          var gv = this.globals.v;
          env.v[gname] = (gname in gv) ? gv[gname] : undefined;
          if (!(gname in gv)) gv[gname] = undefined;
        }
      }
      return;
    }
    case 'raise': {
      var rv = st.e ? this.eval(st.e, env) : null;
      if (rv && rv.__excName) throw PErr(rv.msg, st.ln, rv.__excName);
      if (typeof rv === 'string') throw PErr(rv, st.ln, 'RuntimeError');
      if (rv === null) throw PErr('raise 重新抛出（此处没有活动异常）', st.ln, 'RuntimeError');
      throw PErr(pyStr(rv), st.ln, 'RuntimeError');
    }
    case 'try': {
      var finRun = false;
      var doFin = function(){ if (st.fin && !finRun){ finRun = true; self.execBlock(st.fin, env); } };
      try {
        this.execBlock(st.body, env);
      } catch (e){
        if (e instanceof BreakSig || e instanceof ContinueSig || e instanceof ReturnSig){
          doFin();
          throw e;
        }
        var handled = false;
        if (e && e.py){
          for (var hi = 0; hi < st.handlers.length; hi++){
            var h = st.handlers[hi];
            if (!h.types || h.types.length === 0 || h.types.indexOf(e.exc) >= 0){
              if (h.v) env.set(h.v, { __excName: e.exc, msg: e.message });
              this.execBlock(h.body, env);
              handled = true;
              break;
            }
          }
        }
        if (!handled){ doFin(); throw e; }
      }
      doFin();
      return;
    }
    case 'class': {
      var cls = { __class: true, name: st.name, bases: [], methods: {}, attrs: {} };
      for (var bi = 0; bi < st.bases.length; bi++){
        var bv = this.eval({ k: 'name', n: st.bases[bi] }, env);
        if (!bv || !bv.__class) throw PErr('基类「' + st.bases[bi] + '」不是类', st.ln, 'TypeError');
        cls.bases.push(bv);
      }
      var cenv = new Env(env);
      cenv.define('__class__', cls);
      this.execBlock(st.body, cenv);
      Object.keys(cenv.v).forEach(function(k){
        if (k === '__class__') return;
        var vv = cenv.v[k];
        if (vv && vv.__fn) cls.methods[k] = vv;
        else cls.attrs[k] = vv;
      });
      env.set(st.name, cls);
      return;
    }
    case 'def': {
      var f = { __fn: true, name: st.name, params: st.params, body: st.body, env: env };
      env.set(st.name, f);
      return;
    }
    case 'return':
      throw new ReturnSig(st.e ? this.eval(st.e, env) : null);
    case 'break': throw new BreakSig();
    case 'continue': throw new ContinueSig();
    case 'pass': return;
  }
  throw PErr('未知语句', st.ln);
};

Interp.prototype.assignTo = function(lhs, val, env, ln){
  if (lhs.k === 'tuple'){ if (!Array.isArray(val) || val.length !== lhs.items.length) throw PErr('解包赋值数量不匹配', ln, 'ValueError'); for (var ti = 0; ti < lhs.items.length; ti++) this.assignTo(lhs.items[ti], val[ti], env, ln); return; }
  if (lhs.k === 'name'){ env.set(lhs.n, val); return; }
  if (lhs.k === 'attr'){
    var ao = this.eval(lhs.obj, env);
    if (ao && ao.__inst){ ao.attrs[lhs.name] = val; return; }
    if (ao && ao.__class){ ao.attrs[lhs.name] = val; return; }
    if (ao && ao.__mod) throw PErr('不能给模块属性赋值', ln, 'AttributeError');
    throw PErr('只有实例和类可以设置属性', ln, 'AttributeError');
  }
  if (lhs.k === 'idx'){
    var obj = this.eval(lhs.obj, env);
    var key = this.eval(lhs.idx, env);
    if (Array.isArray(obj)){
      var i = int(key, ln);
      if (i < 0) i += obj.length;
      if (i < 0 || i >= obj.length) throw PErr('列表赋值下标越界：' + i, ln);
      obj[i] = val;
      return;
    }
    if (obj && typeof obj === 'object'){ obj[pyStr(key)] = val; return; }
    throw PErr('这种类型不能按下标赋值', ln);
  }
  throw PErr('赋值左边必须是变量或下标', ln);
};

/* ---------- 内建 ---------- */
function builtin(name, fn){ return { builtin: fn, __name: name }; }

var PY_STDIN = '', PY_LINES = [], PY_LC = 0;
function pySetStdin(t){
  PY_STDIN = String(t || '');
  PY_LINES = PY_STDIN.length ? PY_STDIN.split(/\r?\n/) : [];
  PY_LC = 0;
}
function pyReadLine(ln){
  if (PY_LC >= PY_LINES.length) throw PErr('EOFError: 输入已耗尽（在「输入」面板里补几行）', ln, 'EOFError');
  return PY_LINES[PY_LC++];
}

var BUILTINS = {
  input: builtin('input', function(args, kw, ln){
    if (args.length) this.out.push(pyStr(args[0]));
    return pyReadLine(ln);
  }),
  print: builtin('print', function(args, kw, ln){
    var sep = kw.sep !== undefined ? pyStr(kw.sep) : ' ';
    var end = kw.end !== undefined ? pyStr(kw.end) : '\n';
    var s = args.map(pyStr).join(sep);
    this.out.push(s + end);
    return null;
  }),
  len: builtin('len', function(args, kw, ln){
    var v = args[0];
    if (typeof v === 'string') return v.length;
    if (Array.isArray(v)) return v.length;
    if (v && typeof v === 'object') return Object.keys(v).length;
    throw PErr('len() 不支持这种类型', ln);
  }),
  range: builtin('range', function(args, kw, ln){
    var a = 0, b = 0, step = 1;
    if (args.length === 1){ b = int(args[0], ln); }
    else if (args.length === 2){ a = int(args[0], ln); b = int(args[1], ln); }
    else { a = int(args[0], ln); b = int(args[1], ln); step = int(args[2], ln); }
    if (step === 0) throw PErr('range 步长不能为 0', ln);
    var out = [];
    if (step > 0) for (var i = a; i < b; i += step) out.push(i);
    else for (var j = a; j > b; j += step) out.push(j);
    if (out.length > 200000) throw PErr('range 过大', ln);
    return out;
  }),
  int: builtin('int', function(args, kw, ln){
    var v = args[0];
    if (typeof v === 'string'){ var n = parseInt(v.trim(), 10); if (isNaN(n)) throw PErr('int() 无法解析「' + v + '」', ln, 'ValueError'); return n; }
    return int(v, ln);
  }),
  float: builtin('float', function(args, kw, ln){
    var v = args[0];
    if (typeof v === 'string'){ var n = parseFloat(v); if (isNaN(n)) throw PErr('float() 无法解析', ln); return n; }
    return num(v, ln);
  }),
  str: builtin('str', function(args){ return pyStr(args[0]); }),
  bool: builtin('bool', function(args){ return truthy(args[0]); }),
  abs: builtin('abs', function(args, kw, ln){ return Math.abs(num(args[0], ln)); }),
  max: builtin('max', function(args, kw, ln){ return args.reduce(function(a, b){ return cmp(a, b) > 0 ? a : b; }); }),
  min: builtin('min', function(args, kw, ln){ return args.reduce(function(a, b){ return cmp(a, b) < 0 ? a : b; }); }),
  sum: builtin('sum', function(args, kw, ln){
    var arr = args[0];
    return arr.reduce(function(a, b){ return a + num(b, ln); }, 0);
  }),
  sorted: builtin('sorted', function(args){
    var arr = args[0].slice();
    arr.sort(function(a, b){ return cmp(a, b); });
    return arr;
  }),
  type: builtin('type', function(args){ return typeName(args[0]); }),
  enumerate: builtin('enumerate', function(args){
    var src = typeof args[0] === 'string' ? args[0].split('') : args[0];
    return src.map(function(v, i){ return [i, v]; });
  }),
  zip: builtin('zip', function(args){
    var out = [], n = Math.min.apply(null, args.map(function(a){ return a.length; }));
    for (var i = 0; i < n; i++) out.push(args.map(function(a){ return a[i]; }));
    return out;
  }),
  round: builtin('round', function(a, k, ln){ var x = num(a[0], ln), d = a.length > 1 ? int(a[1], ln) : 0; var m = Math.pow(10, d); return Math.round(x * m) / m; }),
  chr: builtin('chr', function(a, k, ln){ return String.fromCodePoint(int(a[0], ln)); }),
  ord: builtin('ord', function(a, k, ln){ var s = pyStr(a[0]); if (!s.length) throw PErr('ord() 需要一个字符', ln, 'TypeError'); return s.codePointAt(0); }),
  hex: builtin('hex', function(a, k, ln){ return '0x' + int(a[0], ln).toString(16); }),
  bin: builtin('bin', function(a, k, ln){ return '0b' + int(a[0], ln).toString(2); }),
  oct: builtin('oct', function(a, k, ln){ return '0o' + int(a[0], ln).toString(8); }),
  any: builtin('any', function(a){ return a[0].some(function(x){ return truthy(x); }); }),
  all: builtin('all', function(a){ return a[0].every(function(x){ return truthy(x); }); }),
  divmod: builtin('divmod', function(a, k, ln){ var x = int(a[0], ln), y = int(a[1], ln); if (!y) throw PErr('divmod 除数为 0', ln, 'ZeroDivisionError'); return [Math.floor(x / y), ((x % y) + y) % y]; }),
  map: builtin('map', function(a, k, ln){ var f = a[0]; return a[1].map(function(x){ return this.callFn(f, [x], ln); }, this); }),
  filter: builtin('filter', function(a, k, ln){ var f = a[0]; return a[1].filter(function(x){ return truthy(this.callFn(f, [x], ln)); }, this); }),
  reversed: builtin('reversed', function(a){ return a[0].slice().reverse(); }),
  list: builtin('list', function(a){ var v = a[0]; if (v === undefined) return []; if (typeof v === 'string') return v.split(''); if (Array.isArray(v)) return v.slice(); return Object.keys(v); }),
  tuple: builtin('tuple', function(a){ var v = a[0]; if (v === undefined) return []; if (typeof v === 'string') return v.split(''); if (Array.isArray(v)) return v.slice(); return Object.keys(v); }),
  dict: builtin('dict', function(a){ var v = a[0]; if (v === undefined) return {}; return JSON.parse(JSON.stringify(v)); }),
  isinstance: builtin('isinstance', function(a){ return typeName(a[0]) === pyStr(a[1]); }),
};
/* ---------- 标准库模拟（纯 JS，无 I/O） ---------- */
function mfn(name, fn){ return builtin(name, fn); }
function mod(name, obj){ obj.__mod = name; return obj; }

var EXCEPTIONS = {};
['ValueError','TypeError','ZeroDivisionError','IndexError','KeyError','NameError',
 'RuntimeError','ImportError','ModuleNotFoundError','AttributeError','RecursionError'].forEach(function(n){
  EXCEPTIONS[n] = builtin(n, function(args, kw, ln){
    return { __excName: n, msg: args.length ? pyStr(args[0]) : n };
  });
});

var MODULES = {};

MODULES.math = mod('math', {
  pi: Math.PI, e: Math.E, tau: Math.PI * 2, inf: Infinity, nan: NaN,
  sqrt: mfn('sqrt', function(a, k, ln){
    var x = num(a[0], ln);
    if (x < 0) throw PErr('math domain error: sqrt(' + x + ')', ln, 'ValueError');
    return Math.sqrt(x);
  }),
  floor: mfn('floor', function(a, k, ln){ return Math.floor(num(a[0], ln)); }),
  ceil: mfn('ceil', function(a, k, ln){ return Math.ceil(num(a[0], ln)); }),
  trunc: mfn('trunc', function(a, k, ln){ return Math.trunc(num(a[0], ln)); }),
  fabs: mfn('fabs', function(a, k, ln){ return Math.abs(num(a[0], ln)); }),
  pow: mfn('pow', function(a, k, ln){ return Math.pow(num(a[0], ln), num(a[1], ln)); }),
  exp: mfn('exp', function(a, k, ln){ return Math.exp(num(a[0], ln)); }),
  log: mfn('log', function(a, k, ln){
    var x = num(a[0], ln);
    if (x <= 0) throw PErr('math domain error: log(' + x + ')', ln, 'ValueError');
    return a.length > 1 ? Math.log(x) / Math.log(num(a[1], ln)) : Math.log(x);
  }),
  log10: mfn('log10', function(a, k, ln){
    var x = num(a[0], ln);
    if (x <= 0) throw PErr('math domain error: log10(' + x + ')', ln, 'ValueError');
    return Math.log10(x);
  }),
  log2: mfn('log2', function(a, k, ln){ return Math.log2(num(a[0], ln)); }),
  sin: mfn('sin', function(a, k, ln){ return Math.sin(num(a[0], ln)); }),
  cos: mfn('cos', function(a, k, ln){ return Math.cos(num(a[0], ln)); }),
  tan: mfn('tan', function(a, k, ln){ return Math.tan(num(a[0], ln)); }),
  asin: mfn('asin', function(a, k, ln){ return Math.asin(num(a[0], ln)); }),
  acos: mfn('acos', function(a, k, ln){ return Math.acos(num(a[0], ln)); }),
  atan: mfn('atan', function(a, k, ln){ return Math.atan(num(a[0], ln)); }),
  atan2: mfn('atan2', function(a, k, ln){ return Math.atan2(num(a[0], ln), num(a[1], ln)); }),
  hypot: mfn('hypot', function(a, k, ln){ return Math.hypot(num(a[0], ln), num(a[1], ln)); }),
  degrees: mfn('degrees', function(a, k, ln){ return num(a[0], ln) * 180 / Math.PI; }),
  radians: mfn('radians', function(a, k, ln){ return num(a[0], ln) * Math.PI / 180; }),
  factorial: mfn('factorial', function(a, k, ln){
    var n = int(a[0], ln);
    if (n < 0) throw PErr('factorial 需要非负整数', ln, 'ValueError');
    var r = 1;
    for (var i = 2; i <= n; i++) r *= i;
    return r;
  }),
  gcd: mfn('gcd', function(a, k, ln){
    var x = Math.abs(int(a[0], ln)), y = Math.abs(int(a[1], ln));
    while (y){ var t = x % y; x = y; y = t; }
    return x;
  }),
  isfinite: mfn('isfinite', function(a){ return isFinite(a[0]); }),
  isnan: mfn('isnan', function(a){ return Number.isNaN(a[0]); })
});

var _seed = 20260101;
function _rand(){
  _seed = (_seed * 1103515245 + 12345) % 2147483648;
  return _seed / 2147483648;
}
MODULES.random = mod('random', {
  seed: mfn('seed', function(a, k, ln){
    _seed = Math.abs(int(a[0], ln)) % 2147483648 || 1;
    return null;
  }),
  random: mfn('random', function(){ return _rand(); }),
  randint: mfn('randint', function(a, k, ln){
    var lo = int(a[0], ln), hi = int(a[1], ln);
    if (hi < lo) throw PErr('randint: 上界小于下界', ln, 'ValueError');
    return lo + Math.floor(_rand() * (hi - lo + 1));
  }),
  randrange: mfn('randrange', function(a, k, ln){
    var lo = a.length > 1 ? int(a[0], ln) : 0;
    var hi = a.length > 1 ? int(a[1], ln) : int(a[0], ln);
    return lo + Math.floor(_rand() * (hi - lo));
  }),
  choice: mfn('choice', function(a, k, ln){
    var seq = a[0];
    if (!Array.isArray(seq) || !seq.length) throw PErr('choice 需要非空序列', ln, 'IndexError');
    return seq[Math.floor(_rand() * seq.length)];
  }),
  shuffle: mfn('shuffle', function(a, k, ln){
    var arr = a[0];
    for (var i = arr.length - 1; i > 0; i--){
      var j = Math.floor(_rand() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return null;
  })
});

MODULES.sys = mod('sys', {
  version: '3.11.0 (Code Debug 教学子集)',
  maxsize: 9223372036854775807,
  argv: [],
  platform: 'browser',
  path: []
});

MODULES.string = mod('string', {
  ascii_lowercase: 'abcdefghijklmnopqrstuvwxyz',
  ascii_uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  ascii_letters: 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  punctuation: '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~',
  whitespace: ' \t\n\r'
});

function jsonOut(v){
  if (v === null || v === undefined) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(jsonOut).join(', ') + ']';
  if (typeof v === 'object'){
    return '{' + Object.keys(v).map(function(k){ return JSON.stringify(k) + ': ' + jsonOut(v[k]); }).join(', ') + '}';
  }
  return 'null';
}
MODULES.json = mod('json', {
  dumps: mfn('dumps', function(a, k, ln){
    try { return jsonOut(a[0]); } catch (e){ throw PErr('json.dumps 失败：' + e.message, ln); }
  }),
  loads: mfn('loads', function(a, k, ln){
    try { return JSON.parse(pyStr(a[0])); }
    catch (e){ throw PErr('json.loads 解析失败：' + e.message, ln, 'ValueError'); }
  })
});

MODULES.functools = mod('functools', {
  reduce: mfn('reduce', function(a, k, ln){
    var fn = a[0], arr = a[1];
    if (!Array.isArray(arr)) throw PErr('reduce 需要序列', ln, 'TypeError');
    var acc, start;
    if (a.length > 2){ acc = a[2]; start = 0; }
    else {
      if (!arr.length) throw PErr('reduce 空序列没有初值', ln, 'TypeError');
      acc = arr[0]; start = 1;
    }
    for (var i = start; i < arr.length; i++){
      if (fn && fn.__fn) acc = this.callFn(fn, [acc, arr[i]], ln);
      else if (fn && fn.builtin) acc = fn.builtin.call(this, [acc, arr[i]], {}, ln);
      else throw PErr('reduce 需要函数', ln, 'TypeError');
    }
    return acc;
  })
});

/* ---------- 入口 ---------- */
function run(src, meta){
  pySetStdin((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
  var out = [], err = null, varsOut = {};
  var ip = new Interp();
  ip.out = out;
  Object.keys(BUILTINS).forEach(function(k){ ip.globals.define(k, BUILTINS[k]); });
  Object.keys(EXCEPTIONS).forEach(function(k){ ip.globals.define(k, EXCEPTIONS[k]); });
  try {
    var ls = lexLines(src);
    var p = new StmtParser(ls);
    var prog = p.blockAt(0);
    ip.execBlock(prog, ip.globals);
  } catch (e){
    if (e && e.py){ err = { msg: e.message, ln: e.ln || 0 }; }
    else if (e instanceof ReturnSig){ /* return 在顶层 */ }
    else if (e instanceof BreakSig || e instanceof ContinueSig){ err = { msg: 'break/continue 不在循环里', ln: 0 }; }
    else { err = { msg: String(e && e.message || e), ln: 0 }; }
  }
  Object.keys(ip.globals.v).forEach(function(k){
    if (BUILTINS[k]) return;
    var v = ip.globals.v[k];
    if (typeof v === 'object' && v && v.__fn) return;
    varsOut[k] = pyRepr(v);
  });
  return { out: out, err: err, vars: varsOut, steps: ip.ops };
}

return { run: run, lang: 'python' };
})();
