/* ============================================================
   TypeScript：剥掉类型标注后交给 JavaScript 引擎执行
   ============================================================ */
var TS = (function(){
  'use strict';

  function strip(src){
    var s = src;

    // 0) enum → 运行时对象（含反向映射），在任何类型剥离之前
    s = s.replace(/(^|\n)[ \t]*(?:export[ \t]+)?(?:const[ \t]+)?enum[ \t]+([A-Za-z_$][\w$]*)[ \t]*\{([\s\S]*?)\n?[ \t]*\}/g, function(m, nl, name, body){
      var cur = 0, parts = [];
      body.split(',').forEach(function(raw){
        var it = raw.trim();
        if (!it) return;
        var mm = /^([A-Za-z_$][\w$]*)\s*(?:=\s*(.+))?$/.exec(it);
        if (!mm) return;
        var key = mm[1];
        if (mm[2] !== undefined){
          var expr = mm[2].trim();
          if (/^-?\d+$/.test(expr)) cur = parseInt(expr, 10);
          else if (/^0x[0-9a-fA-F]+$/.test(expr)) cur = parseInt(expr, 16);
          else parts.push('e[' + JSON.stringify(key) + '] = (' + expr + ');');
        }
        if (!parts.length || !/=\s*[^\d\s]/.test(it)) { parts.push('e[e[' + JSON.stringify(key) + ']=' + cur + ']=' + JSON.stringify(key) + ';'); cur++; }
      });
      return nl + 'var ' + name + ' = (function(){ var e = {}; ' + parts.join(' ') + ' return e; })();';
    });

    // 0b) namespace / declare module 简单剥掉外壳
    s = s.replace(/^[ \t]*(?:export[ \t]+)?namespace[ \t]+[\w$.]+[ \t]*\{/gm, '');

    // 1) 去掉 interface / type 声明块（单行与多行）
    s = s.replace(/^\s*(export\s+)?interface\s+[A-Za-z_$][\w$]*[^{]*\{[^\n]*\}\s*$/gm, '');
    s = s.replace(/^\s*(export\s+)?interface\s+[A-Za-z_$][\w$]*[^{]*\{[\s\S]*?\n\}/gm, '');
    s = s.replace(/^\s*(export\s+)?type\s+[A-Za-z_$][\w$]*\s*=[^;]*;/gm, '');
    // 2) 去掉 implements / extends 里的类型（类声明）
    s = s.replace(/\bimplements\s+[A-Za-z_$][\w$]*(\s*,\s*[A-Za-z_$][\w$]*)*/g, '');
    // 3) 泛型参数：function f<T>( / class A<T> / new Map<K,V>()
    s = s.replace(/(function\s+[A-Za-z_$][\w$]*)\s*<[^<>()]*>/g, '$1');
    s = s.replace(/(class\s+[A-Za-z_$][\w$]*)\s*<[^<>{}]*>/g, '$1');
    // 4) 类型标注：name: Type  —— 只删已知类型形态，避免误伤对象字面量
    var TYPES = '(string|number|boolean|any|void|never|unknown|object|symbol|bigint|' +
                '[A-Za-z_$][\\w$]*(\\[\\])*|Array<[^<>]+>|Map<[^<>]+>|Set<[^<>]+>|Promise<[^<>]+>|' +
                '[A-Z]\\w*<[^<>]+>)';
    s = s.replace(new RegExp('(:\\s*)' + TYPES + '(?=\\s*[=,;){])', 'g'), '');
    // 5) 可选参数 / 可选属性标记 name?: Type → name
    s = s.replace(/\?\s*:/g, ':');
    // 6) as 断言
    s = s.replace(/\s+as\s+[A-Za-z_$][\w$]*(\[\])?/g, '');
    // 7) 非空断言 x!  → x
    s = s.replace(/([A-Za-z_$][\w$]*|\)|\])!(?=[.\s,;)\]])/g, '$1');
    // 8) 访问修饰符与 readonly
    s = s.replace(/\b(private|public|protected|readonly|abstract|declare)\s+/g, '');
    return s;
  }

  return {
    run: function(src, meta){
      var code = strip(src);
      return JSRUN.run(code);
    },
    lang: 'ts',
    lastTranspiled: null
  };
})();
