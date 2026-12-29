/* ============================================================
   Rust 子集：fn / let mut / for-in range / while / println! / vec!
   ============================================================ */
var RUST = (function(){
  'use strict';
  function RErr(m, ln){ var e = new Error(m); e.ln = ln || 0; return e; }

  var KW = { fn:1, let:1, mut:1, if:1, else:1, for:1, in:1, while:1, return:1, true:1, false:1, loop:1, break:1, continue:1, use:1, pub:1, struct:1, impl:1, match:1, ref:1 };
  var OPS = ['..=', '..', '->', '=>', '::', '==', '!=', '<=', '>=', '&&', '||', '+=', '-=', '*=', '/=', '%='];
  var PUNCT = '+-*/%<>=!&|(){},;:.[]';

  function tokenize(src){
    var ts = [], i = 0, ln = 1, n = src.length;
    while (i < n){
      var c = src[i];
      if (c === '\n'){ ln++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r'){ i++; continue; }
      if (c === '/' && src[i+1] === '/'){ while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '"'){
        var s = ''; i++;
        while (i < n && src[i] !== '"'){
          if (src[i] === '\\'){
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
        var num = '', dot = false;
        while (i < n){
          var d = src[i];
          if (/[0-9]/.test(d)){ num += d; i++; continue; }
          if (d === '_'){ i++; continue; }
          if (d === '.' && !dot && src[i+1] !== '.'){ dot = true; num += d; i++; continue; }
          break;
        }
        ts.push({ k: 'num', v: parseFloat(num), ln: ln }); continue;
      }
      if (/[A-Za-z_]/.test(c)){
        var w = '';
        while (i < n && /[A-Za-z0-9_]/.test(src[i])){ w += src[i]; i++; }
        ts.push({ k: KW[w] ? 'kw' : 'id', v: w, ln: ln }); continue;
      }
      var op = null;
      for (var k = 0; k < OPS.length; k++){ if (src.substr(i, OPS[k].length) === OPS[k]){ op = OPS[k]; break; } }
      if (!op && PUNCT.indexOf(c) >= 0) op = c;
      if (!op) throw RErr('无法识别的字符「' + c + '」', ln);
      ts.push({ k: 'op', v: op, ln: ln }); i += op.length;
    }
    ts.push({ k: 'eof', v: '<eof>', ln: ln });
    return ts;
  }

  function Parser(ts){ this.t = ts; this.i = 0; }
  Parser.prototype.p = function(){ return this.t[this.i]; };
  Parser.prototype.is = function(v){ var x = this.p(); return (x.k === 'op' || x.k === 'kw') && x.v === v; };
  Parser.prototype.eat = function(v){ if (this.is(v)){ this.i++; return true; } return false; };
  Parser.prototype.need = function(v){
    if (!this.eat(v)) throw RErr('这里应该是「' + v + '」，实际是「' + this.p().v + '」', this.p().ln);
  };
  Parser.prototype.id = function(){
    var x = this.p();
    if (x.k !== 'id' && !(x.k === 'op' && x.v === '_')) throw RErr('这里应该是标识符，实际是「' + x.v + '」', x.ln);
    this.i++; return x.v;
  };

  Parser.prototype.program = function(){
    var funcs = {}, structs = {};
    while (this.p().k !== 'eof'){
      if (this.is('struct')){
        this.i++;
        var sn = this.id();
        this.need('{');
        var sfields = [];
        while (!this.is('}')){
          var sf = this.id();
          if (this.eat(':')) this.skipType();
          sfields.push(sf);
          this.eat(',');
        }
        this.need('}');
        structs[sn] = structs[sn] || {};
        structs[sn].fields = sfields;
        continue;
      }
      if (this.is('impl')){
        this.i++;
        var iname = this.id();
        while (this.is('<')){ var dd0 = 1; this.i++; while (dd0 > 0 && this.p().k !== 'eof'){ if (this.is('<')) dd0++; else if (this.is('>')) dd0--; this.i++; } }
        this.need('{');
        structs[iname] = structs[iname] || { fields: [] };
        structs[iname].methods = structs[iname].methods || {};
        structs[iname].assoc = structs[iname].assoc || {};
        while (!this.is('}')){
          if (this.is('fn')){
            this.i++;
            var mname = this.id();
            this.need('(');
            var mparams = [], selfName = null;
            while (!this.is(')')){
              if (this.is('&')) this.i++;
              if (this.is('mut')) this.i++;
              if (this.p().k === 'id' && this.p().v === 'self'){
                selfName = 'self'; this.i++;
              } else {
                var mpn = this.id();
                if (this.eat(':')) this.skipType();
                mparams.push(mpn);
              }
              if (!this.eat(',')) break;
            }
            this.need(')');
            if (this.eat('->')) this.skipType();
            var mbody = this.block();
            if (selfName) structs[iname].methods[mname] = { params: mparams, body: mbody, selfName: selfName };
            else structs[iname].assoc[mname] = { params: mparams, body: mbody };
          } else this.i++;
        }
        this.need('}');
        continue;
      }
      if (this.is('use') || this.is('pub')){ this.i++; while (this.p().k !== 'eof' && !this.is(';')) this.i++; this.eat(';'); continue; }
      if (this.is('fn')){
        this.i++;
        var name = this.id();
        this.need('(');
        var params = [];
        while (!this.is(')')){
          var pn = this.id();
          if (this.eat(':')) this.skipType();
          params.push(pn);
          if (!this.eat(',')) break;
        }
        this.need(')');
        if (this.eat('->')) this.skipType();
        var body = this.block();
        funcs[name] = { params: params, body: body };
        continue;
      }
      if (this.p().k === 'eof') break;
      this.i++;
    }
    return { funcs: funcs, structs: structs };
  };
  Parser.prototype.skipType = function(){
    if (this.eat('&')){ if (this.is('mut')) this.i++; }
    if (this.p().k === 'id') this.i++;
    if (this.is('<')){ var d = 1; this.i++; while (d > 0 && this.p().k !== 'eof'){ if (this.is('<')) d++; else if (this.is('>')) d--; this.i++; } }
    while (this.is('[')){ this.i++; this.eat(']'); }
  };

  Parser.prototype.block = function(){
    this.need('{');
    var list = [];
    while (!this.is('}')){
      if (this.p().k === 'eof') throw RErr('缺少 }', this.p().ln);
      list.push(this.stmt());
    }
    this.need('}');
    return list;
  };

  Parser.prototype.stmt = function(){
    var ln = this.p().ln;
    if (this.is('let')){
      this.i++;
      if (this.is('mut')) this.i++;
      var n1 = this.id();
      if (this.eat(':')) this.skipType();
      var init = null;
      if (this.eat('=')) init = this.expr();
      this.need(';');
      return { k: 'let', name: n1, init: init, ln: ln };
    }
    if (this.is('if')) return { k: 'if', ...this.ifExpr(), ln: ln };
    if (this.is('match')){
      this.i++;
      var me2 = this.expr();
      this.need('{');
      var arms = [];
      while (!this.is('}')){
        var pat = null;
        if (this.p().k === 'num'){ pat = this.p().v; this.i++; }
        else if (this.p().k === 'str'){ pat = this.p().v; this.i++; }
        else if (this.p().k === 'id' && this.p().v === '_'){ this.i++; pat = '__'; }
        else if (this.p().k === 'id'){ pat = this.p().v; this.i++; }
        else this.i++;
        this.need('=>');
        var armBody;
        if (this.is('{')) armBody = this.block();
        else { var ae2 = this.expr(); this.eat(','); armBody = [{ k: 'expr', expr: ae2, semi: true, ln: ln }]; }
        arms.push({ pat: pat, body: armBody });
      }
      this.need('}');
      return { k: 'match', e: me2, arms: arms, ln: ln };
    }
    if (this.is('for')){
      this.i++;
      var fv = this.id();
      this.need('in');
      var it = this.expr();
      var body = this.block();
      return { k: 'for', name: fv, iter: it, body: body, ln: ln };
    }
    if (this.is('while')){
      this.i++;
      var wc = this.expr();
      return { k: 'while', cond: wc, body: this.block(), ln: ln };
    }
    if (this.is('loop')){
      this.i++;
      return { k: 'loop', body: this.block(), ln: ln };
    }
    if (this.is('return')){
      this.i++;
      var rv = (this.is(';') || this.is('}')) ? null : this.expr();
      this.eat(';');
      return { k: 'return', val: rv, ln: ln };
    }
    if (this.is('break') || this.is('continue')){
      var b = this.p().v; this.i++; this.eat(';');
      return { k: b, ln: ln };
    }
    var e = this.expr();
    if (this.is('=') || this.is('+=') || this.is('-=') || this.is('*=') || this.is('/=')){
      var op = this.p().v; this.i++;
      var val = this.expr();
      this.need(';');
      return { k: 'assign', target: e, op: op, val: val, ln: ln };
    }
    var semi = this.eat(';');
    return { k: 'expr', expr: e, semi: semi, ln: ln };
  };
  Parser.prototype.ifExpr = function(){
    this.need('if');
    var cond = this.expr();
    var thenB = this.block();
    var elseB = null;
    if (this.eat('else')){
      if (this.is('if')) elseB = [this.ifStmt()];
      else elseB = this.block();
    }
    return { cond: cond, then: thenB, els: elseB };
  };
  Parser.prototype.ifStmt = function(){
    var ln = this.p().ln, o = this.ifExpr();
    return { k: 'if', cond: o.cond, then: o.then, els: o.els, ln: ln };
  };

  Parser.prototype.expr = function(){ return this.binary(1); };
  var PR = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 3, '<=': 3, '>': 3, '>=': 3, '..': 4, '..=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
  Parser.prototype.binary = function(minp){
    var left = this.unary();
    for (;;){
      var p = this.p();
      var bp = (p.k === 'op') ? PR[p.v] : 0;
      if (!bp || bp < minp) return left;
      this.i++;
      var right = this.binary(bp + 1);
      left = { k: (p.v === '..' || p.v === '..=') ? 'range' : 'bin', op: p.v, a: left, b: right, incl: p.v === '..=', ln: p.ln };
    }
  };
  Parser.prototype.unary = function(){
    var p = this.p();
    if (p.k === 'op' && (p.v === '-' || p.v === '!')){
      this.i++; return { k: 'un', op: p.v, a: this.unary(), ln: p.ln };
    }
    if (p.k === 'op' && p.v === '&'){ this.i++; if (this.is('mut')) this.i++; return this.unary(); }
    return this.postfix();
  };
  Parser.prototype.postfix = function(){
    var e = this.primary();
    for (;;){
      if (this.is('!')){
        var nx = this.p(1);
        if (nx && nx.v === '('){
          this.i += 2;
          var args = [];
          while (!this.is(')')){
            args.push(this.expr());
            if (!this.eat(',')) break;
          }
          this.need(')');
          e = { k: 'macro', name: e.name, args: args };
          continue;
        }
        if (nx && nx.v === '['){
          this.i += 2;
          var vargs = [];
          while (!this.is(']')){
            vargs.push(this.expr());
            if (!this.eat(',')) break;
          }
          this.need(']');
          e = { k: 'macro', name: e.name === 'vec' ? 'vec' : e.name, args: [{ k: 'vec', items: vargs }] };
          continue;
        }
      }
      if (this.eat('(')){
        var cargs = [];
        while (!this.is(')')){
          cargs.push(this.expr());
          if (!this.eat(',')) break;
        }
        this.need(')');
        e = { k: 'call', fn: e, args: cargs };
        continue;
      }
      if (this.eat('[')){
        var ix = this.expr();
        this.need(']');
        e = { k: 'idx', obj: e, ix: ix };
        continue;
      }
      if (this.eat('.')){
        var m = this.id();
        var margs = [];
        if (this.eat('(')){
          while (!this.is(')')){ margs.push(this.expr()); if (!this.eat(',')) break; }
          this.need(')');
          e = { k: 'method', obj: e, name: m, args: margs };
        } else e = { k: 'field', obj: e, name: m };
        continue;
      }
      return e;
    }
  };
  Parser.prototype.p = function(k){ return this.t[this.i + (k || 0)]; };
  Parser.prototype.primary = function(){
    var p = this.p();
    if (p.k === 'num'){ this.i++; return { k: 'num', v: p.v }; }
    if (p.k === 'str'){ this.i++; return { k: 'str', v: p.v }; }
    if (p.k === 'kw'){
      if (p.v === 'true' || p.v === 'false'){ this.i++; return { k: 'bool', v: p.v === 'true' }; }
      throw RErr('表达式里不能出现「' + p.v + '」', p.ln);
    }
    if (p.k === 'id'){
      this.i++;
      var pn2 = p.v;
      while (this.is('::')){
        this.i++;
        if (this.p().k === 'id') pn2 += '::' + this.id();
        else if (this.is('<')){ var dd = 1; this.i++; while (dd > 0 && this.p().k !== 'eof'){ if (this.is('<')) dd++; else if (this.is('>')) dd--; this.i++; } }
      }
      if (this.is('{') && /^[A-Z]/.test(p.v)) return this.structLit(pn2);
      return { k: 'name', name: pn2, ln: p.ln };
    }
    if (p.k === 'op' && p.v === '('){ this.i++; var e = this.expr(); this.need(')'); return e; }
    if (p.k === 'op' && p.v === '['){
      this.i++;
      var items = [];
      while (!this.is(']')){
        items.push(this.expr());
        if (!this.eat(',')) break;
      }
      this.need(']');
      return { k: 'vec', items: items };
    }
    throw RErr('无法解析的记号「' + p.v + '」', p.ln);
  };

  Parser.prototype.structLit = function(tn){
    this.need('{');
    var fields = [];
    while (!this.is('}')){
      var key = this.id();
      this.need(':');
      fields.push({ k: key, v: this.expr() });
      if (!this.eat(',')) break;
    }
    this.need('}');
    return { k: 'structlit', type: tn, fields: fields };
  };

  // ===== 执行 =====
  function Env(parent){ this.vars = {}; this.parent = parent || null; }
  Env.prototype.get = function(n){
    var e = this;
    while (e){ if (n in e.vars) return e.vars[n]; e = e.parent; }
    throw RErr('未定义的变量「' + n + '」', 0);
  };
  Env.prototype.def = function(n, v){ this.vars[n] = v; };
  Env.prototype.owner = function(n){
    var e = this;
    while (e){ if (Object.prototype.hasOwnProperty.call(e.vars, n)) return e; e = e.parent; }
    return null;
  };

  function BreakSig(){}
  function ContinueSig(){}
  function ReturnSig(v){ this.v = v; }

  function disp(v){
    if (v === null || v === undefined) return '()';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
    if (Array.isArray(v)) return '[' + v.map(disp).join(', ') + ']';
    return String(v);
  }
  function debug(v){
    if (typeof v === 'string') return '"' + v + '"';
    return disp(v);
  }

  function run(src){
    var ast = new Parser(tokenize(src)).program();
    var out = [], steps = 0;

    function fmtMacro(f, args){
      var k = 0;
      return String(f).replace(/\{([^}]*)\}/g, function(_, spec){
        if (spec === '') return disp(args[k++]);
        if (spec === ':?') return debug(args[k++]);
        if (spec.charAt(0) === ':' && spec.charAt(1) === '.'){
          var d = parseInt(spec.slice(2), 10);
          return Number(args[k++]).toFixed(isNaN(d) ? 2 : d);
        }
        return spec;
      });
    }

    function pathCall(name, args){
      if (name === 'String::from') return String(args[0]);
      if (name === 'String::new') return '';
      if (name === 'Vec::new') return [];
      if (name === 'i32::max' || name === 'std::cmp::max') return Math.max(args[0], args[1]);
      if (name === 'i32::min' || name === 'std::cmp::min') return Math.min(args[0], args[1]);
      if (name === 'f64::sqrt') return Math.sqrt(args[0]);
      if (name === 'f64::abs') return Math.abs(args[0]);
      if (name === 'char::from') return String.fromCharCode(args[0]);
      if (name.indexOf('::') > 0){
        var cls = name.split('::')[0], fn = name.split('::').slice(1).join('::');
        var cdef = ast.structs && ast.structs[cls];
        if (cdef && cdef.assoc && cdef.assoc[fn]){
          var af = cdef.assoc[fn];
          var ae = new Env(null);
          af.params.forEach(function(pp, i){ ae.def(pp, args[i]); });
          try { return execBlock(af.body, ae); } catch (sig){ if (sig instanceof ReturnSig) return sig.v; throw sig; }
        }
      }
      throw RErr('未知路径调用「' + name + '」', 0);
    }

    function methodCall(mo, name, args, env){
      if (Array.isArray(mo)){
        switch (name){
          case 'len': return mo.length;
          case 'is_empty': return mo.length === 0;
          case 'push': mo.push(args[0]); return null;
          case 'pop': return mo.length ? mo.pop() : null;
          case 'iter': return mo.slice();
          case 'clone': return mo.slice();
          case 'contains': return mo.indexOf(args[0]) >= 0;
          case 'first': return mo.length ? mo[0] : null;
          case 'last': return mo.length ? mo[mo.length-1] : null;
          case 'reverse': mo.reverse(); return null;
          case 'sort': mo.sort(function(a, b){ return typeof a === 'string' ? (a < b ? -1 : a > b ? 1 : 0) : a - b; }); return null;
          case 'join': return mo.join(args[0] === undefined ? '' : args[0]);
          case 'sum': return mo.reduce(function(a, b){ return a + b; }, 0);
          case 'map': return mo.map(function(x){ return callClosure(args[0], [x], env); });
          case 'filter': return mo.filter(function(x){ return truthy(callClosure(args[0], [x], env)); });
          case 'collect': return mo.slice();
          case 'to_vec': return mo.slice();
        }
      }
      if (typeof mo === 'string'){
        switch (name){
          case 'len': return mo.length;
          case 'is_empty': return mo.length === 0;
          case 'chars': return mo.split('');
          case 'bytes': return mo.split('').map(function(c){ return c.charCodeAt(0); });
          case 'to_uppercase': return mo.toUpperCase();
          case 'to_lowercase': return mo.toLowerCase();
          case 'trim': return mo.trim();
          case 'contains': return mo.indexOf(String(args[0])) >= 0;
          case 'starts_with': return mo.startsWith(String(args[0]));
          case 'ends_with': return mo.endsWith(String(args[0]));
          case 'split': return mo.split(String(args[0]));
          case 'replace': return mo.split(String(args[0])).join(String(args[1]));
          case 'parse': return Number(mo);
          case 'to_string': return mo;
          case 'clone': return mo;
          case 'push_str': return mo + String(args[0]);
          case 'chars_rev': return mo.split('').reverse();
          case 'repeat': return new Array(Math.max(0, args[0]) + 1).join(mo);
        }
      }
      if (typeof mo === 'number'){
        switch (name){
          case 'to_string': return disp(mo);
          case 'abs': return Math.abs(mo);
          case 'pow': return Math.pow(mo, args[0]);
          case 'sqrt': return Math.sqrt(mo);
          case 'floor': return Math.floor(mo);
          case 'ceil': return Math.ceil(mo);
          case 'max': return Math.max(mo, args[0]);
          case 'min': return Math.min(mo, args[0]);
        }
      }
      if (mo && mo.__struct){
        var st = ast.structs && ast.structs[mo.__struct];
        var mf = st && st.methods && st.methods[name];
        if (mf){
          var me = new Env(null);
          var selfName = mf.selfName || 'self';
          me.def(selfName, mo);
          mf.params.forEach(function(pp, i){ me.def(pp, args[i]); });
          try { return execBlock(mf.body, me); } catch (sig){ if (sig instanceof ReturnSig) return sig.v; throw sig; }
        }
        throw RErr('类型 ' + mo.__struct + ' 没有方法 ' + name, 0);
      }
      throw RErr('不支持的方法「' + name + '」', 0);
    }

    function callClosure(f, args, env){
      if (typeof f === 'function') return f.apply(null, args);
      if (f && f.__fn){
        var ce = new Env(f.__env || env);
        f.__fn.params.forEach(function(pp, i){ ce.def(pp, args[i]); });
        try { execBlock(f.__fn.body, ce); } catch (sig){ if (sig instanceof ReturnSig) return sig.v; throw sig; }
        return null;
      }
      throw RErr('这里需要一个闭包', 0);
    }

    function callFn(name, args){
      var f = ast.funcs[name];
      if (!f) throw RErr('未定义的函数「' + name + '」', 0);
      var e = new Env(null);
      f.params.forEach(function(p, i){ e.def(p, args[i]); });
      try { return execBlock(f.body, e); }
      catch (s){ if (s instanceof ReturnSig) return s.v; throw s; }
    }

    function evalExpr(n, env){
      switch (n.k){
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'name':
          if (n.name === 'true') return true;
          if (n.name === 'false') return false;
          return env.get(n.name);
        case 'vec': return n.items.map(function(x){ return evalExpr(x, env); });
        case 'range': {
          var a = evalExpr(n.a, env), b = evalExpr(n.b, env);
          var arr = [];
          for (var i = a; n.incl ? i <= b : i < b; i++) arr.push(i);
          return arr;
        }
        case 'un':
          if (n.op === '-') return -Number(evalExpr(n.a, env));
          return !truthy(evalExpr(n.a, env));
        case 'bin': {
          var x = evalExpr(n.a, env), y = evalExpr(n.b, env);
          switch (n.op){
            case '+': return (typeof x === 'string' || typeof y === 'string') ? disp(x) + disp(y) : Number(x) + Number(y);
            case '-': return x - y;
            case '*': return x * y;
            case '/':
              if (y === 0) throw RErr('除以 0', n.ln);
              return (Number.isInteger(x) && Number.isInteger(y)) ? Math.trunc(x / y) : x / y;
            case '%': return x % y;
            case '==': return String(x) === String(y);
            case '!=': return String(x) !== String(y);
            case '<': return x < y;
            case '<=': return x <= y;
            case '>': return x > y;
            case '>=': return x >= y;
            case '&&': return truthy(x) && truthy(y);
            case '||': return truthy(x) || truthy(y);
          }
          throw RErr('未知运算符 ' + n.op, n.ln);
        }
        case 'call': {
          var cargs2 = n.args.map(function(a){ return evalExpr(a, env); });
          if (n.fn.name && n.fn.name.indexOf('::') >= 0) return pathCall(n.fn.name, cargs2);
          return callFn(n.fn.name, cargs2);
        }
        case 'macro': {
          var args = n.args.map(function(a){ return evalExpr(a, env); });
          if (n.name === 'vec') return args[0] || [];
          if (n.name === 'println'){ out.push(fmtMacro(args[0], args.slice(1))); return null; }
          if (n.name === 'print'){ if (out.length) out[out.length-1] += fmtMacro(args[0], args.slice(1)); else out.push(fmtMacro(args[0], args.slice(1))); return null; }
          if (n.name === 'format') return fmtMacro(args[0], args.slice(1));
          throw RErr('未知宏「' + n.name + '!」', 0);
        }
        case 'idx': {
          var o = evalExpr(n.obj, env), ix = evalExpr(n.ix, env);
          if (!Array.isArray(o)) throw RErr('这个值不能取下标', n.ln);
          if (ix < 0 || ix >= o.length) throw RErr('下标越界 ' + ix, n.ln);
          return o[ix];
        }
        case 'structlit': {
          var objS = { __struct: n.type };
          n.fields.forEach(function(f){ objS[f.k] = evalExpr(f.v, env); });
          return objS;
        }
        case 'method': {
          var mo = evalExpr(n.obj, env);
          var margs2 = (n.args || []).map(function(a){ return evalExpr(a, env); });
          return methodCall(mo, n.name, margs2, env);
        }
        case 'field': {
          var fo = evalExpr(n.obj, env);
          if (fo && fo.__struct){ return fo[n.name]; }
          throw RErr('不支持字段「' + n.name + '」', 0);
        }
      }
      throw RErr('无法求值 ' + n.k, n.ln);
    }

    function execBlock(list, env){
      var last = null;
      for (var i = 0; i < list.length; i++){
        var s = list[i];
        var r = execStmt(s, env);
        if (s.k === 'expr' && !s.semi) last = r;
        if (s.k === 'expr' && s.semi) last = null;
      }
      return last;
    }

    function execStmt(s, env){
      if (++steps > 5000000) throw RErr('步数超限（可能死循环）', s.ln);
      switch (s.k){
        case 'let': env.def(s.name, s.init ? evalExpr(s.init, env) : null); return null;
        case 'expr': return evalExpr(s.expr, env);
        case 'assign': {
          var val = evalExpr(s.val, env);
          if (s.target.k !== 'name') throw RErr('只能给变量赋值', s.ln);
          var own = env.owner(s.target.name);
          if (s.op === '='){ if (own) own.vars[s.target.name] = val; else env.def(s.target.name, val); return val; }
          var cur = own ? own.vars[s.target.name] : 0;
          var nv;
          if (s.op === '+=') nv = (typeof cur === 'string') ? cur + disp(val) : Number(cur) + Number(val);
          else if (s.op === '-=') nv = cur - val;
          else if (s.op === '*=') nv = cur * val;
          else nv = Math.trunc(cur / val);
          if (own) own.vars[s.target.name] = nv; else env.def(s.target.name, nv);
          return nv;
        }
        case 'if': {
          if (truthy(evalExpr(s.cond, env))) return execBlock(s.then, new Env(env));
          if (s.els) return execBlock(s.els, new Env(env));
          return null;
        }
        case 'for': {
          var it = evalExpr(s.iter, env);
          if (!Array.isArray(it)) throw RErr('for 只能遍历 range 或数组', s.ln);
          for (var i = 0; i < it.length; i++){
            var e2 = new Env(env);
            e2.def(s.name, it[i]);
            try { execBlock(s.body, e2); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return null;
        }
        case 'while':
          while (truthy(evalExpr(s.cond, env))){
            if (++steps > 5000000) throw RErr('步数超限', s.ln);
            try { execBlock(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return null;
        case 'loop':
          for (;;){
            if (++steps > 5000000) throw RErr('步数超限', s.ln);
            try { execBlock(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return null;
        case 'match': {
          var mv = evalExpr(s.e, env);
          for (var ai = 0; ai < s.arms.length; ai++){
            var at = s.arms[ai];
            if (at.pat === '__' || at.pat === mv || (typeof at.pat === 'string' && String(mv) === at.pat)){
              return execBlock(at.body, new Env(env));
            }
            if (typeof at.pat === 'number' && Number(mv) === at.pat) return execBlock(at.body, new Env(env));
          }
          return null;
        }
        case 'return': throw new ReturnSig(s.val ? evalExpr(s.val, env) : null);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContinueSig();
      }
      throw RErr('未知语句 ' + s.k, s.ln);
    }

    function truthy(v){ return v !== 0 && v !== '' && v !== null && v !== undefined && v !== false; }

    if (!ast.funcs['main']) throw RErr('没有 fn main()', 0);
    callFn('main', []);
    return { out: out, err: null, vars: {}, steps: steps };
  }

  return { run: function(src){
    try { return run(src); }
    catch (e){
      if (e instanceof BreakSig) return { out: [], err: { msg: 'break 在循环外', ln: 0 }, vars: {} };
      return { out: [], err: { msg: String(e && e.message || e), ln: e && e.ln || 0 }, vars: {} };
    }
  }, lang: 'rust' };
})();
