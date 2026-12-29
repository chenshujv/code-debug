/* ============================================================
   深度讲解库：按「架构族」给出结构性解释（不是百科，
   而是解释「为什么编码长成这样、执行模型为什么这般」）
   每种语言挂一个 fam，README 里拼装。
   en 为默认，zh 供中文界面；ja/ko/es 回落英文。
   ============================================================ */
var DEEP = {
  arm: {
    en: [
      'Fixed length is the root decision. Every ARM A32 instruction is exactly 32 bits, and the top 4 bits are a condition field. That single choice explains most of the design: because each instruction can carry its own condition, compilers delete huge numbers of branches, and because the field is genuinely there, the encoding is dense in information rather than in bytes.',
      'Registers are a convention, not hardware magic. r0-r12 are general, r13 is the stack pointer, r14 the link register and r15 the program counter. Writing to r15 is a jump. That is why a call is "bl target" (branch and link) and why position-independent code is natural: the return address lives in a register, not on the stack.',
      'Thumb trades width for reach. The 16-bit subset doubles code density but can only name r0-r7 and takes tiny immediates; Thumb-2 mixes 16- and 32-bit forms. ARM64 (A64) then drops conditional execution in favour of b.cond and grows to 31 general registers, keeping the 32-bit fixed width.',
      'The execution model you can step through here is the real pipeline skeleton: fetch 32 bits at PC, decode into fields (cond/opcode/Rn/Rd/operand2), read registers, shift, ALU, write back, advance PC. Delay and flags exist because real cores overlap these stages.'
    ],
    zh: [
      '定长是根决策。ARM A32 每条指令正好 32 位，最高 4 位是条件域。这一个选择解释了大部分设计：因为每条指令都能自带条件，编译器可以删掉大量分支；因为条件域真的存在，编码在信息上很密，而不是在字节上很省。',
      '寄存器是约定，不是硬件魔法。r0–r12 通用，r13 是栈指针，r14 是链接寄存器，r15 是程序计数器。写 r15 等于跳转。这解释了为什么调用是 bl（branch and link），也解释了位置无关代码为什么自然：返回地址在寄存器里，不在栈上。',
      'Thumb 用宽度换覆盖。16 位子集把代码密度翻倍，但只能命名 r0–r7、立即数很小；Thumb-2 混合 16/32 位两种形态。ARM64（A64）则取消条件执行改用 b.cond，通用寄存器扩到 31 个，仍保持 32 位定长。',
      '这里能单步的执行模型就是真实流水线的骨架：按 PC 取 32 位 → 拆字段（cond/opcode/Rn/Rd/operand2）→ 读寄存器 → 移位 → ALU → 写回 → PC 前进。Delay 与标志位之所以存在，是因为真实核心把这些阶段重叠起来了。'
    ]
  },

  cisc: {
    en: [
      'Variable length is the opposite bet. x86 encodes an instruction in 1 to 15 bytes: optional legacy prefixes, then an opcode (possibly with an escape byte), then ModR/M, then SIB, then displacement, then immediate. Decoding is a state machine, which is why x86 front-ends are expensive and why micro-op caches exist.',
      'ModR/M is the heart of x86 addressing. Its three fields (mod, reg, r/m) let one opcode serve register-register, register-memory and memory-register forms, and the mod=00/01/10 cases re-use r/m as a displacement width selector. That single byte is why x86 needs so few opcodes for so many addressing modes.',
      'System z keeps the CISC idea but regularises it: instructions are 2, 4 or 6 bytes with a fixed first-byte format code, and storage-to-storage operations (like MVC, move characters) work on memory directly. It is the cleanest example of "the machine does the loop, not the program".',
      'Practical consequence: on CISC you optimise by shrinking instructions (shorter displacements, avoiding prefixes); on RISC you optimise by scheduling. The two encodings push assembly programmers in opposite directions.'
    ],
    zh: [
      '变长是相反的赌注。x86 一条指令 1–15 字节：可选的传统前缀 → 操作码（可能带转义字节）→ ModR/M → SIB → 位移 → 立即数。解码是一个状态机，这就是 x86 前端昂贵、微指令缓存存在的原因。',
      'ModR/M 是 x86 寻址的心脏。它的三个字段（mod、reg、r/m）让同一个操作码同时服务寄存器-寄存器、寄存器-内存、内存-寄存器三种形态，mod=00/01/10 又把 r/m 复用作位移宽度选择器。一个字节，换来了极少的操作码覆盖极多的寻址方式。',
      'System z 保留 CISC 的思路但把它规则化：指令是 2/4/6 字节，首字节是格式码，而且有存储到存储指令（如 MVC）。它是最干净的「让机器去做循环、而不是程序」的例子。',
      '实践后果：CISC 上优化靠缩短指令（更短位移、少用前缀），RISC 上优化靠调度。两种编码把写汇编的人推向相反的方向。'
    ]
  },

  risc: {
    en: [
      'RISC encodings are field layouts, not byte streams. MIPS, PowerPC, SPARC and RISC-V all spend 32 bits on: a 6- or 7-bit opcode, two or three register fields, and an immediate or function field. Because the fields sit at fixed offsets, decode is wiring, not logic.',
      'The trade is immediate range. Fixed-width fields leave only 16 bits (MIPS I-type) or 12 bits (RISC-V) for constants, so large constants must be built in two instructions (lui/ori, lui/addi). This is why RISC code has more instructions but each one is trivial to decode.',
      'Delay slots are a RISC artefact of pipelining. MIPS and SPARC execute the instruction after a branch before the branch takes effect; the assembler fills that slot with a useful instruction or a nop. Later designs (RISC-V) removed them because branch prediction made them a liability.',
      'Flags are another fork in the road: x86/ARM keep a condition-code register, MIPS/SPARC/RISC-V do not and compare into a register instead. No flags means no hidden dependency, which is exactly what makes out-of-order scheduling easy.'
    ],
    zh: [
      'RISC 编码是字段布局，不是字节流。MIPS、PowerPC、SPARC、RISC-V 都把 32 位花在：6–7 位操作码、两三个寄存器字段、一个立即数或功能字段。因为字段在固定偏移上，解码是接线，不是逻辑。',
      '代价是立即数范围。定宽字段只留 16 位（MIPS I 型）或 12 位（RISC-V）给常量，所以大常数必须两条指令拼（lui/ori、lui/addi）。这就是 RISC 代码指令更多、但每条都极易解码的原因。',
      '延迟槽是流水线的产物。MIPS、SPARC 在分支生效前先执行分支后的那条指令，汇编器用一条有用的指令或 nop 填这个槽。后来的设计（RISC-V）把它删了，因为分支预测让它变成负担。',
      '标志寄存器是另一个岔路口：x86/ARM 保留条件码寄存器，MIPS/SPARC/RISC-V 不保留、改成比较进寄存器。没有标志就没有隐藏依赖，这正是乱序调度容易的原因。'
    ]
  },

  vliw: {
    en: [
      'VLIW and DSP cores buy parallelism with compiler work. One wide instruction word encodes several operations that issue in the same cycle, so the programmer (or compiler) must schedule explicitly instead of relying on hardware reordering.',
      'TriCore mixes a 16/32-bit RISC core with DSP instructions and a peripheral bus; C6000 and xCORE are pure VLIW/DSP with packet-based issue. In all of them, instruction bundling and slot assignment are visible at the assembly level.',
      'This is why DSP assembly looks like a spreadsheet: load, multiply-accumulate, and store are placed in parallel slots, and the loop is often unrolled by hand. Correctness depends on respecting slot and latency constraints, which is exactly what an interpreter cannot show you for free.'
    ],
    zh: [
      'VLIW 与 DSP 核心用编译器的工作换并行度。一条宽指令字里编码多个同周期发射的操作，所以程序员（或编译器）必须显式调度，不能指望硬件重排。',
      'TriCore 把 16/32 位 RISC 核心、DSP 指令和外设总线混在一起；C6000 与 xCORE 是纯 VLIW/DSP，按包发射。它们的共同点是：指令打包与槽位分配在汇编层面就是可见的。',
      '这就是 DSP 汇编看起来像表格的原因：load、乘累加、store 被摆进并行槽，循环常常手工展开。正确性取决于遵守槽位与延迟约束——这一点解释器没法白送你。'
    ]
  },

  eightbit: {
    en: [
      '8-bit machines run on scarcity. 6502 and 6800-family chips have a handful of registers (A, X, Y, SP, PC, flags) and a tiny address space, so the encoding is one byte of opcode plus zero, one or two bytes of operand, with addressing mode chosen by the opcode itself.',
      'The zero page is the great trick: addresses 0x00-0xFF need only one operand byte, so zero-page addressing is both shorter and faster. Assembly programmers therefore treat the first 256 bytes as a register file.',
      'Branches are relative and limited to a signed 8-bit displacement, which is why old code has "branch out of range" errors and why linkers insert trampolines. Everything you see in a 6502 listing is a direct consequence of these two constraints.'
    ],
    zh: [
      '8 位机靠稀缺运转。6502 与 6800 家族只有几个寄存器（A、X、Y、SP、PC、标志）和很小的地址空间，所以编码是「1 字节操作码 + 0/1/2 字节操作数」，寻址方式由操作码本身决定。',
      '零页是最大的技巧：0x00–0xFF 的地址只要 1 字节操作数，所以零页寻址又短又快。汇编程序员因此把前 256 字节当寄存器堆用。',
      '分支是相对的，只有 8 位有符号位移，这就是老代码会报「分支超出范围」、链接器要插跳板的原因。6502 清单里看到的一切，都是这两条约束的直接结果。'
    ]
  },

  vm: {
    en: [
      'BPF, EVM and WebAssembly are not silicon instruction sets; they are portable targets. Their encodings are designed for verification and translation, not for a decoder made of gates.',
      'BPF is register-based with a fixed 8-byte instruction format and a verifier that proves safety before execution. EVM is a stack machine with 256-bit words, so every arithmetic op works on the top of the stack and gas prices every step. Wasm is a structured stack machine whose branches are labelled blocks, which makes validation a single pass.',
      'Because these targets are verified, the interesting part of assembly here is not bit packing but the contract: stack discipline, block nesting, gas or fuel limits. A one-instruction mistake is a rejected module, not a wrong answer.'
    ],
    zh: [
      'BPF、EVM、WebAssembly 不是硅片指令集，而是可移植目标。它们的编码是为「可验证、可翻译」设计的，不是为门电路解码器设计的。',
      'BPF 是寄存器机，指令定长 8 字节，执行前由验证器证明安全。EVM 是 256 位字的栈机，每个算术操作都作用于栈顶，每一步都计 gas。Wasm 是结构化栈机，分支是带标签的块，所以验证可以一遍过。',
      '因为这些目标要过验证，汇编里真正有意思的不是位打包，而是契约：栈纪律、块嵌套、gas 或燃料上限。一条指令写错，得到的是「模块被拒」，不是「答案错了」。'
    ]
  },

  compiled: {
    en: [
      'C, Pascal, Java, Go and Rust all compile to something else, but they disagree about what that something is: machine code (C, Pascal, Go, Rust), bytecode for a virtual machine (Java), or both (Go compiles fast, Java JITs later).',
      'The interesting differences are in the contract, not the syntax. C says the programmer owns memory and undefined behaviour is allowed to be anything; Java says the verifier and GC own memory; Rust says the type system owns it and refuses to compile aliasing that could dangle; Go says a GC owns it but keeps the syntax small.',
      'Reading these languages as assembly teaches the difference between "what the source promises" and "what the machine must do". That gap is where all the bugs live: integer overflow, aliasing, allocation, and the cost of a bounds check.',
      'The interpreter in this page implements the subset described in the sample: functions, loops, recursion, arrays and printing. It is a semantic model, so it shows the language rules, not the machine timings.'
    ],
    zh: [
      'C、Pascal、Java、Go、Rust 都编译成别的东西，但它们对「别的东西」的定义不同：机器码（C/Pascal/Go/Rust）、虚拟机字节码（Java）、或两者兼有（Go 编译快、Java 靠 JIT）。',
      '真正有意思的差异在契约，不在语法。C 说内存归程序员、未定义行为可以是任何事；Java 说内存归验证器和 GC；Rust 说内存归类型系统，会让可能悬垂的别名编译不过；Go 说内存归 GC，但语法要小。',
      '把这些语言当汇编读，能看清「源码承诺了什么」和「机器必须做什么」之间的缝。所有 bug 都住在这条缝里：整数溢出、别名、分配、以及一次越界检查的代价。',
      '这页的解释器实现的是示例里描述的子集：函数、循环、递归、数组与打印。它是语义模型，展示的是语言规则，不是机器时序。'
    ]
  },

  dynamic: {
    en: [
      'Python, Lua and JavaScript are defined by their object model more than by their syntax: everything is a reference to a table/dict/object, and the runtime resolves names at execution time. That single decision is why they need garbage collection and why they can be slow.',
      'Python separates code, function and frame objects; Lua has one data structure (the table) and closures over upvalues; JavaScript has prototypes rather than classes, and a function is also an object. Each choice shows up immediately when you write a small interpreter.',
      'TypeScript adds a layer that is completely erased: types exist only to check, then the code becomes JavaScript. That is why "TypeScript is JavaScript with a type checker" is literally true, and why nothing about types survives into the running program.'
    ],
    zh: [
      'Python、Lua、JavaScript 更多由对象模型定义，而不是语法：一切皆指向表/字典/对象的引用，运行时才解析名字。这一个决策解释了它们为什么需要 GC、为什么可能慢。',
      'Python 分离代码对象、函数对象、帧对象；Lua 只有一个数据结构（表）与基于 upvalue 的闭包；JavaScript 用原型而不是类，函数也是对象。写一个小解释器时，这些选择立刻显形。',
      'TypeScript 加的那层被完全擦除：类型只用于检查，之后代码就是 JavaScript。所以「TypeScript 是带类型检查的 JavaScript」字面为真，类型不会活到运行中的程序里。'
    ]
  },

  declarative: {
    en: [
      'Scheme and Prolog are declarative: you describe the shape of the answer, not the steps. Scheme is a tiny lambda calculus with macros; Prolog is a resolution engine over facts and rules.',
      'In Scheme, code and data share one representation (lists), which makes eval and macros natural and makes the cost model explicit: every call allocates a frame unless the compiler proves otherwise.',
      'In Prolog, the engine unifies terms and backtracks. The cost is search, so the art is ordering clauses and cuts. The Datalog subset used here removes backtracking loops by iterating to a fixed point, which is why it always terminates.',
      'Both teach the same lesson: when the language is small, the interpreter is the specification, and reading the interpreter is the fastest way to understand the language.'
    ],
    zh: [
      'Scheme 与 Prolog 是声明式的：你描述答案的形状，而不是步骤。Scheme 是带宏的微型 lambda 演算；Prolog 是事实与规则上的归结引擎。',
      'Scheme 里代码与数据共用一种表示（列表），所以 eval 与宏很自然，代价模型也显式：每次调用都分配帧，除非编译器能证明不必。',
      'Prolog 里引擎做项合一与回溯，代价是搜索，所以功夫在子句顺序和 cut 上。这里用的 Datalog 子集用迭代到不动点的方式消除了回溯死循环，所以一定终止。',
      '两者教同一件事：语言够小的时候，解释器就是规范，读解释器是理解语言最快的路。'
    ]
  },

  dsl: {
    en: [
      'AWK, SQL, COBOL and regular expressions are domain languages: each one exists because a whole class of problems has a shape that a general-purpose language expresses badly.',
      'AWK is record-oriented: the program is a list of pattern-action pairs, and the runtime splits input into fields for you. SQL declares the result set and lets the planner choose the algorithm; it is the clearest case of "do not tell the machine how". COBOL is record and file oriented, with fixed-format divisions that mirror punched-card layouts. A regex is a program written as a pattern, compiled to an automaton.',
      'The lesson from all four: the smaller the domain, the more the language can hide, and the more the programmer must know exactly what is hidden. An AWK field split, a SQL index choice, a COBOL record layout and a regex backtracking blow-up are all the same phenomenon.'
    ],
    zh: [
      'AWK、SQL、COBOL、正则都是领域语言：它们存在，是因为某类问题有固定形状，通用语言表达得很别扭。',
      'AWK 面向记录：程序是「模式-动作」对的列表，运行时替你切字段。SQL 声明结果集，让查询规划器选算法，是「不要告诉机器怎么做」最干净的案例。COBOL 面向记录与文件，固定格式的分部对应穿孔卡片的布局。正则则是写成模式、编译成自动机的程序。',
      '四者的共同教训：领域越小，语言能藏的东西越多，程序员越必须清楚藏了什么。AWK 的字段切分、SQL 的索引选择、COBOL 的记录布局、正则的回溯爆炸，本质是同一件事。'
    ]
  },

  data: {
    en: [
      'JSON, YAML, TOML, CSV and XML are not programs; they are agreements about shape. Their differences are about who writes them and what must be preserved.',
      'JSON is the strict interchange format: a small grammar, no comments, no ambiguity. YAML optimises for human editing and pays with a large, whitespace-sensitive grammar and implicit typing rules. TOML optimises for configuration files that stay readable as they grow. CSV is the oldest and simplest: rows and columns, with quoting as the only escape hatch. XML keeps order, attributes and a schema language, which is why it survives in documents.',
      'Reading a parser for each one is the fastest way to learn why "just use JSON" fails for some jobs: none of these formats is a subset of another, and their error messages are the specification in practice.'
    ],
    zh: [
      'JSON、YAML、TOML、CSV、XML 不是程序，是关于形状的约定。它们的差别在于「谁写它」和「必须保留什么」。',
      'JSON 是严格的交换格式：小语法、无注释、无歧义。YAML 为人手编辑优化，代价是庞大且对空白敏感的语法与隐式类型规则。TOML 为长期增长的配置文件优化。CSV 最老最简单：行列结构，引号是唯一的逃生口。XML 保留顺序、属性与模式语言，所以它在文档领域活了下来。',
      '为每一种读一遍解析器，是理解「为什么有些活不能只用 JSON」最快的路：这些格式互不为子集，而它们的报错信息在实践中就是规范。'
    ]
  },

  markup: {
    en: [
      'Markdown and HTML describe documents, and a calculator describes a number. The three share a property that programs do not: they are meant to be read by humans first and machines second.',
      'Markdown is a surface syntax that compiles to HTML; its rules are deliberately sloppy, and every implementation differs in the corners. HTML is a tree with a forgiving parser, so error recovery is part of the language. A calculator is a tiny expression language whose grammar determines precedence.',
      'The practical lesson: for markup, the parser is the contract, and "what the spec says" and "what browsers do" are two different documents. Keeping both in mind is the difference between writing markup and guessing at it.'
    ],
    zh: [
      'Markdown 与 HTML 描述文档，计算器描述一个数。三者共享一个程序没有的性质：它们首先是给人读的，其次才是给机器读的。',
      'Markdown 是编译到 HTML 的表面语法，规则故意宽松，各实现在角落处都不一样。HTML 是一棵带宽容解析器的树，所以错误恢复是语言的一部分。计算器则是微型表达式语言，语法决定优先级。',
      '实践教训：对标记语言来说，解析器就是契约，「规范写的」和「浏览器做的」是两份不同的文档。同时记住这两份，才是写标记和猜标记的区别。'
    ]
  },

  interpreted: {
    en: [
      'BASIC, Forth, Lua and the rest of this group show the interpreter spectrum. BASIC is line-oriented with an implicit program counter per line number; Forth is a stack machine where the program is a sequence of words; Lua is a register machine with a compact bytecode.',
      'Forth is the purest case for learning: there is no syntax tree at all, only a dictionary and a data stack. "dup *" is a complete program fragment because the stack is the interface.',
      'BASIC shows the opposite extreme: statement keywords, line numbers, and a global environment. The distance between these two designs is the distance between "the stack is the language" and "the line is the program".'
    ],
    zh: [
      'BASIC、Forth、Lua 等展示了谱系。BASIC 面向行，行号就是隐式程序计数器；Forth 是栈机，程序是一串 word；Lua 是寄存器机，带紧凑字节码。',
      'Forth 是学习用的最纯案例：根本没有语法树，只有字典和数据栈。「dup *」就是完整的程序片段，因为栈就是接口。',
      'BASIC 是相反的一端：语句关键字、行号、全局环境。这两种设计之间的距离，就是「栈是语言」与「行是程序」之间的距离。'
    ]
  }
};
