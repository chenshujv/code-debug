/* Code Debug — IDE 外壳（结构 / 国际化 / 编辑器 / 高亮） */
(function(){
'use strict';
var IDE = window.IDE = {};

/* ---------- 国际化 ---------- */
IDE.locale = localStorage.getItem('cd.locale') || 'en';
if (I18N.order.indexOf(IDE.locale) < 0) IDE.locale = 'en';
IDE.T = function(k){
  var d = I18N.dict[IDE.locale] || I18N.dict.en;
  return d[k] !== undefined ? d[k] : (I18N.dict.en[k] !== undefined ? I18N.dict.en[k] : k);
};
IDE.applyI18n = function(root){
  root = root || document;
  root.querySelectorAll('[data-t]').forEach(function(el){
    var k = el.getAttribute('data-t');
    var v = IDE.T(k);
    if (el.hasAttribute('data-t-attr')) el.setAttribute(el.getAttribute('data-t-attr'), v);
    else el.textContent = v;
  });
  root.querySelectorAll('[data-t-ph]').forEach(function(el){ el.setAttribute('placeholder', IDE.T(el.getAttribute('data-t-ph'))); });
  root.querySelectorAll('[data-t-title]').forEach(function(el){ el.setAttribute('title', IDE.T(el.getAttribute('data-t-title'))); });
};

/* ---------- 关键字表 ---------- */
var KW = {
  c: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while include define NULL printf'.split(' '),
  java: 'abstract boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws try void volatile while String System out println main'.split(' '),
  javascript: 'async await break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield console log'.split(' '),
  typescript: 'abstract any as async await boolean break case catch class const constructor continue declare default delete do else enum export extends false finally for from function if implements import in instanceof interface keyof let namespace never new null number of private protected public readonly return static string super switch symbol this throw true try type typeof undefined unknown var void while console'.split(' '),
  go: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var int string bool byte rune float64 error true false nil make len cap append fmt Println Print Printf Sprintf'.split(' '),
  rust: 'as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while u8 u16 u32 u64 i8 i16 i32 i64 usize f32 f64 bool char str String Vec println format vec'.split(' '),
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield print range len append sum str int float list dict set sorted'.split(' '),
  lua: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while print pairs ipairs tostring tonumber'.split(' '),
  lisp: 'define lambda if cond else let let* begin display newline car cdr cons list map filter null not and or quote set!'.split(' '),
  pascal: 'program begin end var const type procedure function if then else for to downto do while repeat until case of with record array integer real boolean char string writeln write readln length ord chr upcase uppercase lowercase copy str val true false div mod'.split(' '),
  sql: 'select from where group by having order limit insert into values update set delete create table drop alter add column primary key foreign references not null unique index join left right inner outer on as and or in like between count sum avg min max distinct asc desc'.split(' '),
  basic: 'LET PRINT INPUT IF THEN ELSE FOR TO STEP NEXT GOTO END REM DIM DATA READ RESTORE GOSUB RETURN AND OR NOT'.split(' '),
  forth: 'dup drop swap over rot emit key cr . .s + - * / mod negate abs min max if then else begin until while repeat do loop i j variable constant create allot cells ! @'.split(' '),
  awk: 'BEGIN END print printf getline next exit length substr index split sub gsub match sprintf FS NF NR'.split(' '),
  prolog: 'true fail write writeln nl member length append is not'.split(' '),
  cobol: 'DISPLAY MOVE ADD SUBTRACT MULTIPLY DIVIDE COMPUTE IF THEN ELSE END-IF PERFORM VARYING FROM BY UNTIL TIMES END-PERFORM STOP RUN ACCEPT GIVING TO INTO IDENTIFICATION DIVISION PROGRAM-ID DATA WORKING-STORAGE SECTION PROCEDURE PIC VALUE'.split(' '),
  calc: 'sin cos tan sqrt abs floor ceil round log exp pow max min'.split(' ')
};
var KWSET = {};
Object.keys(KW).forEach(function(k){
  var s = {}; KW[k].forEach(function(w){ s[w] = 1; s[w.toLowerCase()] = 1; });
  KWSET[k] = s;
});

function esc(s){ return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/* ---------- 高亮 ---------- */
IDE.highlight = function(code, family){
  var out = [], i = 0, n = code.length;
  var K = KWSET[family] || null;
  var lineStart = true;

  function span(cls, txt){ out.push('<span class="' + cls + '">' + esc(txt) + '</span>'); }

  if (family === 'markup' || family === 'json' || family === 'yaml' || family === 'toml' || family === 'xml' || family === 'html' || family === 'markdown' || family === 'csv' || family === 'regex'){
    return markup(code, family);
  }

  while (i < n){
    var c = code[i], c2 = code[i+1];

    if (c === '\n'){ out.push('\n'); i++; lineStart = true; continue; }
    if (c === ' ' || c === '\t'){ out.push(c); i++; continue; }

    /* 注释 */
    if ((family === 'c' || family === 'java' || family === 'javascript' || family === 'typescript' || family === 'go' || family === 'rust') && c === '/' && c2 === '/'){
      var e = code.indexOf('\n', i); if (e < 0) e = n;
      span('com', code.slice(i, e)); i = e; continue;
    }
    if ((family === 'c' || family === 'java' || family === 'javascript' || family === 'typescript' || family === 'go' || family === 'rust') && c === '/' && c2 === '*'){
      var e2 = code.indexOf('*/', i + 2); e2 = e2 < 0 ? n : e2 + 2;
      span('com', code.slice(i, e2)); i = e2; continue;
    }
    if ((family === 'python' || family === 'yaml' || family === 'toml' || family === 'awk' || family === 'prolog') && c === '#'){
      var e3 = code.indexOf('\n', i); if (e3 < 0) e3 = n;
      span('com', code.slice(i, e3)); i = e3; continue;
    }
    if (family === 'asm' && (c === ';' || c === '@' || (c === '/' && c2 === '/'))){
      var e4 = code.indexOf('\n', i); if (e4 < 0) e4 = n;
      span('com', code.slice(i, e4)); i = e4; continue;
    }
    if (family === 'lua' && c === '-' && c2 === '-'){
      var e5 = code.indexOf('\n', i); if (e5 < 0) e5 = n;
      span('com', code.slice(i, e5)); i = e5; continue;
    }
    if (family === 'sql' && c === '-' && c2 === '-'){
      var e6 = code.indexOf('\n', i); if (e6 < 0) e6 = n;
      span('com', code.slice(i, e6)); i = e6; continue;
    }
    if (family === 'basic' && /^REM\b/i.test(code.slice(i, i + 4))){
      var e7 = code.indexOf('\n', i); if (e7 < 0) e7 = n;
      span('com', code.slice(i, e7)); i = e7; continue;
    }
    if (family === 'cobol' && c === '*' && c2 === '>'){
      var e8 = code.indexOf('\n', i); if (e8 < 0) e8 = n;
      span('com', code.slice(i, e8)); i = e8; continue;
    }

    /* 字符串 */
    if (c === '"' || c === "'" || (family === 'asm' && c === '`')){
      var q = c, j = i + 1, buf = c;
      while (j < n){
        if (code[j] === '\\'){ buf += code[j] + (code[j+1] || ''); j += 2; continue; }
        buf += code[j];
        if (code[j] === q){ j++; break; }
        if (code[j] === '\n') break;
        j++;
      }
      span('str', buf); i = j; continue;
    }

    /* 数字 */
    if (/[0-9]/.test(c) || (c === '#' && family === 'asm' && /[0-9]/.test(c2 || '')) || (c === '$' && /[0-9a-fA-F]/.test(c2 || ''))){
      var j2 = i;
      if (code[j2] === '#' || code[j2] === '$') j2++;
      while (j2 < n && /[0-9a-fA-FxX._]/.test(code[j2])) j2++;
      span('num', code.slice(i, j2)); i = j2; continue;
    }

    /* 标签（汇编行首标识符 + 冒号） */
    if (family === 'asm' && /[A-Za-z_.]/.test(c) && lineStart){
      var m = /^[A-Za-z_.][\w.$]*\s*:/.exec(code.slice(i));
      if (m){ span('lbl', m[0]); i += m[0].length; lineStart = false; continue; }
    }

    /* 标识符 */
    if (/[A-Za-z_.$@]/.test(c)){
      var j3 = i;
      while (j3 < n && /[\w.$@-]/.test(code[j3])) j3++;
      var w = code.slice(i, j3);
      var lower = w.toLowerCase();
      var after = code[j3];
      var cls = null;
      if (family === 'asm'){
        if (/^[rvxw]\d+$|^[a-z]+\d+$|^(r|w|x)\d+$/.test(lower) || /^(eax|ebx|ecx|edx|esi|edi|esp|ebp|rax|rbx|rcx|rdx|rsp|rbp|pc|lr|sp|fp|a[0-9]|d[0-9]|t[0-9]|s[0-9]|%[a-z0-9]+)$/.test(lower)) cls = 'reg';
        else if (w[0] === '.') cls = 'dir';
        else if (lineStart && /^(mov|add|sub|cmp|jmp|je|jne|jz|jnz|beq|bne|ble|blt|b|bl|br|call|ret|push|pop|ldr|str|ld|st|mul|div|and|orr|eor|lsl|lsr|asr|swi|svc|syscall|int|nop|halt|inc|dec|xor|shl|shr|neg|not|test|lea|sw|li|la|mv|j|jal|jr|beqz|bnez|loop|b\.le|b\.eq)$/.test(lower)) cls = 'kw';
        else if (after === ':') cls = 'lbl';
        else cls = 'var';
      } else if (K && (K[w] || K[lower])) cls = 'kw';
      else if (after === '(') cls = 'fn';
      else cls = 'var';
      span(cls, w); i = j3; lineStart = false; continue;
    }

    /* 其它 */
    if ('+-*/%=<>!&|^~?:'.indexOf(c) >= 0){ span('op', c); i++; lineStart = false; continue; }
    out.push(esc(c)); i++; lineStart = false;
  }
  return out.join('');
};

/* ---------- 标记 / 配置语言高亮 ---------- */
function markup(code, family){
  var lines = code.split('\n'), out = [];
  lines.forEach(function(line, li){
    var h = esc(line);
    if (family === 'json'){
      h = h.replace(/("(?:\\.|[^"\\])*")(\s*:)/g, '<span class="var">$1</span><span class="op">$2</span>')
           .replace(/:\s*("(?:\\.|[^"\\])*")/g, ': <span class="str">$1</span>')
           .replace(/\b(true|false|null)\b/g, '<span class="kw">$1</span>')
           .replace(/(?<![\w"])(-?\d+(?:\.\d+)?)(?![\w"])/g, '<span class="num">$1</span>');
    } else if (family === 'yaml' || family === 'toml'){
      h = h.replace(/^(\s*)([\w.\-"']+)(\s*[:=])/, '$1<span class="var">$2</span><span class="op">$3</span>');
      h = h.replace(/(:\s*)(.+)$/, function(m, a, b){
        if (/^["']/.test(b)) return a + '<span class="str">' + b + '</span>';
        if (/^-?\d+(\.\d+)?$/.test(b.trim())) return a + '<span class="num">' + b + '</span>';
        return a + b;
      });
      h = h.replace(/^(\s*-\s)/, '$1<span class="op">-</span> ');
    } else if (family === 'xml' || family === 'html'){
      h = h.replace(/(&lt;\/?)([\w:-]+)/g, '$1<span class="kw">$2</span>')
           .replace(/([\w:-]+)=/g, '<span class="var">$1</span>=')
           .replace(/(&quot;[^&]*?&quot;)/g, '<span class="str">$1</span>');
    } else if (family === 'markdown'){
      if (/^#{1,6}\s/.test(line)) h = '<span class="kw">' + h + '</span>';
      else {
        h = h.replace(/\*\*([^*]+)\*\*/g, '<span class="fn">**$1**</span>')
             .replace(/`([^`]+)`/g, '<span class="str">`$1`</span>')
             .replace(/^(\s*[-*+]\s)/, '<span class="op">$1</span>')
             .replace(/^(&gt;\s)/, '<span class="com">$1</span>');
      }
    } else if (family === 'csv'){
      if (li === 0) h = '<span class="kw">' + h + '</span>';
      else h = h.replace(/(^|,)([^,]*)/g, function(m, a, b){ return a + (/^\d/.test(b) ? '<span class="num">' + b + '</span>' : b); });
    } else if (family === 'regex'){
      h = li === 0 ? '<span class="str">' + h + '</span>' : (li === 1 ? '<span class="kw">' + h + '</span>' : h);
    }
    out.push(h);
  });
  return out.join('\n');
}
})();
