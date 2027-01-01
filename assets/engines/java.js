/* ============================================================
   Java 子集：类/继承/构造器/实例与静态成员、ArrayList/HashMap/HashSet、
   String 与 Math 常用方法、switch/do-while/三元/数组/for-each
   ============================================================ */
var JAVA = (function(){
  'use strict';
  function JErr(m, ln){ var e = new Error(m); e.ln = ln || 0; return e; }

  var KW = { class:1, public:1, private:1, protected:1, static:1, final:1, abstract:1, void:1,
             int:1, long:1, short:1, byte:1, double:1, float:1, char:1, boolean:1, String:1, var:1,
             if:1, else:1, for:1, while:1, do:1, switch:1, case:1, default:1, break:1, continue:1,
             return:1, new:1, true:1, false:1, null:1, this:1, super:1, extends:1, implements:1,
             interface:1, enum:1, package:1, import:1, instanceof:1, try:1, catch:1, finally:1,
             throw:1, throws:1, synchronized:1 };

  var OPS = ['>>>=', '<<=', '>>=', '>>>', '==', '!=', '<=', '>=', '&&', '||', '++', '--',
             '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '->',
             '=', '<', '>', '+', '-', '*', '/', '%', '!', '&', '|', '^', '~', '?', ':', ';', ',',
             '(', ')', '[', ']', '{', '}', '.'];

  function tokenize(src){
    var ts = [], i = 0, ln = 1, n = src.length;
    while (i < n){
      var c = src[i];
      if (c === '\n'){ ln++; i++; continue; }
      if (c === ' ' || c === '\t' || c === '\r'){ i++; continue; }
      if (c === '/' && src[i+1] === '/'){ while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i+1] === '*'){ i += 2; while (i < n && !(src[i] === '*' && src[i+1] === '/')){ if (src[i] === '\n') ln++; i++; } i += 2; continue; }
      if (c === '"'){
        var s = ''; i++;
        while (i < n && src[i] !== '"'){
          if (src[i] === '\\'){
            var e = src[i+1];
            s += e === 'n' ? '\n' : e === 't' ? '\t' : e === '"' ? '"' : e === '\\' ? '\\' : e === 'r' ? '\r' : e;
            i += 2; continue;
          }
          s += src[i]; i++;
        }
        i++;
        ts.push({ k: 'str', v: s, ln: ln }); continue;
      }
      if (c === "'"){
        i++;
        var ch = src[i] === '\\' ? (src[i+1] === 'n' ? '\n' : src[i+1]) : src[i];
        i += src[i] === '\\' ? 2 : 1;
        i++;
        ts.push({ k: 'str', v: ch, ln: ln }); continue;
      }
      if (/[0-9]/.test(c)){
        var num = '';
        while (i < n && /[0-9._]/.test(src[i])){ if (src[i] === '_'){ i++; continue; } num += src[i]; i++; }
        if (/[xX]/.test(src[i] || '') && /^0$/.test(num)){ i++; var hx=''; while (i<n && /[0-9a-fA-F]/.test(src[i])){ hx += src[i]; i++; } ts.push({k:'num', v:parseInt(hx||'0',16), ln:ln}); continue; }
        ts.push({ k: 'num', v: parseFloat(num) || 0, ln: ln }); continue;
      }
      if (c === 'L' && false) {}
      if (/[A-Za-z_$]/.test(c)){
        var id = '';
        while (i < n && /[A-Za-z0-9_$]/.test(src[i])){ id += src[i]; i++; }
        ts.push({ k: Object.prototype.hasOwnProperty.call(KW, id) ? 'kw' : 'id', v: id, ln: ln }); continue;
      }
      var hit = null;
      for (var oi = 0; oi < OPS.length; oi++){
        if (src.substr(i, OPS[oi].length) === OPS[oi]){ hit = OPS[oi]; break; }
      }
      if (!hit) throw JErr('无法识别的字符「' + c + '」', ln);
      ts.push({ k: 'op', v: hit, ln: ln });
      i += hit.length;
    }
    ts.push({ k: 'eof', v: '', ln: ln });
    return ts;
  }

  /* ---------------- 解析 ---------------- */
  function Parser(ts){ this.t = ts; this.i = 0; }
  Parser.prototype.p = function(k){ return this.t[this.i + (k || 0)]; };
  Parser.prototype.is = function(v){ var x = this.p(); return (x.k === 'op' || x.k === 'kw' || x.k === 'id') && x.v === v; };
  Parser.prototype.eat = function(v){ if (this.is(v)){ this.i++; return true; } return false; };
  Parser.prototype.need = function(v){
    if (!this.eat(v)) throw JErr('这里应该是「' + v + '」，实际是「' + (this.p().v === '' ? '文件末尾' : this.p().v) + '」', this.p().ln);
  };
  Parser.prototype.id = function(){
    var x = this.p();
    if (x.k !== 'id' && !(x.k === 'kw' && ['String','int','var','char','long','double','float','boolean','void'].indexOf(x.v) >= 0))
      throw JErr('这里应该是标识符，实际是「' + x.v + '」', x.ln);
    this.i++; return x.v;
  };
  Parser.prototype.isType = function(){
    var x = this.p();
    if (x.k === 'kw' && ['int','long','short','byte','double','float','char','boolean','String','void','var'].indexOf(x.v) >= 0) return true;
    if (x.k === 'id' && /^[A-Z]/.test(x.v)) return true;
    return false;
  };
  Parser.prototype.typeName = function(){
    if (!this.isType()) throw JErr('这里应该是类型，实际是「' + this.p().v + '」', this.p().ln);
    var t = this.p().v; this.i++;
    // 泛型 <K, V>
    if (this.is('<')){ this.i++; var d = 1; while (d > 0 && this.p().k !== 'eof'){ if (this.is('<')) d++; if (this.is('>')) d--; this.i++; } }
    var dims = 0;
    while (this.is('[')){ this.i++; this.need(']'); dims++; }
    return { t: t, dims: dims };
  };

  Parser.prototype.program = function(){
    var classes = {}, order = [];
    while (this.p().k !== 'eof'){
      if (this.is('import') || this.is('package')){
        while (this.p().k !== 'eof' && !this.is(';')) this.i++;
        this.eat(';'); continue;
      }
      if (this.is('public') || this.is('final') || this.is('abstract')){ this.i++; continue; }
      if (this.is('class')){
        var c = this.classDecl(); classes[c.name] = c; order.push(c.name); continue;
      }
      if (this.is('interface') || this.is('enum')){
        while (this.p().k !== 'eof' && !this.is('{')) this.i++;
        var d = 0;
        if (this.is('{')){ d = 1; this.i++; while (d > 0 && this.p().k !== 'eof'){ if (this.is('{')) d++; if (this.is('}')) d--; this.i++; } }
        continue;
      }
      this.i++;
    }
    return { classes: classes, order: order };
  };

  Parser.prototype.classDecl = function(){
    this.need('class');
    var name = this.id();
    var base = null;
    if (this.eat('extends')){ base = this.id(); while (this.is('.')){ this.i++; base = this.id(); } }
    if (this.eat('implements')){ while (this.p().k !== 'eof' && !this.is('{')) this.i++; }
    this.need('{');
    var cls = { name: name, base: base, fields: [], methods: {}, ctors: [], statics: {} };
    while (!this.is('}')){
      if (this.p().k === 'eof') throw JErr('类「' + name + '」缺少 }', this.p().ln);
      this.member(cls);
    }
    this.need('}');
    return cls;
  };

  Parser.prototype.member = function(cls){
    var isStatic = false;
    for (;;){
      if (this.is('public') || this.is('private') || this.is('protected') || this.is('final') || this.is('abstract') || this.is('synchronized')){ this.i++; continue; }
      if (this.is('static')){ isStatic = true; this.i++; continue; }
      break;
    }
    if (this.p().k === 'id' && this.p().v === cls.name && this.p(1).v === '('){
      this.i++;
      var ps = this.params();
      var body = this.block();
      cls.ctors.push({ params: ps, body: body });
      return;
    }
    if (this.is('void') || this.isType()){
      var rt = this.typeName();
      if (this.p().k !== 'id' && !(this.p().k === 'kw')) throw JErr('类体里看不懂「' + this.p().v + '」', this.p().ln);
      var nm = this.id();
      if (this.is('(')){
        this.i++;
        var mps = [];
        while (!this.is(')')){
          var pt = this.typeName();
          mps.push({ type: pt, name: this.id() });
          while (this.is('[')){ this.i++; this.need(']'); }
          if (!this.eat(',')) break;
        }
        this.need(')');
        if (this.is('throws')){ while (!this.is('{') && this.p().k !== 'eof') this.i++; }
        var mb = this.block();
        cls.methods[nm] = { name: nm, params: mps, body: mb, ret: rt, isStatic: isStatic };
        return;
      }
      // 字段
      var fInit = null;
      if (this.eat('=')) fInit = this.expr();
      this.need(';');
      cls.fields.push({ name: nm, type: rt, init: fInit, isStatic: isStatic });
      return;
    }
    throw JErr('类体里看不懂「' + this.p().v + '」', this.p().ln);
  };

  Parser.prototype.params = function(){
    this.need('(');
    var ps = [];
    while (!this.is(')')){
      var t = this.typeName();
      var n2 = this.id();
      while (this.is('[')){ this.i++; this.need(']'); }
      ps.push({ type: t, name: n2 });
      if (!this.eat(',')) break;
    }
    this.need(')');
    return ps;
  };

  Parser.prototype.block = function(){
    this.need('{');
    var list = [];
    while (!this.is('}')){
      if (this.p().k === 'eof') throw JErr('缺少 }', this.p().ln);
      list.push(this.stmt());
    }
    this.need('}');
    return list;
  };

  Parser.prototype.stmt = function(){
    var ln = this.p().ln;
    if (this.is('{')) return { k: 'block', body: this.block(), ln: ln };
    if (this.isType() && (this.p(1).k === 'id' || this.p(1).v === '<' || this.p(1).v === '[')){
      var t = this.typeName();
      var nm = this.id();
      var init = null;
      if (this.eat('=')) init = this.expr();
      this.need(';');
      return { k: 'decl', type: t, name: nm, init: init, ln: ln };
    }
    if (this.is('if')){
      this.i++;
      this.need('(');
      var cond = this.expr();
      this.need(')');
      var thenB = this.is('{') ? this.block() : [this.stmt()];
      var elseB = null;
      if (this.eat('else')) elseB = this.is('{') ? this.block() : [this.stmt()];
      return { k: 'if', cond: cond, then: thenB, els: elseB, ln: ln };
    }
    if (this.is('for')){
      this.i++;
      this.need('(');
      var save = this.i;
      if (this.isType()){
        var ft = this.typeName();
        if (this.p().k === 'id'){
          var vn = this.id();
          if (this.is(':')){
            this.i++;
            var it = this.expr();
            this.need(')');
            return { k: 'foreach', name: vn, iter: it, body: this.is('{') ? this.block() : [this.stmt()], ln: ln };
          }
        }
      }
      this.i = save;
      var initS = this.is(';') ? null : (this.isType() ? this.stmt() : (function(p){ var e = p.simple(); p.need(';'); return e; })(this));
      var cnd = this.is(';') ? null : this.expr();
      this.need(';');
      var post = this.is(')') ? null : this.simple();
      this.need(')');
      return { k: 'for', init: initS, cond: cnd, post: post, body: this.is('{') ? this.block() : [this.stmt()], ln: ln };
    }
    if (this.is('while')){
      this.i++;
      this.need('(');
      var wc = this.expr();
      this.need(')');
      return { k: 'while', cond: wc, body: this.is('{') ? this.block() : [this.stmt()], ln: ln };
    }
    if (this.is('do')){
      this.i++;
      var db = this.is('{') ? this.block() : [this.stmt()];
      this.need('while');
      this.need('(');
      var dc = this.expr();
      this.need(')');
      this.need(';');
      return { k: 'do', cond: dc, body: db, ln: ln };
    }
    if (this.is('switch')){
      this.i++;
      this.need('(');
      var se = this.expr();
      this.need(')');
      this.need('{');
      var cases = [], cur = null, deflt = null;
      while (!this.is('}')){
        if (this.is('case')){
          this.i++;
          var cv = this.expr();
          this.need(':');
          cur = { val: cv, body: [] };
          cases.push(cur);
          continue;
        }
        if (this.is('default')){ this.i++; this.need(':'); deflt = { body: [] }; cur = deflt; continue; }
        if (!cur) throw JErr('switch 里 case 之前不能有语句', this.p().ln);
        cur.body.push(this.stmt());
      }
      this.need('}');
      return { k: 'switch', expr: se, cases: cases, deflt: deflt, ln: ln };
    }
    if (this.is('return')){
      this.i++;
      var rv = this.is(';') ? null : this.expr();
      this.need(';');
      return { k: 'return', val: rv, ln: ln };
    }
    if (this.is('break') || this.is('continue')){ var b = this.p().v; this.i++; this.need(';'); return { k: b, ln: ln }; }
    var s = this.simple();
    this.need(';');
    return s;
  };

  Parser.prototype.simple = function(){
    var ln = this.p().ln;
    var e = this.expr();
    if (this.is('=') || this.is('+=') || this.is('-=') || this.is('*=') || this.is('/=') || this.is('%=')){
      var op = this.p().v; this.i++;
      return { k: 'assign', target: e, op: op, val: this.expr(), ln: ln };
    }
    if (this.is('++') || this.is('--')){ var io = this.p().v; this.i++; return { k: 'incdec', target: e, op: io, ln: ln }; }
    return { k: 'expr', expr: e, ln: ln };
  };

  Parser.prototype.expr = function(){
    var c = this.bin(1);
    if (this.is('?')){
      this.i++;
      var a = this.expr();
      this.need(':');
      var b = this.expr();
      return { k: 'tern', c: c, a: a, b: b };
    }
    return c;
  };
  var PR = { '||':1, '&&':2, '|':2, '^':3, '&':3, '==':4, '!=':4, '<':4, '<=':4, '>':4, '>=':4, 'instanceof':4,
             '<<':5, '>>':5, '>>>':5, '+':6, '-':6, '*':7, '/':7, '%':7 };
  Parser.prototype.bin = function(minp){
    var left = this.unary();
    for (;;){
      var p = this.p();
      var bp = (p.k === 'op' || p.k === 'kw') ? PR[p.v] : 0;
      if (!bp || bp < minp) return left;
      this.i++;
      if (p.v === 'instanceof'){ var tn = this.typeName(); left = { k: 'instof', e: left, t: tn }; continue; }
      left = { k: 'bin', op: p.v, a: left, b: this.bin(bp + 1), ln: p.ln };
    }
  };
  Parser.prototype.unary = function(){
    var p = this.p();
    if (p.k === 'op' && (p.v === '-' || p.v === '!' || p.v === '+' || p.v === '~')){ this.i++; return { k: 'un', op: p.v, a: this.unary(), ln: p.ln }; }
    if (p.k === 'kw' && p.v === 'new'){ this.i++; return this.newExpr(); }
    return this.postfix();
  };
  Parser.prototype.newExpr = function(){
    var t = this.typeName();
    if (this.is('[')){
      this.i++;
      if (this.is(']')){ this.i++; return { k: 'newarrlit', type: t, items: null }; }
      var sz = this.expr();
      this.need(']');
      return { k: 'newarr', type: t, size: sz };
    }
    if (this.is('{')){
      this.i++;
      var items = [];
      while (!this.is('}')){ items.push(this.expr()); if (!this.eat(',')) break; }
      this.need('}');
      return { k: 'arrlit', items: items };
    }
    var args = [];
    if (this.is('(')){
      this.i++;
      while (!this.is(')')){ args.push(this.expr()); if (!this.eat(',')) break; }
      this.need(')');
    }
    return { k: 'newobj', type: t, args: args };
  };
  Parser.prototype.postfix = function(){
    var e = this.primary();
    for (;;){
      if (this.is('(')){
        this.i++;
        var args = [];
        while (!this.is(')')){ args.push(this.expr()); if (!this.eat(',')) break; }
        this.need(')');
        e = { k: 'call', fn: e, args: args, ln: this.p().ln };
        continue;
      }
      if (this.eat('.')){
        e = { k: 'field', obj: e, name: this.id() };
        continue;
      }
      if (this.eat('[')){ var ix = this.expr(); this.need(']'); e = { k: 'idx', obj: e, ix: ix }; continue; }
      return e;
    }
  };
  Parser.prototype.primary = function(){
    var p = this.p();
    if (p.k === 'num'){ this.i++; return { k: 'num', v: p.v }; }
    if (p.k === 'str'){ this.i++; return { k: 'str', v: p.v }; }
    if (p.k === 'kw'){
      if (p.v === 'true' || p.v === 'false'){ this.i++; return { k: 'bool', v: p.v === 'true' }; }
      if (p.v === 'null'){ this.i++; return { k: 'null' }; }
      if (p.v === 'this'){ this.i++; return { k: 'this' }; }
      if (p.v === 'super'){ this.i++; return { k: 'super' }; }
      if (p.v === 'String' || p.v === 'int'){ this.i++; return { k: 'name', name: p.v }; }
      throw JErr('表达式里不能出现「' + p.v + '」', p.ln);
    }
    if (p.k === 'id'){ this.i++; return { k: 'name', name: p.v, ln: p.ln }; }
    if (this.is('(')){ this.i++; var e = this.expr(); this.need(')'); return e; }
    if (this.is('{')){ this.i++; var items = []; while (!this.is('}')){ items.push(this.expr()); if (!this.eat(',')) break; } this.need('}'); return { k: 'arrlit', items: items }; }
    throw JErr('无法解析的记号「' + p.v + '」', p.ln);
  };

  /* ---------------- 运行时 ---------------- */
  function Env(parent){ this.vars = {}; this.parent = parent || null; }
  Env.prototype.get = function(n){
    var e = this;
    while (e){ if (n in e.vars) return e.vars[n]; e = e.parent; }
    throw JErr('未定义的变量「' + n + '」', 0);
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
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
    if (Array.isArray(v)) return '[' + v.map(disp).join(', ') + ']';
    if (v && v.__obj) return v.cls.name;
    if (v && v.__list) return '[' + v.__list.map(disp).join(', ') + ']';
    if (v && v.__map) return '{' + Object.keys(v.__map).map(function(k){ return k + '=' + disp(v.__map[k]); }).join(', ') + '}';
    if (v && v.__set) return '[' + v.__set.map(disp).join(', ') + ']';
    if (v && v.__cls) return v.name;
    if (v && typeof v.__sb === 'string') return v.__sb;
    return String(v);
  }
  function sprintf(f, args){
    var k = 0;
    return String(f).replace(/%(-?\d*)(?:\.(\d+))?([dsfcxXbn%])/g, function(_, w, prec, t){
      if (t === '%') return '%';
      if (t === 'n') return '\n';
      var v = args[k++];
      if (t === 'f') return Number(v).toFixed(prec !== undefined ? +prec : 6);
      if (t === 'x') return (Number(v) >>> 0).toString(16);
      if (t === 'X') return (Number(v) >>> 0).toString(16).toUpperCase();
      if (t === 'c') return String.fromCharCode(Number(v));
      if (t === 'd' || t === 'b') return String(Math.trunc(Number(v)));
      if (w && /-?\d+/.test(w) && t === 's'){ var pad = Math.abs(parseInt(w, 10)) - String(v).length; var sp = new Array(Math.max(0, pad) + 1).join(' '); return parseInt(w, 10) < 0 ? String(v) + sp : sp + String(v); }
      return String(v);
    });
  }
  function isNum(v){ return typeof v === 'number'; }
  function truthy(v){ return v !== 0 && v !== '' && v !== null && v !== undefined && v !== false; }

  function run(src, meta){
    var ast = new Parser(tokenize(src)).program();
    var classes = ast.classes;
    var out = [], steps = 0;
    var root = new Env(null);

    function findClass(name){ return classes[name] || null; }
    function classChain(c){ var ch = []; while (c){ ch.push(c); c = c.base ? findClass(c.base) : null; } return ch; }
    function findMethod(c, name){
      var ch = classChain(c);
      for (var i = 0; i < ch.length; i++) if (ch[i].methods[name]) return ch[i].methods[name];
      return null;
    }
    function findField(c, name){
      var ch = classChain(c);
      for (var i = 0; i < ch.length; i++){
        for (var j = 0; j < ch[i].fields.length; j++) if (ch[i].fields[j].name === name) return ch[i].fields[j];
      }
      return null;
    }
    function newObj(c, args){
      var o = { __obj: 1, cls: c, fields: {} };
      var ch = classChain(c);
      for (var i = ch.length - 1; i >= 0; i--){
        for (var j = 0; j < ch[i].fields.length; j++){
          var f = ch[i].fields[j];
          if (f.isStatic) continue;
          o.fields[f.name] = f.init ? evalExpr(f.init, root, o) : defaultVal(f.type);
        }
      }
      var ctor = null;
      for (var ci = 0; ci < c.ctors.length; ci++) if (c.ctors[ci].params.length === args.length) ctor = c.ctors[ci];
      if (ctor) callMethod(ctor, args, o);
      return o;
    }
    function defaultVal(t){
      if (!t) return 0;
      if (t.t === 'String') return '';
      if (t.t === 'boolean') return false;
      if (t.t === 'char') return '\0';
      if (t.dims > 0) return [];
      return 0;
    }
    function callMethod(m, args, thisObj){
      var e = new Env(root);
      e.def('this', thisObj || null);
      m.params.forEach(function(p, i){ e.def(p.name, args[i] === undefined ? defaultVal(p.type) : args[i]); });
      try { execBlock(m.body, e, thisObj || null); }
      catch (sig){ if (sig instanceof ReturnSig) return sig.v; throw sig; }
      return m.ret && m.ret.t === 'void' ? null : 0;
    }
    function staticGet(c, name){
      var f = findField(c, name);
      if (!f) return undefined;
      if (!(f.name in c.statics)) c.statics[f.name] = f.init ? evalExpr(f.init, root, null) : defaultVal(f.type);
      return c.statics[f.name];
    }

    var MATH = { __math: 1 }, SYS = { __sys: 1 };
    var J_IN = String((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
    var J_LINES = J_IN.length ? J_IN.split(/\r?\n/) : [];
    var J_LC = 0, J_TOKS = [];
    function jNextLine(){
      if (J_TOKS.length){ var rest = J_TOKS.join(' '); J_TOKS = []; return rest; }
      if (J_LC >= J_LINES.length) throw JErr('输入已耗尽（在「输入」面板里补几行）', 0);
      return J_LINES[J_LC++];
    }
    function jNextTok(){
      while (!J_TOKS.length){
        if (J_LC >= J_LINES.length) throw JErr('输入已耗尽（在「输入」面板里补几行）', 0);
        J_TOKS = J_LINES[J_LC++].trim().split(/\s+/).filter(function(x){ return x.length; });
      }
      return J_TOKS.shift();
    }
    function builtinCall(recv, name, args){
      var ln = 0;
      if (recv && recv.__scanner){
        switch (name){
          case 'nextLine': return jNextLine();
          case 'next': return jNextTok();
          case 'nextInt': return parseInt(jNextTok(), 10);
          case 'nextDouble': return parseFloat(jNextTok());
          case 'nextLong': return parseInt(jNextTok(), 10);
          case 'hasNext': case 'hasNextLine': return J_LC < J_LINES.length || J_TOKS.length > 0;
          case 'close': return null;
        }
      }
      if (recv && recv.__out){
        if (name === 'println'){ out.push(args.map(disp).join('')); return null; }
        if (name === 'print'){ if (out.length) out[out.length-1] += args.map(disp).join(''); else out.push(args.map(disp).join('')); return null; }
        if (name === 'printf'){ var sf = sprintf(args[0], args.slice(1)); var parts = sf.split('\n'); if (parts.length && parts[parts.length-1] === '') parts.pop(); parts.forEach(function(pp){ out.push(pp); }); return null; }
      }
      if (recv === SYS && name === 'exit'){ throw new ReturnSig(null); }
      if (recv === MATH){
        var a0 = args[0], a1 = args[1];
        switch (name){
          case 'abs': return Math.abs(a0);
          case 'max': return Math.max(a0, a1);
          case 'min': return Math.min(a0, a1);
          case 'sqrt': return Math.sqrt(a0);
          case 'pow': return Math.pow(a0, a1);
          case 'floor': return Math.floor(a0);
          case 'ceil': return Math.ceil(a0);
          case 'round': return Math.round(a0);
          case 'random': return Math.random();
          case 'PI': return Math.PI;
        }
      }
      if (typeof recv === 'string'){
        switch (name){
          case 'length': return recv.length;
          case 'charAt': return recv.charAt(args[0]);
          case 'substring': return recv.substring(args[0], args[1] === undefined ? recv.length : args[1]);
          case 'toUpperCase': return recv.toUpperCase();
          case 'toLowerCase': return recv.toLowerCase();
          case 'indexOf': return recv.indexOf(String(args[0]));
          case 'lastIndexOf': return recv.lastIndexOf(String(args[0]));
          case 'trim': return recv.trim();
          case 'equals': return recv === String(args[0]);
          case 'equalsIgnoreCase': return recv.toLowerCase() === String(args[0]).toLowerCase();
          case 'startsWith': return recv.startsWith(String(args[0]));
          case 'endsWith': return recv.endsWith(String(args[0]));
          case 'contains': return recv.indexOf(String(args[0])) >= 0;
          case 'isEmpty': return recv.length === 0;
          case 'replace': return recv.split(String(args[0])).join(String(args[1]));
          case 'split': return recv.split(new RegExp(String(args[0]))).length ? recv.split(new RegExp(String(args[0]))) : [];
          case 'toCharArray': return recv.split('');
          case 'concat': return recv + String(args[0]);
          case 'repeat': return new Array(Math.max(0, args[0]) + 1).join(recv);
          case 'compareTo': return recv < String(args[0]) ? -1 : recv > String(args[0]) ? 1 : 0;
        }
      }
      if (recv && recv.__list){
        var L = recv.__list;
        switch (name){
          case 'add': if (args.length === 2){ L.splice(args[0], 0, args[1]); return null; } L.push(args[0]); return true;
          case 'get': if (args[0] < 0 || args[0] >= L.length) throw JErr('IndexOutOfBounds: ' + args[0], ln); return L[args[0]];
          case 'set': var old = L[args[0]]; L[args[0]] = args[1]; return old;
          case 'size': return L.length;
          case 'isEmpty': return L.length === 0;
          case 'remove': if (typeof args[0] === 'number'){ return L.splice(args[0], 1)[0]; } var ix = L.indexOf(args[0]); if (ix >= 0){ L.splice(ix, 1); return true; } return false;
          case 'contains': return L.indexOf(args[0]) >= 0;
          case 'indexOf': return L.indexOf(args[0]);
          case 'clear': L.length = 0; return null;
          case 'toString': return '[' + L.map(disp).join(', ') + ']';
        }
      }
      if (recv && recv.__map){
        var M = recv.__map;
        switch (name){
          case 'put': var pv = (args[0] in M) ? M[args[0]] : null; M[args[0]] = args[1]; return pv;
          case 'get': return (args[0] in M) ? M[args[0]] : null;
          case 'containsKey': return args[0] in M;
          case 'containsValue': return Object.keys(M).some(function(k){ return M[k] === args[0]; });
          case 'size': return Object.keys(M).length;
          case 'isEmpty': return Object.keys(M).length === 0;
          case 'keySet': return { __set: Object.keys(M) };
          case 'values': return { __list: Object.keys(M).map(function(k){ return M[k]; }) };
          case 'remove': if (args[0] in M){ var rv = M[args[0]]; delete M[args[0]]; return rv; } return null;
          case 'getOrDefault': return (args[0] in M) ? M[args[0]] : args[1];
          case 'toString': return disp(recv);
        }
      }
      if (recv && recv.__set){
        var S = recv.__set;
        switch (name){
          case 'add': if (S.indexOf(args[0]) < 0) S.push(args[0]); return true;
          case 'contains': return S.indexOf(args[0]) >= 0;
          case 'size': return S.length;
          case 'remove': var si = S.indexOf(args[0]); if (si >= 0){ S.splice(si, 1); return true; } return false;
          case 'isEmpty': return S.length === 0;
        }
      }
      if (Array.isArray(recv) && name === 'length') return recv.length;
      // 静态调用：String.valueOf 等
      if (recv && recv.__cls){
        if (recv.name === 'String'){
          if (name === 'valueOf') return disp(args[0]);
          if (name === 'format') return sprintf(args[0], args.slice(1));
          if (name === 'join') return args.slice(1).map(disp).join(String(args[0]));
        }
        if (recv.name === 'Integer'){
          if (name === 'parseInt') return parseInt(String(args[0]), 10);
          if (name === 'valueOf') return parseInt(String(args[0]), 10);
        }
        if (recv.name === 'Double'){ if (name === 'parseDouble') return parseFloat(String(args[0])); }
        if (recv.name === 'Arrays'){ if (name === 'toString') return disp(args[0]); if (name === 'sort'){ (args[0]||[]).sort(function(a,b){ return a-b; }); return null; } }
        if (recv.name === 'Collections'){ if (name === 'sort'){ (args[0].__list||[]).sort(function(a,b){ return typeof a === 'string' ? (a<b?-1:a>b?1:0) : a-b; }); return null; } if (name === 'reverse'){ (args[0].__list||[]).reverse(); return null; } }
      }
      return undefined;
    }

    function makeBuiltinObj(type){
      if (type === 'Scanner') return { __scanner: 1 };
      if (type === 'ArrayList' || type === 'LinkedList' || type === 'List' || type === 'Stack') return { __list: [] };
      if (type === 'HashMap' || type === 'TreeMap' || type === 'Map' || type === 'LinkedHashMap') return { __map: {} };
      if (type === 'HashSet' || type === 'TreeSet' || type === 'Set' || type === 'LinkedHashSet') return { __set: [] };
      if (type === 'StringBuilder' || type === 'StringBuffer') return { __sb: '' };
      return null;
    }

    function evalExpr(n, env, thisObj){
      switch (n.k){
        case 'num': return n.v;
        case 'str': return n.v;
        case 'bool': return n.v;
        case 'null': return null;
        case 'this': return thisObj || env.get('this');
        case 'name': {
          if (n.name === 'System') return SYS;
          if (n.name === 'Math') return MATH;
          if (n.name === 'Integer' || n.name === 'Double' || n.name === 'String' || n.name === 'Arrays' || n.name === 'Collections') return { __cls: 1, name: n.name };
          var ow = env.owner(n.name);
          if (ow) return ow.vars[n.name];
          if (thisObj && (n.name in thisObj.fields)) return thisObj.fields[n.name];
          if (thisObj){ var ff = findField(thisObj.cls, n.name); if (ff) return staticGet(thisObj.cls, n.name); }
          var c = findClass(n.name);
          if (c) return { __cls: 1, name: n.name, cls: c };
          return 0;
        }
        case 'arrlit': return n.items.map(function(x){ return evalExpr(x, env, thisObj); });
        case 'newarr': {
          var sz = Math.max(0, Math.trunc(Number(evalExpr(n.size, env, thisObj))));
          var arr = []; for (var i = 0; i < sz; i++) arr.push(defaultVal(n.type));
          return arr;
        }
        case 'newobj': {
          var type = n.type.t;
          var b = makeBuiltinObj(type);
          if (b) return b;
          var c2 = findClass(type);
          if (!c2) throw JErr('未知的类「' + type + '」', n.ln);
          var as = n.args.map(function(a){ return evalExpr(a, env, thisObj); });
          return newObj(c2, as);
        }
        case 'un':
          if (n.op === '-') return -Number(evalExpr(n.a, env, thisObj));
          if (n.op === '!') return !truthy(evalExpr(n.a, env, thisObj));
          if (n.op === '~') return ~Number(evalExpr(n.a, env, thisObj));
          return Number(evalExpr(n.a, env, thisObj));
        case 'tern': return truthy(evalExpr(n.c, env, thisObj)) ? evalExpr(n.a, env, thisObj) : evalExpr(n.b, env, thisObj);
        case 'instof': {
          var v = evalExpr(n.e, env, thisObj), tn = n.t.t;
          if (!v || !v.__obj) return false;
          return classChain(v.cls).some(function(x){ return x.name === tn; });
        }
        case 'bin': {
          var x = evalExpr(n.a, env, thisObj), y = evalExpr(n.b, env, thisObj);
          switch (n.op){
            case '+': return (typeof x === 'string' || typeof y === 'string') ? disp(x) + disp(y) : Number(x) + Number(y);
            case '-': return Number(x) - Number(y);
            case '*': return Number(x) * Number(y);
            case '/':
              if (Number(y) === 0) throw JErr('除以 0', n.ln);
              return (Number.isInteger(x) && Number.isInteger(y)) ? Math.trunc(x / y) : x / y;
            case '%': if (Number(y) === 0) throw JErr('取模 0', n.ln); return x % y;
            case '==': return (x && x.__obj) || (y && y.__obj) ? x === y : disp(x) === disp(y);
            case '!=': return !((x && x.__obj) || (y && y.__obj) ? x === y : disp(x) === disp(y));
            case '<': return x < y; case '<=': return x <= y; case '>': return x > y; case '>=': return x >= y;
            case '&&': return truthy(x) && truthy(y);
            case '||': return truthy(x) || truthy(y);
            case '&': return Number(x) & Number(y);
            case '|': return Number(x) | Number(y);
            case '^': return Number(x) ^ Number(y);
            case '<<': return Number(x) << Number(y);
            case '>>': return Number(x) >> Number(y);
            case '>>>': return Number(x) >>> Number(y);
          }
          throw JErr('未知运算符 ' + n.op, n.ln);
        }
        case 'idx': {
          var o = evalExpr(n.obj, env, thisObj), ix = evalExpr(n.ix, env, thisObj);
          if (typeof o === 'string'){ if (ix < 0 || ix >= o.length) throw JErr('StringIndexOutOfBounds: ' + ix, n.ln); return o.charAt(ix); }
          if (o && o.__list) return o.__list[ix];
          if (o && o.__map) return o.__map[ix];
          if (!Array.isArray(o)) throw JErr('这个值不能取下标', n.ln);
          if (ix < 0 || ix >= o.length) throw JErr('ArrayIndexOutOfBounds: ' + ix, n.ln);
          return o[ix];
        }
        case 'field': {
          var ob = evalExpr(n.obj, env, thisObj);
          if (ob === SYS && n.name === 'out') return { __out: 1 };
          if (ob === SYS && n.name === 'in') return { __sysin: 1 };
          if (ob === SYS && n.name === 'err') return { __out: 1 };
          if (ob && ob.__obj){
            if (n.name in ob.fields) return ob.fields[n.name];
            var f2 = findField(ob.cls, n.name);
            if (f2) return staticGet(ob.cls, n.name);
            return undefined;
          }
          if (ob && ob.__cls && ob.cls){
            return staticGet(ob.cls, n.name);
          }
          if (ob === MATH && n.name === 'PI') return Math.PI;
          if (ob === MATH && n.name === 'E') return Math.E;
          if (ob && ob.__cls && n.name === 'MAX_VALUE') return 2147483647;
          if (ob && ob.__cls && n.name === 'MIN_VALUE') return -2147483648;
          throw JErr('不支持的字段「' + n.name + '」', n.ln);
        }
        case 'call': {
          var fn = n.fn;
          var args = n.args.map(function(a2){ return evalExpr(a2, env, thisObj); });
          if (fn.k === 'field' && fn.obj.k === 'name' && fn.obj.name === 'super'){
            // super(...) 或 super.m()
            if (thisObj){
              var base = thisObj.cls.base ? findClass(thisObj.cls.base) : null;
              if (base){
                if (fn.name === 'super'){ }
              }
            }
          }
          if (fn.k === 'super'){
            if (thisObj && thisObj.cls.base){
              var bcls = findClass(thisObj.cls.base);
              var bc = bcls && bcls.ctors[0];
              if (bc) callMethod(bc, args, thisObj);
            }
            return null;
          }
          if (fn.k === 'name'){
            var nm = fn.name;
            var cls3 = thisObj ? thisObj.cls : null;
            if (cls3){
              var mm = findMethod(cls3, nm);
              if (mm) return callMethod(mm, args, thisObj);
            }
            if (thisObj && (nm in thisObj.fields) && typeof thisObj.fields[nm] === 'object' && thisObj.fields[nm].__fn) return thisObj.fields[nm].__fn.apply(null, args);
            return 0;
          }
          if (fn.k === 'field'){
            var recv = evalExpr(fn.obj, env, thisObj);
            if (recv && recv.__obj){
              var mm2 = findMethod(recv.cls, fn.name);
              if (mm2) return callMethod(mm2, args, recv);
              var fld = recv.fields[fn.name];
              if (fld && fld.__fn) return fld.__fn.apply(null, args);
              throw JErr('类「' + recv.cls.name + '」没有方法「' + fn.name + '」', n.ln);
            }
            if (recv && recv.__cls && recv.cls){
              var sm = findMethod(recv.cls, fn.name);
              if (sm) return callMethod(sm, args, null);
              throw JErr('类「' + recv.name + '」没有静态方法「' + fn.name + '」', n.ln);
            }
            var r = builtinCall(recv, fn.name, args);
            if (r !== undefined) return r;
            if (recv && typeof recv.__sb === 'string'){
              if (fn.name === 'append'){ recv.__sb += disp(args[0]); return recv; }
              if (fn.name === 'toString') return recv.__sb;
            }
          }
          throw JErr('不支持的调用「' + (fn.name || '?') + '」', n.ln);
        }
      }
      throw JErr('无法求值 ' + n.k, n.ln);
    }

    function assignTo(t, val, env, op, ln, thisObj){
      if (t.k === 'name'){
        var own = env.owner(t.name);
        if (op === '='){ if (own) own.vars[t.name] = val; else if (thisObj && (t.name in thisObj.fields)) thisObj.fields[t.name] = val; else env.def(t.name, val); return val; }
        var cur = own ? own.vars[t.name] : (thisObj && (t.name in thisObj.fields) ? thisObj.fields[t.name] : 0);
        var nv = op === '+=' ? ((typeof cur === 'string') ? cur + disp(val) : Number(cur) + Number(val))
               : op === '-=' ? Number(cur) - Number(val) : op === '*=' ? Number(cur) * Number(val) : Number(cur) % Number(val);
        if (own) own.vars[t.name] = nv; else if (thisObj && (t.name in thisObj.fields)) thisObj.fields[t.name] = nv; else env.def(t.name, nv);
        return nv;
      }
      if (t.k === 'idx'){
        var o = evalExpr(t.obj, env, thisObj), ix = evalExpr(t.ix, env, thisObj);
        if (o && o.__list){ o.__list[ix] = op === '=' ? val : Number(o.__list[ix]) + Number(val); return o.__list[ix]; }
        if (o && o.__map){ o.__map[ix] = val; return val; }
        if (!Array.isArray(o)) throw JErr('这个值不能赋值下标', ln);
        o[ix] = op === '=' ? val : Number(o[ix]) + Number(val);
        return o[ix];
      }
      if (t.k === 'field'){
        var ob = evalExpr(t.obj, env, thisObj);
        if (ob && ob.__obj){ ob.fields[t.name] = val; return val; }
        if (ob && ob.__cls && ob.cls){ ob.cls.statics[t.name] = val; return val; }
      }
      throw JErr('不能给这个表达式赋值', ln);
    }

    function execBlock(list, env, thisObj){
      for (var i = 0; i < list.length; i++) execStmt(list[i], env, thisObj);
    }
    function execStmt(s, env, thisObj){
      if (++steps > 5000000) throw JErr('步数超限（可能死循环）', s.ln);
      switch (s.k){
        case 'decl': {
          var v = s.init ? evalExpr(s.init, env, thisObj) : defaultVal(s.type);
          env.def(s.name, v);
          return;
        }
        case 'expr': evalExpr(s.expr, env, thisObj); return;
        case 'assign': assignTo(s.target, evalExpr(s.val, env, thisObj), env, s.op, s.ln, thisObj); return;
        case 'incdec': {
          var cur = Number(evalExpr(s.target, env, thisObj)) + (s.op === '++' ? 1 : -1);
          assignTo(s.target, cur, env, '=', s.ln, thisObj); return;
        }
        case 'if':
          if (truthy(evalExpr(s.cond, env, thisObj))) execBlock(s.then, new Env(env), thisObj);
          else if (s.els) execBlock(s.els, new Env(env), thisObj);
          return;
        case 'for': {
          var e3 = new Env(env);
          if (s.init) execStmt(s.init, e3, thisObj);
          while (!s.cond || truthy(evalExpr(s.cond, e3, thisObj))){
            if (++steps > 5000000) throw JErr('步数超限', s.ln);
            var stop = false;
            try { execBlock(s.body, new Env(e3), thisObj); }
            catch (sig){ if (sig instanceof BreakSig) stop = true; else if (!(sig instanceof ContinueSig)) throw sig; }
            if (stop) break;
            if (s.post) execStmt(s.post, e3, thisObj);
          }
          return;
        }
        case 'foreach': {
          var arr = evalExpr(s.iter, env, thisObj);
          var seq;
          if (arr && arr.__list) seq = arr.__list.slice();
          else if (arr && arr.__set) seq = arr.__set.slice();
          else if (arr && arr.__map) seq = Object.keys(arr.__map);
          else if (typeof arr === 'string') seq = arr.split('');
          else if (Array.isArray(arr)) seq = arr.slice();
          else throw JErr('for-each 只能用于数组或集合', s.ln);
          for (var k = 0; k < seq.length; k++){
            var ef = new Env(env);
            ef.def(s.name, seq[k]);
            try { execBlock(s.body, ef, thisObj); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        }
        case 'while':
          while (truthy(evalExpr(s.cond, env, thisObj))){
            if (++steps > 5000000) throw JErr('步数超限', s.ln);
            try { execBlock(s.body, new Env(env), thisObj); }
            catch (sig){ if (sig instanceof BreakSig) break; if (sig instanceof ContinueSig) continue; throw sig; }
          }
          return;
        case 'do':
          do {
            if (++steps > 5000000) throw JErr('步数超限', s.ln);
            var stop2 = false;
            try { execBlock(s.body, new Env(env), thisObj); }
            catch (sig){ if (sig instanceof BreakSig) stop2 = true; else if (!(sig instanceof ContinueSig)) throw sig; }
            if (stop2) break;
          } while (truthy(evalExpr(s.cond, env, thisObj)));
          return;
        case 'switch': {
          var sv = evalExpr(s.expr, env, thisObj);
          var hit = -1;
          for (var ci = 0; ci < s.cases.length; ci++){ if (disp(evalExpr(s.cases[ci].val, env, thisObj)) === disp(sv)){ hit = ci; break; } }
          var bodies = [];
          if (hit >= 0){ for (var bi2 = hit; bi2 < s.cases.length; bi2++) bodies.push(s.cases[bi2].body); }
          if (s.deflt && hit < 0) bodies.push(s.deflt.body);
          try { bodies.forEach(function(bd){ execBlock(bd, new Env(env), thisObj); }); }
          catch (sig){ if (!(sig instanceof BreakSig)) throw sig; }
          return;
        }
        case 'block': execBlock(s.body, new Env(env), thisObj); return;
        case 'return': throw new ReturnSig(s.val ? evalExpr(s.val, env, thisObj) : null);
        case 'break': throw new BreakSig();
        case 'continue': throw new ContinueSig();
      }
      throw JErr('未知语句 ' + s.k, s.ln);
    }

    // 找 main
    var mainCls = null, mainM = null;
    ast.order.forEach(function(cn){
      var c = classes[cn];
      if (c.methods['main'] && c.methods['main'].isStatic){ mainCls = c; mainM = c.methods['main']; }
    });
    if (!mainM) throw JErr('没有 static void main(String[] args) 方法', 0);
    // 静态字段预初始化
    ast.order.forEach(function(cn){
      classes[cn].fields.forEach(function(f){ if (f.isStatic) staticGet(classes[cn], f.name); });
    });
    callMethod(mainM, [''], null);
    var varsOut = {};
    return { out: out, err: null, vars: varsOut, steps: steps };
  }

  return { run: function(src, meta){
    try { return run(src, meta); }
    catch (e){ return { out: [], err: { msg: String(e && e.message || e), ln: e && e.ln || 0 }, vars: {} }; }
  }, lang: 'java' };
})();
