/* Prolog（Datalog 子集）：事实 + 规则 + 迭代推导 + 查询匹配
   支持：常量、变量、复合项、列表；内置 write/nl 在结果中输出 */
(function(global){
'use strict';

var idSeq = 0;
function mkVar(n){ return { k: 'var', n: n || ('_' + (++idSeq)), id: ++idSeq }; }
function isVar(t){ return t && t.k === 'var'; }

/* ---------- 词法 ---------- */
function lex(src){
  var toks = [], i = 0, n = src.length;
  while (i < n){
    var c = src[i];
    if (c === '%' || (c === '/' && src[i+1] === '/')){ while (i < n && src[i] !== '\n') i++; continue; }
    if (/\s/.test(c)){ i++; continue; }
    if (c === ':' && src[i+1] === '-'){ toks.push({ t: ':-' }); i += 2; continue; }
    if (c === '?' && src[i+1] === '-'){ toks.push({ t: '?-' }); i += 2; continue; }
    if (c === '\\' && src[i+1] === '+'){ toks.push({ t: 'naf' }); i += 2; continue; }
    if (c === '<' && src[i+1] === '='){ toks.push({ t: '=<' }); i += 2; continue; }
    if (c === '>' && src[i+1] === '='){ toks.push({ t: '>=' }); i += 2; continue; }
    if (c === '!' && src[i+1] === '='){ toks.push({ t: '!=' }); i += 2; continue; }
    if (c === '!'){ toks.push({ t: 'cut' }); i++; continue; }
    if ('()[],.;|<>'.indexOf(c) >= 0){ toks.push({ t: c }); i++; continue; }
    if ('+-*/'.indexOf(c) >= 0){ toks.push({ t: 'op', v: c }); i++; continue; }
    if (/[0-9]/.test(c)){
      var j = i; while (j < n && /[0-9.]/.test(src[j])) j++;
      toks.push({ t: 'num', v: parseFloat(src.slice(i, j)) }); i = j; continue;
    }
    if (c === '"'){
      var k = i + 1, b = '';
      while (k < n && src[k] !== '"'){ if (src[k] === '\\') k++; b += src[k]; k++; }
      toks.push({ t: 'str', v: b }); i = k + 1; continue;
    }
    if (c === "'"){
      var k2 = i + 1, b2 = '';
      while (k2 < n && src[k2] !== "'"){ b2 += src[k2]; k2++; }
      toks.push({ t: 'qatom', v: b2 }); i = k2 + 1; continue;
    }
    if (/[A-Z_]/.test(c)){
      var j2 = i; while (j2 < n && /[A-Za-z0-9_]/.test(src[j2])) j2++;
      toks.push({ t: 'var', v: src.slice(i, j2) }); i = j2; continue;
    }
    if (/[a-z]/.test(c)){
      var j3 = i; while (j3 < n && /[A-Za-z0-9_]/.test(src[j3])) j3++;
      toks.push({ t: 'atom', v: src.slice(i, j3) }); i = j3; continue;
    }
    if (c === '='){ toks.push({ t: '=' }); i++; continue; }
    toks.push({ t: 'bad', v: c }); i++;
  }
  return toks;
}

/* ---------- 语法 ---------- */
function parse(toks){
  var i = 0, scope = {};
  function resetScope(){ scope = {}; }
  function peek(){ return toks[i]; }
  function next(){ return toks[i++]; }
  function fail(m){ throw { msg: m }; }

  function term(){
    var tk = peek();
    if (!tk) fail('语法错误：项不完整（可能是末尾缺少句号）');
    if (tk.t === 'num'){ next(); return { k: 'num', v: tk.v }; }
    if (tk.t === 'str'){ next(); return { k: 'str', v: tk.v }; }
    if (tk.t === 'qatom'){ next(); return { k: 'atom', v: tk.v }; }
    if (tk.t === 'var'){
      next();
      if (tk.v !== '_' && scope[tk.v]) return scope[tk.v];
      var v = mkVar(tk.v);
      if (tk.v !== '_') scope[tk.v] = v;
      return v;
    }
    if (tk.t === 'atom'){
      next();
      if (peek() && peek().t === '('){
        next();
        var a = [];
        if (peek() && peek().t === ')'){ next(); return { k: 'cm', f: tk.v, a: a }; }
        a.push(term());
        while (peek() && peek().t === ','){ next(); a.push(term()); }
        if (!peek() || peek().t !== ')') fail('第 ' + (i+1) + ' 个记号处缺少 )');
        next();
        return { k: 'cm', f: tk.v, a: a };
      }
      return { k: 'atom', v: tk.v };
    }
    if (tk.t === '['){
      next();
      var it = [], tail = { k: 'atom', v: '[]' };
      if (peek() && peek().t === ']'){ next(); return { k: 'list', it: it, tail: tail }; }
      it.push(term());
      while (peek() && peek().t === ','){ next(); it.push(term()); }
      if (peek() && peek().t === '|'){ next(); tail = term(); }
      if (!peek() || peek().t !== ']') fail('列表缺少 ]');
      next();
      return { k: 'list', it: it, tail: tail };
    }
    if (tk.t === 'op' && tk.v === '-'){ next(); var e = term(); return { k: 'num', v: -(e.v || 0) }; }
    if (tk.t === '('){ next(); var e2 = term(); if (!peek() || peek().t !== ')') fail('缺少 )'); next(); return e2; }
    fail('无法解析的记号：' + (tk.v || tk.t));
  }

  function expr(){
    var a = term();
    while (peek() && peek().t === 'op'){
      var op = next().v;
      var b = term();
      a = { k: 'cm', f: op, a: [a, b] };
    }
    return a;
  }

  /* 目标：一个原子项，可带比较（X > 3）/ is / cut */
  function goal(){
    if (peek() && peek().t === 'cut'){ next(); return { k: 'cut' }; }
    var t = expr();
    var tkI = peek();
    if (tkI && tkI.t === 'atom' && tkI.v === 'is'){ next(); return { k: 'is', l: t, r: expr() }; }
    var tk = peek();
    if (tk && (tk.t === '<' || tk.t === '>' || tk.t === '=<' || tk.t === '>=' || tk.t === '!=' || tk.t === '=')){
      next();
      var rhs = expr();
      return { k: 'cmp', op: tk.t, l: t, r: rhs };
    }
    return t;
  }
  function goals(){
    var gs = [goal()];
    while (peek() && peek().t === ','){
      next();
      var neg = false;
      if (peek() && peek().t === 'naf'){ next(); neg = true; }
      var g = goal();
      if (neg) g = { k: 'not', g: g };
      gs.push(g);
    }
    return gs;
  }

  var facts = [], rules = [], query = null;
  while (i < toks.length){
    resetScope();
    if (peek().t === '?-'){ next(); query = goals(); if (peek() && peek().t === '.') next(); break; }
    resetScope();
    var head = term();
    if (peek() && peek().t === ':-'){
      next();
      var body = goals();
      if (peek() && peek().t === '.') next();
      rules.push({ h: head, b: body });
    } else {
      if (peek() && peek().t === '.') next();
      facts.push(head);
    }
  }
  return { facts: facts, rules: rules, query: query };
}

/* ---------- 项操作 ---------- */
function show(t){
  if (!t) return '';
  if (t.k === 'var') return t.n;
  if (t.k === 'num') return String(t.v);
  if (t.k === 'str') return '"' + t.v + '"';
  if (t.k === 'atom') return t.v;
  if (t.k === 'list'){
    var out = [], cur = t, guard = 0;
    while (cur.k === 'list' && guard++ < 30){
      for (var i = 0; i < cur.it.length; i++) out.push(show(cur.it[i]));
      cur = cur.tail;
    }
    if (cur.k === 'atom' && cur.v === '[]') return '[' + out.join(', ') + ']';
    return '[' + out.join(', ') + ' | ' + show(cur) + ']';
  }
  if (t.k === 'cm') return t.f + '(' + t.a.map(show).join(', ') + ')';
  return '?';
}
/* 键：用于集合去重（把变量归一为 $） */
function key(t, map){
  if (t.k === 'var') return '$';
  if (t.k === 'num') return '#' + t.v;
  if (t.k === 'str') return '"' + t.v + '"';
  if (t.k === 'atom') return t.v;
  if (t.k === 'list') return '[' + t.it.map(function(x){ return key(x, map); }).join(',') + '|' + key(t.tail, map) + ']';
  return t.f + '(' + t.a.map(function(x){ return key(x, map); }).join(',') + ')';
}
function ground(t){
  if (isVar(t)) return false;
  if (t.k === 'list') return t.it.every(ground) && ground(t.tail);
  if (t.k === 'cm') return t.a.every(ground);
  return true;
}
function clone(t, map){
  map = map || {};
  if (isVar(t)){ if (!map[t.id]) map[t.id] = mkVar(t.n); return map[t.id]; }
  if (t.k === 'list') return { k: 'list', it: t.it.map(function(x){ return clone(x, map); }), tail: clone(t.tail, map) };
  if (t.k === 'cm') return { k: 'cm', f: t.f, a: t.a.map(function(x){ return clone(x, map); }) };
  return t;
}
function subst(t, b){
  if (isVar(t)) return b[t.id] ? subst(b[t.id], b) : t;
  if (t.k === 'list') return { k: 'list', it: t.it.map(function(x){ return subst(x, b); }), tail: subst(t.tail, b) };
  if (t.k === 'cm') return { k: 'cm', f: t.f, a: t.a.map(function(x){ return subst(x, b); }) };
  return t;
}
/* 合一：把 a 与 c 匹配到同一个绑定表（破坏性写入 b），失败返回 false */
function unify(a, c, b){
  a = subst(a, b); c = subst(c, b);
  if (isVar(a)){ if (isVar(c) && a.id === c.id) return true; b[a.id] = c; return true; }
  if (isVar(c)){ b[c.id] = a; return true; }
  if (a.k !== c.k) return false;
  if (a.k === 'num' || a.k === 'str' || a.k === 'atom') return a.v === c.v;
  if (a.k === 'list'){
    if (a.it.length !== c.it.length) return false;
    for (var i = 0; i < a.it.length; i++) if (!unify(a.it[i], c.it[i], b)) return false;
    return unify(a.tail, c.tail, b);
  }
  if (a.f !== c.f || a.a.length !== c.a.length) return false;
  for (var j = 0; j < a.a.length; j++) if (!unify(a.a[j], c.a[j], b)) return false;
  return true;
}
function toNum(t, b){
  t = subst(t, b);
  if (t.k === 'num') return t.v;
  if (t.k === 'str'){ var v = parseFloat(t.v); return isNaN(v) ? 0 : v; }
  if (t.k === 'atom' && /^-?\d+(\.\d+)?$/.test(t.v)) return parseFloat(t.v);
  return NaN;
}
function arith(t, b){
  t = subst(t, b);
  if (t.k === 'num') return t.v;
  if (t.k === 'cm'){
    var v = t.a.map(function(x){ return arith(x, b); });
    switch (t.f){
      case '+': return v[0] + v[1];
      case '-': return v.length > 1 ? v[0] - v[1] : -v[0];
      case '*': return v[0] * v[1];
      case '/': return v[1] ? v[0] / v[1] : NaN;
      case 'mod': return v[0] % v[1];
      case 'abs': return Math.abs(v[0]);
      case 'min': return Math.min.apply(null, v);
      case 'max': return Math.max.apply(null, v);
      case 'length': return Array.isArray(v[0]) ? v[0].length : NaN;
    }
  }
  return toNum(t, b);
}

/* ---------- 推导 ---------- */
function run(src){
  var out = [], err = null, steps = 0;
  var ast;
  try { ast = parse(lex(src)); }
  catch (e){ return { out: [], err: { msg: e.msg || String(e), ln: 1 }, vars: {}, steps: 0 }; }

  /* 事实库 */
  var factSet = {};      /* key -> 事实项 */
  function addFact(t){
    if (!ground(t)) return false;
    var k = key(t);
    if (factSet[k]) return false;
    factSet[k] = t;
    return true;
  }
  ast.facts.forEach(function(f){
    if (f.k === 'cm' || f.k === 'atom') addFact(f);
  });
  var facts = function(){ return Object.keys(factSet).map(function(k){ return factSet[k]; }); };

  var MAX = 20000, rounds = 0;
  var added = true;
  while (added && rounds < 30){
    added = false; rounds++;
    var snapshot = facts();
    for (var ri = 0; ri < ast.rules.length && steps < MAX * 4; ri++){
      var r = ast.rules[ri];
      var envs = [{}];
      for (var gi = 0; gi < r.b.length; gi++){
        var g = r.b[gi];
        var nextEnvs = [];
        for (var ei = 0; ei < envs.length; ei++){
          var b = envs[ei];
          if (g.k === 'cmp'){
            var l = arith(g.l, b), rr = arith(g.r, b);
            var ok = g.op === '<' ? l < rr : g.op === '>' ? l > rr : g.op === '=<' ? l <= rr : g.op === '>=' ? l >= rr : g.op === '!=' ? l !== rr : l === rr;
            if (ok) nextEnvs.push(b);
            continue;
          }
          if (g.k === 'is'){
            var iv = arith(g.r, b);
            var ib = {};
            for (var ik in b) ib[ik] = b[ik];
            if (g.l.k === 'var') ib[g.l.id] = { k: 'num', v: iv };
            nextEnvs.push(ib);
            continue;
          }
          if (g.k === 'cut'){ nextEnvs.push(b); continue; }
          if (g.k === 'not'){
            var found = false;
            for (var fi = 0; fi < snapshot.length && !found; fi++){
              if ((snapshot[fi].k === 'cm' || snapshot[fi].k === 'atom') && matchOne(g.g, snapshot[fi], b)) found = true;
            }
            if (!found) nextEnvs.push(b);
            continue;
          }
          for (var fj = 0; fj < snapshot.length; fj++){
            var nb = {};
            for (var q in b) nb[q] = b[q];
            if (matchOne(g, snapshot[fj], nb)) nextEnvs.push(nb);
          }
        }
        envs = nextEnvs;
        if (!envs.length) break;
      }
      for (var hi = 0; hi < envs.length; hi++){
        var h = subst(r.h, envs[hi]);
        if (ground(h) && addFact(h)){ added = true; }
      }
    }
    steps += snapshot.length;
  }

  /* 查询 */
  var count = 0;
  if (!ast.query){
    out.push('已载入事实 ' + facts().length + ' 条，规则 ' + ast.rules.length + ' 条');
    var byName = {};
    facts().forEach(function(f){
      var n = f.k === 'cm' ? f.f + '/' + f.a.length : f.v + '/0';
      byName[n] = (byName[n] || 0) + 1;
    });
    Object.keys(byName).sort().forEach(function(n){ out.push('  ' + n + '  ' + byName[n] + ' 条'); });
    return { out: out, err: null, vars: {}, steps: steps };
  }

  /* 顶层查询：第一条目标做匹配，其余条件过滤 */
  var q0 = ast.query[0];
  var qvars = [];
  (function collect(t){
    if (!t) return;
    if (isVar(t)){ if (!qvars.some(function(v){ return v.id === t.id; })) qvars.push(t); }
    else if (t.k === 'cm') t.a.forEach(collect);
    else if (t.k === 'list'){ t.it.forEach(collect); collect(t.tail); }
  })(q0);

  var all = facts();
  for (var fi2 = 0; fi2 < all.length; fi2++){
    var b2 = {};
    if (!matchOne(q0, all[fi2], b2)) continue;
    var pass = true;
    for (var k2 = 1; k2 < ast.query.length; k2++){
      var g2 = ast.query[k2];
      if (g2.k === 'cmp'){
        var lv = arith(g2.l, b2), rv = arith(g2.r, b2);
        pass = g2.op === '<' ? lv < rv : g2.op === '>' ? lv > rv : g2.op === '=<' ? lv <= rv : g2.op === '>=' ? lv >= rv : g2.op === '!=' ? lv !== rv : lv === rv;
      } else if (g2.k === 'is'){
        var isv = arith(g2.r, b2);
        if (g2.l.k === 'var') b2[g2.l.id] = { k: 'num', v: isv };
        pass = true;
      } else if (g2.k === 'cut'){
        pass = true;
      } else if (g2.k === 'not'){
        pass = true;
        for (var f3 = 0; f3 < all.length; f3++){ if (matchOne(g2.g, all[f3], b2)){ pass = false; break; } }
      } else if (g2.k === 'cm' && (g2.f === 'write' || g2.f === 'writeln' || g2.f === 'nl')){
        pass = true;
      } else {
        pass = false;
        for (var f4 = 0; f4 < all.length; f4++){ var nb2 = {}; for (var z in b2) nb2[z] = b2[z]; if (matchOne(g2, all[f4], nb2)){ pass = true; b2 = nb2; break; } }
      }
      if (!pass) break;
    }
    if (!pass) continue;
    count++;
    var parts = [];
    qvars.forEach(function(v){
      var val = subst(v, b2);
      if (isVar(val)) return;
      parts.push(v.n + ' = ' + show(val));
    });
    if (ast.query.some(function(g){ return g.k === 'cm' && (g.f === 'write' || g.f === 'writeln'); })){
      /* 查询里带 write：输出文本 */
      var w = ast.query.filter(function(g){ return g.k === 'cm' && (g.f === 'write' || g.f === 'writeln'); })[0];
      out.push(w.a.map(function(x){
        var val = subst(x, b2);
        return isVar(val) ? val.n : (val.k === 'str' ? val.v : show(val));
      }).join(''));
    } else {
      out.push(parts.length ? parts.join(', ') + '  ;' : 'true  ;');
    }
  }
  if (count === 0) out.push('false.');
  else {
    out.push('');
    out.push('共 ' + count + ' 个解 · 事实库 ' + all.length + ' 条 · ' + steps + ' 步推导');
  }
  return { out: out, err: err, vars: { 解: count, 事实: all.length }, steps: steps };
}

/* 单个事实匹配（不回溯），用于过滤 */
function matchOne(g, f, b){
  if (g.k === 'not') return true;
  if (g.k === 'cmp') return true;
  if (g.k === 'is') return true;
  if (g.k === 'cut') return true;
  var nb = {};
  for (var k in b) nb[k] = b[k];
  if (!unify(g, f, nb)) return false;
  for (var k2 in nb) b[k2] = nb[k2];
  return true;
}

global.PROLOG = { run: run };
})(typeof window !== 'undefined' ? window : globalThis);
