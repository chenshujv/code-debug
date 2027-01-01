/* ============================================================
   Lua 子集解释器（纯前端）
   覆盖：变量(local)、算术/比较/逻辑、if/elseif/else、while、
        repeat、for 数值循环、for-in pairs/ipairs、函数与递归、
        table、#t、字符串连接 ..、: 方法调用、标准库子集
   ============================================================ */
var LUA = (function(){
'use strict';

function LErr(msg, ln){ var e = new Error(msg); e.lua = true; e.ln = ln || 0; return e; }

var KW = { and:1, break:1, do:1, else:1, elseif:1, end:1, false:1, for:1, function:1, if:1, in:1,
           local:1, nil:1, not:1, or:1, repeat:1, return:1, then:1, true:1, until:1, while:1 };

function tokenize(src){
  var s = String(src).replace(/\r/g, ''), i = 0, n = s.length, ln = 1, ts = [];
  while (i < n){
    var c = s[i];
    if (c === '\n'){ ln++; i++; continue; }
    if (c === ' ' || c === '\t'){ i++; continue; }
    if (c === '-' && s[i+1] === '-'){
      i += 2;
      if (s[i] === '[' && s[i+1] === '['){
        i += 2;
        while (i < n && !(s[i] === ']' && s[i+1] === ']')){ if (s[i] === '\n') ln++; i++; }
        i += 2; continue;
      }
      while (i < n && s[i] !== '\n') i++;
      continue;
    }
    if (c === '[' && s[i+1] === '['){
      i += 2; var b = '';
      while (i < n && !(s[i] === ']' && s[i+1] === ']')){ if (s[i] === '\n'){ b += '\n'; ln++; } else b += s[i]; i++; }
      i += 2;
      ts.push({ k: 'str', v: b, ln: ln }); continue;
    }
    if (c === '"' || c === "'"){
      var q = c, j = i + 1, buf = '';
      while (j < n && s[j] !== q){
        if (s[j] === '\\'){ buf += esc(s[j+1]); j += 2; continue; }
        if (s[j] === '\n') ln++;
        buf += s[j++];
      }
      if (j >= n) throw LErr('字符串没有闭合', ln);
      ts.push({ k: 'str', v: buf, ln: ln });
      i = j + 1; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(s[i+1] || ''))){
      var m = /^(0[xX][0-9a-fA-F]+|\d+\.\d+|\d+|\.\d+)/.exec(s.slice(i, i + 20));
      var raw = m[0];
      ts.push({ k: 'num', v: /^0[xX]/.test(raw) ? parseInt(raw.slice(2), 16) : parseFloat(raw), ln: ln });
      i += raw.length; continue;
    }
    if (/[A-Za-z_]/.test(c)){
      var m2 = /^[A-Za-z_]\w*/.exec(s.slice(i));
      ts.push({ k: KW[m2[0]] ? 'kw' : 'id', v: m2[0], ln: ln });
      i += m2[0].length; continue;
    }
    var ops = ['==', '~=', '<=', '>=', '..', '.', '//', '<<', '>>', '+', '-', '*', '/', '%', '^', '#', '=', '<', '>',
               '(', ')', '[', ']', '{', '}', ',', ';', ':'];
    var found = null;
    for (var k = 0; k < ops.length; k++){ if (s.startsWith(ops[k], i)){ found = ops[k]; break; } }
    if (!found) throw LErr('无法识别的字符「' + c + '」', ln);
    ts.push({ k: 'op', v: found, ln: ln });
    i += found.length;
  }
  ts.push({ k: 'eof', v: '', ln: ln });
  return ts;
}

function esc(c){
  return c === 'n' ? '\n' : c === 't' ? '\t' : c === 'r' ? '\r' : c === 'a' ? '\x07' : c;
}

/* ---------------- 语法 ---------------- */
function P(ts){ this.ts = ts; this.i = 0; }
P.prototype.pe = function(){ return this.ts[this.i]; };
P.prototype.isOp = function(v){ var p = this.pe(); return p.k === 'op' && p.v === v; };
P.prototype.isKw = function(v){ var p = this.pe(); return p.k === 'kw' && p.v === v; };
P.prototype.eatOp = function(v){ if (this.isOp(v)){ this.i++; return true; } return false; };
P.prototype.needOp = function(v){ if (!this.eatOp(v)) throw LErr('这里需要「' + v + '」', this.pe().ln); };
P.prototype.eatKw = function(v){ if (this.isKw(v)){ this.i++; return true; } return false; };
P.prototype.needKw = function(v){ if (!this.eatKw(v)) throw LErr('这里需要「' + v + '」', this.pe().ln); };
P.prototype.next = function(){ return this.ts[this.i++]; };

P.prototype.chunk = function(terms){
  var body = [];
  while (this.pe().k !== 'eof'){
    if (terms && (this.pe().k === 'kw' && terms.indexOf(this.pe().v) >= 0)) break;
    var st = this.stmt();
    if (st) body.push(st);
  }
  return body;
};

P.prototype.stmt = function(){
  var ln = this.pe().ln;
  if (this.eatOp(';')) return null;
  if (this.isKw('if')){
    this.i++; var c = this.expr();
    this.needKw('then');
    var body = this.chunk(['elseif','else','end']);
    var el = [];
    if (this.eatKw('elseif')){
      // 递归处理 elseif 链：转成嵌套 if
      var sub = this.stmtAfterElseIf(ln);
      el = [sub];
    } else if (this.eatKw('else')){
      el = this.chunk(['end']);
    }
    this.needKw('end');
    return { k: 'if', cond: c, body: body, els: el, ln: ln };
  }
  if (this.isKw('while')){
    this.i++; var c2 = this.expr();
    this.needKw('do');
    var b2 = this.chunk(['end']);
    this.needKw('end');
    return { k: 'while', cond: c2, body: b2, ln: ln };
  }
  if (this.isKw('repeat')){
    this.i++;
    var b3 = this.chunk(['until']);
    this.needKw('until');
    var c3 = this.expr();
    return { k: 'repeat', cond: c3, body: b3, ln: ln };
  }
  if (this.isKw('for')){
    this.i++;
    var v1 = this.next();
    if (v1.k !== 'id') throw LErr('for 后面需要变量名', ln);
    var names = [v1.v];
    while (this.eatOp(',')){ var vn = this.next(); if (vn.k !== 'id') throw LErr('for 变量名不合法', ln); names.push(vn.v); }
    if (this.eatOp('=')){
      var from = this.expr(); this.needOp(','); var to = this.expr();
      var step = null;
      if (this.eatOp(',')) step = this.expr();
      this.needKw('do');
      var b4 = this.chunk(['end']);
      this.needKw('end');
      return { k: 'forn', name: v1.v, from: from, to: to, step: step, body: b4, ln: ln };
    }
    if (this.eatKw('in')){
      var it = this.expr();
      this.needKw('do');
      var b5 = this.chunk(['end']);
      this.needKw('end');
      return { k: 'forin', names: names, iter: it, body: b5, ln: ln };
    }
    throw LErr('for 语法错误', ln);
  }
  if (this.eatKw('function')){
    var nm = this.next();
    if (nm.k !== 'id') throw LErr('function 后面需要名字', ln);
    this.needOp('(');
    var params = [];
    if (!this.isOp(')')){
      while (true){
        var pn = this.next();
        if (pn.k !== 'id') throw LErr('参数名不合法', ln);
        params.push(pn.v);
        if (!this.eatOp(',')) break;
      }
    }
    this.needOp(')');
    var body = this.chunk(['end']);
    this.needKw('end');
    return { k: 'func', name: nm.v, params: params, body: body, ln: ln };
  }
  if (this.eatKw('local')){
    if (this.eatKw('function')){
      var nm2 = this.next();
      this.needOp('(');
      var ps = [];
      if (!this.isOp(')')){ while (true){ ps.push(this.next().v); if (!this.eatOp(',')) break; } }
      this.needOp(')');
      var b6 = this.chunk(['end']);
      this.needKw('end');
      return { k: 'localfunc', name: nm2.v, params: ps, body: b6, ln: ln };
    }
    var names = [this.next().v];
    while (this.eatOp(',')) names.push(this.next().v);
    var vals = null;
    if (this.eatOp('=')){ vals = [this.expr()]; while (this.eatOp(',')) vals.push(this.expr()); }
    return { k: 'local', names: names, vals: vals, ln: ln };
  }
  if (this.eatKw('return')){
    var ex = null;
    if (!this.isOp(';') && this.pe().k !== 'eof' && !(this.pe().k === 'kw' && ['end','else','elseif','until'].indexOf(this.pe().v) >= 0)){
      ex = this.expr();
    }
    this.eatOp(';');
    return { k: 'return', e: ex, ln: ln };
  }
  if (this.eatKw('break')){ this.eatOp(';'); return { k: 'break', ln: ln }; }
  if (this.eatKw('do')){ var b7 = this.chunk(['end']); this.needKw('end'); return { k: 'do', body: b7, ln: ln }; }

  // 赋值或函数调用
  var target = this.suffixed();
  if (this.isOp('=') || this.isOp(',')){
    var targets = [target];
    while (this.eatOp(',')) targets.push(this.suffixed());
    this.needOp('=');
    var vals2 = [this.expr()];
    while (this.eatOp(',')) vals2.push(this.expr());
    return { k: 'assign', targets: targets, vals: vals2, ln: ln };
  }
  return { k: 'callstat', e: target, ln: ln };
};

/* elseif 链：用已经消费的 elseif 位置构造嵌套 if */
P.prototype.stmtAfterElseIf = function(ln){
  var c = this.expr();
  this.needKw('then');
  var body = this.chunk(['elseif','else','end']);
  var el = [];
  if (this.eatKw('elseif')) el = [this.stmtAfterElseIf(ln)];
  else if (this.eatKw('else')) el = this.chunk(['end']);
  return { k: 'if', cond: c, body: body, els: el, ln: ln };
};

P.prototype.expr = function(){ return this.orExpr(); };
P.prototype.orExpr = function(){
  var a = this.andExpr();
  while (this.eatKw('or')) a = { k: 'bin', op: 'or', a: a, b: this.andExpr() };
  return a;
};
P.prototype.andExpr = function(){
  var a = this.cmpExpr();
  while (this.eatKw('and')) a = { k: 'bin', op: 'and', a: a, b: this.cmpExpr() };
  return a;
};
P.prototype.cmpExpr = function(){
  var a = this.concat();
  while (this.isOp('==') || this.isOp('~=') || this.isOp('<') || this.isOp('>') || this.isOp('<=') || this.isOp('>=')){
    var op = this.next().v;
    a = { k: 'bin', op: op, a: a, b: this.concat() };
  }
  return a;
};
P.prototype.concat = function(){
  var a = this.addExpr();
  if (this.isOp('..')){ this.i++; return { k: 'bin', op: '..', a: a, b: this.concat() }; }
  return a;
};
P.prototype.addExpr = function(){
  var a = this.mulExpr();
  while (this.isOp('+') || this.isOp('-')){ var op = this.next().v; a = { k: 'bin', op: op, a: a, b: this.mulExpr() }; }
  return a;
};
P.prototype.mulExpr = function(){
  var a = this.unary();
  while (this.isOp('*') || this.isOp('/') || this.isOp('//') || this.isOp('%')){
    var op = this.next().v; a = { k: 'bin', op: op, a: a, b: this.unary() };
  }
  return a;
};
P.prototype.unary = function(){
  if (this.eatKw('not')) return { k: 'un', op: 'not', a: this.unary() };
  if (this.isOp('-')){ this.i++; return { k: 'un', op: '-', a: this.unary() }; }
  if (this.isOp('#')){ this.i++; return { k: 'un', op: '#', a: this.unary() }; }
  return this.power();
};
P.prototype.power = function(){
  var a = this.suffixed();
  if (this.isOp('^')){ this.i++; return { k: 'bin', op: '^', a: a, b: this.unary() }; }
  return a;
};
P.prototype.primary = function(){
  var p = this.next();
  if (p.k === 'num') return { k: 'num', v: p.v };
  if (p.k === 'str') return { k: 'str', v: p.v };
  if (p.k === 'kw'){
    if (p.v === 'nil') return { k: 'nil' };
    if (p.v === 'true') return { k: 'bool', v: true };
    if (p.v === 'false') return { k: 'bool', v: false };
    if (p.v === 'function'){
      this.needOp('(');
      var ps = [];
      if (!this.isOp(')')){ while (true){ ps.push(this.next().v); if (!this.eatOp(',')) break; } }
      this.needOp(')');
      var body = this.chunk(['end']);
      this.needKw('end');
      return { k: 'funcval', params: ps, body: body };
    }
    throw LErr('表达式里意外的关键字「' + p.v + '」', p.ln);
  }
  if (p.k === 'id') return { k: 'name', n: p.v };
  if (p.k === 'op' && p.v === '('){
    var e = this.expr();
    this.needOp(')');
    return e;
  }
  if (p.k === 'op' && p.v === '{'){
    var items = [], keys = [];
    while (!this.isOp('}')){
      if (this.pe().k === 'id' && this.ts[this.i+1] && this.ts[this.i+1].k === 'op' && this.ts[this.i+1].v === '='){
        var kn = this.next().v; this.i++;
        keys.push(kn);
        items.push(this.expr());
      } else if (this.isOp('[')){
        this.i++;
        keys.push(this.expr());
        this.needOp(']');
        this.needOp('=');
        items.push(this.expr());
      } else {
        keys.push(null);
        items.push(this.expr());
      }
      if (!this.eatOp(',') && !this.eatOp(';')) break;
    }
    this.needOp('}');
    return { k: 'table', keys: keys, items: items };
  }
  throw LErr('表达式里意外的「' + (p.v || p.k) + '」', p.ln);
};
P.prototype.suffixed = function(){
  var a = this.primary();
  for (;;){
    if (this.isOp('.')){
      this.i++;
      var nm = this.next();
      a = { k: 'index', obj: a, idx: { k: 'str', v: nm.v } };
      continue;
    }
    if (this.isOp('[')){
      this.i++;
      var ix = this.expr();
      this.needOp(']');
      a = { k: 'index', obj: a, idx: ix };
      continue;
    }
    if (this.isOp(':')){
      this.i++;
      var mn = this.next();
      this.needOp('(');
      var args0 = this.argList();
      a = { k: 'method', obj: a, name: mn.v, args: args0 };
      continue;
    }
    if (this.isOp('(')){
      this.i++;
      var args = this.argList();
      a = { k: 'call', fn: a, args: args };
      continue;
    }
    if (this.pe().k === 'str' || this.pe().k === 'op' && this.pe().v === '{'){
      var args2 = [this.expr()];
      a = { k: 'call', fn: a, args: args2 };
      continue;
    }
    break;
  }
  return a;
};
P.prototype.argList = function(){
  var args = [];
  if (!this.isOp(')')){
    while (true){
      args.push(this.expr());
      if (!this.eatOp(',')) break;
    }
  }
  this.needOp(')');
  return args;
};

/* ---------------- 运行时 ---------------- */
function Tbl(arr, map){ this.arr = arr || []; this.map = map || {}; }
Tbl.prototype.get = function(k){
  if (typeof k === 'number' && Number.isInteger(k) && k >= 1 && k <= this.arr.length) return this.arr[k - 1];
  return this.map[String(k)];
};
Tbl.prototype.set = function(k, v){
  if (typeof k === 'number' && Number.isInteger(k) && k >= 1){ this.arr[k - 1] = v; return; }
  this.map[String(k)] = v;
};
Tbl.prototype.len = function(){ return this.arr.length; };

function Env(parent){ this.v = Object.create(null); this.parent = parent || null; }
Env.prototype.get = function(n){
  var e = this;
  while (e){ if (n in e.v) return e.v[n]; e = e.parent; }
  throw LErr('全局变量「' + n + '」未定义', 0);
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
function ReturnSig(v){ this.v = v; }

function truthy(v){ return !(v === undefined || v === null || v === false || v === 0 || v === ''); }
function luaStr(v){
  if (v && v.__multi) v = v.__multi[0];
  if (v === undefined || v === null) return 'nil';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number'){
    if (Number.isInteger(v)) return String(v);
    return String(v);
  }
  if (typeof v === 'string') return v;
  if (v instanceof Tbl) return 'table#';
  if (typeof v === 'object' && v.__fn) return 'function';
  return String(v);
}

function Interp(){
  this.out = [];
  this.ops = 0;
  this.limit = 2000000;
  this.globals = new Env(null);
  this.line = 0;
}
Interp.prototype.tick = function(){
  if (++this.ops > this.limit) throw LErr('执行步数超过上限（可能是死循环）', this.line);
};

Interp.prototype.eval = function(node, env){
  var self = this;
  this.line = node.ln || this.line;
  this.tick();
  switch (node.k){
    case 'num': return node.v;
    case 'str': return node.v;
    case 'nil': return null;
    case 'bool': return node.v;
    case 'name': return env.get(node.n);
    case 'table': {
      var t = new Tbl();
      node.items.forEach(function(it, i){
        var key = node.keys[i];
        if (key === null) t.arr.push(self.eval(it, env));
        else {
          var kv = typeof key === 'string' ? key : self.eval(key, env);
          t.set(kv, self.eval(it, env));
        }
      });
      return t;
    }
    case 'funcval':
      return { __fn: function(args){ return self.callUser(node.params, node.body, env, args); } };
    case 'un': {
      var v = this.eval(node.a, env);
      if (node.op === 'not') return !truthy(v);
      if (node.op === '-') return -this.num(v, node.ln);
      if (node.op === '#'){
        if (typeof v === 'string') return v.length;
        if (v instanceof Tbl) return v.len();
        throw LErr('# 只能用于字符串或表', node.ln);
      }
      throw LErr('未知一元运算', node.ln);
    }
    case 'bin': return this.binop(node.op, node.a, node.b, env, node.ln);
    case 'index': {
      var obj = this.eval(node.obj, env);
      var key = this.eval(node.idx, env);
      if (obj instanceof Tbl) return obj.get(key);
      if (typeof obj === 'string') return obj[this.num(key, node.ln) - 1];
      throw LErr('这个值不能取下标', node.ln);
    }
    case 'call': return this.call(this.eval(node.fn, env), node.args.map(function(a){ return self.eval(a, env); }), node.ln);
    case 'method': {
      var mo = this.eval(node.obj, env);
      var margs = node.args.map(function(a){ return self.eval(a, env); });
      return this.method(mo, node.name, margs, node.ln);
    }
  }
  throw LErr('无法求值的节点：' + node.k, node.ln);
};

Interp.prototype.num = function(v, ln){
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) return Number(v);
  throw LErr('需要数字，这里是 ' + luaStr(v), ln);
};

Interp.prototype.binop = function(op, an, bn, env, ln){
  if (op === 'and'){ var a0 = this.eval(an, env); return truthy(a0) ? this.eval(bn, env) : a0; }
  if (op === 'or'){ var a1 = this.eval(an, env); return truthy(a1) ? a1 : this.eval(bn, env); }
  var a = this.eval(an, env), b = this.eval(bn, env);
  if (op === '..') return luaStr(a) + luaStr(b);
  if (op === '==') return (typeof a === 'string' || typeof b === 'string') ? a === b : this.same(a, b);
  if (op === '~=') return !(op = '==', (typeof a === 'string' || typeof b === 'string') ? a === b : this.same(a, b));
  if (typeof a === 'string' && typeof b === 'string'){
    if (op === '<') return a < b;
    if (op === '>') return a > b;
    if (op === '<=') return a <= b;
    if (op === '>=') return a >= b;
  }
  a = this.num(a, ln); b = this.num(b, ln);
  switch (op){
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return a / b;
    case '//': return Math.floor(a / b);
    case '%': return a - Math.floor(a / b) * b;
    case '^': return Math.pow(a, b);
    case '<': return a < b;
    case '>': return a > b;
    case '<=': return a <= b;
    case '>=': return a >= b;
  }
  throw LErr('未知运算符「' + op + '」', ln);
};
Interp.prototype.same = function(a, b){ return a === b; };

Interp.prototype.callUser = function(params, body, closure, args){
  var local = new Env(closure);
  params.forEach(function(p, i){ local.define(p, args[i]); });
  try { this.execBlock(body, local); }
  catch (e){ if (e instanceof ReturnSig) return e.v; throw e; }
  return null;
};

Interp.prototype.call = function(fn, args, ln){
  if (fn && fn.__fn) return fn.__fn(args);
  if (fn && fn.builtin) return fn.builtin(args, ln);
  throw LErr('不是可调用的值', ln);
};

Interp.prototype.method = function(obj, name, args, ln){
  if (typeof obj === 'string'){
    var S = {
      upper: function(){ return obj.toUpperCase(); },
      lower: function(){ return obj.toLowerCase(); },
      len: function(){ return obj.length; },
      sub: function(a, b){ return obj.slice(a - 1, b === undefined ? undefined : b); },
      rep: function(n){ return obj.repeat(n); },
      find: function(p){ var i = obj.indexOf(String(p)); return i < 0 ? null : i + 1; },
      format: function(){ var i = 0; return obj.replace(/%[ds%]/g, function(m){ return m === '%%' ? '%' : luaStr(args[i++]); }); }
    };
    if (S[name]) return S[name].apply(null, args);
  }
  if (obj instanceof Tbl){
    if (name === 'insert'){ obj.arr.push(args[0]); return null; }
    if (name === 'remove'){ return obj.arr.pop(); }
    if (name === 'concat'){ return obj.arr.map(luaStr).join(args[0] === undefined ? '' : args[0]); }
    if (name === 'sort'){ obj.arr.sort(function(x, y){ return (x < y) ? -1 : x > y ? 1 : 0; }); return null; }
  }
  throw LErr('类型 ' + luaStr(obj) + ' 没有方法「' + name + '」', ln);
};

Interp.prototype.execBlock = function(body, env){
  for (var i = 0; i < body.length; i++){
    var st = body[i];
    this.line = st.ln || this.line;
    this.tick();
    switch (st.k){
      case 'local': {
        var vals = st.vals ? st.vals.map(function(v){ return this.eval(v, env); }, this) : [];
        st.names.forEach(function(n, i){ env.define(n, vals[i]); });
        break;
      }
      case 'localfunc': {
        var nf = st;
        env.define(nf.name, { __fn: function(args){ return this.callUser(nf.params, nf.body, env, args); }.bind(this) });
        break;
      }
      case 'func': {
        var nf2 = st;
        env.set(nf2.name, { __fn: function(args){ return this.callUser(nf2.params, nf2.body, env, args); }.bind(this) });
        break;
      }
      case 'assign': {
        var vs = st.vals.map(function(v){ return this.eval(v, env); }, this);
        st.targets.forEach(function(tg, i){
          var v = vs[i];
          if (tg.k === 'name'){ env.set(tg.n, v); }
          else if (tg.k === 'index'){
            var ob = this.eval(tg.obj, env);
            var k = this.eval(tg.idx, env);
            if (ob instanceof Tbl) ob.set(k, v);
            else throw LErr('这个值不能按下标赋值', st.ln);
          } else throw LErr('赋值目标不合法', st.ln);
        }, this);
        break;
      }
      case 'callstat': this.eval(st.e, env); break;
      case 'if': {
        if (truthy(this.eval(st.cond, env))) this.execBlock(st.body, env);
        else if (st.els && st.els.length) this.execBlock(st.els, env);
        break;
      }
      case 'while': {
        while (truthy(this.eval(st.cond, env))){
          this.tick();
          try { this.execBlock(st.body, env); }
          catch (e){ if (e instanceof BreakSig) break; throw e; }
        }
        break;
      }
      case 'repeat': {
        do {
          this.tick();
          try { this.execBlock(st.body, env); }
          catch (e){ if (e instanceof BreakSig) break; throw e; }
        } while (!truthy(this.eval(st.cond, env)));
        break;
      }
      case 'forn': {
        var from = this.num(this.eval(st.from, env), st.ln);
        var to = this.num(this.eval(st.to, env), st.ln);
        var step = st.step ? this.num(this.eval(st.step, env), st.ln) : 1;
        if (step === 0) throw LErr('for 步长不能为 0', st.ln);
        for (var i2 = from; step > 0 ? i2 <= to : i2 >= to; i2 += step){
          this.tick();
          env.set(st.name, i2);
          try { this.execBlock(st.body, env); }
          catch (e){ if (e instanceof BreakSig) break; throw e; }
        }
        break;
      }
      case 'forin': {
        var coll = this.eval(st.iter, env);
        var items = [];
        if (coll && coll.__pairs){
          var tt = coll.__pairs;
          Object.keys(tt.map).forEach(function(k){ items.push([k, tt.map[k]]); });
          tt.arr.forEach(function(v, i){ items.push([i + 1, v]); });
        } else if (coll instanceof Tbl){
          coll.arr.forEach(function(v, i){ items.push([i + 1, v]); });
        } else if (typeof coll === 'string'){
          for (var q = 0; q < coll.length; q++) items.push([q + 1, coll[q]]);
        } else throw LErr('for-in 需要表', st.ln);
        for (var w = 0; w < items.length; w++){
          this.tick();
          if (st.names.length >= 2){
            env.set(st.names[0], items[w][0]);
            env.set(st.names[1], items[w][1]);
          } else {
            env.set(st.names[0], items[w][1]);
          }
          try { this.execBlock(st.body, env); }
          catch (e){ if (e instanceof BreakSig) break; throw e; }
        }
        break;
      }
      case 'do': this.execBlock(st.body, new Env(env)); break;
      case 'return': throw new ReturnSig(st.e ? this.eval(st.e, env) : null);
      case 'break': throw new BreakSig();
    }
  }
};

/* ---------------- 标准库 ---------------- */
var L_IN = '', L_LINES = [], L_LC = 0;
function luaSetStdin(t){
  L_IN = String(t || '');
  L_LINES = L_IN.length ? L_IN.split(/\r?\n/) : [];
  L_LC = 0;
}
function luaReadLine(ln){
  if (L_LC >= L_LINES.length) throw LErr('输入已耗尽（在「输入」面板里补几行）', ln || 0);
  return L_LINES[L_LC++];
}

function Setup(ip){
  var g = ip.globals;
  g.define('print', { builtin: function(args){ ip.out.push(args.map(luaStr).join('\t') + '\n'); return null; } });
  g.define('tostring', { builtin: function(a){ return luaStr(a[0]); } });
  g.define('tonumber', { builtin: function(a){ var n = Number(a[0]); return isNaN(n) ? null : n; } });
  g.define('type', { builtin: function(a){
    var v = a[0];
    if (v === null || v === undefined) return 'nil';
    if (typeof v === 'number') return 'number';
    if (typeof v === 'string') return 'string';
    if (typeof v === 'boolean') return 'boolean';
    if (v instanceof Tbl) return 'table';
    if (v.__fn || v.builtin) return 'function';
    return 'userdata';
  } });
  g.define('pairs', { builtin: function(a){
    if (!(a[0] instanceof Tbl)) return new Tbl();
    return { __pairs: a[0] };
  } });
  g.define('ipairs', { builtin: function(a){ return a[0]; } });
  g.define('math', { __fn: false, builtin: null, table: true });
  var math = new Tbl();
  math.set('floor', { builtin: function(a){ return Math.floor(a[0]); } });
  math.set('ceil', { builtin: function(a){ return Math.ceil(a[0]); } });
  math.set('abs', { builtin: function(a){ return Math.abs(a[0]); } });
  math.set('max', { builtin: function(a){ return Math.max.apply(null, a); } });
  math.set('min', { builtin: function(a){ return Math.min.apply(null, a); } });
  math.set('sqrt', { builtin: function(a){ return Math.sqrt(a[0]); } });
  math.set('pi', Math.PI);
  g.define('math', math);
  var table = new Tbl();
  table.set('insert', { builtin: function(a){ a[0].arr.push(a[1]); return null; } });
  table.set('remove', { builtin: function(a){ return a[0].arr.pop(); } });
  table.set('concat', { builtin: function(a){ return a[0].arr.map(luaStr).join(a[1] === undefined ? '' : a[1]); } });
  table.set('sort', { builtin: function(a){ a[0].arr.sort(function(x, y){ return x < y ? -1 : x > y ? 1 : 0; }); return null; } });
  g.define('table', table);
  var string = new Tbl();
  string.set('rep', { builtin: function(a){ return String(a[0]).repeat(a[1]); } });
  string.set('sub', { builtin: function(a){ return String(a[0]).slice(a[1] - 1, a[2]); } });
  string.set('upper', { builtin: function(a){ return String(a[0]).toUpperCase(); } });
  string.set('lower', { builtin: function(a){ return String(a[0]).toLowerCase(); } });
  string.set('format', { builtin: function(a){
    var i = 1;
    return String(a[0]).replace(/%(?:%|[-+ 0#]*\d*(?:\.\d+)?[diouxXeEfgGqsc])/g, function(m){
      if (m === '%%') return '%';
      var v = a[i++];
      var spec = m.slice(-1);
      var prec = /\.(\d+)/.exec(m);
      switch (spec){
        case 'd': case 'i': return String(Math.trunc(Number(v)));
        case 'x': return Math.trunc(Number(v)).toString(16);
        case 'X': return Math.trunc(Number(v)).toString(16).toUpperCase();
        case 'o': return Math.trunc(Number(v)).toString(8);
        case 'c': return String.fromCharCode(Number(v));
        case 's': return luaStr(v);
        case 'q': return JSON.stringify(String(v));
        case 'f': case 'F': return Number(v).toFixed(prec ? +prec[1] : 6);
        case 'e': { var e1 = Number(v).toExponential(prec ? +prec[1] : 6); return e1; }
        case 'E': { var e2 = Number(v).toExponential(prec ? +prec[1] : 6); return e2.toUpperCase(); }
        case 'g': case 'G': return String(Number(v));
      }
      return m;
    });
  } });
  string.set('len', { builtin: function(a){ return String(a[0]).length; } });
  string.set('reverse', { builtin: function(a){ return String(a[0]).split('').reverse().join(''); } });
  string.set('char', { builtin: function(a){ return a.map(function(n){ return String.fromCharCode(n); }).join(''); } });
  string.set('byte', { builtin: function(a){ var st = String(a[0]), p0 = a[1] === undefined ? 1 : a[1]; return st.charCodeAt(p0 - 1); } });
  string.set('find', { builtin: function(a){
    var hay = String(a[0]), needle = String(a[1]);
    var init = a[2] === undefined ? 1 : a[2];
    var idx = hay.indexOf(needle, init - 1);
    if (idx < 0){
      if (!a[3]) return null;
      return { __multi: [null] };
    }
    return { __multi: [idx + 1, idx + needle.length] };
  } });
  string.set('gsub', { builtin: function(a){
    var st = String(a[0]), pat = String(a[1]), rep = a[2];
    var plain = String(pat).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%a/g, '[A-Za-z]').replace(/%d/g, '\\d').replace(/%s/g, '\\s').replace(/%w/g, '[A-Za-z0-9_]');
    var re = new RegExp(plain, 'g');
    var n = 0;
    var res = st.replace(re, function(){
      n++;
      if (typeof rep === 'string') return rep.replace(/%0/g, arguments[0]).replace(/%1/g, arguments[1] === undefined ? '' : arguments[1]);
      if (rep && rep.builtin){ var got = rep.builtin(Array.prototype.slice.call(arguments, 0, arguments.length - 2)); return luaStr(got); }
      return '';
    });
    return { __multi: [res, n] };
  } });
  g.define('string', string);

  /* 数学补全 */
  math.set('random', { builtin: function(a){
    if (!a.length) return Math.random();
    if (a.length === 1) return 1 + Math.floor(Math.random() * a[0]);
    return a[0] + Math.floor(Math.random() * (a[1] - a[0] + 1));
  } });
  math.set('randomseed', { builtin: function(){ return null; } });
  math.set('huge', Infinity);
  math.set('fmod', { builtin: function(a){ return a[0] % a[1]; } });
  math.set('modf', { builtin: function(a){ var i = Math.trunc(a[0]); return { __multi: [i, a[0] - i] }; } });
  math.set('log', { builtin: function(a){ return a[1] === undefined ? Math.log(a[0]) : Math.log(a[0]) / Math.log(a[1]); } });
  math.set('exp', { builtin: function(a){ return Math.exp(a[0]); } });
  math.set('pow', { builtin: function(a){ return Math.pow(a[0], a[1]); } });
  math.set('sin', { builtin: function(a){ return Math.sin(a[0]); } });
  math.set('cos', { builtin: function(a){ return Math.cos(a[0]); } });
  math.set('tan', { builtin: function(a){ return Math.tan(a[0]); } });

  /* table 补全 */
  table.set('getn', { builtin: function(a){ return a[0].arr.length; } });
  table.set('unpack', { builtin: function(a){ return { __multi: a[0].arr.slice() }; } });
  table.set('pack', { builtin: function(a){ var t = new Tbl(); a.forEach(function(v){ t.arr.push(v); }); return t; } });

  /* os / io */
  var os = new Tbl();
  os.set('time', { builtin: function(){ return Math.floor(Date.now() / 1000); } });
  os.set('clock', { builtin: function(){ return 0.001 * (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()); } });
  os.set('date', { builtin: function(a){
    var f = a[0] === undefined ? '%c' : String(a[0]);
    var d = a[1] === undefined ? new Date() : new Date(a[1] * 1000);
    var pad = function(n){ return (n < 10 ? '0' : '') + n; };
    return f.replace(/%[YmdHMSjaAbBc]/g, function(m){
      switch (m){
        case '%Y': return String(d.getFullYear());
        case '%m': return pad(d.getMonth() + 1);
        case '%d': return pad(d.getDate());
        case '%H': return pad(d.getHours());
        case '%M': return pad(d.getMinutes());
        case '%S': return pad(d.getSeconds());
        case '%c': return d.toString();
        case '%a': return d.toDateString().slice(0, 3);
        case '%A': return d.toDateString().slice(0, 3);
        case '%b': return d.toDateString().slice(4, 7);
        case '%B': return d.toDateString().slice(4, 7);
        case '%j': return String(Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000));
      }
      return m;
    });
  } });
  g.define('os', os);

  var io = new Tbl();
  io.set('write', { builtin: function(a){ ip.out.push(a.map(luaStr).join('')); return null; } });
  io.set('read', { builtin: function(a){
    var fmt = a[0] === undefined ? '*l' : String(a[0]);
    if (fmt === '*a'){ var rest = L_LINES.slice(L_LC).join('\n'); L_LC = L_LINES.length; return rest; }
    if (fmt === '*n'){ var ln = luaReadLine(0); var m = /-?\d+(\.\d+)?/.exec(ln); return m ? Number(m[0]) : null; }
    return luaReadLine(0);
  } });
  io.set('lines', { builtin: function(){ return { __lines: true }; } });
  g.define('io', io);

  g.define('select', { builtin: function(a){ return a.length > 2 ? a.slice(2) : a.length - 1; } });
  g.define('rawlen', { builtin: function(a){ return a[0] instanceof Tbl ? a[0].arr.length : String(a[0]).length; } });
}

/* ---------------- 入口 ---------------- */
function run(src, meta){
  luaSetStdin((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
  var out = [], err = null, varsOut = {};
  var ip = new Interp();
  ip.out = out;
  Setup(ip);
  try {
    var ts = tokenize(src);
    var p = new P(ts);
    var prog = p.chunk(null);
    ip.execBlock(prog, ip.globals);
  } catch (e){
    if (e && e.lua) err = { msg: e.message, ln: e.ln || 0 };
    else if (e instanceof ReturnSig) { /* 顶层 return */ }
    else err = { msg: String(e && e.message || e), ln: 0 };
  }
  Object.keys(ip.globals.v).forEach(function(k){
    var v = ip.globals.v[k];
    if (v && (v.builtin || v.__fn)) return;
    if (v instanceof Tbl){ varsOut[k] = '{table n=' + v.len() + '}'; return; }
    varsOut[k] = luaStr(v);
  });
  return { out: out, err: err, vars: varsOut, steps: ip.ops };
}

return { run: run, lang: 'lua' };
})();
