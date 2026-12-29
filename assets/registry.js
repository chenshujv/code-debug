/* 语言注册表：45 个工作台（19 汇编 + 17 编程 + 6 数据 + 3 工具） */
var REG = (function(){
'use strict';

var GROUPS = [
  { id: 'asm',  en: 'Assembly',      zh: '汇编',     ja: 'アセンブリ',   ko: '어셈블리',   es: 'Ensamblador',
    fr: 'Assemblage', de: 'Assembler', ru: 'Ассемблер', pt: 'Assembly' },
  { id: 'prog', en: 'Programming',   zh: '编程语言', ja: 'プログラミング', ko: '프로그래밍', es: 'Programación',
    fr: 'Programmation', de: 'Programmierung', ru: 'Программирование', pt: 'Programação' },
  { id: 'data', en: 'Data & Markup', zh: '数据与标记', ja: 'データ・マークアップ', ko: '데이터/마크업', es: 'Datos y marcado',
    fr: 'Données et balisage', de: 'Daten & Markup', ru: 'Данные и разметка', pt: 'Dados e marcação' },
  { id: 'tool', en: 'Tools',         zh: '工具',     ja: 'ツール',       ko: '도구',       es: 'Herramientas',
    fr: 'Outils', de: 'Werkzeuge', ru: 'Инструменты', pt: 'Ferramentas' }
];

/* ---------------- 汇编 19 ---------------- */
var ASM = [
  { id:'arm-a32', fam:'arm', name:'ARM A32', ext:'s', hl:'asm', core:'ARM A32', expect:'r0 = 55（0x37）',
    en:'ARMv7 32-bit fixed-length encoding: condition field on every instruction, barrel shifter, 16 registers.',
    zh:'ARMv7 32 位定长编码：每条指令自带条件域、桶形移位器、16 个寄存器。经典「指令即数据」。' },
  { id:'thumb', fam:'arm', name:'Thumb', ext:'s', hl:'asm', core:'Thumb', expect:'r0 = 55（0x37）',
    en:'16-bit compressed subset of ARM; halves code size at some cost in register freedom.',
    zh:'ARM 的 16 位压缩子集：同样功能指令更短，代价是可用寄存器和立即数受限。' },
  { id:'arm64', fam:'arm', name:'ARM64 A64', ext:'s', hl:'asm', core:'ARM64 A64', expect:'w0 = 55（0x37）',
    en:'AArch64: fixed 32-bit instructions, 31 general registers, no conditional execution (use b.cond).',
    zh:'AArch64：定长 32 位、31 个通用寄存器、取消条件执行（改用 b.cond）。' },
  { id:'x86', fam:'cisc', name:'x86 / x64', ext:'asm', hl:'asm', core:'x86/x64', expect:'eax = 55（0x37）',
    en:'Variable-length CISC encoding: 1–15 bytes per instruction, legacy prefixes, ModR/M.',
    zh:'变长 CISC 编码：一条指令 1–15 字节，前缀 + ModR/M + SIB，最难的机器码结构之一。' },
  { id:'mips', fam:'risc', name:'MIPS32', ext:'s', hl:'asm', core:'MIPS32', expect:'$t0 = 55（0x37）',
    en:'Classic RISC: 32-bit fixed encoding with 6-bit opcode, rs/rt/rd fields, branch delay slot.',
    zh:'经典 RISC：32 位定长，6 位 opcode + rs/rt/rd 字段，分支有延迟槽。' },
  { id:'ppc', fam:'risc', name:'PowerPC', ext:'s', hl:'asm', core:'PowerPC', expect:'r3 = 55（0x37）',
    en:'PowerPC 32-bit: 6-bit primary opcode, extended opcodes, three-operand RISC form.',
    zh:'PowerPC 32 位：6 位主操作码 + 扩展操作码，三操作数 RISC 形式。' },
  { id:'sparc', fam:'risc', name:'SPARC', ext:'s', hl:'asm', core:'SPARC', expect:'%o0 = 55（0x37）',
    en:'SPARC V8: 32-bit words, register windows, annul bit on branches.',
    zh:'SPARC V8：32 位字、寄存器窗口、分支 annul 位。' },
  { id:'s390', fam:'cisc', name:'System z', ext:'s', hl:'asm', core:'System z', expect:'r2 = 55（0x37）',
    en:'IBM z/Architecture: variable-length 2/4/6-byte formats, storage-to-storage operations.',
    zh:'IBM z/Architecture：2/4/6 字节变长格式，存储到存储指令。' },
  { id:'riscv', fam:'risc', name:'RISC-V', ext:'s', hl:'asm', core:'RISC-V', expect:'a0 = 55（0x37）',
    en:'RV32I: clean 32-bit encoding, opcode/funct3/funct7 split, no flags register.',
    zh:'RV32I：干净的 32 位编码，opcode/funct3/funct7 分层，没有标志寄存器。' },
  { id:'m68k', fam:'cisc', name:'Motorola 68k', ext:'s', hl:'asm', core:'Motorola 68k', expect:'d0 = 55（0x37）',
    en:'68000: 16-bit opcode words with extension words, 8 data + 8 address registers.',
    zh:'68000：16 位操作码字 + 扩展字，8 数据 + 8 地址寄存器。' },
  { id:'superh', fam:'risc', name:'SuperH', ext:'s', hl:'asm', core:'SuperH', expect:'r0 = 55（0x37）',
    en:'SH-2: 16-bit fixed instructions, 16 registers, delay slot on branches.',
    zh:'SH-2：16 位定长指令、16 个寄存器、分支延迟槽。' },
  { id:'m680x', fam:'eightbit', name:'M680X', ext:'s', hl:'asm', core:'M680X', expect:'A = 55（0x37）',
    en:'6809: 8-bit CPU with two accumulators, indexed addressing, postbyte encoding.',
    zh:'6809：8 位 CPU，双累加器，变址寻址用 postbyte 编码。' },
  { id:'mos6502', fam:'eightbit', name:'MOS 6502', ext:'s', hl:'asm', core:'MOS 6502', expect:'A = 55（0x37）',
    en:'6502: 8-bit, 56 instructions, 13 addressing modes — the machine behind the Apple II and NES.',
    zh:'6502：8 位、56 条指令、13 种寻址方式，Apple II 与红白机的核心。' },
  { id:'bpf', fam:'vm', name:'BPF', ext:'s', hl:'asm', core:'BPF', expect:'r0 = 55（0x37）',
    en:'eBPF: 64-bit registers, 8-bit opcode + 4-bit dst/src, used for kernel filtering.',
    zh:'eBPF：64 位寄存器，8 位 opcode + 4 位 dst/src，内核过滤与可观测性用它。' },
  { id:'wasm', fam:'vm', name:'WASM', ext:'wat', hl:'asm', core:'WASM', expect:'55（0x37）',
    en:'WebAssembly: stack machine bytecode, LEB128 immediates, structured control flow.',
    zh:'WebAssembly：栈式虚拟机字节码，LEB128 立即数，结构化控制流。' },
  { id:'evm', fam:'vm', name:'EVM', ext:'asm', hl:'asm', core:'EVM', expect:'55（0x37）',
    en:'Ethereum VM: 256-bit stack machine, 1-byte opcodes, gas-metered.',
    zh:'以太坊虚拟机：256 位栈机，单字节操作码，按 gas 计费。' },
  { id:'tricore', fam:'vliw', name:'TriCore', ext:'s', hl:'asm', core:'TriCore', expect:'d0 = 55（0x37）',
    en:'Infineon TriCore: 16/32-bit mixed encoding for automotive MCUs.',
    zh:'英飞凌 TriCore：16/32 位混合编码，汽车 MCU 常用。' },
  { id:'c64x', fam:'vliw', name:'TMS320C64x', ext:'s', hl:'asm', core:'TMS320C64x', expect:'a0 = 55（0x37）',
    en:'TI C6000 DSP: VLIW packets, 32-bit instructions, heavy parallelism.',
    zh:'TI C6000 DSP：VLIW 指令包，32 位指令，强调并行。' },
  { id:'xcore', fam:'vliw', name:'xCORE', ext:'s', hl:'asm', core:'xCORE', expect:'r0 = 55（0x37）',
    en:'XMOS xCORE: 16-bit opcodes, multi-threaded cores, channel communication.',
    zh:'XMOS xCORE：16 位操作码，多线程核心，通道通信。' }
];

/* ---------------- 编程语言 17 ---------------- */
var PROG = [
  { id:'python', fam:'dynamic', name:'Python', ext:'py', hl:'python', engine:'PY', expect:'sum: 43.98',
    en:'Dynamic typing, indentation blocks, classes and inheritance, try/except, lambdas and comprehensions. import covers a built-in subset: math, random, json, string, sys, functools.',
    zh:'动态类型、缩进分块、类与继承、try/except、lambda 与推导式。import 支持内置子集：math、random、json、string、sys、functools。',
    sample: [
      'import math',
      'from math import sqrt',
      '',
      'class Circle:',
      '    def __init__(self, r):',
      '        self.r = r',
      '    def area(self):',
      '        return round(math.pi * self.r ** 2, 2)',
      '',
      'xs = [Circle(r).area() for r in [1, 2, 3]]',
      'print("areas:", xs)',
      '',
      'total = 0',
      'for a in xs:',
      '    total += a',
      'print("sum:", round(total, 2))',
      '',
      'try:',
      '    print(sqrt(-1))',
      'except ValueError as e:',
      '    print("caught:", e)',
      '',
      'print([x * x for x in range(6) if x % 2 == 0])'
    ].join('\n') },

  { id:'c', fam:'compiled', name:'C', ext:'c', hl:'c', engine:'CLANG', expect:'sum = 55',
    en:'Statically typed, compiles to native code; the reference point for pointers and manual memory. This bench adds the preprocessor, struct/typedef, switch, string.h and a small builtin lib.',
    zh:'静态类型、编译为机器码；指针与手动内存管理的参照语言。本工作台补齐预处理、struct/typedef、switch、string.h 与内置库。',
    sample: [
      '#include <stdio.h>',
      '',
      'int sum_to(int n){',
      '    int s = 0;',
      '    int i;',
      '    for (i = 1; i <= n; i++){',
      '        s += i;',
      '    }',
      '    return s;',
      '}',
      '',
      'int main(){',
      '    printf("sum = %d\\n", sum_to(10));',
      '    printf("square = %d\\n", sum_to(4) * 2);',
      '    return 0;',
      '}'
    ].join('\n') },

  { id:'lua', fam:'dynamic', name:'Lua', ext:'lua', hl:'lua', engine:'LUA', expect:'last = 34',
    en:'Small embeddable language: tables as the only data structure, 1-based arrays, bytecode register machine. Ships string/table/math/os libraries and Lua-style string.format.',
    zh:'轻量嵌入式语言：表是唯一数据结构，数组从 1 开始，字节码为寄存器机。内置 string/table/math/os 库与 Lua 风格的 string.format。',
    sample: [
      'local function fib(n)',
      '  local a, b = 0, 1',
      '  local t = {}',
      '  for i = 1, n do',
      '    t[#t + 1] = a',
      '    a, b = b, a + b',
      '  end',
      '  return t',
      'end',
      '',
      'local xs = fib(10)',
      'print("count = " .. #xs)',
      'print("last = " .. xs[#xs])'
    ].join('\n') },

  { id:'scheme', fam:'declarative', name:'Scheme', ext:'scm', hl:'lisp', engine:'SCM', expect:'120',
    en:'Minimal Lisp: S-expressions, tail calls, first-class continuations; code and data share one form.',
    zh:'极简 Lisp：S 表达式、尾调用、一等续延；代码与数据同形。',
    sample: [
      '(define (fact n)',
      '  (if (<= n 1)',
      '      1',
      '      (* n (fact (- n 1)))))',
      '',
      '(display "5! = ")',
      '(display (fact 5))',
      '(newline)',
      '(display (map (lambda (x) (* x x)) (list 1 2 3 4)))',
      '(newline)'
    ].join('\n') },

  { id:'javascript', fam:'dynamic', name:'JavaScript', ext:'js', hl:'javascript', engine:'JSRUN', expect:'sum = 55',
    en:'Prototype-based, event-driven; runs in a sandboxed worker here, not in the page context.',
    zh:'原型继承、事件驱动；此处跑在隔离 Worker 沙箱里，不碰页面上下文。',
    sample: [
      'const fib = (n) => {',
      '  const out = [];',
      '  let a = 0, b = 1;',
      '  for (let i = 0; i < n; i++){',
      '    out.push(a);',
      '    const t = a + b;',
      '    a = b; b = t;',
      '  }',
      '  return out;',
      '};',
      '',
      'const xs = fib(10);',
      'console.log("fib =", xs.join(", "));',
      'console.log("sum =", xs.reduce((x, y) => x + y, 0));'
    ].join('\n') },

  { id:'typescript', fam:'dynamic', name:'TypeScript', ext:'ts', hl:'typescript', engine:'TS', expect:'Hello, Ann! You are 20.',
    en:'JavaScript plus a static type layer that is erased before execution; enum, interface, generics and assertions are all stripped or compiled away.',
    zh:'JavaScript 加一层静态类型，运行前被完全擦除；enum、interface、泛型、类型断言都会被剥离或编译掉。',
    sample: [
      'interface User { name: string; age: number; }',
      '',
      'const greet = (u: User): string => {',
      '  return "Hello, " + u.name + "! You are " + u.age + ".";',
      '};',
      '',
      'const users: User[] = [',
      '  { name: "Ann", age: 20 },',
      '  { name: "Bob", age: 31 }',
      '];',
      'users.forEach((u) => console.log(greet(u)));'
    ].join('\n') },

  { id:'java', fam:'compiled', name:'Java', ext:'java', hl:'java', engine:'JAVA', expect:'sum = 55',
    en:'Class-based, JVM bytecode: stack machine with constant pool, verifier, JIT. This bench models classes, inheritance, collections, StringBuilder, String/Math APIs and printf formatting.',
    zh:'类与 JVM 字节码：栈机 + 常量池 + 校验器 + JIT。本工作台实现类与继承、集合、StringBuilder、String/Math API 与 printf 格式化。',
    sample: [
      'public class Main {',
      '    static int sum(int n){',
      '        int s = 0;',
      '        for (int i = 1; i <= n; i++){ s += i; }',
      '        return s;',
      '    }',
      '    static int fact(int n){',
      '        if (n <= 1) { return 1; }',
      '        return n * fact(n - 1);',
      '    }',
      '    public static void main(String[] args){',
      '        System.out.println("sum = " + sum(10));',
      '        System.out.println("6! = " + fact(6));',
      '    }',
      '}'
    ].join('\n') },

  { id:'go', fam:'compiled', name:'Go', ext:'go', hl:'go', engine:'GO', expect:'sum = 55',
    en:'Static typing with interfaces, goroutines, garbage collection; compiles to a single binary. This bench covers structs with methods, maps, range, defer, switch, closures and pointers.',
    zh:'静态类型 + 接口、goroutine、GC；编译成单个二进制。本工作台覆盖带方法的 struct、map、range、defer、switch、闭包与指针。',
    sample: [
      'package main',
      '',
      'import "fmt"',
      '',
      'func sum(n int) int {',
      '    s := 0',
      '    for i := 1; i <= n; i++ {',
      '        s += i',
      '    }',
      '    return s',
      '}',
      '',
      'func main() {',
      '    fmt.Println("sum =", sum(10))',
      '    fmt.Println("6! =", fact(6))',
      '}',
      '',
      'func fact(n int) int {',
      '    if n <= 1 { return 1 }',
      '    return n * fact(n-1)',
      '}'
    ].join('\n') },

  { id:'rust', fam:'compiled', name:'Rust', ext:'rs', hl:'rust', engine:'RUST', expect:'sum = 55',
    en:'Ownership and borrowing instead of a GC; zero-cost abstractions, no nullable pointers. This bench covers struct/impl, match, Vec and String methods, closures and path calls.',
    zh:'所有权与借用代替 GC；零成本抽象，没有可空指针。本工作台覆盖 struct/impl、match、Vec 与 String 方法、闭包与路径调用。',
    sample: [
      'fn fact(n: i32) -> i32 {',
      '    let mut r = 1;',
      '    let mut i = 1;',
      '    while i <= n {',
      '        r = r * i;',
      '        i = i + 1;',
      '    }',
      '    return r;',
      '}',
      '',
      'fn main() {',
      '    let mut sum = 0;',
      '    for i in 1..=10 {',
      '        sum += i;',
      '    }',
      '    println!("sum = {}", sum);',
      '    println!("6! = {}", fact(6));',
      '    let xs = vec![1, 4, 9, 16];',
      '    println!("len = {}", xs.len());',
      '}'
    ].join('\n') },

  { id:'pascal', fam:'compiled', name:'Pascal', ext:'pas', hl:'pascal', engine:'PASCAL', expect:'sum = 55',
    en:'Designed for teaching structured programming: begin/end blocks, strong typing, no C pitfalls.',
    zh:'为结构化教学而生：begin/end 分块、强类型、避开 C 的陷阱。',
    sample: [
      'program Demo;',
      'var',
      '  i, sum: integer;',
      'begin',
      '  sum := 0;',
      '  for i := 1 to 10 do',
      '    sum := sum + i;',
      '  writeln(\'sum = \', sum);',
      '  writeln(\'len = \', length(\'PASCAL\'));',
      '  writeln(\'up = \', uppercase(\'pascal\'));',
      'end.'
    ].join('\n') },

  { id:'sql', fam:'dsl', name:'SQL', ext:'sql', hl:'sql', engine:'SQL', expect:'Bob 31',
    en:'Declarative: you describe the result set, the engine chooses the plan. This one runs in memory and supports JOIN, subqueries, IN, HAVING and GROUP BY.',
    zh:'声明式：你描述结果集，引擎决定执行计划。此处为内存版，支持 JOIN、子查询、IN、HAVING 与 GROUP BY。',
    sample: [
      'CREATE TABLE users (id INT, name TEXT, age INT);',
      "INSERT INTO users VALUES (1, 'Ann', 20), (2, 'Bob', 31), (3, 'Cara', 25);",
      '',
      'SELECT name, age FROM users WHERE age > 21 ORDER BY age DESC;',
      'SELECT COUNT(*) AS n, AVG(age) AS avg_age FROM users;',
      'SELECT name FROM users WHERE name LIKE \'A%\';'
    ].join('\n') },

  { id:'brainfuck', fam:'vm', name:'Brainfuck', ext:'bf', hl:'brainfuck', engine:'MISC:bf', expect:'Hello World!',
    en:'Eight commands, one tape, one pointer — the smallest Turing-complete language people actually use.',
    zh:'八个命令、一条纸带、一个指针——真正有人用的最小图灵完备语言。',
    sample: '++++++++[>++++[>++>+++>+++>+<<<<-]>+>+>->>+[<]<-]>>.>---.+++++++..+++.>>.<-.<.+++.------.--------.>>+.>++.' },

  { id:'basic', fam:'interpreted', name:'Tiny BASIC', ext:'bas', hl:'basic', engine:'BASIC', expect:'SUM= 55',
    en:'Line numbers, GOTO, FOR/NEXT — the language that put programming on home computers.',
    zh:'行号、GOTO、FOR/NEXT——把编程带进家用电器的语言。',
    sample: [
      '10 LET S = 0',
      '20 FOR I = 1 TO 10',
      '30 LET S = S + I',
      '40 NEXT I',
      '50 PRINT "SUM="; S',
      '60 IF S > 50 THEN 80',
      '70 GOTO 90',
      '80 PRINT "BIG"',
      '90 END'
    ].join('\n') },

  { id:'forth', fam:'interpreted', name:'Forth', ext:'fth', hl:'forth', engine:'FORTH', expect:'25',
    en:'Stack-based, concatenative: words compose by postfix order; used in firmware and space probes.',
    zh:'栈式、连接式：词按后缀顺序组合；固件与航天器上常见。',
    sample: [
      ': square ( n -- n*n ) dup * ;',
      ': cube ( n -- n*n*n ) dup dup * * ;',
      '',
      '5 square . cr',
      '3 cube . cr',
      '7 3 + . cr'
    ].join('\n') },

  { id:'awk', fam:'dsl', name:'AWK', ext:'awk', hl:'awk', engine:'AWK', expect:'rows=3 sum=90 avg=30.0',
    en:'Pattern-action text processing: each line is split into $1..$NF, rules fire on matches.',
    zh:'模式-动作文本处理：每行切成 $1..$NF，规则命中即执行。',
    sample: [
      'BEGIN { FS = ","; SUM = 0; print "name  score" }',
      '{ SUM += $2; print $1, "is", $2 }',
      '$2 > 25 { print "  high:", $1 }',
      'END { printf "rows=%d sum=%d avg=%.1f\\n", NR, SUM, SUM / NR }',
      '',
      '#DATA',
      'Alice,30,Shanghai',
      'Bob,25,Beijing',
      'Cara,35,Shanghai'
    ].join('\n') },

  { id:'prolog', fam:'declarative', name:'Prolog', ext:'pl', hl:'prolog', engine:'PROLOG', expect:'X = bob',
    en:'Logic programming: facts and rules, unification and backtracking search instead of assignment.',
    zh:'逻辑编程：事实与规则，用合一与回溯搜索代替赋值。（此处为 Datalog 子集）',
    sample: [
      'parent(tom, bob).',
      'parent(bob, ann).',
      'parent(bob, pat).',
      '',
      'ancestor(X, Y) :- parent(X, Y).',
      'ancestor(X, Y) :- parent(X, Z), ancestor(Z, Y).',
      '',
      '?- ancestor(tom, X).'
    ].join('\n') },

  { id:'cobol', fam:'dsl', name:'COBOL', ext:'cob', hl:'cobol', engine:'COBOL', expect:'SUM = 55',
    en:'Business data processing: divisions, PIC clauses, English-like verbs; still runs the world\'s payrolls.',
    zh:'商业数据处理：DIVISION 分区、PIC 描述、英语式动词；至今仍在跑银行与工资系统。',
    sample: [
      '       IDENTIFICATION DIVISION.',
      '       PROGRAM-ID. DEMO.',
      '       DATA DIVISION.',
      '       WORKING-STORAGE SECTION.',
      '       01 WS-I PIC 9(2) VALUE 1.',
      '       01 WS-SUM PIC 9(4) VALUE 0.',
      '       PROCEDURE DIVISION.',
      '       MAIN-PARA.',
      '           DISPLAY "COBOL DEMO".',
      '           PERFORM VARYING WS-I FROM 1 BY 1 UNTIL WS-I > 10',
      '               COMPUTE WS-SUM = WS-SUM + WS-I',
      '           END-PERFORM.',
      '           DISPLAY "SUM = " WS-SUM.',
      '           STOP RUN.'
    ].join('\n') }
];

/* ---------------- 数据与标记 6 ---------------- */
var DAT = [
  { id:'json', fam:'data', name:'JSON', ext:'json', hl:'json', engine:'MISC:json', expect:'"langs": 45',
    en:'A subset of JavaScript object literal syntax; the de-facto interchange format of the web.',
    zh:'JavaScript 对象字面量的子集；Web 事实上的数据交换格式。',
    sample: [
      '{',
      '  "name": "code-debug",',
      '  "langs": 45,',
      '  "features": ["editor", "interpreter", "i18n"],',
      '  "nested": { "ok": true, "score": 4.5 }',
      '}'
    ].join('\n') },

  { id:'yaml', fam:'data', name:'YAML', ext:'yml', hl:'yaml', engine:'MISC:yaml', expect:'port: 8080',
    en:'Indentation-based, human-first serialization; superset of JSON in practice.',
    zh:'缩进驱动、对人友好的序列化；实践中是 JSON 的超集。',
    sample: [
      'app: code-debug',
      'version: 1.0',
      'langs:',
      '  - assembly',
      '  - python',
      '  - rust',
      'server:',
      '  host: 127.0.0.1',
      '  port: 8080'
    ].join('\n') },

  { id:'toml', fam:'data', name:'TOML', ext:'toml', hl:'toml', engine:'MISC:toml', expect:'count = 45',
    en:'INI-like with real types; the configuration format of Cargo and many Rust tools.',
    zh:'带真类型的 INI 变体；Cargo 等大量 Rust 工具的配置格式。',
    sample: [
      'title = "Code Debug"',
      '',
      '[owner]',
      'name = "chenshujv"',
      '',
      '[langs]',
      'count = 45',
      'stable = true'
    ].join('\n') },

  { id:'csv', fam:'data', name:'CSV', ext:'csv', hl:'csv', engine:'MISC:csv', expect:'Bob,31,Beijing',
    en:'Comma-separated values: the oldest portable table format, with quoting rules that bite.',
    zh:'逗号分隔值：最古老的通用表格格式，引号规则坑很多。',
    sample: [
      'name,age,city',
      'Ann,20,Shanghai',
      'Bob,31,Beijing',
      '"Cara, Jr.",25,Hangzhou'
    ].join('\n') },

  { id:'xml', fam:'data', name:'XML', ext:'xml', hl:'xml', engine:'MISC:xml', expect:'<title>Assembly</title>',
    en:'Element trees with attributes and namespaces; strict, verbose, everywhere in enterprise.',
    zh:'元素树 + 属性 + 命名空间；严格、啰嗦，企业系统里到处都是。',
    sample: [
      '<catalog>',
      '  <book id="1"><title>Assembly</title><year>2026</year></book>',
      '  <book id="2"><title>Compilers</title><year>2025</year></book>',
      '</catalog>'
    ].join('\n') },

  { id:'markdown', fam:'markup', name:'Markdown', ext:'md', hl:'markdown', engine:'MISC:md', expect:'<h1>',
    en:'Plain-text markup that compiles to HTML; designed to stay readable as source.',
    zh:'编译成 HTML 的纯文本标记，设计目标是源码本身也可读。',
    sample: [
      '# Code Debug',
      '',
      'A **single static site** with 45 language benches.',
      '',
      '- assembly: 19 instruction sets',
      '- programming: 17 languages',
      '- data: 6 formats',
      '',
      '> Runs offline. No uploads.',
      '',
      '```js',
      'console.log("hello");',
      '```'
    ].join('\n') }
];

/* ---------------- 工具 3 ---------------- */
var TOOL = [
  { id:'html', fam:'markup', name:'HTML + CSS', ext:'html', hl:'html', engine:'MISC:html', expect:'preview',
    en:'Document tree plus a cascade of style rules; the rendering engine is the browser itself.',
    zh:'文档树 + 层叠样式规则；渲染引擎就是浏览器本身。',
    sample: [
      '<!doctype html>',
      '<html>',
      '<head><style>',
      '  body { font-family: system-ui; background:#111; color:#eee; }',
      '  .card { padding:16px; border:1px solid #333; border-radius:8px; }',
      '</style></head>',
      '<body>',
      '  <div class="card"><h1>Hello</h1><p>Rendered preview.</p></div>',
      '</body>',
      '</html>'
    ].join('\n') },

  { id:'regex', fam:'dsl', name:'Regular Expression', ext:'txt', hl:'regex', engine:'MISC:regex', expect:'匹配 2 处',
    en:'Finite automata in text form: the first line is the pattern, the second the flags.',
    zh:'文本形式的有限自动机：第一行写模式，第二行写 flags。',
    sample: [
      '^[\\w.+-]+@[\\w-]+\\.[\\w.]+$',
      'gm',
      'test@example.com',
      'bad@@x',
      'ok.name+tag@mail.co'
    ].join('\n') },

  { id:'calc', fam:'markup', name:'Expression', ext:'txt', hl:'calc', engine:'MISC:calc', expect:'= 12',
    en:'A tiny expression evaluator: operator precedence, parentheses, and math functions.',
    zh:'小型表达式求值器：运算符优先级、括号、数学函数。',
    sample: '(1 + 2) * 4' }
];

return { groups: GROUPS, asm: ASM, prog: PROG, data: DAT, tool: TOOL };
})();
