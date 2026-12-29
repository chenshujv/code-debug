/* COBOL 子集解释器：DATA DIVISION 取初值，PROCEDURE DIVISION 顺序执行
   支持 DISPLAY / MOVE / ADD / SUBTRACT / MULTIPLY / DIVIDE / COMPUTE /
   IF..ELSE..END-IF / PERFORM VARYING..UNTIL..END-PERFORM / PERFORM n TIMES /
   PERFORM 段落 / STOP RUN */
(function(global){
'use strict';

function tokenize(src){
  var t = [], i = 0, n = src.length;
  while (i < n){
    var c = src[i];
    if (c === '\n' || /\s/.test(c)){ i++; continue; }
    if (c === '*' && (src[i+1] === '>' || i === 0 || src[i-1] === '\n')){ while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '"' || c === "'"){
      var q = c, j = i + 1, b = '';
      while (j < n && src[j] !== q){ b += src[j]; j++; }
      t.push({ t: 'str', v: b }); i = j + 1; continue;
    }
    if (/[0-9]/.test(c)){
      var j2 = i; while (j2 < n && /[0-9.]/.test(src[j2])) j2++;
      var raw = src.slice(i, j2).replace(/\.$/, '');
      t.push({ t: 'num', v: parseFloat(raw) }); i = j2; continue;
    }
    if (/[A-Za-z]/.test(c)){
      var j3 = i; while (j3 < n && /[A-Za-z0-9_-]/.test(src[j3])) j3++;
      t.push({ t: 'w', v: src.slice(i, j3).toUpperCase() }); i = j3; continue;
    }
    if (c === '>' && src[i+1] === '='){ t.push({ t: 'op', v: '>=' }); i += 2; continue; }
    if (c === '<' && src[i+1] === '='){ t.push({ t: 'op', v: '<=' }); i += 2; continue; }
    if (c === '<' && src[i+1] === '>'){ t.push({ t: 'op', v: '!=' }); i += 2; continue; }
    if ('=+-*/><().,'.indexOf(c) >= 0){ t.push({ t: c === ',' ? 'w' : (c === '=' || c === '+' || c === '-' || c === '*' || c === '/' || c === '>' || c === '<' ? 'op' : c), v: c === ',' ? ',' : c }); i++; continue; }
    i++;
  }
  return t;
}

function run(src){
  var out = [], err = null, steps = 0, vars = {};
  var toks = tokenize(src);
  var p = 0;

  function peek(k){ return toks[p + (k || 0)]; }
  function next(){ return toks[p++]; }
  function un(k){ return peek() && peek().t === 'w' && peek().v === k; }
  function eat(k){ if (un(k)){ p++; return true; } return false; }
  function expectW(k){ if (!eat(k)) throw { msg: 'COBOL 语法：期望 ' + k + '，得到 ' + (peek() ? (peek().v || peek().t) : '结尾') }; }

  /* ---- 头部分区：跳过到 PROCEDURE DIVISION；DATA DIVISION 里提取 VALUE ---- */
  var valMap = {};
  var dp = 0;
  while (dp < toks.length && !(toks[dp].t === 'w' && toks[dp].v === 'PROCEDURE')){
    if (toks[dp].t === 'w' && toks[dp].v === 'VALUE'){
      /* 前一个名字是数据项 */
      var nameTok = null, q = dp - 1;
      while (q >= 0 && toks[q].t !== 'w') q--;
      while (q >= 0 && toks[q].t === 'w' && (toks[q].v === 'PIC' || toks[q].v === 'X' || toks[q].v === '9' || /^[X9]\(/.test(toks[q].v))) q--;
      if (q >= 0 && toks[q].t === 'w') nameTok = toks[q].v;
      if (nameTok && toks[dp+1]){
        valMap[nameTok] = toks[dp+1].t === 'str' ? toks[dp+1].v : toks[dp+1].v;
      }
    }
    dp++;
  }
  if (dp < toks.length){ p = dp + 1; eat('DIVISION'); if (peek() && peek().t === 'w' && peek().v === 'DIVISION') p++; }
  /* 跳过 PROCEDURE DIVISION 后的 USING 等，到第一个名字 */
  while (peek() && peek().t !== 'w') p++;

  var V = {};   /* 变量表 */
  for (var k in valMap) V[k] = valMap[k];

  function val(x){
    if (x === undefined || x === null) return '';
    return x;
  }
  function num(x){
    var v = typeof x === 'number' ? x : parseFloat(String(x));
    return isNaN(v) ? 0 : v;
  }
  function fmtNum(v){
    if (Number.isInteger(v)) return String(v);
    return String(Math.round(v * 100) / 100);
  }

  /* ---- 表达式 ---- */
  function expr(){
    var left = term();
    while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-' || peek().v === '*' || peek().v === '/')){
      var op = next().v;
      var right = term();
      var a = num(left), b = num(right);
      left = op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : (b === 0 ? 0 : a / b);
    }
    return left;
  }
  function term(){
    var tk = peek();
    if (!tk) return 0;
    if (tk.t === '('){
      next();
      var e = expr();
      if (peek() && peek().t === ')') next();
      return e;
    }
    if (tk.t === 'op' && tk.v === '-'){
      next();
      return -num(term());
    }
    if (tk.t === 'num'){ next(); return tk.v; }
    if (tk.t === 'str'){ next(); return tk.v; }
    if (tk.t === 'w'){
      next();
      var name = tk.v;
      if (name === 'SPACE' || name === 'SPACES') return ' ';
      if (name === 'ZERO' || name === 'ZEROS' || name === 'ZEROES') return 0;
      if (V.hasOwnProperty(name)) return V[name];
      return 0;
    }
    next();
    return 0;
  }

  /* ---- 条件 ---- */
  function cond(){
    var left = expr();
    var tk = peek();
    var res;
    if (tk && tk.t === 'op' && ['=', '>', '<', '>=', '<='].indexOf(tk.v) >= 0){
      /* '=' 已被 tokenize 成 op v '=' */
    }
    if (tk && tk.t === 'op' && tk.v !== '+' && tk.v !== '-' && tk.v !== '*' && tk.v !== '/'){
      next();
      var right = expr();
      var l = num(left), r = num(right);
      var bothNum = /^-?\d+(\.\d+)?$/.test(String(left)) && /^-?\d+(\.\d+)?$/.test(String(right));
      res = tk.v === '=' ? (bothNum ? l === r : String(left) === String(right))
        : tk.v === '>' ? l > r
        : tk.v === '<' ? l < r
        : tk.v === '>=' ? l >= r
        : tk.v === '<=' ? l <= r
        : l !== r;
    } else {
      res = !(left === 0 || left === '' || left === '0');
    }
    while (peek() && peek().t === 'w' && (peek().v === 'AND' || peek().v === 'OR')){
      var logic = next().v;
      var r2 = simpleCond();
      res = logic === 'AND' ? (res && r2) : (res || r2);
    }
    return res;
  }
  function simpleCond(){
    var left = expr();
    var tk = peek();
    if (tk && tk.t === 'op'){
      next();
      var right = expr();
      var l = num(left), r = num(right);
      return tk.v === '=' ? l === r : tk.v === '>' ? l > r : tk.v === '<' ? l < r
        : tk.v === '>=' ? l >= r : tk.v === '<=' ? l <= r : l !== r;
    }
    return !(left === 0 || left === '');
  }

  /* ---- 语句 ---- */
  function isBlockEnd(){
    var k = peek();
    if (!k) return true;
    return k.t === 'w' && (k.v === 'END-IF' || k.v === 'END-PERFORM' || k.v === 'ELSE' || k.v === 'STOP');
  }
  function stmts(stop){
    var done = 0;
    while (peek() && steps < 200000){
      steps++;
      if (isBlockEnd()) break;
      if (peek().t === '.'){ next(); continue; }
      var k = peek();
      /* 段落名：单独单词 + 句号 */
      if (k.t === 'w' && peek(1) && peek(1).t === '.' && !/^(DISPLAY|MOVE|ADD|SUBTRACT|MULTIPLY|DIVIDE|COMPUTE|IF|PERFORM|STOP|GO|ACCEPT|CALL)$/.test(k.v)){
        next(); next(); continue;
      }
      statement();
      done++;
    }
    return done;
  }
  function statement(){
    var k = peek();
    if (!k) return;
    if (k.t !== 'w'){ next(); return; }
    switch (k.v){
      case 'DISPLAY': {
        next();
        var buf = '';
        var STMT_KW = { STOP: 1, DISPLAY: 1, MOVE: 1, ADD: 1, SUBTRACT: 1, MULTIPLY: 1, DIVIDE: 1, 'COMPUTE': 1, IF: 1, PERFORM: 1, GO: 1, ACCEPT: 1, CALL: 1, EXIT: 1, GOBACK: 1, 'END-IF': 1, 'END-PERFORM': 1, ELSE: 1, UPON: 1, NEXT: 1, SENTENCE: 1, 'END-STRING': 1, 'END-EVALUATE': 1 };
        while (peek() && peek().t !== '.' && !(peek().t === 'w' && STMT_KW[peek().v])){
          var tk = next();
          if (tk.t === 'w' && tk.v === 'WITH'){ continue; }
          if (tk.t === 'w') buf += String(val(V.hasOwnProperty(tk.v) ? V[tk.v] : (tk.v === 'SPACE' || tk.v === 'SPACES' ? ' ' : '0')));
          else if (tk.t === 'str') buf += tk.v;
          else if (tk.t === 'num') buf += fmtNum(tk.v);
          else if (tk.t === 'op' || tk.t === '(' || tk.t === ')') buf += tk.v;
        }
        if (peek() && peek().t === '.') next();
        out.push(buf);
        return;
      }
      case 'MOVE': {
        next();
        var from = expr();
        eat('TO');
        if (peek() && peek().t === 'w'){ V[next().v] = from; }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'ADD': {
        next();
        var a = expr();
        if (eat('TO')){ if (peek() && peek().t === 'w'){ var t1 = next().v; V[t1] = num(V[t1]) + num(a); } }
        else if (eat('GIVING')){ if (peek() && peek().t === 'w'){ V[next().v] = num(a); } }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'SUBTRACT': {
        next();
        var s = expr();
        eat('FROM');
        if (peek() && peek().t === 'w'){ var t2 = next().v; V[t2] = num(V[t2]) - num(s); }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'MULTIPLY': {
        next();
        var m = expr();
        eat('BY');
        if (peek() && peek().t === 'w'){ var t3 = next().v; V[t3] = num(V[t3]) * num(m); }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'DIVIDE': {
        next();
        var d = expr();
        eat('INTO');
        if (peek() && peek().t === 'w'){ var t4 = next().v; V[t4] = num(d) === 0 ? 0 : num(V[t4]) / num(d); }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'COMPUTE': {
        next();
        if (peek() && peek().t === 'w'){
          var target = next().v;
          if (peek() && peek().t === 'op') next();  /* = */
          var v = expr();
          V[target] = v;
        }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'IF': {
        next();
        var c = cond();
        eat('THEN');
        if (c){
          stmts('if');
          if (un('ELSE')){
            next();
            skipUntil('END-IF');
          }
        } else {
          skipUntil('ELSE');
          if (un('ELSE')){ next(); stmts('if'); }
          else skipUntil('END-IF');
        }
        if (un('END-IF')) next();
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'PERFORM': {
        next();
        if (un('VARYING')){
          next();
          var iv = next().v;
          eat('FROM'); var fromV = expr();
          eat('BY'); var byV = expr();
          eat('UNTIL');
          var condStart = p;
          cond();                 /* 只求值以定位 body 起点 */
          var bodyStart = p;
          var bodyEnd = scanUntilBlock();
          V[iv] = fromV;
          var guard = 0;
          while (guard++ < 10000){
            p = condStart;
            var done = cond();          /* COBOL：先测后做 */
            p = bodyEnd;
            if (done) break;
            p = bodyStart;
            while (peek() && p < bodyEnd && steps < 200000){
              steps++;
              if (peek().t === '.'){ next(); continue; }
              if (peek().t === 'w' && peek().v === 'END-PERFORM') break;
              statement();
            }
            p = bodyEnd;
            V[iv] = num(V[iv]) + num(byV);
          }
          p = bodyEnd;
          if (un('END-PERFORM')) next();
          if (peek() && peek().t === '.') next();
          return;
        }
        if (un('TIMES')){ next(); }
        if (peek() && peek().t === 'num'){
          var times = next().v;
          for (var q = 0; q < times; q++) stmts('perform');
          if (un('END-PERFORM')) next();
          if (peek() && peek().t === '.') next();
          return;
        }
        /* PERFORM 段落名 */
        if (peek() && peek().t === 'w'){
          var para = next().v;
          var save = p;
          if (paraMap[para] !== undefined){ p = paraMap[para]; stmts('perform'); p = save; }
        }
        if (peek() && peek().t === '.') next();
        return;
      }
      case 'STOP': { next(); if (un('RUN')) next(); if (peek() && peek().t === '.') next(); p = toks.length; return; }
      case 'ACCEPT': { next(); if (peek() && peek().t === 'w'){ V[next().v] = ''; } if (peek() && peek().t === '.') next(); return; }
      default: { next(); if (peek() && peek().t === '.') next(); return; }
    }
  }
  function scanUntilBlock(){
    var depth = 0, q = p;
    while (q < toks.length){
      if (toks[q].t === 'w' && toks[q].v === 'PERFORM') depth++;
      if (toks[q].t === 'w' && toks[q].v === 'END-PERFORM'){ if (depth === 0) return q; depth--; }
      q++;
    }
    return toks.length;
  }
  function skipUntil(word){
    var depth = 0;
    while (peek()){
      if (peek().t === 'w' && peek().v === 'IF') depth++;
      if (peek().t === 'w' && peek().v === 'END-IF'){ if (depth === 0) return; depth--; }
      if (depth === 0 && peek().t === 'w' && peek().v === word) return;
      next();
    }
  }

  /* 段落表 */
  var paraMap = {};
  for (var i2 = 0; i2 < toks.length - 1; i2++){
    if (toks[i2].t === 'w' && toks[i2+1].t === '.' && !/^(DISPLAY|MOVE|ADD|IF|PERFORM|STOP|COMPUTE|ELSE|THEN|END-IF|END-PERFORM)$/.test(toks[i2].v)){
      if (!paraMap[toks[i2].v]) paraMap[toks[i2].v] = i2 + 2;
    }
  }

  try {
    /* 执行主体：从 PROCEDURE DIVISION 之后开始 */
    while (peek() && steps < 200000){ steps++; if (peek().t === '.') { next(); continue; }
      var kk = peek();
      if (kk.t === 'w' && peek(1) && peek(1).t === '.' && !/^(DISPLAY|MOVE|ADD|SUBTRACT|MULTIPLY|DIVIDE|COMPUTE|IF|PERFORM|STOP|GO|ACCEPT|CALL)$/.test(kk.v)){ next(); next(); continue; }
      statement();
    }
  } catch (e){
    err = { msg: e.msg || String(e), ln: 1 };
  }
  if (!out.length && !err) out.push('（没有输出：请检查 PROCEDURE DIVISION 是否有 DISPLAY）');
  vars = { 变量数: Object.keys(V).length };
  return { out: out, err: err, vars: vars, steps: steps };
}

global.COBOL = { run: run };
})(typeof window !== 'undefined' ? window : globalThis);
