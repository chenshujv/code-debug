/* ============================================================
   AWK 子集：BEGIN/pattern/END、$1..$n、NR/NF、print/printf
   数据段写在 #DATA 之后
   ============================================================ */
var AWK = (function(){
  'use strict';
  function AErr(m){ var e = new Error(m); e.ln = 0; return e; }

  function splitTop(s, ch){
    var out = [], d = 0, cur = '', q = false;
    for (var i = 0; i < s.length; i++){
      var c = s[i];
      if (c === '"') q = !q;
      if (!q && (c === '(' || c === '[')) d++;
      if (!q && (c === ')' || c === ']')) d--;
      if (!q && d === 0 && c === ch){ out.push(cur); cur = ''; continue; }
      cur += c;
    }
    out.push(cur);
    return out;
  }

  function parse(src){
    src = String(src).replace(/\}\s*(END|BEGIN)\s*\{/g, '}\n$1 {').replace(/\}\s*\{/g, '}\n{');
    var lines = src.split('\n');
    var rules = [], data = [], inData = false;
    var i = 0;
    while (i < lines.length){
      var raw = lines[i];
      if (/^\s*#DATA\b/.test(raw)){ inData = true; i++; continue; }
      if (inData){ data.push(raw); i++; continue; }
      if (/^\s*(\/\/|#)/.test(raw) || raw.trim() === ''){ i++; continue; }

      // 收集直到花括号平衡
      var head = raw, body = null;
      var open = raw.indexOf('{');
      if (open >= 0){
        head = raw.slice(0, open).trim();
        var depth = 1, acc = raw.slice(open + 1), j = i;
        while (depth > 0){
          for (var k = 0; k < acc.length; k++){
            if (acc[k] === '{') depth++;
            else if (acc[k] === '}') depth--;
          }
          if (depth > 0){
            j++;
            if (j >= lines.length) throw AErr('规则缺少 }');
            acc += '\n' + lines[j];
          }
        }
        var close = acc.lastIndexOf('}');
        body = acc.slice(0, close);
        i = j + 1;
      } else {
        i++;
      }

      var kind = 'rule';
      var up = head.toUpperCase();
      if (up === 'BEGIN') kind = 'begin';
      else if (up === 'END') kind = 'end';
      else if (head === '') kind = 'always';

      rules.push({ kind: kind, cond: head, body: body });
    }
    return { rules: rules, data: data };
  }

  function stmts(body){
    if (!body) return [];
    var out = [];
    body.split('\n').forEach(function(line){
      var t = line.trim();
      if (!t || t[0] === '#') return;
      splitTop(t, ';').forEach(function(x){ if (x.trim()) out.push(x.trim()); });
    });
    return out;
  }

  function run(src, meta){
    var prog = parse(src);
    var STDIN_TXT = String((meta && meta.stdin) || (typeof window !== 'undefined' && window.__STDIN) || '');
    if (!prog.data.length && STDIN_TXT.length) prog.data = STDIN_TXT.split(/\r?\n/);
    var out = [], buf = '';
    var NR = 0, NF = 0;
    var vars = Object.create(null);
    var fields = [''];
    var steps = 0;

    function field(n){
      if (n === 0) return fields[0];
      return fields[n] === undefined ? '' : fields[n];
    }
    function toNum(v){
      if (typeof v === 'number') return v;
      var f = parseFloat(v);
      return isNaN(f) ? 0 : f;
    }
    function truthy(v){ if (typeof v === 'boolean') return v; return toNum(v) !== 0 || (typeof v === 'string' && v !== ''); }
    function disp(v){ return String(v); }

    var cache = Object.create(null);
    function evalJs(expr){
      var js = String(expr)
        .replace(/\$NF|\$nf/g, 'F(__NF)')
        .replace(/\$(\d+)/g, 'F($1)')
        .replace(/\bNR\b/g, '__NR').replace(/\bNF\b/g, '__NF')
        .replace(/<>/g, '!=')
        .replace(/\btrue\b/gi, '1').replace(/\bfalse\b/gi, '0');
      var fn = cache[js];
      if (!fn){ fn = new Function('F', '__NR', '__NF', 'V', 'with (V) { return (' + js + '); }'); cache[js] = fn; }
      try { return fn(field, NR, NF, vars); }
      catch (e){ throw AErr('表达式出错：' + expr + ' → ' + e.message); }
    }

    function doPrint(args, nl, fmt){
      var vals = args.map(function(a){ return evalJs(a); });
      if (fmt){
        var k = 0;
        var s = String(vals[0]).replace(/%([0-9.]*)([dsfcx%])/g, function(_, w, t){
          if (t === '%') return '%';
          var v = vals[++k];
          if (t === 'f'){ var d = /\.(\d)/.exec(w); return Number(v).toFixed(d ? +d[1] : 6); }
          if (t === 'd') return String(Math.trunc(Number(v)));
          if (t === 'x') return (Number(v) >>> 0).toString(16);
          if (t === 'c') return String.fromCharCode(Number(v));
          return String(v);
        });
        var parts = s.split('\n');
        if (parts.length > 1){
          for (var q = 0; q < parts.length - 1; q++){ out.push(buf + parts[q]); buf = ''; }
          buf += parts[parts.length - 1];
        } else buf += s;
      } else {
        buf += vals.map(disp).join(' ');
      }
      if (nl){ out.push(buf); buf = ''; }
    }

    function execOne(st, local){
      if (++steps > 2000000) throw AErr('步数超限');
      var t = st.trim();
      if (/^print\b/.test(t)){
        var rest = t.slice(5).trim();
        if (!rest){ buf += fields[0]; out.push(buf); buf = ''; return; }
        doPrint(splitTop(rest, ','), true, false);
        return;
      }
      if (/^printf\b/.test(t)){
        var body = t.slice(6).trim();
        if (body[0] === '('){
          var inner = body.slice(1, body.lastIndexOf(')'));
          doPrint(splitTop(inner, ','), false, true);
        } else {
          doPrint(splitTop(body, ','), false, true);
        }
        return;
      }
      var forin = /^for\s*\(\s*([A-Za-z_]\w*)\s+in\s+([A-Za-z_]\w*)\s*\)\s*([\s\S]+)$/.exec(t);
      if (forin){
        var kk = forin[1], arr = vars[forin[2]];
        if (arr && typeof arr === 'object'){
          Object.keys(arr).forEach(function(key){
            vars[kk] = /^\d+$/.test(key) ? Number(key) : key;
            execOne(forin[3]);
          });
        }
        return;
      }
      var asg = /^([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*(\+=|-=|\*=|\/=|=)\s*([\s\S]+)$/.exec(t);
      if (asg){
        var name = asg[1], idxExpr = asg[2], op = asg[3], val = evalJs(asg[4]);
        var target = vars[name];
        if (idxExpr){
          if (!target || typeof target !== 'object'){ target = {}; vars[name] = target; }
          var key0 = evalJs(idxExpr.slice(1, -1));
          key0 = String(key0);
          if (op === '=') target[key0] = val;
          else if (op === '+=') target[key0] = toNum(target[key0]) + toNum(val);
          else if (op === '-=') target[key0] = toNum(target[key0]) - toNum(val);
          else if (op === '*=') target[key0] = toNum(target[key0]) * toNum(val);
          else target[key0] = toNum(target[key0]) / toNum(val);
          return;
        }
        if (op === '=') vars[name] = val;
        else if (op === '+=') vars[name] = toNum(vars[name]) + toNum(val);
        else if (op === '-=') vars[name] = toNum(vars[name]) - toNum(val);
        else if (op === '*=') vars[name] = toNum(vars[name]) * toNum(val);
        else vars[name] = toNum(vars[name]) / toNum(val);
        return;
      }
      var inc = /^([A-Za-z_]\w*)\s*(\+\+|--)$/.exec(t);
      if (inc){ vars[inc[1]] = toNum(vars[inc[1]]) + (inc[2] === '++' ? 1 : -1); return; }
      var iff = /^if\s*\(([\s\S]*?)\)\s*([\s\S]+)$/.exec(t);
      if (iff){
        if (truthy(evalJs(iff[1]))) execOne(iff[2], local);
        return;
      }
      evalJs(t);
    }

    function runRule(rule){
      if (rule.kind === 'rule'){
        if (rule.cond && !truthy(evalJs(rule.cond))) return;
      }
      var list = stmts(rule.body);
      list.forEach(function(s){ execOne(s); });
    }

    prog.rules.filter(function(r){ return r.kind === 'begin'; }).forEach(runRule);
    (prog.data.length ? prog.data : []).forEach(function(line){
      if (line.trim() === '') return;
      NR++;
      fields = line.split(vars.FS ? vars.FS : /\s+/);
      fields.unshift(line);
      NF = fields.length - 1;
      prog.rules.filter(function(r){ return r.kind === 'rule' || r.kind === 'always'; }).forEach(runRule);
    });
    if (buf){ out.push(buf); buf = ''; }
    prog.rules.filter(function(r){ return r.kind === 'end'; }).forEach(runRule);
    if (buf) out.push(buf);
    return { out: out, err: null, vars: { NR: NR, NF: NF }, steps: steps };
  }

  return { run: function(src, meta){
    try { return run(src, meta); }
    catch (e){ return { out: [], err: { msg: String(e && e.message || e), ln: 0 }, vars: {} }; }
  }, lang: 'awk' };
})();
