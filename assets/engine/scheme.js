/* ============================================================
   Scheme (Lisp) 子集解释器
   覆盖：define / lambda / if / let / begin / cond / quote、
        + - * /、比较、cons/car/cdr/list/null?/length/append、
        map/filter/reduce、display/newline
   ============================================================ */
var SCM = (function(){
'use strict';

function SErr(msg){ var e = new Error(msg); e.scm = true; return e; }

function tokenize(src){
  var s = String(src), i = 0, n = s.length, ts = [];
  while (i < n){
    var c = s[i];
    if (/\s/.test(c)){ i++; continue; }
    if (c === ';'){ while (i < n && s[i] !== '\n') i++; continue; }
    if (c === '(' || c === ')'){ ts.push(c); i++; continue; }
    if (c === "'"){ ts.push("'"); i++; continue; }
    if (c === '"'){
      var j = i + 1, b = '';
      while (j < n && s[j] !== '"'){ if (s[j] === '\\'){ b += s[j+1]; j += 2; } else b += s[j++]; }
      ts.push({ s: b }); i = j + 1; continue;
    }
    var j2 = i;
    while (j2 < n && !/[\s()]/.test(s[j2])) j2++;
    ts.push(s.slice(i, j2));
    i = j2;
  }
  return ts;
}

function read(ts, pos){
  var t = ts[pos.i++];
  if (t === undefined) throw SErr('表达式不完整');
  if (t === '('){
    var list = [];
    while (ts[pos.i] !== ')'){
      if (pos.i >= ts.length) throw SErr('缺少右括号');
      list.push(read(ts, pos));
    }
    pos.i++;
    return list;
  }
  if (t === ')') throw SErr('多余的右括号');
  if (t === "'") return [{ sym: 'quote' }, read(ts, pos)];
  if (typeof t === 'object') return t.s;
  if (/^-?\d+(\.\d+)?$/.test(t)) return parseFloat(t);
  if (t === '#t') return true;
  if (t === '#f') return false;
  return { sym: t };
}

function parseAll(src){
  var ts = tokenize(src), pos = { i: 0 }, out = [];
  while (pos.i < ts.length) out.push(read(ts, pos));
  return out;
}

function Env(parent, vars){
  this.v = Object.create(null);
  this.parent = parent || null;
  if (vars) for (var k in vars) this.v[k] = vars[k];
}
Env.prototype.get = function(n){
  var e = this;
  while (e){
    if (n in e.v) return e.v[n];
    e = e.parent;
  }
  throw SErr('未定义的符号「' + n + '」');
};
Env.prototype.set = function(n, v){
  var e = this;
  while (e){
    if (n in e.v){ e.v[n] = v; return; }
    e = e.parent;
  }
  this.v[n] = v;
};

function isSym(x){ return x && typeof x === 'object' && x.sym !== undefined; }

function listToStr(x){
  if (x === null || x === undefined) return '()';
  if (Array.isArray(x)) return '(' + x.map(listToStr).join(' ') + ')';
  if (typeof x === 'string') return '"' + x + '"';
  if (x === true) return '#t';
  if (x === false) return '#f';
  if (isSym(x)) return x.sym;
  return String(x);
}

function SInterp(){
  this.out = [];
  this.ops = 0;
  this.limit = 2000000;
  this.global = new Env(null);
  this.install();
}

SInterp.prototype.install = function(){
  var g = this.global, self = this;
  function fn(name, f){ g.v[name] = { bi: f, name: name }; }
  function arith(op){
    return function(args){
      var nums = args.map(function(a){ return self.num(a); });
      if (op === '-') return nums.length === 1 ? -nums[0] : nums.reduce(function(a, b){ return a - b; });
      if (op === '/') return nums.length === 1 ? 1 / nums[0] : nums.reduce(function(a, b){ return a / b; });
      if (op === '+') return nums.reduce(function(a, b){ return a + b; }, 0);
      return nums.reduce(function(a, b){ return a * b; });
    };
  }
  fn('+', arith('+')); fn('-', arith('-')); fn('*', arith('*')); fn('/', arith('/'));
  fn('=', function(a){ return cmpv(a[0], a[1]) === 0; });
  fn('<', function(a){ return cmpv(a[0], a[1]) < 0; });
  fn('>', function(a){ return cmpv(a[0], a[1]) > 0; });
  fn('<=', function(a){ return cmpv(a[0], a[1]) <= 0; });
  fn('>=', function(a){ return cmpv(a[0], a[1]) >= 0; });
  fn('cons', function(a){ return [a[0]].concat(a[1] || []); });
  fn('car', function(a){ return (a[0] || [])[0]; });
  fn('cdr', function(a){ return (a[0] || []).slice(1); });
  fn('list', function(a){ return a.slice(); });
  fn('null?', function(a){ return Array.isArray(a[0]) && a[0].length === 0 || a[0] === null; });
  fn('pair?', function(a){ return Array.isArray(a[0]) && a[0].length > 0; });
  fn('length', function(a){ return (a[0] || []).length; });
  fn('append', function(a){ return a.reduce(function(x, y){ return x.concat(y); }, []); });
  fn('not', function(a){ return !truthy(a[0]); });
  fn('display', function(a){ self.out.push(typeof a[0] === 'string' ? a[0] : listToStr(a[0])); return null; });
  fn('string-append', function(a){ return a.map(String).join(''); });
  fn('string-length', function(a){ return String(a[0]).length; });
  fn('substring', function(a){ return String(a[0]).slice(a[1], a[2] === undefined ? undefined : a[2]); });
  fn('string->number', function(a){ var n = Number(a[0]); return isNaN(n) ? false : n; });
  fn('number->string', function(a){ return String(a[0]); });
  fn('string=?', function(a){ return String(a[0]) === String(a[1]); });
  fn('string<?', function(a){ return String(a[0]) < String(a[1]); });
  fn('string->list', function(a){ return String(a[0]).split(''); });
  fn('list->string', function(a){ return (a[0] || []).join(''); });
  fn('abs', function(a){ return Math.abs(a[0]); });
  fn('max', function(a){ return Math.max.apply(null, a); });
  fn('min', function(a){ return Math.min.apply(null, a); });
  fn('modulo', function(a){ return a[0] % a[1]; });
  fn('quotient', function(a){ return Math.trunc(a[0] / a[1]); });
  fn('remainder', function(a){ return a[0] % a[1]; });
  fn('expt', function(a){ return Math.pow(a[0], a[1]); });
  fn('sqrt', function(a){ return Math.sqrt(a[0]); });
  fn('zero?', function(a){ return a[0] === 0; });
  fn('even?', function(a){ return a[0] % 2 === 0; });
  fn('odd?', function(a){ return Math.abs(a[0] % 2) === 1; });
  fn('reverse', function(a){ return (a[0] || []).slice().reverse(); });
  fn('list-ref', function(a){ return (a[0] || [])[a[1]]; });
  fn('map', function(a){
    var f = a[0], xs = a[1] || [], r = [];
    for (var i = 0; i < xs.length; i++) r.push(self.apply(f, [xs[i]]));
    return r;
  });
  fn('filter', function(a){
    var f = a[0], xs = a[1] || [], r = [];
    for (var i = 0; i < xs.length; i++) if (truthy(self.apply(f, [xs[i]]))) r.push(xs[i]);
    return r;
  });
  fn('apply', function(a){ return self.apply(a[0], a[1] || []); });
  fn('newline', function(){ self.out.push('\n'); return null; });
  fn('+1', function(a){ return self.num(a[0]) + 1; });
  fn('map', function(a){ var f = a[0], l = a[1] || []; return l.map(function(x){ return self.apply(f, [x]); }); });
  fn('filter', function(a){ var f = a[0], l = a[1] || []; return l.filter(function(x){ return truthy(self.apply(f, [x])); }); });
  fn('reduce', function(a){ var f = a[0], init = a[1], l = a[2] || []; return l.reduce(function(acc, x){ return self.apply(f, [acc, x]); }, init); });
  fn('apply', function(a){ return self.apply(a[0], a[1] || []); });
  fn('abs', function(a){ return Math.abs(self.num(a[0])); });
};

SInterp.prototype.num = function(v){
  if (typeof v === 'number') return v;
  if (v === true) return 1;
  if (v === false) return 0;
  throw SErr('需要数字，这里是 ' + listToStr(v));
};

SInterp.prototype.tick = function(){
  if (++this.ops > this.limit) throw SErr('执行步数超过上限（可能是死循环）');
};

SInterp.prototype.eval = function(x, env){
  this.tick();
  if (typeof x === 'number' || typeof x === 'string' || typeof x === 'boolean') return x;
  if (isSym(x)) return env.get(x.sym);
  if (!Array.isArray(x)) return x;
  if (x.length === 0) return [];
  var head = x[0];
  var self = this;

  if (isSym(head)){
    switch (head.sym){
      case 'quote': return x[1];
      case 'if': {
        var c = this.eval(x[1], env);
        return truthy(c) ? this.eval(x[2], env) : (x.length > 3 ? this.eval(x[3], env) : null);
      }
      case 'define': {
        if (Array.isArray(x[1])){       // (define (f a b) body...)
          var name = x[1][0].sym, params = x[1].slice(1).map(function(p){ return p.sym; });
          env.v[name] = { closure: { params: params, body: x.slice(2), env: env } };
          return null;
        }
        var v = this.eval(x[2], env);
        env.v[x[1].sym] = v;
        return null;
      }
      case 'lambda':
        return { closure: { params: x[1].map(function(p){ return p.sym; }), body: x.slice(2), env: env } };
      case 'let': {
        var ix = 1, nm = null;
        if (isSym(x[1])){ nm = x[1].sym; ix = 2; }
        var bind = x[ix] || [];
        if (nm){
          var lenv = new Env(env);
          var proc = { closure: { params: bind.map(function(b){ return b[0].sym; }), body: x.slice(ix + 1), env: lenv } };
          lenv.v[nm] = proc;
          var argv = bind.map(function(b){ return self.eval(b[1], env); });
          return self.apply(proc, argv);
        }
        var local = new Env(env);
        bind.forEach(function(b){ local.v[b[0].sym] = self.eval(b[1], env); });
        var out = null;
        for (var i = ix + 1; i < x.length; i++) out = self.eval(x[i], local);
        return out;
      }
      case 'let*': {
        var local2 = new Env(env);
        (x[1] || []).forEach(function(b){ local2.v[b[0].sym] = self.eval(b[1], local2); });
        var out2 = null;
        for (var i2 = 2; i2 < x.length; i2++) out2 = self.eval(x[i2], local2);
        return out2;
      }
      case 'set!': {
        var name3 = x[1].sym, cur = env;
        while (cur){ if (name3 in cur.v){ cur.v[name3] = self.eval(x[2], env); return null; } cur = cur.parent; }
        throw SErr('set! 未定义的变量「' + name3 + '」');
      }
      case 'begin': {
        var o = null;
        for (var j = 1; j < x.length; j++) o = this.eval(x[j], env);
        return o;
      }
      case 'cond': {
        for (var k = 1; k < x.length; k++){
          var clause = x[k];
          if (isSym(clause[0]) && clause[0].sym === 'else') return this.evalSeq(clause.slice(1), env);
          if (truthy(this.eval(clause[0], env))) return this.evalSeq(clause.slice(1), env);
        }
        return null;
      }
      case 'and': {
        var a = true;
        for (var m = 1; m < x.length; m++){ a = this.eval(x[m], env); if (!truthy(a)) return false; }
        return a;
      }
      case 'or': {
        for (var n2 = 1; n2 < x.length; n2++){ var v2 = this.eval(x[n2], env); if (truthy(v2)) return v2; }
        return false;
      }
      case 'set!': {
        var nv = this.eval(x[2], env);
        env.set(x[1].sym, nv);
        return nv;
      }
    }
  }
  var f = this.eval(head, env);
  var args = x.slice(1).map(function(a){ return self.eval(a, env); });
  return this.apply(f, args);
};

SInterp.prototype.evalSeq = function(list, env){
  var o = null;
  for (var i = 0; i < list.length; i++) o = this.eval(list[i], env);
  return o;
};

SInterp.prototype.apply = function(f, args){
  if (f && f.bi) return f.bi(args);
  if (f && f.closure){
    var local = new Env(f.closure.env);
    f.closure.params.forEach(function(p, i){ local.v[p] = args[i]; });
    return this.evalSeq(f.closure.body, local);
  }
  throw SErr('不是可调用的值：' + listToStr(f));
};

function truthy(v){
  if (v === false) return false;
  if (v === null || v === undefined) return false;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

function cmpv(a, b){
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  var sa = String(listToStr(a)), sb = String(listToStr(b));
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function run(src){
  var out = [], err = null, vars = {};
  var ip = new SInterp();
  ip.out = out;
  try {
    var forms = parseAll(src);
    forms.forEach(function(f){ ip.eval(f, ip.global); });
  } catch (e){
    if (e && e.scm) err = { msg: e.message, ln: 0 };
    else err = { msg: String(e && e.message || e), ln: 0 };
  }
  Object.keys(ip.global.v).forEach(function(k){
    var v = ip.global.v[k];
    if (v && (v.bi || v.closure)) return;
    vars[k] = listToStr(v);
  });
  return { out: [out.join('')], err: err, vars: vars, steps: ip.ops };
}

return { run: run, lang: 'scheme' };
})();
