/* ============================================================
   Go 子集：func / var / := / for(3 种) / if / fmt.Println / slice
   ============================================================ */
var GO = (function(){
  'use strict';
  function GErr(m, ln){ var e = new Error(m); e.ln = ln || 0; return e; }

  var OPS = [':=', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%='];
  var PUNCT = '+-*/%<>=!&|^(){},;.:[]';
  var KW = { func:1, var:1, if:1, else:1, for:1, return:1, range:1, import:1, package:1, type:1, struct:1, const:1, break:1, continue:1, true:1, false:1, nil:1, map:1, switch:1, case:1, default:1, defer:1 };

  function tokenize(src){
    var ts = [], i = 0, ln = 1, n = src.length;
    while (i < n){
      var c = src[i];
      if (c === '\n'){ ln++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r'){ i++; continue; }
      if (c === '/' && src[i+1] === '/'){ while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i+1] === '*'){ i += 2; while (i < n && !(src[i] === '*' && src[i+1] === '/')){ if (src[i] === '\n') ln++; i++; } i += 2; continue; }
      if (c === '"' || c === '`'){
        var q = c, s = '';
        i++;
        while (i < n && src[i] !== q){
          if (src[i] === '\\' && q === '"'){
            var e = src[i+1];
            s += e === 'n' ? '\n' : e === 't' ? '\t' : e === '"' ? '"' : e === '\\' ? '\\' : e;
            i += 2; continue;
          }
          s += src[i]; i++;
        }
        i++;
        ts.push({ k: 'str', v: s, ln: ln }); continue;
      }
      if (/[0-9]/.test(c)){
        var num = '';
        while (i < n && /[0-9._xXa-fA-F]/.test(src[i])){ num += src[i]; i++; }
        ts.push({ k: 'num', v: parseFloat(num.replace(/_/g, '')), ln: ln }); continue;
      }
      if (/[A-Za-z_]/.test(c)){
        var w = '';
        while (i < n && /[A-Za-z0-9_]/.test(src[i])){ w += src[i]; i++; }
        ts.push({ k: KW[w] ? 'kw' : 'id', v: w, ln: ln }); continue;
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++){ if (src.substr(i, OPS[k].length) === OPS[k]){ op = OPS[k]; break; } }
      if (!op && PUNCT.indexOf(c) >= 0) op = c;
      if (!op) throw GErr('无法识别的字符「' + c + '」', ln);
      ts.push({ k: 'op', v: op, ln: ln }); i += op.length;
    }
    ts.push({ k: 'eof', v: '<eof>', ln: ln });
    return ts;
  }

  function Parser(ts){ this.t = ts; this.i = 0; }
  Parser.prototype.p = function(){ return this.t[this.i]; };
  Parser.prototype.is = function(v){ var x = this.p(); return (x.k === 'op' || x.k === 'kw') && x.v === v; };
  Parser.prototype.eat = function(v){
    if (this.is(v)){ this.i++; return true; }
    return false;
  };
  Parser.prototype.need = function(v){
    if (!this.eat(v)) throw GErr('这里应该是「' + v + '」，实际是「' + this.p().v + '」', this.p().ln);
  };
  Parser.prototype.id = function(){
    var x = this.p();
    if (x.k !== 'id') throw GErr('这里应该是标识符，实际是「' + x.v + '」', x.ln);
    this.i++; return x.v;
  };

  Parser.prototype.program = function(){
    var funcs = {}, globals = [], types = {}, methods = {};
    while (this.p().k !== 'eof'){
      if (this.is('package') || this.is('import')){
        this.i++;
        while (this.p().k !== 'eof' && !this.is('func') && !this.is('var') && !this.is('type') && this.p().ln === this.t[this.i-1].ln) this.i++;
        continue;
      }
      if (this.is('type')){
        this.i++;
        if (this.p().k === 'id'){
          var tn = this.id();
          if (this.is('struct')){
            this.i++; this.need('{');
            var flds = [];
            while (!this.is('}')){
              if (this.p().k === 'id'){
                var fn2 = this.id();
                while (this.eat(',')){ if (this.p().k === 'id'){ flds.push(fn2); fn2 = this.id(); } }
                flds.push(fn2);
                if (this.is('*')) this.i++;
                if (this.p().k === 'id') this.i++;
                if (this.is('[')){ this.i++; this.expr(); this.need(']'); if (this.p().k === 'id') this.i++; }
              } else this.i++;
              this.eat(';');
            }
            this.need('}');
            types[tn] = flds;
            continue;
          }
        }
        while (this.p().k !== 'eof' && !this.is('func') && !this.is('var') && this.p().ln === this.t[this.i-1].ln) this.i++;
        continue;
      }
      if (this.is('func')){
        this.i++;
        if (this.is('(')){
          this.i++;
          var rname = this.id();
          var rtype = '';
          if (this.is('*')) this.i++;
          if (this.p().k === 'id') rtype = this.id();
          this.need(')');
          var mname = this.id();
          this.need('(');
          var mps = [];
          while (!this.is(')')){
            var mpn = this.id();
            while (this.is('*')) this.i++;
            if (this.p().k === 'id') this.i++;
            if (this.is('[')){ this.i++; this.need(']'); if (this.p().k === 'id') this.i++; }
            mps.push(mpn);
            if (!this.eat(',')) break;
          }
          this.need(')');
          if (this.p().k === 'id' || this.is('*') || this.is('[')){
            if (this.is('*')) this.i++;
            if (this.p().k === 'id') this.i++;
            if (this.is('[')){ this.i++; this.need(']'); if (this.p().k === 'id') this.i++; }
          }
          var mbody = this.block();
          methods[rtype] = methods[rtype] || {};
          methods[rtype][mname] = { params: mps, body: mbody, recv: rname };
          continue;
        }
        var name = this.id();
        this.need('(');
        var params = [];
        while (!this.is(')')){
          var pname = this.id();
          var ptype = '';
          while (this.is('*')) this.i++;
          if (this.is('[')){ this.i++; this.need(']'); }
          if (this.p().k === 'id' && !this.is(',')) ptype = this.id();
          params.push(pname);
          if (!this.eat(',')) break;
        }
        this.need(')');
        if (this.is('*')) this.i++;
        if (this.p().k === 'id'){ this.i++; }
        if (this.is('[')){ this.i++; this.need(']'); if (this.p().k === 'id') this.i++; }
        if (this.is('func')){
          this.i++;
          if (this.is('(')){ var dep = 0; do { if (this.is('(')) dep++; if (this.is(')')) dep--; this.i++; } while (dep > 0 && this.p().k !== 'eof'); }
          if (this.p().k === 'id') this.i++;
          if (this.is('(')){ var dep2 = 0; do { if (this.is('(')) dep2++; if (this.is(')')) dep2--; this.i++; } while (dep2 > 0 && this.p().k !== 'eof'); }
        }
        var body = this.block();
        funcs[name] = { params: params, body: body };
        continue;
      }
      if (this.is('var')){
        this.i++;
        var vname = this.id();
        if (this.p().k === 'id') this.i++;
        var init = null;
        if (this.eat('=')) init = this.expr();
        this.eat(';');
        globals.push({ name: vname, init: init });
        continue;
      }
      throw GErr('顶层只支持 func / var 声明，遇到「' + this.p().v + '」', this.p().ln);
    }
    return { funcs: funcs, globals: globals, types: types, methods: methods };
  };

  Parser.prototype.block = function(){
    this.need('{');
    var list = [];
    while (!this.is('}')){
      if (this.p().k === 'eof') throw GErr('缺少 }', this.p().ln);
      list.push(this.stmt());
    }
    this.need('}');
    return list;
  };

  Parser.prototype.stmt = function(){
    var ln = this.p().ln;
    if (this.is(';')){ this.i++; return { k: 'empty', ln: ln }; }
    if (this.is('switch')){
      this.i++;
      var sx = null;
      if (!this.is('{')) sx = this.expr();
      this.need('{');
      var cases = [];
      while (!this.is('}')){
        if (this.is('case')){
          this.i++;
          var cv = this.expr();
          if (this.is(',')){ while (this.eat(',')) this.expr(); }
          this.need(':'); cases.push({ val: cv, body: [] }); continue;
        }
        if (this.is('default')){ this.i++; this.need(':'); cases.push({ val: null, body: [] }); continue; }
        if (!cases.length) throw GErr('switch 里 case 之前不能写语句', this.p().ln);
        cases[cases.length-1].body.push(this.stmt());
      }
      this.need('}');
      return { k: 'switch', e: sx, cases: cases, ln: ln };
    }
    if (this.is('defer')){ this.i++; var de = this.expr(); this.eat(';'); return { k: 'defer', e: de, ln: ln }; }
    if (this.is('var')){
      this.i++;
      var n1 = this.id();
      if (this.p().k === 'id') this.i++;
      var init1 = null;
      if (this.eat('=')) init1 = this.expr();
      this.eat(';');
      return { k: 'var', name: n1, init: init1, ln: ln };
    }
    if (this.is('if')){
      this.i++;
      var cond = this.expr();
      var thenB = this.block();
      var elseB = null;
      if (this.eat('else')){
        if (this.is('if')) elseB = [this.stmt()];
        else elseB = this.block();
      }
      return { k: 'if', cond: cond, then: thenB, els: elseB, ln: ln };
    }
    if (this.is('for')) return this.forStmt();
    if (this.is('return')){
      this.i++;
      var rv = this.is('}') ? null : this.expr();
      this.eat(';');
      return { k: 'return', val: rv, ln: ln };
    }
    if (this.is('break') || this.is('continue')){
      var kw = this.p().v; this.i++; this.eat(';');
      return { k: kw, ln: ln };
    }
    var s = this.simpleStmt();
    this.eat(';');
    return s;
  };

  Parser.prototype.simpleStmt = function(){
    var ln = this.p().ln;
    var e = this.expr();
    if (this.is(':=') || this.is('=') || this.is('+=') || this.is('-=') || this.is('*=') || this.is('/=') || this.is('%=')){
      var op = this.p().v; this.i++;
      var val = this.expr();
      return { k: 'assign', target: e, op: op, val: val, ln: ln };
    }
    if (this.is('++') || this.is('--')){
      var io = this.p().v; this.i++;
      return { k: 'incdec', target: e, op: io, ln: ln };
    }
    return { k: 'expr', expr: e, ln: ln };
  };

  Parser.prototype.forStmt = function(){
    var ln = this.p().ln;
    this.i++; // for
    if (this.is('{')) return { k: 'forEver', body: this.block(), ln: ln };

    // range 形式：for [k,] v := range xs {
    var save = this.i;
    var okRange = false, names = [];
    if (this.p().k === 'id'){
      names.push(this.p().v);
      try {
        this.i++;
        if (this.eat(',')){ names.push(this.id()); }
        if (this.eat(':=') && this.is('range')){
          this.i++;
          var src = this.expr();
          okRange = true;
          var body = this.block();
          return { k: 'forRange', names: names, src: src, body: body, ln: ln };
        }
      } catch (e){ /* 回退 */ }
    }
    this.i = save;

    var first = this.simpleStmt();
    if (this.is(';')){
      this.i++;
      var cond = this.is(';') ? null : this.expr();
      this.need(';');
      var post = this.is('{') ? null : this.simpleStmt();
      var b3 = this.block();
      return { k: 'for3', init: first, cond: cond, post: post, body: b3, ln: ln };
    }
    var bb = this.block();
    return { k: 'forWhile', cond: first.expr, body: bb, ln: ln };
  };

  // 表达式
  Parser.prototype.expr = function(){ return this.binary(1); };
  var PREC = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3, '+': 4, '-': 4, '*': 5, '/': 5, '%': 5 };
  Parser.prototype.binary = function(minp){
    var left = this.unary();
    for (;;){
      var p = this.p();
      var bp = (p.k === 'op') ? PREC[p.v] : 0;
      if (!bp || bp < minp) return left;
      this.i++;
      var right = this.binary(bp + 1);
      left = { k: 'bin', op: p.v, a: left, b: right, ln: p.ln };
    }
  };
  Parser.prototype.unary = function(){
    var p = this.p();
    if (p.k === 'op' && (p.v === '-' || p.v === '!' || p.v === '+')){
      this.i++;
      return { k: 'un', op: p.v, a: this.unary(), ln: p.ln };
    }
    if (this.is('&')){ this.i++; return { k: 'addr', e: this.unary(), ln: p.ln }; }
    if (this.is('*')){ this.i++; return { k: 'deref', e: this.unary(), ln: p.ln }; }
    return this.postfix();
  };
  Parser.prototype.postfix = function(){
    var e = this.primary();
    for (;;){
      if (this.eat('(')){
        var args = [];
        while (!this.is(')')){
          args.push(this.expr());
          if (!this.eat(',')) break;
        }
        this.need(')');
        e = { k: 'call', fn: e, args: args };
        continue;
      }
      if (this.eat('.')){
        var f = this.id();
        e = { k: 'sel', obj: e, name: f };
        continue;
      }
      if (this.eat('[')){
        var ix = this.expr();
        this.need(']');
        e = { k: 'idx', obj: e, ix: ix };
        continue;
      }
      return e;
    }
  };
  Parser.prototype.primary = function(){
    var p = this.p();
    if (p.k === 'num'){ this.i++; return { k: 'num', v: p.v }; }
    if (p.k === 'str'){ this.i++; return { k: 'str', v: p.v }; }
    if (p.k === 'kw'){
      if (p.v === 'func'){
        this.i++;
        var fp = [];
        this.need('(');
        while (!this.is(')')){
          var fpn = this.id();
          while (this.is('*')) this.i++;
          if (this.p().k === 'id' && !this.is(')')) this.i++;
          fp.push(fpn);
          if (!this.eat(',')) break;
        }
        this.need(')');
        if (this.p().k === 'id' || this.is('*') || this.is('[') || this.is('func')){ if (this.is('*')) this.i++; if (this.p().k === 'id') this.i++; }
        var fb = this.block();
        return { k: 'funclit', params: fp, body: fb };
      }
      if (p.v === 'map'){
        this.i++; this.need('[');
        this.expr(); this.need(']');
        if (this.p().k === 'id') this.i++;
        return this.mapLit();
      }
      if (p.v === 'true' || p.v === 'false'){ this.i++; return { k: 'bool', v: p.v === 'true' }; }
      if (p.v === 'nil'){ this.i++; return { k: 'nil' }; }
      throw GErr('表达式里不能出现「' + p.v + '」', p.ln);
    }
    if (p.k === 'id'){
      this.i++;
      if (this.is('{') && /^[A-Z]/.test(p.v)) return this.literal(p.v);
      return { k: 'name', name: p.v, ln: p.ln };
    }
    if (p.k === 'kw' && p.v === 'map'){
      this.i++; this.need('[');
      this.expr(); this.need(']');
      if (this.p().k === 'id') this.i++;
      return this.mapLit();
    }
    if (p.k === 'op' && p.v === '('){ this.i++; var e = this.expr(); this.need(')'); return e; }
    if (p.k === 'op' && p.v === '['){
      // slice 字面量 []int{1,2,3}
      this.i++; this.need(']');
      if (this.p().k === 'id') this.i++;
      if (this.is('{')) return this.composite();
      return { k: 'nil' };
    }
    throw GErr('无法解析的记号「' + p.v + '」', p.ln);
  };
  Parser.prototype.literal = function(tn){
    this.need('{');
    var items = [];
    while (!this.is('}')){
      if (this.p().k === 'id' && this.t[this.i+1] && this.t[this.i+1].v === ':'){
        var key = this.id(); this.need(':');
        items.push({ key: key, val: this.expr() });
      } else {
        items.push({ key: null, val: this.expr() });
      }
      if (!this.eat(',')) break;
    }
    this.need('}');
    return { k: 'structlit', type: tn, items: items };
  };

  Parser.prototype.mapLit = function(){
    this.need('{');
    var items = [];
    while (!this.is('}')){
      var k2 = this.expr(); this.need(':');
      var v2 = this.expr();
      items.push({ k: k2, v: v2 });
      if (!this.eat(',')) break;
    }
    this.need('}');
    return { k: 'maplit', items: items };
  };

  Parser.prototype.composite = function(){
    this.need('{');
    var items = [];
    while (!this.is('}')){
      items.push(this.expr());
      if (!this.eat(',')) break;
    }
    this.need('}');
    return { k: 'slice', items: items };
  };

  // ===== 执行 =====
  function Env(parent){ this.vars = Object.create(parent ? parent.vars : null); this.parent = parent || null; }
  Env.prototype.get = function(n){
    if (n in this.vars) return this.vars[n];
    throw GErr('未定义的变量「' + n + '」', 0);
  };
  Env.prototype.set = function(n, v){ this.vars[n] = v; };
  Env.prototype.owner = function(n){
    var e = this, H = Object.prototype.hasOwnProperty;
    while (e){ if (H.call(e.vars, n)) return e; e = e.parent; }
    return null;
  };
  Env.prototype.define = function(n, v){ this.vars[n] = v; };

  function BreakSig(){}
  function ContinueSig(){}
  function ReturnSig(v){ this.v = v; }

  function fmt(v){
    if (v === null || v === undefined) return '<nil>';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
    if (Array.isArray(v)) return '[' + v.map(fmt).join(' ') + ']';
    if (typeof v === 'object' && v.__fmt) return v.__fmt;
    return String(v);
  }
  function sprintf(f, args){
    var k = 0;
    return String(f).replace(/%([0-9.]*)([dsvftqx%])/g, function(_, w, t){
      if (t === '%') return '%';
      var v = args[k++];
      if (t === 'q') return '"' + String(v) + '"';
      if (t === 't') return v ? 'true' : 'false';
      if (t === 'f'){
        var d = /\.(\d)/.exec(w);
        return Number(v).toFixed(d ? +d[1] : 6);
      }
      return fmt(v);
    });
  }

  function run(src, meta){
    var ast = new Parser(tokenize(src)).program();
    var out = [], buf = '', steps = 0;
    var globals = new Env(null);

    (ast.globals || []).forEach(function(g){
      globals.define(g.name, g.init ? evalExpr(g.init, globals) : 0);
    });

    var fmtPkg = { __pkg: 'fmt' };

    var G_IN = String((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
    var G_LINES = G_IN.length ? G_IN.split(/\r?\n/) : [];
    var G_LC = 0;
    function gNextLine(){ if (G_LC >= G_LINES.length) throw GErr('输入已耗尽（在「输入」面板里补几行）', 0); return G_LINES[G_LC++]; }
    function gScanInto(targets, line){
      var toks = line.trim().length ? line.trim().split(/\s+/) : [];
      var allNums = toks.length && toks.every(function(t){ return /^-?\d+(\.\d+)?$/.test(t); });
      var ti = 0;
      var n = 0;
      targets.forEach(function(t){
        var v;
        if (allNums){v = toks[ti++]; v = v.indexOf('.') >= 0 ? Number(v) : parseInt(v, 10); }
        else { v = toks[ti++] || ''; }
        if (t && t.__ref){ t.__ref.env.set(t.__ref.name, v); n++; }
      });
      return n;
    }

    var curDefers = [];
    function runDefers(){
      while (curDefers.length){
        var d = curDefers.pop();
        try { callValue(d.e, d.args, d.env); } catch (err){ /* 忽略 defer 中的错误 */ }
      }
    }

    function callFn(name, args, env){
      var f = ast.funcs[name];
      if (!f){
        if (name === 'len'){ var a0 = args[0]; if (a0 && a0.__map) return Object.keys(a0.m).length; if (typeof a0 === 'string') return a0.length; return a0 && a0.length !== undefined ? a0.length : 0; }
        if (name === 'append'){ var a = args[0].slice(); for (var i = 1; i < args.length; i++) a.push(args[i]); return a; }
        if (name === 'cap') return args[0].length;
        if (name === 'string') return fmt(args[0]);
        if (name === 'int') return Math.trunc(Number(args[0])) || 0;
        if (name === 'float64') return new Number(Number(args[0]));
        if (name === 'make'){ var n = args[1] || 0, arr = []; for (var j = 0; j < n; j++) arr.push(0); return arr; }
        throw GErr('未定义的函数「' + name + '」', 0);
      }
      var e = new Env(globals);
      f.params.forEach(function(p, k){ e.define(p, args[k]); });
      var savedD = curDefers; curDefers = [];
      try { execBlock(f.body, e); }
      catch (sig){
        if (sig instanceof ReturnSig){ var rvv = sig.v; runDefers(); curDefers = savedD; return rvv; }
        curDefers = savedD; throw sig;
      }
      runDefers(); curDefers = savedD;
      return null;
    }

    function callValue(fnNode, args, env){
      if (fnNode.k !== 'name' && fnNode.k !== 'sel'){
        var fv = evalExpr(fnNode, env);
        if (fv && fv.__fn){
          var ce = new Env(fv.__fn.env || globals);
          fv.__fn.params.forEach(function(pp, kk){ ce.define(pp, args[kk]); });
          var savedD = curDefers; curDefers = [];
          try { execBlock(fv.__fn.body, ce); }
          catch (sig){ if (!(sig instanceof ReturnSig)){ curDefers = savedD; throw sig; } var rv0 = sig.v; runDefers(); curDefers = savedD; return rv0; }
          runDefers(); curDefers = savedD;
          return null;
        }
        throw GErr('这个值不可调用', 0);
      }
      if (fnNode.k === 'name'){
        var nvv = null;
        try { nvv = env.get(fnNode.name); } catch (e0){ nvv = null; }
        if (nvv && nvv.__fn){
          var ce2 = new Env(nvv.__fn.env || globals);
          nvv.__fn.params.forEach(function(pp2, kk2){ ce2.define(pp2, args[kk2]); });
          var savedD2 = curDefers; curDefers = [];
          try { execBlock(nvv.__fn.body, ce2); }
          catch (sig){ if (!(sig instanceof ReturnSig)){ curDefers = savedD2; throw sig; } var rv2 = sig.v; runDefers(); curDefers = savedD2; return rv2; }
          runDefers(); curDefers = savedD2;
          return null;
        }
        return callFn(fnNode.name, args, env);
      }
      if (fnNode.k === 'sel'){
        var obj = evalExpr(fnNode.obj, env);
        if (obj && obj.__struct){
          var mt = ast.methods[obj.__struct] && ast.methods[obj.__struct][fnNode.name];
          if (!mt) throw GErr('类型 ' + obj.__struct + ' 没有方法 ' + fnNode.name, 0);
          var me = new Env(globals);
          me.define(mt.recv, obj);
          mt.params.forEach(function(pp, kk){ me.define(pp, args[kk]); });
          try { execBlock(mt.body, me); }
          catch (sig){ if (sig instanceof ReturnSig) return sig.v; throw sig; }
          return null;
        }
        if (obj && obj.__map && fnNode.name === 'len') return Object.keys(obj.m).length;
        if (obj === fmtPkg){
          if (fnNode.name === 'Println'){ out.push(args.map(fmt).join(' ')); return null; }
          if (fnNode.name === 'Print'){ buf += args.map(fmt).join(' '); return null; }
          if (fnNode.name === 'Printf'){ buf += sprintf(args[0], args.slice(1)); return null; }
          if (fnNode.name === 'Sprintf'){ return sprintf(args[0], args.slice(1)); }
          if (fnNode.name === 'Scanln' || fnNode.name === 'Scan'){
            return gScanInto(args, gNextLine());
          }
          if (fnNode.name === 'Scanf'){
            var tf = String(args[0]), rest = args.slice(1);
            var vals = gNextLine().trim().split(/\s+/);
            var specs = tf.match(/%[dsf]/g) || [];
            var k0 = 0;
            specs.forEach(function(sp, idx){
              if (idx >= rest.length) return;
              var raw = vals[k0++];
              var vv = null;
              if (sp === '%d') vv = parseInt(raw, 10);
              else if (sp === '%f') vv = parseFloat(raw);
              else vv = raw || '';
              var tg = rest[idx];
              if (tg && tg.__ref) tg.__ref.env.set(tg.__ref.name, vv);
            });
            return rest.length;
          }
          throw GErr('fmt 没有 ' + fnNode.name, 0);
        }
        throw GErr('不支持的方法调用', 0);
      }
      throw GErr('这个值不可调用', 0);
    }

    function evalExpr(n, env){
      switch (n.k){
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'nil': return null;
        case 'name':
          if (n.name === 'fmt') return fmtPkg;
          if (n.name === 'true') return true;
          if (n.name === 'false') return false;
          return env.get(n.name);
        case 'slice': return n.items.map(function(x){ return evalExpr(x, env); });
        case 'funclit': return { __fn: { params: n.params, body: n.body, env: env } };
        case 'addr': {
          if (n.e.k !== 'name') throw GErr('& 只能用于变量', n.ln);
          return { __ref: { env: env, name: n.e.name } };
        }
        case 'deref': {
          var dv = evalExpr(n.e, env);
          if (dv && dv.__ref) return dv.__ref.env.get(dv.__ref.name);
          throw GErr('解引用需要指针', n.ln);
        }
        case 'structlit': {
          var obj = { __struct: n.type, __fmt: n.type + '{' };
          var flds = ast.types[n.type] || [];
          var pos = 0;
          n.items.forEach(function(it){
            var key = it.key || flds[pos++];
            obj[key] = evalExpr(it.val, env);
          });
          obj.__fmt += Object.keys(obj).filter(function(kk){ return kk.indexOf('__') !== 0; }).map(function(kk){ return kk + ':' + fmt(obj[kk]); }).join(' ') + '}';
          return obj;
        }
        case 'maplit': {
          var mm = { __map: 1, m: {} };
          n.items.forEach(function(it){ mm.m[evalExpr(it.k, env)] = evalExpr(it.v, env); });
          return mm;
        }
        case 'un':
          if (n.op === '-') return -Number(evalExpr(n.a, env));
          if (n.op === '!') return !truthy(evalExpr(n.a, env));
          return Number(evalExpr(n.a, env));
        case 'bin': {
          var a = evalExpr(n.a, env), b = evalExpr(n.b, env);
          switch (n.op){
            case '+': return (typeof a === 'string' || typeof b === 'string') ? fmt(a) + fmt(b) : Number(a) + Number(b);
            case '-': return a - b;
            case '*': return a * b;
            case '/':
              if (b === 0) throw GErr('整数除 0', n.ln);
              return Number.isInteger(a) && Number.isInteger(b) ? Math.trunc(a / b) : a / b;
            case '%': if (b === 0) throw GErr('取模 0', n.ln); return a % b;
            case '==': return eq(a, b);
            case '!=': return !eq(a, b);
            case '<': return a < b;
            case '<=': return a <= b;
            case '>': return a > b;
            case '>=': return a >= b;
            case '&&': return truthy(a) && truthy(b);
            case '||': return truthy(a) || truthy(b);
          }
          throw GErr('未知运算符 ' + n.op, n.ln);
        }
        case 'call': return callValue(n.fn, n.args.map(function(x){ return evalExpr(x, env); }), env);
        case 'idx': {
          var o = evalExpr(n.obj, env), ix = evalExpr(n.ix, env);
          if (o && o.__map) return (ix in o.m) ? o.m[ix] : 0;
          if (typeof o === 'string'){ if (ix < 0 || ix >= o.length) throw GErr('下标越界 ' + ix, n.ln); return o.charAt(ix); }
          if (!Array.isArray(o)) throw GErr('这个值不能取下标', n.ln);
          if (ix < 0 || ix >= o.length) throw GErr('下标越界 ' + ix, n.ln);
          return o[ix];
        }
        case 'sel': {
          var so = evalExpr(n.obj, env);
          if (so && so.__struct){ return so[n.name]; }
          if (so && so.__pkg) throw GErr('包成员不能直接取值：' + n.name, n.ln);
          throw GErr('不支持的字段「' + n.name + '」', n.ln);
        }
      }
      throw GErr('无法求值 ' + n.k, n.ln);
    }

    function assignTarget(t, val, env, op){
      if (t.k === 'name'){
        var own = env.owner(t.name);
        if (op === ':='){
          if (own && env.parent) own.vars[t.name] = val;
          else if (own && !env.parent) own.vars[t.name] = val;
          else env.define(t.name, val);
          return val;
        }
        if (op === '='){
          if (own) own.vars[t.name] = val; else env.define(t.name, val);
          return val;
        }
        var cur = own ? own.vars[t.name] : 0;
        var nv = applyOp(op, cur, val, 0);
        if (own) own.vars[t.name] = nv; else env.define(t.name, nv);
        return nv;
      }
      if (t.k === 'idx'){
        var o = evalExpr(t.obj, env), ix = evalExpr(t.ix, env);
        if (o && o.__map){ o.m[ix] = op === '=' ? val : applyOp(op, o.m[ix] === undefined ? 0 : o.m[ix], val, 0); return o.m[ix]; }
        if (!Array.isArray(o)) throw GErr('这个值不能赋值下标', 0);
        o[ix] = op === '=' ? val : applyOp(op, o[ix], val, 0);
        return o[ix];
      }
      if (t.k === 'deref'){
        var dv2 = evalExpr(t.e, env);
        if (dv2 && dv2.__ref){
          var own2 = dv2.__ref.env.owner(dv2.__ref.name) || dv2.__ref.env;
          own2.set(dv2.__ref.name, val);
          return val;
        }
      }
      if (t.k === 'sel'){
        var so = evalExpr(t.obj, env);
        if (so && so.__struct){ so[t.name] = val; return val; }
      }
      throw GErr('不能给这个表达式赋值', 0);
    }
    function applyOp(op, a, b, ln){
      switch (op){
        case '+=': return (typeof a === 'string') ? a + fmt(b) : Number(a) + Number(b);
        case '-=': return a - b;
        case '*=': return a * b;
        case '/=': return Math.trunc(a / b);
        case '%=': return a % b;
      }
      throw GErr('未知赋值运算 ' + op, ln);
    }

    function execBlock(list, env){
      for (var i = 0; i < list.length; i++) execStmt(list[i], env);
    }

    function execStmt(s, env){
      if (++steps > 5000000) throw GErr('步数超限（可能死循环）', s.ln);
      switch (s.k){
        case 'empty': return;
        case 'defer': {
          var dc = s.e;
          if (dc.k === 'call'){
            curDefers.push({ e: dc.fn, args: dc.args.map(function(a2){ return evalExpr(a2, env); }), env: env });
            return;
          }
          throw GErr('defer 只支持函数调用', s.ln);
        }
        case 'switch': {
          var sv = s.e ? evalExpr(s.e, env) : true;
          var hitI = -1, defI = -1;
          for (var ci2 = 0; ci2 < s.cases.length; ci2++){
            if (s.cases[ci2].val === null) defI = ci2;
            else if (hitI < 0 && eq(sv, evalExpr(s.cases[ci2].val, env))) hitI = ci2;
          }
          var st2 = hitI >= 0 ? hitI : defI;
          if (st2 < 0) return;
          try { execBlock(s.cases[st2].body, new Env(env)); }
          catch (sig){ if (!(sig instanceof BreakSig)) throw sig; }
          return;
        }
        case 'var': env.define(s.name, s.init ? evalExpr(s.init, env) : 0); return;
        case 'expr': evalExpr(s.expr, env); return;
        case 'assign': assignTarget(s.target, evalExpr(s.val, env), env, s.op); return;
        case 'incdec': {
          var cur = evalExpr(s.target, env) + (s.op === '++' ? 1 : -1);
          assignTarget(s.target, cur, env, '=');
          return;
        }
        case 'if':
          if (truthy(evalExpr(s.cond, env))) execBlock(s.then, new Env(env));
          else if (s.els) execBlock(s.els, new Env(env));
          return;
        case 'forWhile':
          while (truthy(evalExpr(s.cond, env))){
            if (++steps > 5000000) throw GErr('步数超限', s.ln);
            try { execBlock(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        case 'for3': {
          var e3 = new Env(env);
          if (s.init) execStmt(s.init, e3);
          while (!s.cond || truthy(evalExpr(s.cond, e3))){
            if (++steps > 5000000) throw GErr('步数超限', s.ln);
            var stop = false;
            try { execBlock(s.body, new Env(e3)); }
            catch (sig){ if (sig instanceof BreakSig) stop = true; else if (!(sig instanceof ContinueSig)) throw sig; }
            if (stop) break;
            if (s.post) execStmt(s.post, e3);
          }
          return;
        }
        case 'forRange': {
          var coll = evalExpr(s.src, env);
          var keys = [], vals = [];
          if (coll && coll.__map){ keys = Object.keys(coll.m); vals = keys.map(function(kk){ return coll.m[kk]; }); }
          else if (typeof coll === 'string'){ keys = coll.split('').map(function(_, i2){ return i2; }); vals = coll.split(''); }
          else if (Array.isArray(coll)){ keys = coll.map(function(_, i2){ return i2; }); vals = coll; }
          else throw GErr('range 只能用于数组/切片/map/字符串', s.ln);
          for (var k = 0; k < vals.length; k++){
            var eR = new Env(env);
            if (s.names.length === 1) eR.define(s.names[0], vals[k]);
            else { eR.define(s.names[0], keys[k]); eR.define(s.names[1], vals[k]); }
            try { execBlock(s.body, eR); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        }
        case 'forEver':
          for (;;){
            if (++steps > 5000000) throw GErr('步数超限', s.ln);
            try { execBlock(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        case 'return': throw new ReturnSig(s.val ? evalExpr(s.val, env) : null);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContinueSig();
      }
      throw GErr('未知语句 ' + s.k, s.ln);
    }

    function truthy(v){ return v !== 0 && v !== '' && v !== null && v !== undefined && v !== false; }
    function eq(a, b){ return String(a) === String(b); }

    if (!ast.funcs['main']) throw GErr('没有 func main()', 0);
    callFn('main', [], globals);
    if (buf) { out.push(buf); buf = ''; }
    return { out: out, err: null, vars: {}, steps: steps };
  }

  return { run: function(src, meta){
    try { return run(src, meta); }
    catch (e){
      if (e instanceof BreakSig) return { out: [], err: { msg: 'break 出现在循环外', ln: 0 }, vars: {} };
      return { out: [], err: { msg: String(e && e.message || e), ln: e && e.ln || 0 }, vars: {} };
    }
  }, lang: 'go' };
})();
