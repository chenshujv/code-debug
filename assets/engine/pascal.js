/* ============================================================
   Pascal 子集：program/var/begin-end、:=、for..to、while、repeat
   ============================================================ */
var PASCAL = (function(){
  'use strict';
  function PErr(m, ln){ var e = new Error(m); e.ln = ln || 0; return e; }

  var KW = ['PROGRAM','VAR','BEGIN','END','IF','THEN','ELSE','FOR','TO','DOWNTO','DO','WHILE',
            'REPEAT','UNTIL','WRITELN','WRITE','DIV','MOD','AND','OR','NOT','INTEGER','STRING',
            'BOOLEAN','REAL','CHAR','ARRAY','OF','PROCEDURE','FUNCTION','CONST','TYPE','READLN'];

  function tokenize(src){
    var ts = [], i = 0, ln = 1, n = src.length;
    while (i < n){
      var c = src[i];
      if (c === '\n'){ ln++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r'){ i++; continue; }
      if (c === '/' && src[i+1] === '/'){ while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '{'){ while (i < n && src[i] !== '}'){ if (src[i] === '\n') ln++; i++; } i++; continue; }
      if (c === '(' && src[i+1] === '*'){ i += 2; while (i < n && !(src[i] === '*' && src[i+1] === ')')) i++; i += 2; continue; }
      if (c === "'"){
        var s = ''; i++;
        while (i < n){
          if (src[i] === "'"){
            if (src[i+1] === "'"){ s += "'"; i += 2; continue; }
            i++; break;
          }
          s += src[i]; i++;
        }
        ts.push({ k: 'str', v: s, ln: ln }); continue;
      }
      if (/[0-9]/.test(c)){
        var num = '';
        while (i < n && /[0-9.]/.test(src[i])){ num += src[i]; i++; }
        ts.push({ k: 'num', v: parseFloat(num), ln: ln }); continue;
      }
      if (/[A-Za-z_]/.test(c)){
        var w = '';
        while (i < n && /[A-Za-z0-9_]/.test(src[i])){ w += src[i]; i++; }
        var up = w.toUpperCase();
        ts.push({ k: KW.indexOf(up) >= 0 ? 'kw' : 'id', v: up, raw: w, ln: ln }); continue;
      }
      if (src.substr(i, 2) === ':='){ ts.push({ k: 'op', v: ':=', ln: ln }); i += 2; continue; }
      if (src.substr(i, 2) === '<>'){ ts.push({ k: 'op', v: '<>', ln: ln }); i += 2; continue; }
      if (src.substr(i, 2) === '<='){ ts.push({ k: 'op', v: '<=', ln: ln }); i += 2; continue; }
      if (src.substr(i, 2) === '>='){ ts.push({ k: 'op', v: '>=', ln: ln }); i += 2; continue; }
      if (src.substr(i, 2) === '..'){ ts.push({ k: 'op', v: '..', ln: ln }); i += 2; continue; }
      if ('+-*/=<>(),;:.[]'.indexOf(c) >= 0){ ts.push({ k: 'op', v: c, ln: ln }); i++; continue; }
      throw PErr('无法识别的字符「' + c + '」', ln);
    }
    ts.push({ k: 'eof', v: '<eof>', ln: ln });
    return ts;
  }

  function Parser(ts){ this.t = ts; this.i = 0; }
  Parser.prototype.p = function(k){ return this.t[this.i + (k || 0)]; };
  Parser.prototype.is = function(v){ var x = this.p(); return (x.k === 'op' || x.k === 'kw') && x.v === v; };
  Parser.prototype.eat = function(v){ if (this.is(v)){ this.i++; return true; } return false; };
  Parser.prototype.need = function(v){
    if (!this.eat(v)) throw PErr('这里应该是「' + v + '」，实际是「' + this.p().v + '」', this.p().ln);
  };
  Parser.prototype.id = function(){
    var x = this.p();
    if (x.k !== 'id') throw PErr('这里应该是标识符，实际是「' + (x.raw || x.v) + '」', x.ln);
    this.i++; return x.raw;
  };

  Parser.prototype.program = function(){
    var vars = {}, body = null, types = {};
    while (this.p().k !== 'eof'){
      if (this.is('PROGRAM')){ this.i++; while (!this.is(';')) this.i++; this.eat(';'); continue; }
      if (this.is('CONST')){ this.i++; while (!this.is('VAR') && !this.is('BEGIN') && !this.is('TYPE') && this.p().k !== 'eof') this.i++; continue; }
      if (this.is('TYPE')){
        this.i++;
        while (this.p().k === 'id'){
          var tname = this.id();
          if (this.eat('=')){
            var isRec = this.is('RECORD') || (this.p().k === 'id' && String(this.p().v).toLowerCase() === 'record');
            if (isRec){
              this.i++;
              var flds = [];
              while (!this.is('END') && this.p().k !== 'eof'){
                var fnames = [this.id()];
                while (this.eat(',')) fnames.push(this.id());
                this.need(':');
                if (this.p().k === 'kw' || this.p().k === 'id') this.i++;
                fnames.forEach(function(f){ flds.push(f); });
                this.eat(';');
              }
              this.eat('END');
              types[tname] = { fields: flds };
              this.eat(';');
              continue;
            }
            while (!this.is(';') && this.p().k !== 'eof') this.i++;
            this.eat(';');
            continue;
          }
          while (!this.is(';') && this.p().k !== 'eof') this.i++;
          this.eat(';');
        }
        continue;
      }
      if (this.is('VAR')){
        this.i++;
        while (this.p().k === 'id'){
          var names = [this.id()];
          while (this.eat(',')) names.push(this.id());
          this.need(':');
          var tyName = null;
          if (this.p().k === 'kw'){ tyName = String(this.p().v).toLowerCase(); this.i++; }
          else tyName = this.id();
          var dims = 0;
          while (this.is('[')){ this.i++; dims++; while (!this.is(']')) this.i++; this.i++; }
          this.eat(';');
          names.forEach(function(n){
            if (dims){ vars[n] = []; return; }
            if (tyName && types[tyName]){
              var o = {};
              types[tyName].fields.forEach(function(f){ o[f] = 0; });
              vars[n] = o;
              return;
            }
            vars[n] = (tyName === 'string') ? '' : 0;
          });
        }
        continue;
      }
      if (this.is('PROCEDURE') || this.is('FUNCTION')){
        while (!this.is('BEGIN') && this.p().k !== 'eof') this.i++;
        continue;
      }
      if (this.is('BEGIN')){ body = this.block(); this.eat('.'); continue; }
      this.i++;
    }
    if (!body) throw PErr('没有 begin ... end 主程序体', 0);
    return { vars: vars, body: body };
  };

  Parser.prototype.block = function(){
    this.need('BEGIN');
    var list = [];
    while (!this.is('END')){
      if (this.p().k === 'eof') throw PErr('缺少 end', this.p().ln);
      list.push(this.stmt());
      this.eat(';');
    }
    this.need('END');
    return list;
  };

  Parser.prototype.stmt = function(){
    var ln = this.p().ln;
    if (this.is('BEGIN')) return { k: 'block', body: this.block(), ln: ln };
    if (this.is('IF')){
      this.i++;
      var c = this.expr();
      this.need('THEN');
      var t = this.stmt();
      var e2 = null;
      if (this.eat('ELSE')) e2 = this.stmt();
      return { k: 'if', cond: c, then: t, els: e2, ln: ln };
    }
    if (this.is('FOR')){
      this.i++;
      var v = this.id();
      this.need(':=');
      var from = this.expr();
      var down = false;
      if (this.eat('TO')) down = false;
      else if (this.eat('DOWNTO')) down = true;
      else throw PErr('for 需要 to / downto', ln);
      var to = this.expr();
      this.need('DO');
      return { k: 'for', v: v, from: from, to: to, down: down, body: this.stmt(), ln: ln };
    }
    if (this.is('WHILE')){
      this.i++;
      var wc = this.expr();
      this.need('DO');
      return { k: 'while', cond: wc, body: this.stmt(), ln: ln };
    }
    if (this.is('REPEAT')){
      this.i++;
      var body = [];
      while (!this.is('UNTIL')){
        body.push(this.stmt());
        this.eat(';');
      }
      this.need('UNTIL');
      return { k: 'repeat', body: body, cond: this.expr(), ln: ln };
    }
    if (this.is('WRITELN') || this.is('WRITE')){
      var wl = this.is('WRITELN'); this.i++;
      this.need('(');
      var args = [];
      while (!this.is(')')){
        args.push(this.expr());
        if (!this.eat(',')) break;
      }
      this.need(')');
      return { k: 'write', args: args, nl: wl, ln: ln };
    }
    if (this.is('READLN') || this.is('READ')){
      var rl = this.is('READLN'); this.i++;
      var tgts = [];
      if (this.is('(')){
        this.i++;
        while (!this.is(')')){
          tgts.push(this.expr());
          if (!this.eat(',')) break;
        }
        this.need(')');
      }
      return { k: 'readln', targets: tgts, ln: ln };
    }
    var e = this.expr();
    if (this.eat(':=')) return { k: 'assign', target: e, val: this.expr(), ln: ln };
    return { k: 'expr', expr: e, ln: ln };
  };

  Parser.prototype.expr = function(){ return this.orx(); };
  Parser.prototype.orx = function(){
    var a = this.andx();
    while (this.is('OR')){ this.i++; a = { k: 'bin', op: 'or', a: a, b: this.andx() }; }
    return a;
  };
  Parser.prototype.andx = function(){
    var a = this.notx();
    while (this.is('AND')){ this.i++; a = { k: 'bin', op: 'and', a: a, b: this.notx() }; }
    return a;
  };
  Parser.prototype.notx = function(){
    if (this.is('NOT')){ this.i++; return { k: 'un', op: 'not', a: this.notx() }; }
    return this.cmp();
  };
  Parser.prototype.cmp = function(){
    var a = this.add();
    var p = this.p();
    if (p.k === 'op' && ['=', '<>', '<', '<=', '>', '>='].indexOf(p.v) >= 0){
      this.i++;
      return { k: 'bin', op: p.v, a: a, b: this.add() };
    }
    return a;
  };
  Parser.prototype.add = function(){
    var a = this.mul();
    while (this.is('+') || this.is('-')){
      var o = this.p().v; this.i++;
      a = { k: 'bin', op: o, a: a, b: this.mul() };
    }
    return a;
  };
  Parser.prototype.mul = function(){
    var a = this.unary();
    while (this.is('*') || this.is('/') || this.is('DIV') || this.is('MOD')){
      var o = this.p().v.toLowerCase(); this.i++;
      a = { k: 'bin', op: o, a: a, b: this.unary() };
    }
    return a;
  };
  Parser.prototype.unary = function(){
    if (this.is('-')){ this.i++; return { k: 'un', op: '-', a: this.unary() }; }
    if (this.is('+')){ this.i++; return this.unary(); }
    return this.postfix();
  };
  Parser.prototype.postfix = function(){
    var e = this.primary();
    for (;;){
      if (this.is('(')){
        this.i++;
        var args = [];
        while (!this.is(')')){ args.push(this.expr()); if (!this.eat(',')) break; }
        this.need(')');
        e = { k: 'call', fn: e, args: args };
        continue;
      }
      if (this.is('[')){ this.i++; var ix = this.expr(); this.need(']'); e = { k: 'idx', obj: e, ix: ix }; continue; }
      if (this.is('.')){
        this.i++;
        var fld = this.id();
        e = { k: 'field', obj: e, name: fld };
        continue;
      }
      return e;
    }
  };
  Parser.prototype.primary = function(){
    var p = this.p();
    if (p.k === 'num'){ this.i++; return { k: 'num', v: p.v }; }
    if (p.k === 'str'){ this.i++; return { k: 'str', v: p.v }; }
    if (p.k === 'id'){
      this.i++;
      if (p.v === 'TRUE') return { k: 'bool', v: true };
      if (p.v === 'FALSE') return { k: 'bool', v: false };
      return { k: 'name', name: p.raw };
    }
    if (p.k === 'kw' && (p.v === 'TRUE' || p.v === 'FALSE')){ this.i++; return { k: 'bool', v: p.v === 'TRUE' }; }
    if (this.is('(')){ this.i++; var e = this.expr(); this.need(')'); return e; }
    throw PErr('无法解析的记号「' + (p.raw || p.v) + '」', p.ln);
  };

  // ===== 执行 =====
  var P_IN = '', P_LINES = [], P_LC = 0, P_TOKS = [];
  function pascalSetStdin(t){
    P_IN = String(t || '');
    P_LINES = P_IN.length ? P_IN.split(/\r?\n/) : [];
    P_LC = 0; P_TOKS = [];
  }
  function pascalReadLine(ln){
    if (P_TOKS.length){ var r = P_TOKS.join(' '); P_TOKS = []; return r; }
    if (P_LC >= P_LINES.length) throw PErr('输入已耗尽（在「输入」面板里补几行）', ln || 0);
    return P_LINES[P_LC++];
  }
  function pascalNextVal(v){
    while (!P_TOKS.length){
      if (P_LC >= P_LINES.length) throw PErr('输入已耗尽（在「输入」面板里补几行）', 0);
      P_TOKS = P_LINES[P_LC++].trim().split(/\s+/).filter(function(x){ return x.length; });
    }
    var raw = P_TOKS.shift();
    if (/^-?\d+$/.test(raw)) return parseInt(raw, 10);
    if (/^-?\d+\.\d+$/.test(raw)) return parseFloat(raw);
    return raw;
  }

  function Env(parent){ this.vars = {}; this.parent = parent || null; }
  Env.prototype.get = function(n){
    var e = this;
    while (e){ if (n in e.vars) return e.vars[n]; e = e.parent; }
    throw PErr('未定义的变量「' + n + '」', 0);
  };
  Env.prototype.def = function(n, v){ this.vars[n] = v; };
  Env.prototype.owner = function(n){
    var e = this;
    while (e){ if (Object.prototype.hasOwnProperty.call(e.vars, n)) return e; e = e.parent; }
    return null;
  };
  function BreakSig(){}
  function ContinueSig(){}

  function disp(v){
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
    if (Array.isArray(v)) return '[' + v.map(disp).join(', ') + ']';
    return String(v);
  }

  function run(src, meta){
    pascalSetStdin((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
    var ast = new Parser(tokenize(src)).program();
    var out = [], buf = '', steps = 0;
    var g = new Env(null);
    Object.keys(ast.vars).forEach(function(k){
      var iv0 = ast.vars[k];
      if (Array.isArray(iv0)){ g.def(k, []); return; }
      if (iv0 && typeof iv0 === 'object'){ var cp = {}; for (var kk in iv0) cp[kk] = iv0[kk]; g.def(k, cp); return; }
      g.def(k, iv0);
    });

    function evalExpr(n, env){
      switch (n.k){
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'name': return env.get(n.name);
        case 'field': {
          var ob = evalExpr(n.obj, env);
          if (ob === null || typeof ob !== 'object') throw PErr('「' + n.name + '」不是记录字段', n.ln);
          return ob[n.name] === undefined ? 0 : ob[n.name];
        }
        case 'un':
          if (n.op === '-') return -Number(evalExpr(n.a, env));
          return !truthy(evalExpr(n.a, env));
        case 'bin': {
          var a = evalExpr(n.a, env), b = evalExpr(n.b, env);
          switch (n.op){
            case '+': return (typeof a === 'string' || typeof b === 'string') ? disp(a) + disp(b) : Number(a) + Number(b);
            case '-': return a - b;
            case '*': return a * b;
            case '/': if (b === 0) throw PErr('除以 0', n.ln); return a / b;
            case 'div': if (b === 0) throw PErr('div 0', n.ln); return Math.trunc(a / b);
            case 'mod': if (b === 0) throw PErr('mod 0', n.ln); return a % b;
            case '=': return String(a) === String(b);
            case '<>': return String(a) !== String(b);
            case '<': return a < b; case '<=': return a <= b; case '>': return a > b; case '>=': return a >= b;
            case 'and': return truthy(a) && truthy(b);
            case 'or': return truthy(a) || truthy(b);
          }
          throw PErr('未知运算符 ' + n.op, n.ln);
        }
        case 'call': {
          var name = n.fn.k === 'name' ? n.fn.name.toUpperCase() : '';
          var args = n.args.map(function(x){ return evalExpr(x, env); });
          switch (name){
            case 'LENGTH': return args[0] === null ? 0 : String(args[0]).length;
            case 'ORD': return String(args[0]).charCodeAt(0);
            case 'CHR': return String.fromCharCode(args[0]);
            case 'SQR': return args[0] * args[0];
            case 'ABS': return Math.abs(args[0]);
            case 'ROUND': return Math.round(args[0]);
            case 'TRUNC': return Math.trunc(args[0]);
            case 'UPPERCASE': return String(args[0]).toUpperCase();
            case 'LOWERCASE': return String(args[0]).toLowerCase();
            case 'COPY': return String(args[0]).substr(args[1] - 1, args[2] === undefined ? undefined : args[2]);
            case 'STR': return disp(args[0]);
            case 'VAL': return Number(args[0]) || 0;
          }
          throw PErr('不支持的函数「' + name + '」', n.ln);
        }
        case 'idx': {
          var o = evalExpr(n.obj, env), ix = evalExpr(n.ix, env);
          if (!Array.isArray(o)) throw PErr('这个值不能取下标', n.ln);
          return o[ix];
        }
      }
      throw PErr('无法求值 ' + n.k, n.ln);
    }

    function exec(s, env){
      if (++steps > 5000000) throw PErr('步数超限（可能死循环）', s.ln);
      switch (s.k){
        case 'nop': return;
        case 'block': s.body.forEach(function(x){ exec(x, new Env(env)); }); return;
        case 'expr': evalExpr(s.expr, env); return;
        case 'assign': {
          var val = evalExpr(s.val, env);
          if (s.target.k === 'field'){
            var ob2 = evalExpr(s.target.obj, env);
            if (ob2 === null || typeof ob2 !== 'object') throw PErr('「' + s.target.name + '」不是记录字段', s.ln);
            ob2[s.target.name] = val;
            return;
          }
          if (s.target.k !== 'name') throw PErr('只能给变量赋值', s.ln);
          var own = env.owner(s.target.name);
          if (own) own.vars[s.target.name] = val; else env.def(s.target.name, val);
          return;
        }
        case 'if':
          if (truthy(evalExpr(s.cond, env))) exec(s.then, new Env(env));
          else if (s.els) exec(s.els, new Env(env));
          return;
        case 'for': {
          var a = Math.trunc(evalExpr(s.from, env)), b = Math.trunc(evalExpr(s.to, env));
          var own2 = env.owner(s.v) || env;
          own2.vars[s.v] = a;
          for (; s.down ? own2.vars[s.v] >= b : own2.vars[s.v] <= b; own2.vars[s.v] += s.down ? -1 : 1){
            if (++steps > 5000000) throw PErr('步数超限', s.ln);
            try { exec(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        }
        case 'while':
          while (truthy(evalExpr(s.cond, env))){
            if (++steps > 5000000) throw PErr('步数超限', s.ln);
            try { exec(s.body, new Env(env)); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        case 'repeat':
          for (;;){
            if (++steps > 5000000) throw PErr('步数超限', s.ln);
            var brk = false;
            try { s.body.forEach(function(x){ exec(x, new Env(env)); }); }
            catch (sig){ if (sig instanceof BreakSig) brk = true; else if (!(sig instanceof ContinueSig)) throw sig; }
            if (brk) break;
            if (truthy(evalExpr(s.cond, env))) break;
          }
          return;
        case 'readln': {
          s.targets.forEach(function(t){
            var v = pascalNextVal();
            if (t.k !== 'name') throw PErr('READLN 只能读入变量', s.ln);
            var own = env.owner(t.name);
            if (own) own.vars[t.name] = v; else env.def(t.name, v);
          });
          return;
        }
        case 'write':
          buf += s.args.map(function(x){ return disp(evalExpr(x, env)); }).join('');
          if (s.nl){ out.push(buf); buf = ''; }
          return;
      }
      throw PErr('未知语句 ' + s.k, s.ln);
    }
    function truthy(v){ return v !== 0 && v !== '' && v !== null && v !== undefined && v !== false; }

    ast.body.forEach(function(s2){ exec(s2, g); });
    if (buf) out.push(buf);
    return { out: out, err: null, vars: {}, steps: steps };
  }

  return { run: function(src, meta){
    try { return run(src, meta); }
    catch (e){ return { out: [], err: { msg: String(e && e.message || e), ln: e && e.ln || 0 }, vars: {} }; }
  }, lang: 'pascal' };
})();
