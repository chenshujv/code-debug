const SAMPLES = {
  'ARM A32': { expect: 'r0 = 55（0x37）', code:
`        @ ARMv7 A32：1+2+…+10
        mov     r0, #0
        mov     r1, #1
loop:   add     r0, r0, r1
        add     r1, r1, #1
        cmp     r1, #10
        ble     loop
        swi     0` },

  'Thumb': { expect: 'r0 = 55（0x37）', code:
`        @ Thumb 16 位：同样的求和，指令更短
        mov     r0, #0
        mov     r1, #1
loop:   add     r0, r0, r1
        add     r1, #1
        cmp     r1, #10
        ble     loop` },

  'ARM64 A64': { expect: 'w0 = 55（0x37）', code:
`        // A64：定长 32 位，没有条件执行，用 b.cond
        mov     w0, #0
        mov     w1, #1
loop:   add     w0, w0, w1
        add     w1, w1, #1
        cmp     w1, #10
        b.le    loop` },

  'x86/x64': { expect: 'eax = 55（0x37）', code:
`        ; x86-32：变长编码，同一个意思字节数最少
        mov     eax, 0
        mov     ecx, 1
loop:   add     eax, ecx
        inc     ecx
        cmp     ecx, 11
        jne     loop
        int3` },

  'MIPS32': { expect: '$t0 = 55（0x37）', code:
`        # MIPS32：定长 32 位，分支有延迟槽（本核按无延迟槽模型执行）
        addi    $t0, $zero, 0
        addi    $t1, $zero, 1
        addi    $t2, $zero, 11
loop:   add     $t0, $t0, $t1
        addi    $t1, $t1, 1
        bne     $t1, $t2, loop
        syscall` },

  'PowerPC': { expect: 'r3 = 55（0x37）', code:
`        # PowerPC：三操作数 RISC，条件寄存器 CR0
        li      r3, 0
        li      r4, 1
loop:   add     r3, r3, r4
        addi    r4, r4, 1
        cmpwi   r4, 11
        bne     loop` },

  'SPARC': { expect: '%o0 = 55（0x37）', code:
`        ! SPARC v8/v9：分支后有延迟槽，必须跟一条 nop
        mov     0, %o0
        mov     1, %o1
loop:   add     %o0, %o1, %o0
        add     %o1, 1, %o1
        cmp     %o1, 10
        ble     loop
        nop` },

  'System z': { expect: 'r2 = 55（0x37）', code:
`         * System z（s390x）：大端、变长 2/4/6 字节；LA 即“装地址/常量”
         LA     r1,0
         LA     r2,1
         LA     r4,11
LOOP:    AR     r1,r2
         LA     r3,1
         AR     r2,r3
         CR     r2,r4
         BLT    LOOP
         BR     r0` },

  'RISC-V': { expect: 't0 = 55（0x37）', code:
`        # RISC-V RV32I：定长 32 位，分支条件只有 6 种（ble 是伪指令）
        addi    t0, zero, 0
        addi    t1, zero, 1
        addi    t2, zero, 10
loop:   add     t0, t0, t1
        addi    t1, t1, 1
        ble     t1, t2, loop
        ecall` },

  'Motorola 68k': { expect: 'D0 = 55（0x37）', code:
`        * 68k：CISC，源在前、目的在后，moveq 只装 8 位有符号数
        moveq   #0, d0
        moveq   #1, d1
loop:   add.l   d1, d0
        addq    #1, d1
        cmp.l   #10, d1
        ble     loop
        illegal` },

  'SuperH': { expect: 'R1 = 55（0x37）', code:
`        ! SuperH（SH-4）：定长 16 位，MOV 源在前、目的在后
        mov     #0, r1
        mov     #1, r0
loop:   add     r0, r1
        add     #1, r0
        cmp/eq  #11, r0
        bf      loop
        nop` },

  'M680X': { expect: 'A = 10（0x0A），B = 0', code:
`        * M6809：8 位机，A/B 两个累加器，DP 页内寻址
        lda     #0
        ldb     #10
loop:   inca
        decb
        bne     loop
        rts` },

  'MOS 6502': { expect: 'A = 10（0x0A）', code:
`        ; MOS 6502：A 是唯一累加器，进位要手动 CLC
        lda     #0
        ldx     #10
loop:   clc
        adc     #1
        dex
        bne     loop
        brk` },

  'BPF': { expect: 'r0 = 55（0x37）', code:
`        ; eBPF：8 字节定长，只有 11 个通用寄存器，内核里跑
        mov     r0, 0
        mov     r1, 1
loop:   add     r0, r1
        add     r1, 1
        jle     r1, 10, loop
        exit` },

  'WASM': { expect: 'local0 = 55（0x37）', code:
`        ;; WebAssembly：栈机，没有寄存器，操作数靠隐式栈
        i32.const 0
        local.set 0
        i32.const 1
        local.set 1
        loop
        local.get 0
        local.get 1
        i32.add
        local.set 0
        local.get 1
        i32.const 1
        i32.add
        local.set 1
        local.get 1
        i32.const 10
        i32.le_s
        br_if 0
        end
        local.get 0
        return` },

  'EVM': { expect: '栈上算出 42，写入内存 0 处', code:
`        ; EVM：256 位栈机，push 的宽度由操作码自己决定（PUSH1..PUSH32）
        push 6
        push 7
        mul
        push 0
        mstore
        push 32
        push 0
        return` },
/* —— 下面三个没有公开编码，走语义模拟 —— */
  'TriCore': { expect: 'D0 = 10（语义模拟）', code:
`        ; TriCore：语义模拟核（无厂商二进制编码）
        mov     d0, 0
        mov     d1, 10
loop:   add     d0, 1
        sub     d1, 1
        cmp     d1, 0
        bne     loop
        halt` },

  'TMS320C64x': { expect: 'A0 = 10（语义模拟）', code:
`        ; C64x：语义模拟核（无厂商二进制编码）
        mov     a0, 0
        mov     a1, 10
loop:   add     a0, 1
        sub     a1, 1
        cmp     a1, 0
        bne     loop
        halt` },

  'xCORE': { expect: 'R0 = 10（语义模拟）', code:
`        ; xCORE：语义模拟核（无厂商二进制编码）
        mov     r0, 0
        mov     r1, 10
loop:   add     r0, 1
        sub     r1, 1
        cmp     r1, 0
        bne     loop
        halt` }
};
