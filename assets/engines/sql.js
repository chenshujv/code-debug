/* ============================================================
   SQL 引擎（内存表）
   覆盖：CREATE TABLE / INSERT / SELECT（列、*、AS、WHERE、
        GROUP BY、ORDER BY、LIMIT、DISTINCT、COUNT/SUM/AVG/MIN/MAX、
        LIKE、IS NULL、AND/OR/NOT）/ UPDATE / DELETE
   ============================================================ */
var SQL = (function(){
'use strict';

function QErr(msg){ var e = new Error(msg); e.sql = true; return e; }

var KW = ['select','from','where','insert','into','values','create','table','update','set','delete',
          'order','by','limit','group','having','and','or','not','like','is','null','as','distinct',
          'asc','desc','count','sum','avg','min','max','offset','in','join','on','inner','left','right','outer','having'];

function lex(src){
  var s = String(src), i = 0, n = s.length, ts = [];
  while (i < n){
    var c = s[i];
    if (/\s/.test(c)){ i++; continue; }
    if (c === '-' && s[i+1] === '-'){ while (i < n && s[i] !== '\n') i++; continue; }
    if (c === "'"){
      var j = i + 1, b = '';
      while (j < n && s[j] !== "'"){ if (s[j] === "'" && s[j+1] === "'"){ b += "'"; j += 2; continue; } b += s[j++]; }
      ts.push({ k: 'str', v: b });
      i = j + 1; continue;
    }
    if (/[0-9]/.test(c)){
      var m = /^\d+(\.\d+)?/.exec(s.slice(i));
      ts.push({ k: 'num', v: parseFloat(m[0]) });
      i += m[0].length; continue;
    }
    if (/[A-Za-z_]/.test(c)){
      var m2 = /^[A-Za-z_]\w*/.exec(s.slice(i));
      var w = m2[0], lw = w.toLowerCase();
      ts.push({ k: KW.indexOf(lw) >= 0 ? 'kw' : 'id', v: w });
      i += w.length; continue;
    }
    var ops = ['<>', '!=', '<=', '>=', '||', '=', '<', '>', '+', '-', '*', '/', '%', '(', ')', ',', ';', '.', '?'];
    var found = null;
    for (var k = 0; k < ops.length; k++){ if (s.startsWith(ops[k], i)){ found = ops[k]; break; } }
    if (!found) throw QErr('无法识别的字符「' + c + '」');
    ts.push({ k: 'op', v: found });
    i += found.length;
  }
  ts.push({ k: 'eof', v: '' });
  return ts;
}

/* 表达式（WHERE / 列表达式） */

function ExprP(ts, i){ this.ts = ts; this.i = i; }
ExprP.prototype.pe = function(){ return this.ts[this.i]; };
ExprP.prototype.isKw = function(v){ var p = this.pe(); return p.k === 'kw' && p.v.toLowerCase() === v; };
ExprP.prototype.isOp = function(v){ var p = this.pe(); return p.k === 'op' && p.v === v; };
ExprP.prototype.eat = function(v){ if (this.isOp(v) || this.isKw(v)){ this.i++; return true; } return false; };
ExprP.prototype.need = function(v){ if (!this.eat(v)) throw QErr('这里需要「' + v + '」，实际是「' + (this.pe() ? (this.pe().v||this.pe().k) : 'EOF') + '」'); };

ExprP.prototype.expr = function(){ return this.or(); };
ExprP.prototype.or = function(){
  var a = this.and();
  while (this.eat('or')) a = { k: 'bin', op: 'or', a: a, b: this.and() };
  return a;
};
ExprP.prototype.and = function(){
  var a = this.not();
  while (this.eat('and')) a = { k: 'bin', op: 'and', a: a, b: this.not() };
  return a;
};
ExprP.prototype.not = function(){
  if (this.eat('not')) return { k: 'un', op: 'not', a: this.not() };
  return this.cmp();
};
ExprP.prototype.cmp = function(){
  var a = this.add();
  for (;;){
    if (this.eat('is')){
      var neg = this.eat('not');
      this.need('null');
      a = { k: 'isnull', a: a, neg: neg };
      continue;
    }
    if (this.eat('like')){
      a = { k: 'like', a: a, b: this.add() };
      continue;
    }
    if (this.isKw('in')){
      this.i++;
      this.need('(');
      if (this.ts[this.i] && String(this.ts[this.i].v).toLowerCase() === 'select'){
        var isub = this.subSelect();
        this.need(')');
        a = { k: 'in', a: a, sub: isub };
      } else {
        var ilist = [];
        do { ilist.push(this.expr()); } while (this.eat(','));
        this.need(')');
        a = { k: 'in', a: a, list: ilist };
      }
      continue;
    }
    var p = this.pe();
    if (p.k === 'op' && ['=', '<>', '!=', '<', '>', '<=', '>='].indexOf(p.v) >= 0){
      this.i++;
      a = { k: 'bin', op: p.v, a: a, b: this.add() };
      continue;
    }
    break;
  }
  return a;
};
ExprP.prototype.add = function(){
  var a = this.mul();
  while (this.isOp('+') || this.isOp('-')){ var op = this.ts[this.i++].v; a = { k: 'bin', op: op, a: a, b: this.mul() }; }
  return a;
};
ExprP.prototype.mul = function(){
  var a = this.unary();
  while (this.isOp('*') || this.isOp('/') || this.isOp('%')){ var op = this.ts[this.i++].v; a = { k: 'bin', op: op, a: a, b: this.unary() }; }
  return a;
};
ExprP.prototype.unary = function(){
  if (this.isOp('-')){ this.i++; return { k: 'neg', a: this.unary() }; }
  return this.primary();
};
ExprP.prototype.subSelect = function(){
  this.i++; // select
  var cols = [];
  do {
    if (this.isOp('*')){ this.i++; cols.push({ star: true }); continue; }
    var e = this.expr();
    var alias = null;
    if (this.isKw('as')){ this.i++; if (this.pe()) alias = this.ts[this.i++].v; }
    cols.push({ e: e, alias: alias });
  } while (this.eat(','));
  var from = null;
  if (this.isKw('from')){ this.i++; from = this.ts[this.i++].v; }
  var where = null;
  if (this.isKw('where')){ this.i++; where = this.expr(); }
  var groupBy = null;
  if (this.isKw('group')){ this.i++; if (this.isKw('by')) this.i++; groupBy = this.ts[this.i++].v; }
  var orderBy = null, desc = false;
  if (this.isKw('order')){ this.i++; if (this.isKw('by')) this.i++; if (this.pe()) orderBy = this.ts[this.i++].v; if (this.isKw('desc')){ this.i++; desc = true; } else if (this.isKw('asc')) this.i++; }
  var limit = null;
  if (this.isKw('limit')){ this.i++; limit = this.ts[this.i].v; this.i++; }
  return { k: 'select', cols: cols, from: from, where: where, groupBy: groupBy, orderBy: orderBy, desc: desc, limit: limit, distinct: false };
};

ExprP.prototype.primary = function(){
  var p = this.ts[this.i++];
  if (p.k === 'num') return { k: 'num', v: p.v };
  if (p.k === 'str') return { k: 'str', v: p.v };
  if (p.k === 'kw' && ['null'].indexOf(p.v.toLowerCase()) >= 0) return { k: 'null' };
  if (p.k === 'kw' && ['count', 'sum', 'avg', 'min', 'max'].indexOf(p.v.toLowerCase()) >= 0){
    var fn = p.v.toLowerCase();
    this.need('(');
    var arg = null;
    if (this.isOp('*')){ this.i++; arg = { k: 'star' }; }
    else arg = this.expr();
    this.need(')');
    return { k: 'agg', fn: fn, arg: arg };
  }
  if (p.k === 'id'){
    if (this.isOp('.')){ this.i++; var c2 = this.ts[this.i++]; return { k: 'col', name: c2.v, tbl: p.v }; }
    return { k: 'col', name: p.v };
  }
  if (p.k === 'op' && p.v === '('){
    if (this.ts[this.i] && String(this.ts[this.i].v).toLowerCase() === 'select'){
      var sst = this.subSelect();
      this.need(')');
      return { k: 'subq', st: sst };
    }
    this.i++;
    var e = this.expr();
    this.need(')');
    return e;
  }
  throw QErr('表达式里意外的「' + (p.v || p.k) + '」');
};

/* 语句解析 */
function parse(src){
  var ts = lex(src), i = 0, stmts = [];
  function peek(){ return ts[i]; }
  function kw(v){ var p = ts[i]; return p.k === 'kw' && p.v.toLowerCase() === v; }
  function eatKw(v){ if (kw(v)){ i++; return true; } return false; }
  function eatOp(v){ if (ts[i].k === 'op' && ts[i].v === v){ i++; return true; } return false; }
  function needOp(v){ if (!eatOp(v)) throw QErr('这里需要「' + v + '」，实际是「' + (ts[i] ? (ts[i].v||ts[i].k) : 'EOF') + '」'); }
  function needKw(v){ if (!eatKw(v)) throw QErr('这里需要「' + v.toUpperCase() + '」，实际是「' + (ts[i] ? (ts[i].v||ts[i].k) : 'EOF') + '」'); }
  function ident(){ var p = ts[i++]; if (p.k !== 'id' && p.k !== 'kw') throw QErr('这里需要名字'); return p.v; }

  while (ts[i].k !== 'eof'){
    if (eatOp(';')) continue;
    if (eatKw('create')){
      needKw('table');
      var tname = ident();
      needOp('(');
      var cols = [];
      while (true){
        var cn = ident();
        var ct = ident().toUpperCase();
        cols.push({ name: cn, type: ct });
        if (!eatOp(',')) break;
      }
      needOp(')');
      stmts.push({ k: 'create', table: tname, cols: cols });
      continue;
    }
    if (eatKw('insert')){
      needKw('into');
      var tn = ident();
      var cols2 = null;
      if (eatOp('(')){
        cols2 = [];
        while (true){ cols2.push(ident()); if (!eatOp(',')) break; }
        needOp(')');
      }
      needKw('values');
      var rows = [];
      do {
        needOp('(');
        var vals = [];
        while (true){
          var ep = new ExprP(ts, i);
          var e = ep.expr();
          i = ep.i;
          vals.push(e);
          if (!eatOp(',')) break;
        }
        needOp(')');
        rows.push(vals);
      } while (eatOp(','));
      stmts.push({ k: 'insert', table: tn, cols: cols2, rows: rows });
      continue;
    }
    if (eatKw('select')){ stmts.push(parseSelect()); continue; }
    if (eatKw('update')){
      var ut = ident();
      needKw('set');
      var sets = [];
      do {
        var sc = ident();
        needOp('=');
        var se = new ExprP(ts, i);
        var ex = se.expr(); i = se.i;
        sets.push([sc, ex]);
      } while (eatOp(','));
      var uw = null;
      if (eatKw('where')){ var we = new ExprP(ts, i); uw = we.expr(); i = we.i; }
      stmts.push({ k: 'update', table: ut, sets: sets, where: uw });
      continue;
    }
    if (eatKw('delete')){
      needKw('from');
      var dt = ident();
      var dw = null;
      if (eatKw('where')){ var de = new ExprP(ts, i); dw = de.expr(); i = de.i; }
      stmts.push({ k: 'delete', table: dt, where: dw });
      continue;
    }
    throw QErr('不支持的语句：' + (ts[i].v || ts[i].k));
  }

  function parseSelect(){
    var distinct = eatKw('distinct');
    var cols = [];
    do {
      if (eatOp('*')){ cols.push({ star: true }); continue; }
      var ep = new ExprP(ts, i);
      var e = ep.expr();
      i = ep.i;
      var alias = null;
      if (eatKw('as')) alias = ident();
      else if (peek().k === 'id' && !(peek().k === 'kw')) { alias = null; }
      cols.push({ e: e, alias: alias });
    } while (eatOp(','));
    var from = null;
    if (eatKw('from')) from = ident();
    var joins = [];
    for (;;){
      var jt = null;
      if (eatKw('inner')){ needKw('join'); jt = 'inner'; }
      else if (eatKw('left')){ eatKw('outer'); needKw('join'); jt = 'left'; }
      else if (eatKw('join')){ jt = 'inner'; }
      if (!jt) break;
      var jtab = ident();
      var jon = null;
      if (eatKw('on')){ var jp = new ExprP(ts, i); jon = jp.expr(); i = jp.i; }
      joins.push({ table: jtab, on: jon, left: jt === 'left' });
    }
    var where = null;
    if (eatKw('where')){ var wp = new ExprP(ts, i); where = wp.expr(); i = wp.i; }
    var groupBy = null;
    if (eatKw('group')){ needKw('by'); groupBy = ident(); if (eatOp('.')) groupBy += '.' + ident(); }
    var having = null;
    if (eatKw('having')){ var hp = new ExprP(ts, i); having = hp.expr(); i = hp.i; }
    var orderBy = null, desc = false;
    if (eatKw('order')){
      needKw('by');
      orderBy = ident();
      if (eatOp('.')) orderBy += '.' + ident();
      if (eatKw('desc')) desc = true; else eatKw('asc');
    }
    var limit = null;
    if (eatKw('limit')){ var lp = ts[i++]; limit = lp.v; }
    return { k: 'select', cols: cols, from: from, joins: joins, where: where, groupBy: groupBy, having: having, orderBy: orderBy, desc: desc, limit: limit, distinct: distinct };
  }

  return stmts;
}

/* 执行 */
var ACTIVE_DB = null;
function DB(){ this.tables = {}; }
DB.prototype.get = function(n){
  if (!this.tables[n]) throw QErr('表「' + n + '」不存在');
  return this.tables[n];
};

function val(v){ return v === null || v === undefined ? null : v; }

function evalExpr(node, row, group){
  switch (node.k){
    case 'num': return node.v;
    case 'str': return node.v;
    case 'null': return null;
    case 'star': return 1;
    case 'col': {
      if (row){
        if (node.tbl && Object.prototype.hasOwnProperty.call(row, node.tbl + '.' + node.name)) return row[node.tbl + '.' + node.name];
        if (Object.prototype.hasOwnProperty.call(row, node.name)) return row[node.name];
      }
      throw QErr('没有列「' + (node.tbl ? node.tbl + '.' : '') + node.name + '」');
    }
    case 'neg': return -Number(evalExpr(node.a, row, group));
    case 'un': return !truthy(evalExpr(node.a, row, group));
    case 'isnull': {
      var v = evalExpr(node.a, row, group);
      var isn = (v === null || v === undefined);
      return node.neg ? !isn : isn;
    }
    case 'like': {
      var lv = String(evalExpr(node.a, row, group));
      var pat = String(evalExpr(node.b, row, group));
      var re = '^' + pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.') + '$';
      return new RegExp(re).test(lv);
    }
    case 'subq': {
      if (!ACTIVE_DB) throw QErr('子查询需要数据库上下文');
      var sr = execSelect(ACTIVE_DB, node.st);
      return sr.rows.length ? sr.rows[0][0] : null;
    }
    case 'in': {
      var iv = evalExpr(node.a, row, group);
      if (node.sub){
        var rr2 = execSelect(ACTIVE_DB, node.sub);
        return rr2.rows.some(function(r2){ return r2[0] === iv; });
      }
      return node.list.some(function(x){ return evalExpr(x, row, group) === iv; });
    }
    case 'agg': {
      if (!group) throw QErr('聚合函数只能用在外层查询');
      var vals = group.map(function(r){
        if (node.arg.k === 'star') return 1;
        return evalExpr(node.arg, r, null);
      });
      switch (node.fn){
        case 'count': return node.arg.k === 'star' ? group.length : vals.filter(function(v){ return v !== null && v !== undefined; }).length;
        case 'sum': return vals.reduce(function(a, b){ return a + Number(b || 0); }, 0);
        case 'avg': { var nz = vals.filter(function(v){ return v !== null && v !== undefined; }); return nz.length ? nz.reduce(function(a, b){ return a + Number(b); }, 0) / nz.length : null; }
        case 'min': return vals.reduce(function(a, b){ return (b !== null && (a === null || b < a)) ? b : a; }, null);
        case 'max': return vals.reduce(function(a, b){ return (b !== null && (a === null || b > a)) ? b : a; }, null);
      }
      throw QErr('未知聚合函数');
    }
    case 'bin': {
      if (node.op === 'and'){ return truthy(evalExpr(node.a, row, group)) && truthy(evalExpr(node.b, row, group)); }
      if (node.op === 'or'){ return truthy(evalExpr(node.a, row, group)) || truthy(evalExpr(node.b, row, group)); }
      var a = evalExpr(node.a, row, group), b = evalExpr(node.b, row, group);
      switch (node.op){
        case '=': return a === b || (typeof a === 'number' && typeof b === 'number' && a === b);
        case '<>': case '!=': return !(a === b);
        case '<': return a < b;
        case '>': return a > b;
        case '<=': return a <= b;
        case '>=': return a >= b;
        case '+': return (typeof a === 'number' || typeof b === 'number') ? Number(a) + Number(b) : String(a) + String(b);
        case '-': return Number(a) - Number(b);
        case '*': return Number(a) * Number(b);
        case '/': return Number(a) / Number(b);
        case '%': return Number(a) % Number(b);
      }
      throw QErr('未知运算「' + node.op + '」');
    }
  }
  throw QErr('无法求值的表达式');
}

function truthy(v){ return !(v === null || v === undefined || v === false || v === 0); }

function fmtCell(v){
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2);
  return String(v);
}

function tableText(headers, rows){
  var w = headers.map(function(h, i){
    var m = String(h).length;
    rows.forEach(function(r){ m = Math.max(m, String(fmtCell(r[i])).length); });
    return m;
  });
  var line = function(){ return '+' + w.map(function(x){ return '-'.repeat(x + 2); }).join('+') + '+'; };
  var mk = function(cells){ return '| ' + cells.map(function(c, i){ return String(c).padEnd(w[i]); }).join(' | ') + ' |'; };
  var out = [line(), mk(headers), line()];
  rows.forEach(function(r){ out.push(mk(r.map(fmtCell))); });
  out.push(line());
  return out.join('\n');
}

function run(src, db){
  if (!(db instanceof DB)) db = new DB();
  ACTIVE_DB = db;
  var out = [];
  try {
    var stmts = parse(src);
    stmts.forEach(function(st){
      if (st.k === 'create'){
        db.tables[st.table] = { name: st.table, cols: st.cols, rows: [] };
        out.push('CREATE TABLE ' + st.table + '（' + st.cols.length + ' 列）');
      }
      else if (st.k === 'insert'){
        var t = db.get(st.table);
        var before = t.rows.length;
        // 重新解析 VALUES（在 parse 里已存表达式）
        st.rows.forEach(function(vals){
          var row = {};
          var names = st.cols || t.cols.map(function(c){ return c.name; });
          vals.forEach(function(e, idx){
            row[names[idx]] = evalExpr(e, null, null);
          });
          t.cols.forEach(function(c){ if (!(c.name in row)) row[c.name] = null; });
          t.rows.push(row);
        });
        out.push('INSERT ' + (t.rows.length - before) + ' 行 → ' + st.table);
      }
      else if (st.k === 'select'){
        var r = execSelect(db, st);
        out.push(tableText(r.headers, r.rows));
        out.push('(' + r.rows.length + ' 行)');
      }
      else if (st.k === 'update'){
        var ut = db.get(st.table);
        var n = 0;
        ut.rows.forEach(function(row){
          if (!st.where || truthy(evalExpr(st.where, row, null))){
            st.sets.forEach(function(s){ row[s[0]] = evalExpr(s[1], row, null); });
            n++;
          }
        });
        out.push('UPDATE ' + n + ' 行 → ' + st.table);
      }
      else if (st.k === 'delete'){
        var dt = db.get(st.table);
        var before2 = dt.rows.length;
        dt.rows = dt.rows.filter(function(row){ return st.where && !truthy(evalExpr(st.where, row, null)); });
        out.push('DELETE ' + (before2 - dt.rows.length) + ' 行 → ' + st.table);
      }
    });
  } catch (e){
    return { out: out, err: { msg: e.message, ln: 0 }, vars: {}, db: db };
  }
  return { out: out, err: null, vars: {}, db: db };
}

function execSelect(db, st){
  var t = st.from ? db.get(st.from) : null;
  var base = t ? t.rows.slice() : [{}];
  if (st.from && !(st.joins || []).length) base = base.map(function(r){ var m = {}; for (var k in r) m[k] = r[k]; return m; });
  (st.joins || []).forEach(function(j){
    var jt = db.get(j.table);
    var merged = [];
    base.forEach(function(r){
      var hit = false;
      jt.rows.forEach(function(r2){
        var m = {};
        for (var k in r) m[k] = r[k];
        for (var k2 in r2) m[k2] = r2[k2];
        for (var k3 in r) m[j.table + '.' + k3] = r[k3];
        if (st.from) for (var k4 in r) m[st.from + '.' + k4] = r[k4];
        for (var k5 in r2) m[j.table + '.' + k5] = r2[k5];
        if (!j.on || truthy(evalExpr(j.on, m, null))){ merged.push(m); hit = true; }
      });
      if (!hit && j.left){
        var lm = {}; for (var kk in r) lm[kk] = r[kk];
        for (var kk2 in r) lm[j.table + '.' + kk2] = null;
        merged.push(lm);
      }
    });
    base = merged;
  });
  if (st.where) base = base.filter(function(r){ return truthy(evalExpr(st.where, r, null)); });

  var hasAgg = st.cols.some(function(c){ return c.e && c.e.k === 'agg'; });
  var headers = [], rows = [];

  var colName = function(c, i){
    if (c.star) return '*';
    if (c.alias) return c.alias;
    if (c.e.k === 'col') return c.e.name;
    if (c.e.k === 'agg') return c.e.fn.toUpperCase() + '(' + (c.e.arg.k === 'star' ? '*' : c.e.arg.name || '?') + ')';
    return 'col' + (i + 1);
  };

  if (st.cols.length === 1 && st.cols[0].star){
    headers = t ? t.cols.map(function(c){ return c.name; }) : [];
    rows = base.map(function(r){ return headers.map(function(h){ return r[h]; }); });
  } else if (hasAgg || st.groupBy){
    var groups = {};
    if (st.groupBy){
      base.forEach(function(r){
        var gk = st.groupBy;
        var gv = (gk in r) ? r[gk] : (gk.indexOf('.') > 0 ? r[gk.split('.').pop()] : r[gk]);
        var k = String(gv);
        (groups[k] = groups[k] || []).push(r);
      });
    } else {
      groups['__all'] = base;
    }
    headers = st.cols.map(colName);
    Object.keys(groups).forEach(function(k){
      var g = groups[k];
      if (st.having && !truthy(evalExpr(st.having, g[0] || {}, g))) return;
      var first = g[0] || {};
      rows.push(st.cols.map(function(c){
        if (c.e.k === 'col') return first[c.e.name];
        return evalExpr(c.e, first, g);
      }));
    });
  } else {
    headers = st.cols.map(colName);
    rows = base.map(function(r){ return st.cols.map(function(c){ return evalExpr(c.e, r, null); }); });
  }

  if (st.orderBy){
    var oi = headers.indexOf(st.orderBy);
    if (oi < 0 && st.orderBy.indexOf('.') > 0) oi = headers.indexOf(st.orderBy.split('.').pop());
    if (oi < 0) throw QErr('ORDER BY 的列「' + st.orderBy + '」不在结果里');
    rows.sort(function(a, b){
      var x = a[oi], y = b[oi];
      if (x === y) return 0;
      var c = (x < y) ? -1 : 1;
      return st.desc ? -c : c;
    });
  }
  if (st.limit !== null && st.limit !== undefined) rows = rows.slice(0, st.limit);

  return { headers: headers, rows: rows };
}

return { run: run, DB: DB, lang: 'sql' };
})();
