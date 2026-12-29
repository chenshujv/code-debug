/* ============================================================
   Forth：栈式语言（: 定义 ; 结束，if/else/then，begin/until）
   ============================================================ */
var FORTH = (function(){
  'use strict';
  function FErr(m){ var e = new Error(m); e.forth = true; return e; }

  function tokenize(src){
    var out = [], i = 0;
    while (i < src.length){
      var c = src[i];
      if (c === '\\'){ while (i < src.length && src[i] !== '\n') i++; continue; }
      if (c === '('){ while (i < src.length && src[i] !== ')') i++; i++; continue; }
      if (/\s/.test(c)){ i++; continue; }
      var s = '';
      while (i < src.length && !/\s/.test(src[i]) && src[i] !== '(' && src[i] !== '\\'){ s += src[i]; i++; }
      if (s) out.push(s);
    }
    return out;
  }

  function run(src){
    var toks = tokenize(src);
    var defs = {}, top = [];
    for (var i = 0; i < toks.length; i++){
      if (toks[i] === ':'){
        var name = toks[++i];
        if (!name || /^-?\d+$/.test(name)) throw FErr(': 后面要写一个词名');
        var body = [];
        i++;
        while (i < toks.length && toks[i] !== ';'){ body.push(toks[i]); i++; }
        if (i >= toks.length) throw FErr('定义「' + name + '」缺少 ;');
        defs[name.toLowerCase()] = body;
      } else top.push(toks[i]);
    }

    var stack = [], buf = '', steps = 0, depth = 0;

    function push(v){ stack.push(v); }
    function pop(){
      if (!stack.length) throw FErr('栈为空，无法弹出');
      return stack.pop();
    }
    function num(v){
      if (typeof v !== 'number' || !isFinite(v)) throw FErr('需要数值，栈顶是 ' + String(v));
      return v;
    }
    function truth(v){ return v !== 0 && v !== false && v !== undefined; }
    function emit(s){ buf += s; }

    var B = {
      '+': function(){ var b = pop(), a = pop(); push(a + b); },
      '-': function(){ var b = pop(), a = pop(); push(a - b); },
      '*': function(){ var b = pop(), a = pop(); push(a * b); },
      '/': function(){ var b = pop(), a = pop(); if (b === 0) throw FErr('除以 0'); push(Math.trunc(a / b)); },
      'mod': function(){ var b = pop(), a = pop(); if (b === 0) throw FErr('取模 0'); push(a % b); },
      'dup': function(){ var a = pop(); push(a); push(a); },
      'drop': function(){ pop(); },
      'swap': function(){ var b = pop(), a = pop(); push(b); push(a); },
      'over': function(){ var b = pop(), a = pop(); push(a); push(b); push(a); },
      'rot': function(){ var c = pop(), b = pop(), a = pop(); push(b); push(c); push(a); },
      'nip': function(){ var b = pop(), a = pop(); push(b); },
      '2dup': function(){ var b = pop(), a = pop(); push(a); push(b); push(a); push(b); },
      '.': function(){ var v = pop(); emit(String(v) + ' '); },
      '.s': function(){ emit('<' + stack.length + '> ' + stack.join(' ') + ' '); },
      'cr': function(){ emit('\n'); },
      'space': function(){ emit(' '); },
      'emit': function(){ var v = pop(); emit(String.fromCharCode(v)); },
      'depth': function(){ push(stack.length); },
      '=': function(){ var b = pop(), a = pop(); push(a === b ? 1 : 0); },
      '<>': function(){ var b = pop(), a = pop(); push(a !== b ? 1 : 0); },
      '<': function(){ var b = pop(), a = pop(); push(a < b ? 1 : 0); },
      '>': function(){ var b = pop(), a = pop(); push(a > b ? 1 : 0); },
      '<=': function(){ var b = pop(), a = pop(); push(a <= b ? 1 : 0); },
      '>=': function(){ var b = pop(), a = pop(); push(a >= b ? 1 : 0); },
      '0=': function(){ push(pop() === 0 ? 1 : 0); },
      'not': function(){ push(pop() === 0 ? 1 : 0); },
      'and': function(){ var b = pop(), a = pop(); push(a & b); },
      'or': function(){ var b = pop(), a = pop(); push(a | b); },
      'xor': function(){ var b = pop(), a = pop(); push(a ^ b); },
      'invert': function(){ push(~pop()); },
      'negate': function(){ push(-pop()); },
      'abs': function(){ push(Math.abs(pop())); },
      'min': function(){ var b = pop(), a = pop(); push(Math.min(a, b)); },
      'max': function(){ var b = pop(), a = pop(); push(Math.max(a, b)); },
      '1+': function(){ push(num(pop()) + 1); },
      '1-': function(){ push(num(pop()) - 1); },
      '2*': function(){ push(num(pop()) * 2); },
      '2/': function(){ push(Math.trunc(num(pop()) / 2)); }
    };

    function mapsOf(seq){
      if (seq.__m) return seq.__m;
      var ifMap = {}, elseOwner = {}, st = [];
      for (var i = 0; i < seq.length; i++){
        var t = seq[i];
        if (t === 'if') st.push({ at: i, els: -1 });
        else if (t === 'else' && st.length) st[st.length - 1].els = i;
        else if (t === 'then' && st.length){
          var f = st.pop();
          ifMap[f.at] = { els: f.els, then: i };
          if (f.els >= 0) elseOwner[f.els] = { then: i, at: f.at };
        }
      }
      seq.__m = { ifMap: ifMap, elseOwner: elseOwner };
      return seq.__m;
    }

    function execSeq(seq){
      if (++depth > 200) throw FErr('递归过深（>200 层）');
      var m = mapsOf(seq), beg = [], i = 0;
      while (i < seq.length){
        if (++steps > 2000000) throw FErr('步数超限（可能死循环）');
        var t = seq[i];
        var tl = t.toLowerCase();
        if (tl === 'if'){
          var im = m.ifMap[i];
          if (!im){ i++; continue; }
          if (!truth(pop())){ i = (im.els >= 0 ? im.els + 1 : im.then + 1); continue; }
          i++; continue;
        }
        if (tl === 'else'){ var eo = m.elseOwner[i]; if (eo){ i = eo.then + 1; continue; } i++; continue; }
        if (tl === 'then'){ i++; continue; }
        if (tl === 'begin'){ beg.push(i); i++; continue; }
        if (tl === 'until'){
          if (!beg.length) throw FErr('until 没有对应的 begin');
          var b = beg.pop();
          if (!truth(pop())){ i = b; continue; }
          i++; continue;
        }
        if (/^-?\d+$/.test(t)){ push(parseInt(t, 10)); i++; continue; }
        if (defs[tl]){ execSeq(defs[tl]); i++; continue; }
        if (B[tl]){ B[tl](); i++; continue; }
        throw FErr('未定义的词「' + t + '」');
      }
      depth--;
    }

    execSeq(top);
    var lines = buf.split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return { out: lines, err: null, vars: { 栈深: stack.length, 栈顶: stack.length ? stack[stack.length - 1] : '-' }, steps: steps };
  }

  return { run: function(src){
    try { return run(src); }
    catch (e){ return { out: [], err: { msg: String(e && e.message || e), ln: 0 }, vars: {} }; }
  }, lang: 'forth' };
})();
