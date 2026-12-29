
/* ============================================================
   0. 共享硬件模型 + 通用汇编框架
   ------------------------------------------------------------
   所有架构共用一台“假机器”：64KB 内存、代码从 0x0000 开始、
   数据区 0x4000、栈顶 0x8000（向下增长）。这样同一份内存视图
   可以同时看懂 19 个架构怎么摆数据。
   ============================================================ */
const HW = {
  M: new Uint8Array(0x10000),
  rb(a){ return this.M[a & 0xffff]; },
  rh(a){ return this.M[a & 0xffff] | (this.M[(a + 1) & 0xffff] << 8); },
  rw(a){ return (this.M[a & 0xffff] | (this.M[(a + 1) & 0xffff] << 8) | (this.M[(a + 2) & 0xffff] << 16) | (this.M[(a + 3) & 0xffff] << 24)) >>> 0; },
  wb(a, v){ this.M[a & 0xffff] = v & 255; },
  wh(a, v){ this.wb(a, v); this.wb(a + 1, v >>> 8); },
  ww(a, v){ this.wh(a, v); this.wh(a + 2, v >>> 16); },
  rwb(a){ return ((this.M[a & 0xffff] << 24) | (this.M[(a + 1) & 0xffff] << 16) | (this.M[(a + 2) & 0xffff] << 8) | this.M[(a + 3) & 0xffff]) >>> 0; },
  rhb(a){ return (this.M[a & 0xffff] << 8) | this.M[(a + 1) & 0xffff]; },
  wwb(a, v){ this.wb(a, v >>> 24); this.wb(a + 1, v >>> 16); this.wb(a + 2, v >>> 8); this.wb(a + 3, v); },
  clear(){ this.M.fill(0); }
};
const sx8  = v => (v << 24) >> 24;
const sx12 = v => (v << 20) >> 20;
const sx16 = v => (v << 16) >> 16;
const sx24 = v => (v << 8) >> 8;
const sx26 = v => (v << 6) >> 6;
const u32  = v => v >>> 0;
const hex  = (v, n) => (u32(v)).toString(16).toUpperCase().padStart(n || 8, '0');

/* 数字与操作数解析 ------------------------------------------------ */
function pnum(t){
  t = String(t).trim().replace(/^#/, '').replace(/^\$/, '0x').replace(/^%/, '0b').replace(/^=/, '');
  if (t === '') throw new Error('缺少数值');
  if (/^0x[0-9a-f]+$/i.test(t)) return parseInt(t.slice(2), 16);
  if (/^0b[01]+$/i.test(t)) return parseInt(t.slice(2), 2);
  if (/^-?0x[0-9a-f]+$/i.test(t)) return -parseInt(t.slice(3), 16);
  if (/^-?\d+$/.test(t)) return parseInt(t, 10);
  if (/^'(.|\\.)'$/.test(t)) return t[1] === '\\' ? ({n: 10, t: 9, r: 13, '0': 0})[t[2]] : t.charCodeAt(1);
  throw new Error('无法解析数值「' + t + '」');
}
function splitOps(s){
  const out = []; let d = 0, cur = '';
  for (const ch of String(s)){
    if ('[{('.includes(ch)) d++;
    else if (']})'.includes(ch)) d--;
    if (ch === ',' && d === 0){ out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim() !== '') out.push(cur.trim());
  return out;
}
function stripComment(line, re){
  return String(line).replace(re || /;.*$/, '').trim();
}
function ident(s){ return /^[A-Za-z_.][\w.$]*$/.test(s); }
/* 标号取值：第一遍没有标号表时返回当前地址（只为算长度），第二遍缺失就报错 */
function labv(L, n, addr){
  if (L && Object.prototype.hasOwnProperty.call(L, n)) return L[n];
  if (L && L.__p2) throw new Error('未定义标号 ' + n);
  return addr;
}

/* 通用数据伪指令 -------------------------------------------------- */
function dataDirective(text){
  let m = /^\.(word|long|int|byte|half|space|ascii|asciz)\b\s*([\s\S]*)$/i.exec(text);
  if (!m) return null;
  const k = m[1].toLowerCase(), arg = m[2].trim();
  if (k === 'space') return new Array(Math.max(0, pnum(arg))).fill(0);
  if (k === 'ascii' || k === 'asciz'){
    let s = arg.replace(/^["']|["']$/g, '');
    const b = [...s].map(c => c.charCodeAt(0));
    if (k === 'asciz') b.push(0);
    return b;
  }
  const vals = splitOps(arg).map(pnum);
  const out = [];
  vals.forEach(v => {
    if (k === 'byte') out.push(v & 255);
    else if (k === 'half'){ out.push(v & 255, (v >>> 8) & 255); }
    else { out.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
  });
  return out;
}

/* 通用两遍汇编器 -------------------------------------------------- */
function makeAssembler(core){
  return function(src){
    const lines = String(src).replace(/\r/g, '').split('\n');
    const labels = {}, prog = [], errs = [];
    let addr = 0;
    // 第一遍：切标签、定地址
    lines.forEach((raw, ln) => {
      let s = stripComment(raw, core.comment || core.o.comment);
      let m;
      while ((m = /^([A-Za-z_.][\w.$]*)\s*:/.exec(s))){
        labels[m[1]] = addr;
        s = s.slice(m[0].length).trim();
      }
      if (!s) return;
      const it = { ln, addr, text: s, len: 0 };
      try {
        const b = core.encode.call(core, s, addr, {});
        it.len = b.length || (core.o.simulated ? (core.fixedLen || 4) : 0);
      } catch (e){
        errs.push({ ln, msg: e.message, txt: s });
        it.len = core.fixedLen || 4;
      }
      prog.push(it);
      addr += it.len;
    });
    // 第二遍：编码并写内存
    const L2 = Object.assign({}, labels); L2.__p2 = true;
    const ok = [];
    prog.forEach(it => {
      try {
        const b = core.encode.call(core, it.text, it.addr, L2);
        if (b.length !== it.len && !this.o.simulated) throw new Error('长度不一致（' + b.length + '/' + it.len + '）');
        for (let k = 0; k < b.length; k++) HW.wb(it.addr + k, b[k]);
        it.bytes = b;
        ok.push(it);
      } catch (e){
        errs.push({ ln: it.ln, msg: e.message, txt: it.text });
      }
    });
    return { labels, prog: ok, errs, codeEnd: addr };
  };
}

/* CPU 基类 -------------------------------------------------------- */
class Core {
  constructor(o){
    this.o = o;
    this.id = o.id;
    this.regs = new Int32Array(o.nregs || 32);
    this.flags = {};
    (o.flags || []).forEach(n => this.flags[n] = 0);
    this.pc = 0;
    this.halted = true;
    this.steps = 0;
    this.extra = {};
    this.pcReg = (o.pcReg === undefined) ? null : o.pcReg;
    this.comment = o.comment;
    this.asm = makeAssembler(this).bind(this);
    this.listing = [];
    this.codeEnd = 0;
  }
  encode(text, addr, labels){ return this.o.encode.call(this, text, addr, labels); }
  reset(){
    HW.clear();
    this.regs.fill(0);
    Object.keys(this.flags).forEach(k => this.flags[k] = 0);
    this.pc = this.o.start || 0;
    this.halted = false;
    this.steps = 0;
    this.extra = {};
    if (this.o.init) this.o.init.call(this);
  }
  load(src){
    HW.clear();
    this.regs.fill(0);
    Object.keys(this.flags).forEach(k => this.flags[k] = 0);
    this.extra = {};
    this.steps = 0;
    const r = this.asm(src);
    this.listing = r.prog;
    this.labels = r.labels;
    this.codeEnd = r.codeEnd;
    this.pc = this.o.start || 0;
    this.halted = r.errs.length > 0;
    if (this.o.init) this.o.init.call(this);
    return r;
  }
  step(){ return this.o.step.call(this); }
  runAll(max){
    max = max || 200000;
    const log = [];
    let r;
    do {
      r = this.step();
      if (r.out) log.push(r.out);
      if (r.done){ return { done: true, msg: r.msg, log }; }
      if (r.err){ return { err: r.err, log }; }
      this.steps++;
    } while (this.steps < max);
    return { done: true, msg: '达到 ' + max + ' 步上限，可能死循环', log };
  }
  _go(next, txt){
    if (next === this.pc){ this.halted = true; this.pc = next; if (this.pcReg !== null) this.regs[this.pcReg] = next; return { done: true, msg: '原地跳转视为停机' }; }
    this.pc = next; if (this.pcReg !== null) this.regs[this.pcReg] = next;
    return { text: txt };
  }
  show(){
    const r = this.o.regNames ? this.o.regNames : [];
    return {
      regs: r.map((n, i) => [n, this.regs[i]]),
      flags: Object.keys(this.flags).map(k => [k, this.flags[k] ? 1 : 0]),
      extra: this.o.extra ? this.o.extra.call(this) : null
    };
  }
}

/* ============================================================
   1. ARM A32 / Thumb / ARM64 A64 / x86-32
   ============================================================ */
const CONDS = { eq:0, ne:1, cs:2, hs:2, cc:3, lo:3, mi:4, pl:5, vs:6, vc:7, hi:8, ls:9, ge:10, lt:11, gt:12, le:13, al:14 };
const CNAMES = ['EQ','NE','CS','CC','MI','PL','VS','VC','HI','LS','GE','LT','GT','LE',''];

function condOK(c, f){
  switch (c){
    case 0: return f.Z === 1;
    case 1: return f.Z === 0;
    case 2: return f.C === 1;
    case 3: return f.C === 0;
    case 4: return f.N === 1;
    case 5: return f.N === 0;
    case 6: return f.V === 1;
    case 7: return f.V === 0;
    case 8: return f.C === 1 && f.Z === 0;
    case 9: return f.C === 0 || f.Z === 1;
    case 10: return f.N === f.V;
    case 11: return f.N !== f.V;
    case 12: return f.Z === 0 && f.N === f.V;
    case 13: return !(f.Z === 0 && f.N === f.V);
    default: return true;
  }
}

/* ---------------- ARM A32 ---------------- */
const ARMREGN = { r0:0,r1:1,r2:2,r3:3,r4:4,r5:5,r6:6,r7:7,r8:8,r9:9,r10:10,r11:11,r12:12,sp:13,lr:14,pc:15 };
const DPOPS = { and:0,eor:1,sub:2,rsb:3,add:4,adc:5,sbc:6,rsc:7,tst:8,teq:9,cmp:10,cmn:11,orr:12,mov:13,bic:14,mvn:15 };
const SHIFTS = { lsl:0, lsr:1, asr:2, ror:3 };

function armEncodeImm(v){
  v = v >>> 0;
  for (let rot = 0; rot < 16; rot++){
    const sh = rot * 2;
    const r = sh === 0 ? v : ((v >>> sh) | (v << (32 - sh))) >>> 0;
    if (r <= 255) return { rot, imm8: r };
  }
  return null;
}

const CORE_ARM = new Core({
  id: 'ARM A32',
  nregs: 16,
  regNames: ['R0','R1','R2','R3','R4','R5','R6','R7','R8','R9','R10','R11','R12','SP','LR','PC'],
  flags: ['N','Z','C','V'],
  comment: /[@;].*$/,
  fixedLen: 4,
  pcReg: 15,
  init(){ this.regs[13] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z]+?)(?:(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le|al))?(s?)(?:\s+([\s\S]*))?$/i.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase();
    const cond = m[2] ? CONDS[m[2].toLowerCase()] : 14;
    const S = m[3] ? 1 : 0;
    const ops = splitOps((m[4] || '').trim());
    const R = t => { t = String(t).trim().toLowerCase(); if (!(t in ARMREGN)) throw new Error('未知寄存器 ' + t); return ARMREGN[t]; };
    const imm = t => pnum(t);
    const op2 = t => {
      t = String(t).trim();
      if (/^#/.test(t)){
        const v = imm(t), e = armEncodeImm(v);
        if (!e) throw new Error('立即数 ' + t + ' 无法用 8 位循环右移表示，改写 ldr rX, =' + t.slice(1));
        return { I: 1, val: (e.rot << 8) | e.imm8 };
      }
      const p = splitOps(t);
      const rm = R(p[0]);
      if (p.length === 1) return { I: 0, val: rm };
      const mm = /^(lsl|lsr|asr|ror)\s+(.+)$/i.exec(p[1]);
      if (!mm) throw new Error('不认识的移位 ' + p[1]);
      const ty = SHIFTS[mm[1].toLowerCase()], a = mm[2].trim();
      if (/^#/.test(a)) return { I: 0, val: ((pnum(a) & 31) << 7) | (ty << 5) | rm };
      return { I: 0, val: (R(a) << 8) | (ty << 5) | 0x10 | rm };
    };
    const W = (w) => [(w >>> 0) & 255, ((w >>> 8) & 255), ((w >>> 16) & 255), ((w >>> 24) & 255)];
    const base = (w) => (cond << 28) | w;

    if (mn === 'nop') return W(base(0x0320F000));
    if (mn === 'swi' || mn === 'svc') return W(base(0x0F000000 | (imm(ops[0] || '#0') & 0xFFFFFF)));
    if (mn in DPOPS){
      const opc = DPOPS[mn];
      if (['tst','teq','cmp','cmn'].includes(mn)){
        const rn = R(ops[0]), o = op2(ops[1]);
        return W(base((o.I << 25) | (opc << 21) | (1 << 20) | (rn << 16) | o.val));
      }
      if (mn === 'mov' || mn === 'mvn'){
        const rd = R(ops[0]), o = op2(ops.length > 2 ? ops[1] + ',' + ops[2] : ops[1]);
        return W(base((o.I << 25) | (opc << 21) | (S << 20) | (rd << 12) | o.val));
      }
      const rd = R(ops[0]), rn = R(ops[1]), o = op2(ops.slice(2).join(','));
      return W(base((o.I << 25) | (opc << 21) | (S << 20) | (rn << 16) | (rd << 12) | o.val));
    }
    if (mn in SHIFTS){
      const rd = R(ops[0]), rm = R(ops[1]), ty = SHIFTS[mn], n = imm(ops[2]);
      return W(base((13 << 21) | (S << 20) | (rd << 12) | ((n & 31) << 7) | (ty << 5) | rm));
    }
    if (mn === 'mul' || mn === 'mla'){
      const rd = R(ops[0]), rm = R(ops[1]), rs = R(ops[2]);
      if (mn === 'mla'){
        const rn = R(ops[3]);
        return W(base((1 << 21) | (S << 20) | (rd << 16) | (rn << 12) | (rs << 8) | 0x90 | rm));
      }
      return W(base((S << 20) | (rd << 16) | (rs << 8) | 0x90 | rm));
    }
    if (/^ldr|^str/.test(mn)){
      const L = mn[0] === 'l' ? 1 : 0, B = /b$/.test(mn) ? 1 : 0;
      const rd = R(ops[0]);
      let rest = (ops[1] || '').trim();
      if (/^=/.test(rest)){
        const v = imm(rest), pa = L.pool(v);
        const off = pa - (addr + 8);
        return W(base(0x05000000 | ((off >= 0 ? 1 : 0) << 23) | (B << 22) | (L << 20) | (15 << 16) | (rd << 12) | (Math.abs(off) & 0xFFF)));
      }
      if (!/^\[/.test(rest)) throw new Error('第二个操作数应为 [Rn, ...]');
      const p = splitOps(rest.replace(/^\[|\]$/g, ''));
      const rn = R(p[0]);
      let U = 1, off = 0;
      if (p.length > 1){
        let o = p[1].trim();
        if (/^#/.test(o)){ const v = imm(o); U = v >= 0 ? 1 : 0; off = Math.abs(v); }
        else throw new Error('只支持 #imm 偏移（本机为教学子集）');
      }
      return W(base(0x04000000 | (1 << 24) | (U << 23) | (B << 22) | (L << 20) | (rn << 16) | (rd << 12) | (off & 0xFFF)));
    }
    if (mn === 'push' || mn === 'pop'){
      const inner = (ops[0] || '').replace(/[{}]/g, '');
      let list = 0;
      if (/-/.test(inner)){
        const [a, b] = inner.split('-').map(R);
        for (let i = a; i <= b; i++) list |= 1 << i;
      } else splitOps(inner).forEach(r => list |= 1 << R(r));
      return W(base(mn === 'push' ? 0x092D0000 : 0x08BD0000) | list);
    }
    if (mn === 'ldm' || mn === 'stm'){
      const rn = R(ops[0].replace(/[{}]/g, ''));
      const inner = (ops[1] || '').replace(/[{}]/g, '');
      let list = 0;
      splitOps(inner).forEach(r => list |= 1 << R(r));
      return W(base(0x08000000 | (1 << 24) | (1 << 23) | (mn === 'ldm' ? 1 << 20 : 0) | (1 << 21) | (rn << 16)) | list);
    }
    if (mn === 'b' || mn === 'bl' || mn === 'bx'){
      if (mn === 'bx') return W(base(0x012FFF10 | R(ops[0])));
      let tgt;
      if (ops[0] === '.') tgt = addr;
      else if (ident(ops[0])) tgt = labv(L, ops[0], addr);
      else tgt = imm(ops[0]);
      const off = (tgt - (addr + 8)) >> 2;
      return W(base(0x0A000000 | (mn === 'bl' ? 1 << 24 : 0) | (off & 0xFFFFFF)));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd || this.pc < 0) { this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags;
    const pc = this.pc, w = HW.rw(pc);
    const cond = (w >>> 28) & 15;
    if (!condOK(cond, F)){ this.pc = pc + 4; R[15] = this.pc; return { text: '条件不满足，跳过本条', skip: 1 }; }
    let next = pc + 4, txt = '';
    const b2725 = (w >>> 25) & 7;
    if (b2725 === 0 || b2725 === 1){
      if (((w >>> 22) & 0x3F) === 0 && ((w >>> 4) & 15) === 9){
        const rd = (w >>> 16) & 15, rs = (w >>> 8) & 15, rm = w & 15, s = (w >>> 20) & 1;
        const r = Math.imul(R[rm], R[rs]) >>> 0;
        R[rd] = r | 0;
        if (s){ F.N = (r >>> 31) & 1; F.Z = r === 0 ? 1 : 0; F.C = 0; }
        txt = 'MUL R' + rd + ' = 0x' + hex(r);
      } else {
        const I = (w >>> 25) & 1, opc = (w >>> 21) & 15, s = (w >>> 20) & 1, rn = (w >>> 16) & 15, rd = (w >>> 12) & 15;
        let op2, shc = F.C;
        if (I){
          const imm8 = w & 255, rot = ((w >>> 8) & 15) * 2;
          op2 = rot ? (((imm8 >>> rot) | (imm8 << (32 - rot))) >>> 0) : imm8;
          if (rot) shc = (op2 >>> 31) & 1;
        } else {
          const rm = w & 15, ty = (w >>> 5) & 3, imm5 = (w >>> 7) & 31, byReg = (w >>> 4) & 1;
          let n = byReg ? (R[(w >>> 8) & 15] & 255) : imm5;
          const v = R[rm] >>> 0;
          if (ty === 0){ if (n === 0){ op2 = v; } else if (n < 32){ shc = (v >>> (32 - n)) & 1; op2 = (v << n) >>> 0; } else if (n === 32){ shc = v & 1; op2 = 0; } else { shc = 0; op2 = 0; } }
          else if (ty === 1){ if (n === 0) n = 32; if (n < 32){ shc = (v >>> (n - 1)) & 1; op2 = v >>> n; } else if (n === 32){ shc = v >>> 31; op2 = 0; } else { shc = 0; op2 = 0; } }
          else if (ty === 2){ if (n === 0) n = 32; const sv = v | 0; if (n < 32){ shc = (sv >> (n - 1)) & 1; op2 = (sv >> n) >>> 0; } else { shc = (sv >> 31) & 1; op2 = sv < 0 ? 0xFFFFFFFF : 0; } }
          else { if (n === 0){ shc = v & 1; op2 = ((shc << 31) | (v >>> 1)) >>> 0; } else { const m = n & 31; if (m === 0){ shc = v >>> 31; op2 = v; } else { shc = (v >>> (m - 1)) & 1; op2 = ((v >>> m) | (v << (32 - m))) >>> 0; } } }
        }
        const a = R[rn] >>> 0, b = op2 >>> 0;
        let res = 0, write = true;
        const cin = F.C ? 1 : 0;
        switch (opc){
          case 0: res = (a & b) >>> 0; break;
          case 1: res = (a ^ b) >>> 0; break;
          case 2: res = (a - b) >>> 0; break;
          case 3: res = (b - a) >>> 0; break;
          case 4: res = (a + b) >>> 0; break;
          case 5: res = (a + b + cin) >>> 0; break;
          case 6: res = (a - b - (cin ? 0 : 1)) >>> 0; break;
          case 7: res = (b - a - (cin ? 0 : 1)) >>> 0; break;
          case 8: res = (a & b) >>> 0; write = false; break;
          case 9: res = (a ^ b) >>> 0; write = false; break;
          case 10: res = (a - b) >>> 0; write = false; break;
          case 11: res = (a + b) >>> 0; write = false; break;
          case 12: res = (a | b) >>> 0; break;
          case 13: res = b; break;
          case 14: res = (a & ~b) >>> 0; break;
          case 15: res = (~b) >>> 0; break;
        }
        const isSub = [2,3,6,7,10].includes(opc), isAdd = [4,5,11].includes(opc);
        if (s){
          const sa = a | 0, sb = b | 0, sr = res | 0;
          F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0;
          if (isSub){ F.C = a >= b ? 1 : 0; F.V = (((sa ^ sb) & (sa ^ sr)) >>> 31) & 1; }
          else if (isAdd){ F.C = (a + b + cin) > 0xFFFFFFFF ? 1 : 0; F.V = ((~(sa ^ sb) & (sa ^ sr)) >>> 31) & 1; }
          else { F.C = shc; F.V = 0; }
        }
        if (write) R[rd] = res | 0;
        txt = (opc === 13 ? 'MOV' : opc === 10 ? 'CMP' : 'DP' + opc) + (write ? ' → R' + rd + ' = 0x' + hex(res) : ' 只更新标志');
      }
    } else if (b2725 === 2){
      const I = (w >>> 25) & 1, P = (w >>> 24) & 1, U = (w >>> 23) & 1, B = (w >>> 22) & 1, Wb = (w >>> 21) & 1, L = (w >>> 20) & 1;
      const rn = (w >>> 16) & 15, rd = (w >>> 12) & 15;
      let off;
      if (I){ const rm = w & 15; off = R[rm] >>> 0; }
      else off = (w & 0xFFF) >>> 0;
      const base = (rn === 15 ? (pc + 8) : R[rn]) >>> 0;
      const a2 = (U ? base + off : base - off) >>> 0;
      if (L){ const v = B ? HW.rb(a2) : HW.rw(a2); R[rd] = B ? (v & 255) : (v | 0); txt = (B ? 'LDRB' : 'LDR') + ' [0x' + hex(a2) + '] → R' + rd; }
      else { const v = R[rd] >>> 0; if (B) HW.wb(a2, v); else HW.ww(a2, v); txt = (B ? 'STRB' : 'STR') + ' R' + rd + ' → [0x' + hex(a2) + ']'; }
      if (Wb || !P) R[rn] = a2 | 0;
    } else if (b2725 === 4){
      const P = (w >>> 24) & 1, U = (w >>> 23) & 1, Wb = (w >>> 21) & 1, L = (w >>> 20) & 1, rn = (w >>> 16) & 15;
      const list = w & 0xFFFF, rs = [];
      for (let i = 0; i < 16; i++) if (list & (1 << i)) rs.push(i);
      let a = R[rn] >>> 0;
      if (!U) a = (a - rs.length * 4) >>> 0;
      let p = a;
      if (L){ rs.forEach(r => { R[r] = HW.rw(p) | 0; p += 4; }); if (rs.includes(15)) next = R[15] >>> 0; }
      else { rs.forEach(r => { HW.ww(p, R[r] >>> 0); p += 4; }); }
      if (Wb) R[rn] = (U ? p : a) | 0;
      txt = (L ? 'LDM' : 'STM') + ' {' + rs.map(r => 'r' + r).join(',') + '}';
    } else if (b2725 === 5){
      const L = (w >>> 24) & 1;
      const off = sx24((w & 0xFFFFFF) << 2);
      const tgt = (pc + 8 + off) >>> 0;
      if (L) R[14] = (pc + 4) | 0;
      next = tgt;
      txt = (L ? 'BL' : 'B') + ' → 0x' + hex(tgt);
    } else if ((w & 0x0FFFFFF0) === 0x012FFF10 || (w & 0x0FFFFFF0) === 0x012FFF30){
      const rm = w & 15, tgt = (R[rm] & ~1) >>> 0;
      next = tgt; txt = 'BX R' + rm + ' → 0x' + hex(tgt);
    } else if ((w & 0x0F000000) === 0x0F000000){
      const imm = w & 0xFFFFFF;
      if (imm === 0){ this.halted = true; return { done: true, msg: 'SWI 0 停机，R0 = ' + (R[0] | 0) }; }
      return { out: 'SWI ' + imm + '：R0 = ' + R[0] + ' (0x' + hex(R[0]) + ')' };
    } else throw new Error('未实现编码 0x' + hex(w));
    if (next === pc){ this.halted = true; this.pc = next; R[15] = next; return { done: true, msg: '原地跳转（b .）视为停机' }; }
    this.pc = next; R[15] = next;
    return { text: txt };
  }
});

/* ---------------- Thumb ---------------- */
const THREGN = { r0:0,r1:1,r2:2,r3:3,r4:4,r5:5,r6:6,r7:7,sp:13,lr:14,pc:15 };
const CORET = new Core({
  id: 'Thumb',
  nregs: 16,
  regNames: ['R0','R1','R2','R3','R4','R5','R6','R7','R8','R9','R10','R11','R12','SP','LR','PC'],
  flags: ['N','Z','C','V'],
  comment: /[@;].*$/,
  fixedLen: 2,
  pcReg: 15,
  init(){ this.regs[13] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z]+?)(?:(eq|ne|cs|hs|cc|lo|mi|pl|vs|vc|hi|ls|ge|lt|gt|le))?(s?)(?:\s+([\s\S]*))?$/i.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), cnd = m[2] ? CONDS[m[2].toLowerCase()] : null;
    const ops = splitOps((m[4] || '').trim());
    const R = t => { t = String(t).trim().toLowerCase(); if (!(t in THREGN)) throw new Error('未知寄存器 ' + t); return THREGN[t]; };
    const low = t => { const r = R(t); if (r > 7) throw new Error('Thumb 低寄存器指令只接受 r0–r7'); return r; };
    const h2 = v => [v & 255, (v >>> 8) & 255];
    if (mn === 'nop') return h2(0x46C0);
    if (mn === 'mov'){
      if (/^#/.test(ops[1])) { const rd = low(ops[0]); return h2(0x2000 | rd << 8 | (pnum(ops[1]) & 255)); }
      const rd = low(ops[0]), rm = low(ops[1]);
      return h2(0x1C00 | rm << 3 | rd);
    }
    if (mn === 'add' || mn === 'sub'){
      if (ops.length === 2 && /^#/.test(ops[1])){
        const rd = low(ops[0]);
        return h2((mn === 'add' ? 0x3000 : 0x3800) | rd << 8 | (pnum(ops[1]) & 255));
      }
      const rd = low(ops[0]), rn = low(ops[1]), rm = low(ops[2]);
      return h2((mn === 'add' ? 0x1800 : 0x1A00) | rm << 6 | rn << 3 | rd);
    }
    if (mn === 'cmp'){
      if (/^#/.test(ops[1])) return h2(0x2800 | low(ops[0]) << 8 | (pnum(ops[1]) & 255));
      return h2(0x4280 | low(ops[1]) << 3 | low(ops[0]));
    }
    if (mn === 'ldr' || mn === 'str'){
      const rd = low(ops[0]);
      const p = splitOps(ops[1].replace(/^\[|\]$/g, ''));
      const rn = low(p[0]);
      const off = p.length > 1 ? pnum(p[1]) : 0;
      if (off % 4 || off > 124) throw new Error('Thumb 字访问偏移须为 4 的倍数且 ≤124');
      return h2((mn === 'ldr' ? 0x6800 : 0x6000) | (off / 4) << 6 | rn << 3 | rd);
    }
    if (mn === 'push' || mn === 'pop'){
      const inner = (ops[0] || '').replace(/[{}]/g, '');
      let list = 0, lr = 0;
      splitOps(inner).forEach(r => { const v = R(r); if (v === 14) lr = 1; else if (v === 15) lr = 1; else list |= 1 << low(r); });
      return h2((mn === 'push' ? 0xB400 : 0xBC00) | lr << 8 | list);
    }
    if (mn === 'bx') return h2(0x4700 | R(ops[0]) << 3);
    if (mn === 'b' && !cnd){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const off = (tgt - (addr + 4)) >> 1;
      if (off < -1024 || off > 1023) throw new Error('Thumb 短跳转超出 ±2KB');
      return h2(0xE000 | (off & 0x7FF));
    }
    if (mn === 'b' && cnd !== null){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const off = (tgt - (addr + 4)) >> 1;
      if (off < -128 || off > 127) throw new Error('Thumb 条件跳转超出 ±256B');
      return h2(0xD000 | cnd << 8 | (off & 255));
    }
    if (mn === 'bl'){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const off = tgt - (addr + 4);
      const hi = 0xF000 | ((off >> 12) & 0x7FF), lo = 0xF800 | ((off >> 1) & 0x7FF);
      return [hi & 255, hi >>> 8, lo & 255, lo >>> 8];
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc;
    const hw1 = HW.rh(pc);
    let txt = '', next = pc + 2;
    if ((hw1 & 0xF800) === 0xF000){
      const hw2 = HW.rh(pc + 2);
      const off = (sx12(hw1 & 0x7FF) << 12) | ((hw2 & 0x7FF) << 1);
      R[14] = (pc + 4) | 0;
      next = (pc + 4 + off) >>> 0;
      return this._go(next, 'BL → 0x' + hex(next));
    }
    if ((hw1 & 0xF800) === 0xE000){
      const off = sx12(hw1 & 0x7FF) << 1;
      next = (pc + 4 + off) >>> 0;
      return this._go(next, 'B → 0x' + hex(next));
    }
    if ((hw1 & 0xF000) === 0xD000){
      const c = (hw1 >>> 8) & 15, off = sx8(hw1 & 255) << 1;
      if (condOK(c, F)) next = (pc + 4 + off) >>> 0;
      return this._go(next, 'B' + CNAMES[c] + (condOK(c, F) ? ' 跳转 → 0x' + hex(next) : ' 不跳'));
    }
    if ((hw1 & 0xF800) === 0x2000){
      const rd = (hw1 >>> 8) & 7; R[rd] = hw1 & 255; return this._go(pc + 2, 'MOV R' + rd + ' ← #' + (hw1 & 255));
    }
    if ((hw1 & 0xF800) === 0x3000 || (hw1 & 0xF800) === 0x3800){
      const rd = (hw1 >>> 8) & 7, imm = hw1 & 255, a = R[rd] >>> 0;
      const res = (hw1 & 0xF800) === 0x3000 ? (a + imm) >>> 0 : (a - imm) >>> 0;
      R[rd] = res | 0; F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0;
      F.C = (hw1 & 0xF800) === 0x3000 ? ((a + imm) > 0xFFFFFFFF ? 1 : 0) : (a >= imm ? 1 : 0);
      return this._go(pc + 2, (hw1 & 0xF800) === 0x3000 ? 'ADD' : 'SUB');
    }
    if ((hw1 & 0xF800) === 0x2800){
      const rd = (hw1 >>> 8) & 7, imm = hw1 & 255, a = R[rd] >>> 0, res = (a - imm) >>> 0;
      F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0; F.C = a >= imm ? 1 : 0;
      return this._go(pc + 2, 'CMP R' + rd + ',#' + imm);
    }
    if ((hw1 & 0xFE00) === 0x1800 || (hw1 & 0xFE00) === 0x1A00){
      const rd = hw1 & 7, rn = (hw1 >>> 3) & 7, rm = (hw1 >>> 6) & 7, a = R[rn] >>> 0, b = R[rm] >>> 0;
      const res = (hw1 & 0xFE00) === 0x1800 ? (a + b) >>> 0 : (a - b) >>> 0;
      R[rd] = res | 0; F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0;
      return this._go(pc + 2, (hw1 & 0xFE00) === 0x1800 ? 'ADD' : 'SUB');
    }
    if ((hw1 & 0xFF00) === 0x1C00){
      const rd = hw1 & 7, rm = (hw1 >>> 3) & 7; R[rd] = R[rm]; return this._go(pc + 2, 'MOV (高寄存器形式)');
    }
    if ((hw1 & 0xFF00) === 0x4200){
      const rd = hw1 & 7, rm = (hw1 >>> 3) & 7, res = (R[rd] - R[rm]) >>> 0;
      F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0; F.C = (R[rd] >>> 0) >= (R[rm] >>> 0) ? 1 : 0;
      return this._go(pc + 2, 'CMP');
    }
    if ((hw1 & 0xF800) === 0x6800 || (hw1 & 0xF800) === 0x6000){
      const rd = hw1 & 7, rn = (hw1 >>> 3) & 7, off = ((hw1 >>> 6) & 31) * 4;
      const a = ((R[rn] >>> 0) + off) >>> 0;
      if ((hw1 & 0xF800) === 0x6800){ R[rd] = HW.rw(a) | 0; return this._go(pc + 2, 'LDR R' + rd + ' ← [0x' + hex(a) + ']'); }
      HW.ww(a, R[rd] >>> 0); return this._go(pc + 2, 'STR R' + rd + ' → [0x' + hex(a) + ']');
    }
    if ((hw1 & 0xFE00) === 0xB400){
      const list = hw1 & 255; let sp = (R[13] >>> 0);
      const rs = []; for (let i = 0; i < 8; i++) if (list & (1 << i)) rs.push(i);
      if (hw1 & 0x100) rs.push(14);
      sp = (sp - rs.length * 4) >>> 0;
      let p = sp; rs.forEach(r => { HW.ww(p, R[r] >>> 0); p += 4; });
      R[13] = sp; return this._go(pc + 2, 'PUSH {' + rs.map(r => 'r' + r).join(',') + '}');
    }
    if ((hw1 & 0xFE00) === 0xBC00){
      const list = hw1 & 255; let p = R[13] >>> 0;
      const rs = []; for (let i = 0; i < 8; i++) if (list & (1 << i)) rs.push(i);
      let pcset = null;
      rs.forEach(r => { R[r] = HW.rw(p) | 0; p += 4; });
      if (hw1 & 0x100){ pcset = HW.rw(p) >>> 0; p += 4; }
      R[13] = p;
      return this._go(pcset !== null ? pcset : pc + 2, 'POP');
    }
    if ((hw1 & 0xFF87) === 0x4700){
      const rm = (hw1 >>> 3) & 15, tgt = (R[rm] & ~1) >>> 0;
      return this._go(tgt, 'BX → 0x' + hex(tgt));
    }
    return { err: '未实现 Thumb 编码 0x' + hex(hw1, 4) };
  },
});

/* ============================================================
   2. ARM64 (A64, 32 位 W 子集) + x86-32
   ============================================================ */
const A64_CONDS = { eq:0, ne:1, cs:2, hs:2, cc:3, lo:3, mi:4, pl:5, vs:6, vc:7, hi:8, ls:9, ge:10, lt:11, gt:12, le:13, al:14 };

const CORE_A64 = new Core({
  id: 'ARM64 A64',
  nregs: 31,
  regNames: ['W0','W1','W2','W3','W4','W5','W6','W7','W8','W9','W10','W11','W12','W13','W14','W15','W16','W17','W18','W19','W20','W21','W22','W23','W24','W25','W26','W27','W28','W29','W30'],
  flags: ['N','Z','C','V'],
  comment: /\/\/.*$|;.*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.extra.sp = 0x8000; },
  extra(){ return [['SP', this.extra.sp]]; },
  encode(text, addr, L){
    const m = /^([a-zA-Z]+(?:\.[a-z]{2})?)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    let mn = m[1].toLowerCase();
    const ops = splitOps((m[2] || '').trim());
    const regR = t => {
      t = String(t).trim().toLowerCase();
      if (t === 'wzr' || t === 'xzr') return 31;
      if (t === 'sp') return 32;
      const mm = /^w(\d{1,2})$/.exec(t);
      if (!mm || +mm[1] > 30) throw new Error('未知寄存器 ' + t + '（本子集用 W0–W30）');
      return +mm[1];
    };
    const W = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    const cond = mn.includes('.') ? mn.split('.')[1] : null;
    if (cond) mn = mn.split('.')[0];

    if (mn === 'nop') return W(0xD503201F);
    if (mn === 'ret') return W(0xD65F03C0);
    if (mn === 'mov'){
      if (/^#/.test(ops[1])){
        const v = pnum(ops[1]), rd = regR(ops[0]);
        if (v >= 0 && v <= 0xFFFF) return W(0x52800000 | (v << 5) | rd);
        if (v < 0 && v >= -65536) return W(0x12800000 | ((-v - 1 & 0xFFFF) << 5) | rd);
        throw new Error('立即数超出 movz/movn 16 位范围，请用 movz + movk');
      }
      const rd = regR(ops[0]), rm = regR(ops[1]);
      return W(0x2A0003E0 | (rm << 16) | rd);
    }
    if (mn === 'movz' || mn === 'movk' || mn === 'movn'){
      const rd = regR(ops[0]), v = pnum(ops[1]);
      const base = mn === 'movz' ? 0x52800000 : mn === 'movk' ? 0x72800000 : 0x12800000;
      return W(base | ((v & 0xFFFF) << 5) | rd);
    }
    if (['add','sub','adds','subs','cmp','cmn','and','orr','eor','ands','bic','mvn'].includes(mn)){
      const base = { add:0x11000000, adds:0x31000000, sub:0x51000000, subs:0x71000000, cmp:0x71000000, cmn:0x31000000,
                     and:0x0A000000, orr:0x2A000000, eor:0x4A000000, ands:0x6A000000, bic:0x0A200000, mvn:0x2A2003E0 }[mn];
      const immForm = ['add','adds','sub','subs','cmp','cmn'].includes(mn) && /^#/.test(ops[ops.length - 1]);
      if (['cmp','cmn'].includes(mn)){
        const rn = regR(ops[0]), o = ops[1];
        if (/^#/.test(o)) return W(base | ((pnum(o) & 0xFFF) << 10) | (rn << 5) | 31);
        const rm = regR(o);
        return W((mn === 'cmp' ? 0x6B000000 : 0x2B000000) | (rm << 16) | (rn << 5) | 31);
      }
      if (mn === 'mvn'){ const rd = regR(ops[0]), rm = regR(ops[1]); return W(0x2A2003E0 | (rm << 16) | rd); }
      const rd = regR(ops[0]), rn = regR(ops[1]);
      if (immForm){
        const v = pnum(ops[2]);
        if (v < 0 || v > 0xFFF) throw new Error('加法立即数只支持 0–4095（单指令编码上限）');
        return W(base | (v << 10) | (rn << 5) | rd);
      }
      const rm = regR(ops[2]);
      const regBase = { add:0x0B000000, adds:0x2B000000, sub:0x4B000000, subs:0x6B000000, and:0x0A000000, orr:0x2A000000, eor:0x4A000000, ands:0x6A000000, bic:0x0A200000 }[mn];
      return W(regBase | (rm << 16) | (rn << 5) | rd);
    }
    if (mn === 'ldr' || mn === 'str'){
      const rt = regR(ops[0]);
      const p = splitOps(ops[1].replace(/^\[|\]$/g, ''));
      const rn = regR(p[0]);
      let off = 0;
      if (p.length > 1){ off = pnum(p[1]); if (off < 0 || off % 4 || off > 16380) throw new Error('unsigned offset 须为 0–16380 且 4 的倍数'); }
      return W((mn === 'ldr' ? 0xB9400000 : 0xB9000000) | ((off / 4) << 10) | (rn << 5) | rt);
    }
    if (!cond && (mn === 'b' || mn === 'bl')){
      let tgt;
      if (ops[0] === '.') tgt = addr;
      else if (ident(ops[0])) tgt = labv(L, ops[0], addr);
      else tgt = pnum(ops[0]);
      const off = (tgt - addr) >> 2;
      return W((mn === 'b' ? 0x14000000 : 0x94000000) | (off & 0x3FFFFFF));
    }
    if (cond){
      const c = A64_CONDS[cond];
      if (c === undefined) throw new Error('未知条件码 .' + cond);
      let tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const off = (tgt - addr) >> 2;
      return W(0x54000000 | ((off & 0x7FFFF) << 5) | c);
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, w = HW.rw(pc);
    const rd = w & 31, rn = (w >>> 5) & 31, rm = (w >>> 16) & 31;
    const get = r => (r === 31 ? 0 : r === 32 ? this.extra.sp : R[r]);
    const set = (r, v) => { if (r === 31) return; if (r === 32) this.extra.sp = v >>> 0; else R[r] = v | 0; };
    const next = pc + 4;
    const go = n => { this.pc = n >>> 0; return n; };
    let txt = '';

    if (w === 0xD503201F) { this.pc = next; return { text: 'NOP' }; }
    if (w === 0xD65F03C0){ this.halted = true; return { done: true, msg: 'RET 返回（无调用者）→ 停机' }; }
    if ((w & 0x7F800000) === 0x52800000){ set(rd, (w >>> 5) & 0xFFFF); this.pc = next; return { text: 'MOVZ W' + rd + ' ← #' + ((w >>> 5) & 0xFFFF) }; }
    if ((w & 0x7F800000) === 0x72800000){ set(rd, (get(rd) & ~0xFFFF) | ((w >>> 5) & 0xFFFF)); this.pc = next; return { text: 'MOVK W' + rd }; }
    if ((w & 0x7F800000) === 0x12800000){ set(rd, ~((w >>> 5) & 0xFFFF)); this.pc = next; return { text: 'MOVN W' + rd }; }

    const aluImm = { 0x11000000: ['add', 0], 0x31000000: ['adds', 1], 0x51000000: ['sub', 0], 0x71000000: ['subs', 1] };
    const key = w & 0x7F800000;
    if (aluImm[key]){
      const [nm, setF] = aluImm[key], v = (w >>> 10) & 0xFFF;
      const a = get(rn) >>> 0, bb = v >>> 0;
      const res = nm.startsWith('add') ? (a + bb) >>> 0 : (a - bb) >>> 0;
      const d = rd;
      if (d === 31 || setF){
        F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0;
        if (nm.startsWith('add')){ F.C = (a + bb) > 0xFFFFFFFF ? 1 : 0; F.V = ((~(a ^ bb) & (a ^ res)) >>> 31) & 1; }
        else { F.C = a >= bb ? 1 : 0; F.V = (((a ^ bb) & (a ^ res)) >>> 31) & 1; }
      }
      if (d !== 31) set(d, res);
      this.pc = next;
      return { text: nm.toUpperCase() + (d === 31 ? ' (丢弃结果，只设标志)' : ' W' + d + ' = 0x' + hex(res)) };
    }
    const aluReg = { 0x0B000000: ['add', 0], 0x2B000000: ['adds', 1], 0x4B000000: ['sub', 0], 0x6B000000: ['subs', 1],
                     0x0A000000: ['and', 0], 0x2A000000: ['orr', 0], 0x4A000000: ['eor', 0], 0x6A000000: ['ands', 1], 0x0A200000: ['bic', 0] };
    const key2 = w & 0x7F200000;
    if (aluReg[key2]){
      const [nm, setF] = aluReg[key2];
      const a = get(rn) >>> 0, b = get(rm) >>> 0;
      let res;
      if (nm === 'and' || nm === 'ands') res = (a & b) >>> 0;
      else if (nm === 'orr') res = (a | b) >>> 0;
      else if (nm === 'eor') res = (a ^ b) >>> 0;
      else if (nm === 'bic') res = (a & ~b) >>> 0;
      else if (nm === 'add' || nm === 'adds') res = (a + b) >>> 0;
      else res = (a - b) >>> 0;
      const d = rd;
      if (d === 31 || setF){ F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0; if (nm.startsWith('add')){ F.C = (a + b) > 0xFFFFFFFF ? 1 : 0; } else if (nm.startsWith('sub')){ F.C = a >= b ? 1 : 0; } }
      if (d !== 31) set(d, res);
      this.pc = next;
      return { text: nm.toUpperCase() + ' W' + d + ' = 0x' + hex(res) };
    }
    if ((w & 0xFFC00000) === 0xB9400000 || (w & 0xFFC00000) === 0xB9000000){
      const load = (w & 0xFFC00000) === 0xB9400000;
      const off = ((w >>> 10) & 0xFFF) * 4, a = (get(rn) + off) >>> 0;
      if (load){ const v = HW.rw(a); if (rd !== 31) R[rd] = v | 0; this.pc = next; return { text: 'LDR W' + rd + ' ← [0x' + hex(a) + '] = 0x' + hex(v) }; }
      HW.ww(a, get(rd) >>> 0); this.pc = next; return { text: 'STR W' + rd + ' → [0x' + hex(a) + ']' };
    }
    if ((w & 0x7C000000) === 0x14000000){
      const L = (w >>> 31) & 1; // 0x94 = BL
      const isBl = (w & 0xFC000000) === 0x94000000;
      const off = sx26(w & 0x3FFFFFF) << 2;
      const tgt = (pc + off) >>> 0;
      if (isBl) R[30] = next | 0;
      this.pc = tgt;
      return { text: (isBl ? 'BL' : 'B') + ' → 0x' + hex(tgt) };
    }
    if ((w & 0xFF000010) === 0x54000000){
      const c = w & 15, off = ((((w >>> 5) & 0x7FFFF) << 13) >> 13) * 4;
      const ok = condOK(c, F);
      if (ok) this.pc = (pc + off) >>> 0; else this.pc = next;
      return { text: 'B.' + (CNAMES[c] || 'AL') + (ok ? ' 跳转 → 0x' + hex(this.pc) : ' 不跳') };
    }
    return { err: '未实现 A64 编码 0x' + hex(w) };
  }
});

/* ---------------- x86-32 ---------------- */
const XR = { eax:0, ecx:1, edx:2, ebx:3, esp:4, ebp:5, esi:6, edi:7 };
const XRN = ['EAX','ECX','EDX','EBX','ESP','EBP','ESI','EDI'];
const XJCC = { jo:0, jno:1, jb:2, jc:2, jnae:2, jae:3, jnb:3, jnc:3, je:4, jz:4, jne:5, jnz:5, jbe:6, jna:6, ja:7, jnbe:7, js:8, jns:9, jl:12, jnge:12, jge:13, jnl:13, jle:14, jng:14, jg:15, jnle:15 };

const CORE_X86 = new Core({
  id: 'x86/x64',
  nregs: 8,
  regNames: XRN,
  flags: ['ZF','SF','CF','OF'],
  comment: /[;#].*$/,
  fixedLen: 5,
  pcReg: null,
  init(){ this.regs[4] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const isR = t => /^e(ax|cx|dx|bx|sp|bp|si|di)$/.test(String(t).toLowerCase());
    const r32 = t => { t = String(t).toLowerCase(); if (!(t in XR)) throw new Error('本子集只支持 eax/ecx/edx/ebx/esp/ebp/esi/edi'); return XR[t]; };
    const isMem = t => /^\[/.test(String(t).trim());
    const memAddr = t => { const s = t.trim().replace(/^\[|\]$/g, '').trim(); return isR(s) ? null : pnum(s); };
    const B = (...v) => v;
    const modrm = (mod, reg, rm) => (mod << 6) | (reg << 3) | rm;
    const d32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    const ALU = { add: [0x01, 0x05], or: [0x09, 0x0D], and: [0x21, 0x25], sub: [0x29, 0x2D], xor: [0x31, 0x35], cmp: [0x39, 0x3D] };

    if (mn === 'nop') return B(0x90);
    if (mn === 'int3') return B(0xCC);
    if (mn === 'ret') return B(0xC3);
    if (mn === 'mov'){
      if (isR(ops[0])){
        const rd = r32(ops[0]);
        if (/^#|^\$/.test(ops[1]) || /^-?\d/.test(ops[1])) return B(0xB8 + rd, ...d32(pnum(ops[1])));
        if (isR(ops[1])) return B(0x89, modrm(3, r32(ops[1]), rd));
        if (isMem(ops[1])){ const a = memAddr(ops[1]); if (a === null) throw new Error('暂不支持 [寄存器] 形式'); return B(0x8B, modrm(0, rd, 5), ...d32(a)); }
      }
      if (isMem(ops[0]) && isR(ops[1])){ const a = memAddr(ops[0]); if (a === null) throw new Error('暂不支持 [寄存器] 形式'); return B(0x89, modrm(0, r32(ops[1]), 5), ...d32(a)); }
      throw new Error('mov 只支持 reg,imm / reg,reg / reg,[addr] / [addr],reg');
    }
    if (mn in ALU){
      const [rr, ri] = ALU[mn];
      if (isR(ops[0])){
        const rd = r32(ops[0]);
        if (isR(ops[1])) return B(rr, modrm(3, r32(ops[1]), rd));
        if (rd === 0) return B(ri, ...d32(pnum(ops[1])));
        // 非 eax 的 imm32：用 81 /r id
        const ext = { add:0, or:1, and:4, sub:5, xor:6, cmp:7 }[mn];
        return B(0x81, modrm(3, ext, rd), ...d32(pnum(ops[1])));
      }
      if (isMem(ops[0]) && isR(ops[1])){ const a = memAddr(ops[0]); return B(rr, modrm(0, r32(ops[1]), 5), ...d32(a)); }
      throw new Error(mn + ' 的操作数形式不支持');
    }
    if (mn === 'inc' || mn === 'dec'){ return B((mn === 'inc' ? 0x40 : 0x48) + r32(ops[0])); }
    if (mn === 'push' || mn === 'pop'){ return B((mn === 'push' ? 0x50 : 0x58) + r32(ops[0])); }
    if (mn === 'jmp' || mn === 'call' || mn in XJCC){
      let tgt;
      if (ops[0] === '.') tgt = addr;
      else if (ident(ops[0])) tgt = labv(L, ops[0], addr);
      else tgt = pnum(ops[0]);
      if (mn === 'jmp'){ const rel = tgt - (addr + 5); return B(0xE9, ...d32(rel)); }
      if (mn === 'call'){ const rel = tgt - (addr + 5); return B(0xE8, ...d32(rel)); }
      const rel = tgt - (addr + 6);
      return B(0x0F, 0x80 + XJCC[mn], ...d32(rel));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc;
    const op = HW.rb(pc);
    const next = n => { this.pc = n >>> 0; };
    const setF = (res, a, b, isSub) => {
      const r = res >>> 0;
      F.ZF = r === 0 ? 1 : 0; F.SF = (r >>> 31) & 1;
      if (isSub){ F.CF = (a >>> 0) >= (b >>> 0) ? 0 : 1; F.OF = ((((a | 0) ^ (b | 0)) & ((a | 0) ^ (r | 0))) >>> 31) & 1; }
      else { F.CF = ((a >>> 0) + (b >>> 0)) > 0xFFFFFFFF ? 1 : 0; F.OF = ((~((a | 0) ^ (b | 0)) & ((a | 0) ^ (r | 0))) >>> 31) & 1; }
    };
    const modrmFetch = pos => {
      const m = HW.rb(pos), mod = m >>> 6, reg = (m >>> 3) & 7, rm = m & 7;
      if (mod === 3) return { kind: 'r', reg, rm, len: 1 };
      if (mod === 0 && rm === 5) return { kind: 'm', reg, addr: HW.rw(pos + 1), len: 5 };
      throw new Error('本子集只支持 reg-reg 与 [disp32] 两种寻址');
    };
    if (op === 0x90){ next(pc + 1); return { text: 'NOP' }; }
    if (op === 0xCC){ this.halted = true; return { done: true, msg: 'INT3 停机，EAX = ' + R[0] }; }
    if (op === 0xC3){ this.halted = true; return { done: true, msg: 'RET 返回（无调用者）→ 停机' }; }
    if (op >= 0xB8 && op <= 0xBF){
      const rd = op - 0xB8, v = HW.rw(pc + 1); R[rd] = v | 0;
      next(pc + 5); return { text: 'MOV ' + XRN[rd] + ' ← 0x' + hex(v) };
    }
    if (op === 0x89 || op === 0x8B){
      const d = modrmFetch(pc + 1), isLoad = op === 0x8B;
      if (!isLoad){ if (d.kind === 'r') R[d.rm] = R[d.reg] | 0; else HW.ww(d.addr, R[d.reg] >>> 0); }
      else { if (d.kind === 'r') R[d.reg] = R[d.rm] | 0; else R[d.reg] = HW.rw(d.addr) | 0; }
      next(pc + 1 + d.len);
      return { text: (isLoad ? 'MOV 载入 ' : 'MOV 存入 ') + (d.kind === 'r' ? XRN[d.rm] + ' / ' + XRN[d.reg] : '[0x' + hex(d.addr) + ']') };
    }
    const ALU2 = { 0x01: 'add', 0x09: 'or', 0x21: 'and', 0x29: 'sub', 0x31: 'xor', 0x39: 'cmp' };
    if (ALU2[op]){
      const d = modrmFetch(pc + 1), kind = ALU2[op];
      const a = d.kind === 'r' ? R[d.rm] >>> 0 : HW.rw(d.addr) >>> 0, b = R[d.reg] >>> 0;
      let res;
      if (kind === 'add') res = (a + b) >>> 0;
      else if (kind === 'sub' || kind === 'cmp') res = (a - b) >>> 0;
      else if (kind === 'and') res = (a & b) >>> 0;
      else if (kind === 'or') res = (a | b) >>> 0;
      else res = (a ^ b) >>> 0;
      setF(res, a, b, kind === 'sub' || kind === 'cmp');
      if (kind !== 'cmp'){ if (d.kind === 'r') R[d.rm] = res | 0; else HW.ww(d.addr, res); }
      next(pc + 1 + d.len);
      return { text: kind.toUpperCase() + ' → 0x' + hex(res) + (kind === 'cmp' ? '（只设标志）' : '') };
    }
    const ALU1 = { 0x05: 'add', 0x0D: 'or', 0x25: 'and', 0x2D: 'sub', 0x35: 'xor', 0x3D: 'cmp' };
    if (ALU1[op]){
      const kind = ALU1[op], b = HW.rw(pc + 1) >>> 0, a = R[0] >>> 0;
      let res;
      if (kind === 'add') res = (a + b) >>> 0;
      else if (kind === 'sub' || kind === 'cmp') res = (a - b) >>> 0;
      else if (kind === 'and') res = (a & b) >>> 0;
      else if (kind === 'or') res = (a | b) >>> 0;
      else res = (a ^ b) >>> 0;
      setF(res, a, b, kind === 'sub' || kind === 'cmp');
      if (kind !== 'cmp') R[0] = res | 0;
      next(pc + 5);
      return { text: kind.toUpperCase() + ' EAX → 0x' + hex(res) };
    }
    if (op === 0x81){
      const m = HW.rb(pc + 1), ext = (m >>> 3) & 7, rm = m & 7;
      if ((m >>> 6) !== 3) return { err: '0x81 只实现了 mod=3（reg,imm32）' };
      const imm = HW.rw(pc + 2) | 0, a = R[rm] >>> 0, b = imm >>> 0;
      const kind = { 0:'add', 1:'or', 4:'and', 5:'sub', 6:'xor', 7:'cmp' }[ext];
      if (!kind) return { err: '0x81 /' + ext + ' 未实现' };
      let res;
      if (kind === 'add') res = (a + b) >>> 0;
      else if (kind === 'sub' || kind === 'cmp') res = (a - b) >>> 0;
      else if (kind === 'and') res = (a & b) >>> 0;
      else if (kind === 'or') res = (a | b) >>> 0;
      else res = (a ^ b) >>> 0;
      setF(res, a, b, kind === 'sub' || kind === 'cmp');
      if (kind !== 'cmp') R[rm] = res | 0;
      next(pc + 6);
      return { text: kind.toUpperCase() + ' ' + XRN[rm] + ', ' + imm + ' → 0x' + hex(res) + (kind === 'cmp' ? '（只设标志）' : '') };
    }
    if (op >= 0x40 && op <= 0x47){ const r = op - 0x40, v = (R[r] + 1) >>> 0; R[r] = v | 0; F.ZF = v === 0 ? 1 : 0; F.SF = (v >>> 31) & 1; next(pc + 1); return { text: 'INC ' + XRN[r] }; }
    if (op >= 0x48 && op <= 0x4F){ const r = op - 0x48, v = (R[r] - 1) >>> 0; R[r] = v | 0; F.ZF = v === 0 ? 1 : 0; F.SF = (v >>> 31) & 1; next(pc + 1); return { text: 'DEC ' + XRN[r] }; }
    if (op >= 0x50 && op <= 0x57){ const r = op - 0x50; R[4] = (R[4] - 4) >>> 0; HW.ww(R[4] >>> 0, R[r] >>> 0); next(pc + 1); return { text: 'PUSH ' + XRN[r] }; }
    if (op >= 0x58 && op <= 0x5F){ const r = op - 0x58; R[r] = HW.rw(R[4] >>> 0) | 0; R[4] = (R[4] + 4) >>> 0; next(pc + 1); return { text: 'POP ' + XRN[r] }; }
    if (op === 0xE9){ const rel = HW.rw(pc + 1) | 0, tgt = (pc + 5 + rel) >>> 0; next(tgt); return { text: 'JMP → 0x' + hex(tgt) }; }
    if (op === 0xE8){ const rel = HW.rw(pc + 1) | 0, tgt = (pc + 5 + rel) >>> 0; R[4] = (R[4] - 4) >>> 0; HW.ww(R[4] >>> 0, (pc + 5) >>> 0); next(tgt); return { text: 'CALL → 0x' + hex(tgt) }; }
    if (op === 0x0F && HW.rb(pc + 1) >= 0x80 && HW.rb(pc + 1) <= 0x8F){
      const cc = HW.rb(pc + 1) & 15, rel = HW.rw(pc + 2) | 0, tgt = (pc + 6 + rel) >>> 0;
      const ok = { 0:1, 1:1, 2:F.CF, 3:!F.CF, 4:F.ZF, 5:!F.ZF, 6:F.CF||F.ZF, 7:!F.CF&&!F.ZF, 8:F.SF, 9:!F.SF, 12:F.SF!==F.OF, 13:F.SF===F.OF, 14:F.ZF||F.SF!==F.OF, 15:!F.ZF&&F.SF===F.OF }[cc];
      next(ok ? tgt : pc + 6);
      return { text: 'Jcc(0x8' + cc.toString(16) + ')' + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    return { err: '未实现 x86 编码 0x' + hex(op, 2) };
  }
});

/* ============================================================
   3. MIPS32 / PowerPC / SPARC / System z（全部大端）
   ============================================================ */
const MIPS_R = ['zero','at','v0','v1','a0','a1','a2','a3','t0','t1','t2','t3','t4','t5','t6','t7','s0','s1','s2','s3','s4','s5','s6','s7','t8','t9','k0','k1','gp','sp','fp','ra'];

const CORE_MIPS = new Core({
  id: 'MIPS32',
  nregs: 32,
  regNames: MIPS_R.map((n, i) => '$' + i + ' ' + n),
  flags: [],
  comment: /[#;].*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[29] = 0x8000; },
  extra(){ return [['HI/LO', 0]]; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9.]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => {
      t = String(t).trim().toLowerCase().replace(/^\$/, '');
      if (/^\d+$/.test(t)) return +t;
      const i = MIPS_R.indexOf(t);
      if (i < 0) throw new Error('未知寄存器 ' + t);
      return i;
    };
    const W = v => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const R3 = { add:0x20, addu:0x21, sub:0x22, subu:0x23, and:0x24, or:0x25, xor:0x26, nor:0x27, slt:0x2A, sltu:0x2B, sll:0x00, srl:0x02, sra:0x03, jr:0x08, syscall:0x0C, mult:0x18 };
    if (mn === 'nop') return W(0);
    if (mn === 'syscall') return W(0x0000000C);
    if (mn in R3){
      if (mn === 'jr') return W((R(ops[0]) << 21) | 0x08);
      if (mn === 'mult') return W((R(ops[0]) << 21) | (R(ops[1]) << 16) | 0x18);
      if (mn === 'sll' || mn === 'srl' || mn === 'sra'){
        const rd = R(ops[0]), rt = R(ops[1]), sh = pnum(ops[2]) & 31;
        return W((rt << 16) | (rd << 11) | (sh << 6) | R3[mn]);
      }
      const rd = R(ops[0]), rs = R(ops[1]), rt = R(ops[2]);
      return W((rs << 21) | (rt << 16) | (rd << 11) | R3[mn]);
    }
    const I = { addi:0x08, addiu:0x09, slti:0x0A, andi:0x0C, ori:0x0D, xori:0x0E, lui:0x0F, lw:0x23, sw:0x2B, lb:0x20, sb:0x28, beq:0x04, bne:0x05 };
    if (mn === 'lui') return W((0x0F << 26) | (R(ops[1]) << 16) | (pnum(ops[0]) & 0xFFFF));
    if (mn in I){
      const op = I[mn];
      if (mn === 'lw' || mn === 'sw' || mn === 'lb' || mn === 'sb'){
        const rt = R(ops[0]);
        const mm = /^([\s\S]*?)\s*\(\s*([^)]+)\)$/.exec(ops[1]);
        if (!mm) throw new Error('访存写法应为 off($reg)');
        const off = pnum(mm[1] || '0'), rs = R(mm[2]);
        return W((op << 26) | (rs << 21) | (rt << 16) | (off & 0xFFFF));
      }
      if (mn === 'beq' || mn === 'bne'){
        const rs = R(ops[0]), rt = R(ops[1]);
        let tgt = ident(ops[2]) ? labv(L, ops[2], addr) : pnum(ops[2]);
        const off = (tgt - (addr + 4)) >> 2;
        return W((op << 26) | (rs << 21) | (rt << 16) | (off & 0xFFFF));
      }
      const rt = R(ops[0]), rs = R(ops[1]), v = pnum(ops[2]);
      if (mn === 'andi' || mn === 'ori' || mn === 'xori') return W((op << 26) | (rs << 21) | (rt << 16) | (v & 0xFFFF));
      return W((op << 26) | (rs << 21) | (rt << 16) | (v & 0xFFFF));
    }
    if (mn === 'j' || mn === 'jal'){
      const op = mn === 'j' ? 2 : 3;
      let tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      return W((op << 26) | ((tgt >>> 2) & 0x3FFFFFF));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, pc = this.pc, w = HW.rwb(pc), op = w >>> 26;
    const next = pos => { this.pc = pos >>> 0; };
    if (w === 0){ next(pc + 4); return { text: 'NOP (sll $0,$0,0)' }; }
    if (op === 0){
      const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sh = (w >>> 6) & 31, fn = w & 63;
      const a = R[rs] >>> 0, b = R[rt] >>> 0;
      const F = { 0x20:['add',1], 0x21:['addu',0], 0x22:['sub',1], 0x23:['subu',0], 0x24:['and',0], 0x25:['or',0], 0x26:['xor',0], 0x27:['nor',0], 0x2A:['slt',0], 0x2B:['sltu',0], 0x00:['sll',0], 0x02:['srl',0], 0x03:['sra',0] };
      if (fn === 0x0C){ this.halted = true; return { done: true, msg: 'SYSCALL → 停机（$v0 = ' + R[2] + '）' }; }
      if (fn === 0x08){ next(R[rs] >>> 0); return { text: 'JR $' + rs + ' → 0x' + hex(R[rs]) }; }
      if (fn === 0x18){ this.extra.hi = Math.imul(R[rs], R[rt]); next(pc + 4); return { text: 'MULT' }; }
      if (!F[fn]) return { err: '未实现 MIPS funct 0x' + fn.toString(16) };
      const [nm, trap] = F[fn];
      let res;
      if (nm === 'sll'){ if (rd === 0 && rt === 0){ next(pc + 4); return { text: 'NOP' }; } res = (b << sh) >>> 0; }
      else if (nm === 'srl') res = b >>> sh;
      else if (nm === 'sra') res = (R[rt] >> sh) >>> 0;
      else if (nm === 'and') res = (a & b) >>> 0;
      else if (nm === 'or') res = (a | b) >>> 0;
      else if (nm === 'xor') res = (a ^ b) >>> 0;
      else if (nm === 'nor') res = (~(a | b)) >>> 0;
      else if (nm === 'slt') res = (R[rs] < R[rt]) ? 1 : 0;
      else if (nm === 'sltu') res = (a < b) ? 1 : 0;
      else if (nm === 'add' || nm === 'addu') res = (a + b) >>> 0;
      else res = (a - b) >>> 0;
      R[rd] = res | 0;
      next(pc + 4);
      return { text: nm.toUpperCase() + ' $' + rd + ' = 0x' + hex(res) };
    }
    if (op === 2 || op === 3){
      const tgt = (((pc + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2)) >>> 0;
      if (op === 3) R[31] = (pc + 8) | 0;
      next(tgt);
      return { text: (op === 3 ? 'JAL' : 'J') + ' → 0x' + hex(tgt) };
    }
    const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, imm = w & 0xFFFF, simm = sx16(imm);
    const I = { 0x08:'addi', 0x09:'addiu', 0x0A:'slti', 0x0C:'andi', 0x0D:'ori', 0x0E:'xori', 0x0F:'lui', 0x23:'lw', 0x2B:'sw', 0x20:'lb', 0x28:'sb', 0x04:'beq', 0x05:'bne' };
    if (!I[op]) return { err: '未实现 MIPS opcode 0x' + op.toString(16) };
    const nm = I[op];
    if (nm === 'lui'){ R[rt] = ((imm << 16) | 0) | 0; next(pc + 4); return { text: 'LUI $' + rt + ' ← 0x' + hex(imm << 16) }; }
    if (nm === 'lw' || nm === 'lb'){
      const a = ((R[rs] >>> 0) + simm) >>> 0;
      const v = nm === 'lw' ? HW.rwb(a) : HW.rb(a);
      R[rt] = (nm === 'lw' ? v | 0 : sx8(v)) | 0;
      next(pc + 4);
      return { text: nm.toUpperCase() + ' $' + rt + ' ← [0x' + hex(a) + '] = 0x' + hex(v) };
    }
    if (nm === 'sw' || nm === 'sb'){
      const a = ((R[rs] >>> 0) + simm) >>> 0;
      if (nm === 'sw') HW.wwb(a, R[rt] >>> 0); else HW.wb(a, R[rt]);
      next(pc + 4); return { text: nm.toUpperCase() + ' $' + rt + ' → [0x' + hex(a) + ']' };
    }
    if (nm === 'beq' || nm === 'bne'){
      const ok = nm === 'beq' ? (R[rs] === R[rt]) : (R[rs] !== R[rt]);
      const tgt = (pc + 4 + (simm << 2)) >>> 0;
      next(ok ? tgt : pc + 4);
      return { text: nm.toUpperCase() + (ok ? ' 成立 → 0x' + hex(tgt) : ' 不成立') };
    }
    const a = R[rs] >>> 0, v = imm;
    let res;
    if (nm === 'addi' || nm === 'addiu') res = (a + simm) >>> 0;
    else if (nm === 'slti') res = (R[rs] < simm) ? 1 : 0;
    else if (nm === 'andi') res = (a & v) >>> 0;
    else if (nm === 'ori') res = (a | v) >>> 0;
    else res = (a ^ v) >>> 0;
    R[rt] = res | 0;
    next(pc + 4);
    return { text: nm.toUpperCase() + ' $' + rt + ' = 0x' + hex(res) };
  }
});

/* ---------------- PowerPC ---------------- */
const PPC_R = ['r0','r1','r2','r3','r4','r5','r6','r7','r8','r9','r10','r11','r12','r13','r14','r15','r16','r17','r18','r19','r20','r21','r22','r23','r24','r25','r26','r27','r28','r29','r30','r31'];
const CORE_PPC = new Core({
  id: 'PowerPC',
  nregs: 32,
  regNames: PPC_R,
  flags: ['CR0_LT','CR0_GT','CR0_EQ'],
  comment: /[#;].*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[1] = 0x8000; this.extra.lr = 0; },
  extra(){ return [['LR', this.extra.lr || 0]]; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9.]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => {
      t = String(t).trim().toLowerCase();
      if (t === 'sp') return 1;
      const mm = /^r(\d{1,2})$/.exec(t);
      if (!mm || +mm[1] > 31) throw new Error('未知寄存器 ' + t);
      return +mm[1];
    };
    const W = v => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const D = (op, rt, ra, d) => W((op << 26) | (rt << 21) | (ra << 16) | (d & 0xFFFF));
    if (mn === 'nop') return W(0x60000000);
    if (mn === 'blr') return W(0x4E800020);
    if (mn === 'li') return D(14, R(ops[0]), 0, pnum(ops[1]));
    if (mn === 'mr') return W((31 << 26) | (R(ops[1]) << 21) | (R(ops[0]) << 16) | (R(ops[1]) << 11) | 444);
    if (mn === 'addi' || mn === 'addis') return D(mn === 'addi' ? 14 : 15, R(ops[0]), R(ops[1]), pnum(ops[2]));
    if (mn === 'ori') return D(24, R(ops[1]), R(ops[0]), pnum(ops[2]));
    if (mn === 'lwz') { const mm = /^(-?\d+)\s*\(\s*([^)]+)\)$/.exec(ops[1]); if (mm) return D(32, R(ops[0]), R(mm[2]), pnum(mm[1])); throw new Error('写成 lwz rD, off(rA)'); }
    if (mn === 'stw') { const mm = /^(-?\d+)\s*\(\s*([^)]+)\)$/.exec(ops[1]); if (mm) return D(36, R(ops[0]), R(mm[2]), pnum(mm[1])); throw new Error('写成 stw rS, off(rA)'); }
    if (mn === 'cmpwi') return W((11 << 26) | (0 << 21) | (R(ops[0]) << 16) | (pnum(ops[1]) & 0xFFFF));
    const XO = { add:266, subf:40, and:28, or:444, xor:316, cmpw:0 };
    if (mn in XO){
      const rd = R(ops[0]), ra = R(ops[1]);
      if (mn === 'cmpw') return W((31 << 26) | (0 << 21) | (ra << 16) | (R(ops[1]) << 11) | 0);
      return W((31 << 26) | (rd << 21) | (ra << 16) | (R(ops[2]) << 11) | (XO[mn] << 1));
    }
    if (mn === 'b' || mn === 'bl'){
      let tgt = ops[0] === '.' ? addr : ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const li = (tgt - addr) & 0x3FFFFFC;
      return W((18 << 26) | li | (mn === 'bl' ? 1 : 0));
    }
    if (mn === 'beq' || mn === 'bne' || mn === 'blt' || mn === 'bgt'){
      const BO = { beq:12, bne:4, blt:12, bgt:4 }[mn], BI = { beq:2, bne:2, blt:0, bgt:1 }[mn];
      let tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const bd = (tgt - addr) & 0x3FFF;
      return W((16 << 26) | (BO << 21) | (BI << 16) | (bd & 0xFFFC));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, w = HW.rwb(pc), op = w >>> 26;
    const next = p => { this.pc = p >>> 0; };
    if (w === 0x60000000){ next(pc + 4); return { text: 'NOP (ori r0,r0,0)' }; }
    if (w === 0x4E800020){ const t = this.extra.lr >>> 0; if (!t || t >= this.codeEnd){ this.halted = true; return { done: true, msg: 'BLR 返回（无调用者）→ 停机' }; } next(t); return { text: 'BLR → 0x' + hex(t) }; }
    if (op === 14 || op === 15){
      const rt = (w >>> 21) & 31, ra = (w >>> 16) & 31, d = sx16(w & 0xFFFF);
      const base0 = (ra === 0 ? 0 : R[ra] >>> 0);
      const v = op === 14 ? ((base0 + d) >>> 0) : (((base0 + (d * 0x10000)) >>> 0));
      R[rt] = v | 0; next(pc + 4);
      return { text: (op === 14 ? 'ADDI' : 'ADDIS') + ' r' + rt + ' = 0x' + hex(v) };
    }
    if (op === 24){ const rs = (w >>> 21) & 31, ra = (w >>> 16) & 31, u = w & 0xFFFF; R[ra] = ((R[rs] | 0) | u) | 0; next(pc + 4); return { text: 'ORI r' + ra }; }
    if (op === 32 || op === 36){
      const rt = (w >>> 21) & 31, ra = (w >>> 16) & 31, d = sx16(w & 0xFFFF);
      const a = ((ra === 0 ? 0 : R[ra] >>> 0) + d) >>> 0;
      if (op === 32){ const v = HW.rwb(a); R[rt] = v | 0; next(pc + 4); return { text: 'LWZ r' + rt + ' ← [0x' + hex(a) + '] = 0x' + hex(v) }; }
      HW.wwb(a, R[rt] >>> 0); next(pc + 4); return { text: 'STW r' + rt + ' → [0x' + hex(a) + ']' };
    }
    if (op === 11){
      const ra = (w >>> 16) & 31, imm = sx16(w & 0xFFFF), a = R[ra] | 0;
      F.CR0_LT = a < imm ? 1 : 0; F.CR0_GT = a > imm ? 1 : 0; F.CR0_EQ = a === imm ? 1 : 0;
      next(pc + 4); return { text: 'CMPWI r' + ra + ',' + imm };
    }
    if (op === 31){
      const rd = (w >>> 21) & 31, ra = (w >>> 16) & 31, rb = (w >>> 11) & 31, xo = (w >>> 1) & 0x3FF;
      const a = R[ra] >>> 0, b = R[rb] >>> 0;
      let res, nm;
      if (xo === 266){ res = (a + b) >>> 0; nm = 'ADD'; }
      else if (xo === 40){ res = (b - a) >>> 0; nm = 'SUBF'; }
      else if (xo === 28){ res = (a & b) >>> 0; nm = 'AND'; }
      else if (xo === 444){ res = (a | b) >>> 0; nm = 'OR'; }
      else if (xo === 316){ res = (a ^ b) >>> 0; nm = 'XOR'; }
      else if (xo === 0){ const x = R[ra] | 0, y = R[rb] | 0; F.CR0_LT = x < y ? 1 : 0; F.CR0_GT = x > y ? 1 : 0; F.CR0_EQ = x === y ? 1 : 0; next(pc + 4); return { text: 'CMPW' }; }
      else return { err: '未实现 PPC XO ' + xo };
      R[rd] = res | 0; next(pc + 4);
      return { text: nm + ' r' + rd + ' = 0x' + hex(res) };
    }
    if (op === 18){
      const LK = w & 1, li = sx24(w & 0x3FFFFFC);
      const tgt = (pc + li) >>> 0;
      if (LK) this.extra.lr = (pc + 4) | 0;
      next(tgt);
      return { text: (LK ? 'BL' : 'B') + ' → 0x' + hex(tgt) };
    }
    if (op === 16){
      const BO = (w >>> 21) & 31, BI = (w >>> 16) & 31, bd = ((w & 0x3FFF) << 18) >> 18;
      let ok;
      if (BO === 12 && BI === 2) ok = F.CR0_EQ === 1;
      else if (BO === 4 && BI === 2) ok = F.CR0_EQ === 0;
      else if (BO === 12 && BI === 0) ok = F.CR0_LT === 1;
      else if (BO === 4 && BI === 1) ok = F.CR0_GT === 1;
      else ok = false;
      const tgt = (pc + bd) >>> 0;
      next(ok ? tgt : pc + 4);
      return { text: 'BC(' + BO + ',' + BI + ')' + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    return { err: '未实现 PPC 主操作码 ' + op };
  }
});

/* ============================================================
   4. SPARC V8（带延迟槽）/ System z
   ============================================================ */
const SPARC_R = ['%g0','%g1','%g2','%g3','%g4','%g5','%g6','%g7','%o0','%o1','%o2','%o3','%o4','%o5','%sp','%o7','%l0','%l1','%l2','%l3','%l4','%l5','%l6','%l7','%i0','%i1','%i2','%i3','%i4','%i5','%fp','%i7'];
const CORE_SPARC = new Core({
  id: 'SPARC',
  nregs: 32,
  regNames: SPARC_R,
  flags: ['Z','N','C','V'],
  comment: /!.*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[14] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => {
      t = String(t).trim().toLowerCase().replace(/\s+/g, '');
      const alias = { sp:'%o6', fp:'%i6', g0:'%g0', o7:'%o7' };
      t = alias[t] || t;
      const i = SPARC_R.indexOf(t);
      if (i < 0) throw new Error('未知寄存器 ' + t);
      return i;
    };
    const W = v => [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    const f3 = (op, rd, op3, rs1, imm, isImm) => W((op << 30) | (rd << 25) | (op3 << 19) | (rs1 << 14) | (isImm ? (0x2000 | (imm & 0x1FFF)) : imm));
    if (mn === 'nop') return W(0x01000000);
    if (mn === 'retl') return W(0x81C3E008);
    if (mn === 'sethi'){
      const v = pnum(ops[0]);
      return W((0 << 30) | (R(ops[1]) << 25) | (4 << 22) | ((v >>> 10) & 0x3FFFFF));
    }
    if (mn === 'mov'){
      // SPARC 惯例：mov 源, 目的
      const rd = R(ops[1]);
      if (/^%/.test(ops[0])) return f3(2, rd, 2, R(ops[0]), 0, false);
      return f3(2, rd, 2, 0, pnum(ops[0]), true);
    }
    const A = { add:0x00, addcc:0x10, sub:0x04, subcc:0x14, and:0x01, or:0x02, xor:0x03, andcc:0x11, orcc:0x12, sll:0x25, srl:0x26, sra:0x27 };
    if (mn in A){
      // SPARC 惯例：add 源1, 源2, 目的
      const rd = R(ops[2]), rs1 = R(ops[0]), o2 = ops[1];
      if (/^%/.test(o2)) return f3(2, rd, A[mn], rs1, R(o2), false);
      return f3(2, rd, A[mn], rs1, pnum(o2), true);
    }
    if (mn === 'cmp'){
      // cmp rs1, op2  ==  subcc rs1, op2, %g0
      const rs1 = R(ops[0]), o2 = ops[1];
      if (/^%/.test(o2)) return f3(2, 0, 0x14, rs1, R(o2), false);
      return f3(2, 0, 0x14, rs1, pnum(o2), true);
    }
    if (mn === 'ld' || mn === 'st'){
      const isLd = mn === 'ld';
      const memTxt = isLd ? ops[1] : ops[1];
      const mm = /^\[\s*([^\]\s+]+)\s*(?:\+\s*([^\]]+))?\s*\]$/.exec(memTxt);
      if (!mm) throw new Error(isLd ? '写法：ld [%rs1 + off], %rd' : '写法：st %rs, [%rs1 + off]');
      const rs1 = R(mm[1]);
      let imm = 0, immIsReg = false;
      if (mm[2]){
        if (/^%/.test(mm[2])){ imm = R(mm[2]); immIsReg = true; } else imm = pnum(mm[2]);
      }
      const rd = R(ops[0]);
      return f3(3, rd, isLd ? 0x00 : 0x04, rs1, imm, !immIsReg);
    }
    if (mn === 'call'){
      let tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      return W((1 << 30) | (((tgt - addr) >> 2) & 0x3FFFFFFF));
    }
    const BR = { bn:0, be:1, ble:2, bl:3, bleu:4, bcs:5, bneg:6, bvs:7, ba:8, bne:9, bg:10, bge:11, bgu:12, bcc:13, bpos:14, bvc:15 };
    if (mn in BR){
      let tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = (tgt - addr) >> 2;
      return W((BR[mn] << 25) | (2 << 22) | (disp & 0x3FFFFF));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    const delayTo = this.extra.delayTo;
    this.extra.delayTo = undefined;
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, w = HW.rwb(pc);
    const op = w >>> 30;
    const g = i => (i === 0 ? 0 : R[i]);
    const put = (i, v) => { if (i !== 0) R[i] = v | 0; };
    let next = pc + 4, txt = '', setPC = null;
    if (op === 0 && ((w >>> 22) & 7) === 4){
      const rd = (w >>> 25) & 31, imm = w & 0x3FFFFF;
      put(rd, imm << 10); txt = 'SETHI ' + SPARC_R[rd] + ' = 0x' + hex(imm << 10);
    } else if (op === 1){
      const disp = sx24((w & 0x3FFFFFFF) << 2);
      const tgt = (pc + disp) >>> 0;
      this.extra.delayTo = tgt; txt = 'CALL → 0x' + hex(tgt) + '（延迟槽）';
    } else if (op === 0 && ((w >>> 22) & 7) === 2){
      const cond = (w >>> 25) & 15, disp = sx24((w & 0x3FFFFF) << 2);
      const tgt = (pc + disp) >>> 0;
      const ok = { 0:false, 1:F.Z===1, 2:F.Z===1||F.N!==F.V, 3:F.N!==F.V, 4:F.C===0, 5:F.C===1, 6:F.N===1, 7:F.V===1, 8:true, 9:F.Z===0, 10:!F.Z && F.N===F.V, 11:F.N===F.V, 12:F.C===0&&F.Z===0, 13:F.C===1, 14:F.N===0, 15:F.V===0 }[cond];
      if (ok) this.extra.delayTo = tgt;
      txt = 'B' + cond + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') + '（延迟槽）';
    } else if (op === 2){
      const rd = (w >>> 25) & 31, op3 = (w >>> 19) & 63, rs1 = (w >>> 14) & 31, i = (w >>> 13) & 1;
      const s2 = i ? sx16(w & 0x1FFF) : g(w & 31);
      const a = g(rs1) | 0;
      if (op3 === 0x38){ // jmpl
        const tgt = ((a + (i ? sx16(w & 0x1FFF) : g(w & 31))) >>> 0);
        put(rd, pc + 4);
        if (tgt >= this.codeEnd || tgt === 0){ this.halted = true; return { done: true, msg: 'JMPL 跳出代码区 → 停机' }; }
        this.extra.delayTo = tgt; txt = 'JMPL → 0x' + hex(tgt);
      } else {
        let res = 0, nm = '';
        const b = s2 | 0;
        switch (op3 & 0x0F){
          case 0: res = (a + b) >>> 0; nm = 'ADD'; break;
          case 1: res = ((a >>> 0) & (b >>> 0)) >>> 0; nm = 'AND'; break;
          case 2: res = ((a >>> 0) | (b >>> 0)) >>> 0; nm = 'OR'; break;
          case 3: res = ((a >>> 0) ^ (b >>> 0)) >>> 0; nm = 'XOR'; break;
          case 4: res = (a - b) >>> 0; nm = 'SUB'; break;
          case 5: res = ((a >>> 0) << (b & 31)) >>> 0; nm = 'SLL'; break;
          case 6: res = (a >>> 0) >>> (b & 31); nm = 'SRL'; break;
          case 7: res = (a >> (b & 31)) >>> 0; nm = 'SRA'; break;
          default: return { err: '未实现 SPARC op3 0x' + op3.toString(16) };
        }
        if (op3 & 0x10){
          const r = res | 0, aa = a | 0;
          F.Z = res === 0 ? 1 : 0; F.N = (res >>> 31) & 1;
          if (nm === 'SUB'){ F.C = (a >>> 0) >= (b >>> 0) ? 1 : 0; F.V = (((aa ^ b) & (aa ^ r)) >>> 31) & 1; }
          else if (nm === 'ADD'){ F.C = ((a >>> 0) + (b >>> 0)) > 0xFFFFFFFF ? 1 : 0; F.V = ((~(aa ^ b) & (aa ^ r)) >>> 31) & 1; }
        }
        put(rd, res); txt = nm + (op3 & 0x10 ? 'cc' : '') + ' → ' + SPARC_R[rd] + ' = 0x' + hex(res);
      }
    } else if (op === 3){
      const rd = (w >>> 25) & 31, op3 = (w >>> 19) & 63, rs1 = (w >>> 14) & 31, i = (w >>> 13) & 1;
      const s2 = i ? sx16(w & 0x1FFF) : g(w & 31);
      const a = ((g(rs1) >>> 0) + (s2 | 0)) >>> 0;
      if (op3 === 0x00){ const v = HW.rwb(a); put(rd, v); txt = 'LD ' + SPARC_R[rd] + ' ← [0x' + hex(a) + '] = 0x' + hex(v); }
      else if (op3 === 0x04){ HW.wwb(a, g(rd) >>> 0); txt = 'ST ' + SPARC_R[rd] + ' → [0x' + hex(a) + ']'; }
      else return { err: '未实现 SPARC 访存 op3 0x' + op3.toString(16) };
    } else return { err: '未实现 SPARC 指令 0x' + hex(w) };
    if (delayTo !== undefined && setPC === null) this.pc = delayTo >>> 0;
    else this.pc = next >>> 0;
    return { text: txt + (delayTo !== undefined ? ' ｜ 现在执行延迟槽' : '') };
  }
});

/* ---------------- System z ---------------- */
const CORE_Z = new Core({
  id: 'System z',
  nregs: 16,
  regNames: ['r0','r1','r2','r3','r4','r5','r6','r7','r8','r9','r10','r11','r12','r13','r14','r15'],
  flags: ['CC0','CC1','CC2','CC3'],
  comment: /[#*].*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[15] = 0x8000; this.flags.CC0 = 1; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => {
      t = String(t).trim().toLowerCase();
      const mm = /^r(\d{1,2})$/.exec(t);
      if (t === 'sp') return 15;
      if (!mm || +mm[1] > 15) throw new Error('未知寄存器 ' + t);
      return +mm[1];
    };
    const RR = (op, r1, r2) => [op, (r1 << 4) | r2];
    const RX = (op, r1, b2, d2) => [op, r1 << 4, b2 << 4 | ((d2 >> 8) & 15), d2 & 255];
    const RRO = { lr:0x18, ar:0x1A, sr:0x1B, nr:0x14, or:0x16, xr:0x17, cr:0x19, mr:0x1C, dr:0x1D };
    if (mn === 'nop') return [0x07, 0x00];
    if (mn in RRO){
      const r1 = R(ops[0]), r2 = R(ops[1] || ops[0]);
      return RR(RRO[mn], r1, r2);
    }
    const RXO = { l:0x58, st:0x50, a:0x5A, s:0x5B, c:0x59, la:0x41, n:0x54, o:0x56, x:0x57, m:0x5C };
    if (mn in RXO){
      const r1 = R(ops[0]);
      let d2 = 0, b2 = 0;
      if (ops.length > 1){
        const t = ops[1].trim();
        const mm = /^(-?\d+)\s*\(\s*(r\d+|sp)\s*\)$/i.exec(t);
        if (mm){ d2 = pnum(mm[1]) & 0xFFF; b2 = R(mm[2]); }
        else d2 = pnum(t) & 0xFFF;
      }
      return RX(RXO[mn], r1, b2, d2);
    }
    if (mn === 'bc' || mn === 'beq' || mn === 'bne' || mn === 'blt' || mn === 'bgt'){
      const MASKS = { beq: 8, bne: 7, blt: 4, bgt: 2 };
      let mask, lab;
      if (mn === 'bc'){ mask = pnum(ops[0]); lab = ops[1]; } else { mask = MASKS[mn]; lab = ops[0]; }
      const tgt = ident(lab) ? labv(L, lab, addr) : pnum(lab);
      const d2 = ((tgt - addr) >> 1) & 0xFFFF;
      return [0x47, (mask & 15) << 4, (d2 >> 8) & 255, d2 & 255];
    }
    if (mn === 'br') return [0x07, R(ops[0]) & 15];
    if (mn === 'balr' || mn === 'basr') return RR(mn === 'balr' ? 0x05 : 0x0D, R(ops[0]), R(ops[1] || 'r14'));
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, op = HW.rb(pc);
    const setCC = (a, b, sub) => {
      const r = sub ? ((a - b) | 0) : ((a + b) | 0);
      F.CC0 = r === 0 ? 1 : 0; F.CC1 = r < 0 ? 1 : 0; F.CC2 = r > 0 ? 1 : 0; F.CC3 = 0;
      return r;
    };
    const next = n => { this.pc = n >>> 0; };
    if (op === 0x07){ const r = HW.rb(pc + 1) & 15; if (r === 0){ this.halted = true; return { done: true, msg: 'BCR 0,0（NOP/返回）→ 停机' }; } next(R[r] >>> 0); return { text: 'BR r' + r + ' → 0x' + hex(R[r]) }; }
    if (op === 0x05 || op === 0x0D){
      const r1 = HW.rb(pc + 1) >>> 4, r2 = HW.rb(pc + 1) & 15;
      R[r1] = (pc + 2) | 0; next(R[r2] >>> 0);
      return { text: (op === 5 ? 'BALR' : 'BASR') + ' r' + r1 + ' ← 返回地址，跳 r' + r2 };
    }
    if (op === 0x47){
      const mask = HW.rb(pc + 1) >>> 4, d2 = sx16(HW.rhb(pc + 2));
      const tgt = (pc + d2 * 2) >>> 0;
      const cc = F.CC0 ? 0 : F.CC1 ? 1 : F.CC2 ? 2 : 3;
      const ok = ((mask & 8) && cc === 0) || ((mask & 4) && cc === 1) || ((mask & 2) && cc === 2) || ((mask & 1) && cc === 3);
      next(ok ? tgt : pc + 4);
      return { text: 'BC mask=' + mask + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    const RR = { 0x18:'LR', 0x1A:'AR', 0x1B:'SR', 0x14:'NR', 0x16:'OR', 0x17:'XR', 0x19:'CR', 0x1C:'MR', 0x1D:'DR' };
    if (RR[op]){
      const r1 = HW.rb(pc + 1) >>> 4, r2 = HW.rb(pc + 1) & 15, a = R[r1], b = R[r2];
      const nm = RR[op];
      if (nm === 'LR') R[r1] = b;
      else if (nm === 'AR') R[r1] = (a + b) | 0;
      else if (nm === 'SR') R[r1] = (a - b) | 0;
      else if (nm === 'NR') R[r1] = a & b;
      else if (nm === 'OR') R[r1] = a | b;
      else if (nm === 'XR') R[r1] = a ^ b;
      else if (nm === 'CR'){ setCC(a, b, true); }
      else if (nm === 'MR') R[r1] = Math.imul(a, b);
      else if (nm === 'DR') R[r1] = b === 0 ? 0 : (a / b) | 0;
      next(pc + 2);
      return { text: nm + ' r' + r1 + ' = 0x' + hex(R[r1]) };
    }
    const RXops = { 0x58:'L', 0x50:'ST', 0x5A:'A', 0x5B:'S', 0x59:'C', 0x41:'LA', 0x54:'N', 0x56:'O', 0x57:'X', 0x5C:'M' };
    if (RXops[op]){
      const r1 = HW.rb(pc + 1) >>> 4, b2 = HW.rb(pc + 2) >>> 4, d2 = sx16(((HW.rb(pc + 2) & 15) << 8) | HW.rb(pc + 3));
      const a2 = ((b2 === 0 ? 0 : R[b2] >>> 0) + d2) >>> 0;
      const nm = RXops[op];
      if (nm === 'L'){ R[r1] = HW.rwb(a2) | 0; next(pc + 4); return { text: 'L r' + r1 + ' ← [0x' + hex(a2) + '] = 0x' + hex(R[r1]) }; }
      if (nm === 'ST'){ HW.wwb(a2, R[r1] >>> 0); next(pc + 4); return { text: 'ST r' + r1 + ' → [0x' + hex(a2) + ']' }; }
      if (nm === 'LA'){ R[r1] = a2 | 0; next(pc + 4); return { text: 'LA r' + r1 + ' ← 0x' + hex(a2) }; }
      if (nm === 'A'){ R[r1] = ((R[r1] >>> 0) + HW.rwb(a2)) | 0; next(pc + 4); return { text: 'A' }; }
      if (nm === 'S'){ R[r1] = ((R[r1] >>> 0) - HW.rwb(a2)) | 0; next(pc + 4); return { text: 'S' }; }
      if (nm === 'C'){ setCC(R[r1], HW.rwb(a2), true); next(pc + 4); return { text: 'C（比较，设 CC）' }; }
      if (nm === 'N'){ R[r1] = R[r1] & HW.rwb(a2); next(pc + 4); return { text: 'N' }; }
      if (nm === 'O'){ R[r1] = R[r1] | HW.rwb(a2); next(pc + 4); return { text: 'O' }; }
      if (nm === 'X'){ R[r1] = R[r1] ^ HW.rwb(a2); next(pc + 4); return { text: 'X' }; }
      if (nm === 'M'){ R[r1] = Math.imul(R[r1], HW.rwb(a2)); next(pc + 4); return { text: 'M' }; }
    }
    return { err: '未实现 z 架构操作码 0x' + hex(op, 2) };
  }
});

/* ============================================================
   5. RISC-V / 68k / SuperH / M6809 / 6502
   ============================================================ */

/* ---------------- RISC-V RV32I ---------------- */
const RV_R = ['zero','ra','sp','gp','tp','t0','t1','t2','s0','s1','a0','a1','a2','a3','a4','a5','a6','a7','s2','s3','s4','s5','s6','s7','s8','s9','s10','s11','t3','t4','t5','t6'];
const CORE_RV = new Core({
  id: 'RISC-V',
  nregs: 32,
  regNames: RV_R.map((n, i) => 'x' + i + ' ' + n),
  flags: [],
  comment: /[#;].*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[2] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9.]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => {
      t = String(t).trim().toLowerCase();
      if (/^x\d{1,2}$/.test(t)){
        const v = +t.slice(1); if (v > 31) throw new Error('寄存器越界'); return v;
      }
      const i = RV_R.indexOf(t);
      if (i < 0) throw new Error('未知寄存器 ' + t);
      return i;
    };
    const W = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    const RT = { add:0, sub:0x20, sll:1, slt:2, sltu:3, xor:4, srl:5, sra:0x20, or:6, and:7 };
    if (mn === 'ecall') return W(0x00000073);
    if (mn === 'nop') return W(0x00000013);
    if (mn in RT){
      const rd = R(ops[0]), rs1 = R(ops[1]), rs2 = R(ops[2]);
      const funct3 = { add:0, sub:0, sll:1, slt:2, sltu:3, xor:4, srl:5, sra:5, or:6, and:7 }[mn];
      const funct7 = { add:0, sub:0x20, sll:0, slt:0, sltu:0, xor:0, srl:0, sra:0x20, or:0, and:0 }[mn];
      return W((funct7 << 25) | (rs2 << 20) | (rs1 << 15) | (funct3 << 12) | (rd << 7) | 0x33);
    }
    const IT = { addi:0, slti:2, sltiu:3, xori:4, ori:6, andi:7 };
    if (mn in IT){
      const rd = R(ops[0]), rs1 = R(ops[1]), imm = pnum(ops[2]) & 0xFFF;
      return W((imm << 20) | (rs1 << 15) | (IT[mn] << 12) | (rd << 7) | 0x13);
    }
    if (mn === 'slli' || mn === 'srli' || mn === 'srai'){
      const rd = R(ops[0]), rs1 = R(ops[1]), sh = pnum(ops[2]) & 31;
      const f3 = mn === 'slli' ? 1 : 5, f7 = mn === 'srai' ? 0x20 : 0;
      return W((f7 << 25) | (sh << 20) | (rs1 << 15) | (f3 << 12) | (rd << 7) | 0x13);
    }
    if (mn === 'lui' || mn === 'auipc'){
      const rd = R(ops[0]), v = pnum(ops[1]) & 0xFFFFF;
      return W((v << 12) | (rd << 7) | (mn === 'lui' ? 0x37 : 0x17));
    }
    if (mn === 'lw' || mn === 'sw' || mn === 'lb' || mn === 'sb'){
      const isLoad = mn[0] === 'l', size = (mn === 'lw' || mn === 'sw') ? 2 : 0;
      const rd = R(ops[0]);
      const mm = /^(-?\d+)\s*\(\s*([^)]+)\)$/.exec(ops[1]);
      if (!mm) throw new Error('写法：lw rd, imm(rs1)');
      const imm = pnum(mm[1]) | 0, rs1 = R(mm[2]);
      if (isLoad) return W(((imm & 0xFFF) << 20) | (rs1 << 15) | (size << 12) | (rd << 7) | 0x03);
      const v = imm & 0xFFF;
      return W(((v >> 5) << 25) | (rd << 20) | (rs1 << 15) | (size << 12) | ((v & 31) << 7) | 0x23);
    }
    if (mn === 'beq' || mn === 'bne' || mn === 'blt' || mn === 'bge' || mn === 'bltu' || mn === 'bgeu' || mn === 'ble' || mn === 'bgt' || mn === 'bleu' || mn === 'bgtu'){
      // 伪指令：ble = bge 交换两源；bgt = blt 交换
      const swap = (mn === 'ble' || mn === 'bleu' || mn === 'bgt' || mn === 'bgtu');
      const real = { beq:'beq', bne:'bne', blt:'blt', bge:'bge', bltu:'bltu', bgeu:'bgeu', ble:'bge', bgt:'blt', bleu:'bgeu', bgtu:'bltu' }[mn];
      const rs1 = R(swap ? ops[1] : ops[0]), rs2 = R(swap ? ops[0] : ops[1]);
      const tgt = ident(ops[2]) ? labv(L, ops[2], addr) : pnum(ops[2]);
      const off = (tgt - addr) | 0;
      const f3 = { beq:0, bne:1, blt:4, bge:5, bltu:6, bgeu:7 }[real];
      const b12 = (off >> 12) & 1, b11 = (off >> 11) & 1;
      return W((b12 << 31) | (((off >> 5) & 0x3F) << 25) | (rs2 << 20) | (rs1 << 15) | (f3 << 12) | (((off >> 1) & 15) << 8) | (b11 << 7) | 0x63);
    }
    if (mn === 'jal' || mn === 'jalr'){
      if (mn === 'jal'){
        const rd = R(ops[0]);
        const tgt = ident(ops[1]) ? labv(L, ops[1], addr) : pnum(ops[1]);
        const off = (tgt - addr) | 0;
        const b20 = (off >> 20) & 1, b10_1 = (off >> 1) & 0x3FF, b11 = (off >> 11) & 1, b19_12 = (off >> 12) & 0xFF;
        return W((b20 << 31) | (b10_1 << 21) | (b11 << 20) | (b19_12 << 12) | (rd << 7) | 0x6F);
      }
      const rd = R(ops[0]);
      const mm = /^(-?\d+)\s*\(\s*([^)]+)\)$/.exec(ops[1]);
      const imm = mm ? pnum(mm[1]) & 0xFFF : 0, rs1 = R(mm ? mm[2] : ops[1]);
      return W((imm << 20) | (rs1 << 15) | (0 << 12) | (rd << 7) | 0x67);
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, pc = this.pc, w = HW.rw(pc);
    const rd = (w >>> 7) & 31, rs1 = (w >>> 15) & 31, rs2 = (w >>> 20) & 31;
    const g = i => (i === 0 ? 0 : R[i] | 0);
    const put = (i, v) => { if (i !== 0) R[i] = v | 0; };
    const next = p => { this.pc = p >>> 0; };
    if (w === 0x00000073){ this.halted = true; return { done: true, msg: 'ECALL 停机（a0 = ' + R[10] + '）' }; }
    if (w === 0x00000013){ next(pc + 4); return { text: 'NOP (addi x0,x0,0)' }; }
    if ((w & 0x7F) === 0x33){
      const f3 = (w >>> 12) & 7, f7 = w >>> 25;
      const a = g(rs1), b = g(rs2);
      let res, nm;
      if (f3 === 0 && f7 === 0){ res = (a + b) >>> 0; nm = 'ADD'; }
      else if (f3 === 0 && f7 === 0x20){ res = (a - b) >>> 0; nm = 'SUB'; }
      else if (f3 === 1){ res = (a << (b & 31)) >>> 0; nm = 'SLL'; }
      else if (f3 === 2){ res = (a < b) ? 1 : 0; nm = 'SLT'; }
      else if (f3 === 3){ res = ((a >>> 0) < (b >>> 0)) ? 1 : 0; nm = 'SLTU'; }
      else if (f3 === 4){ res = (a ^ b) >>> 0; nm = 'XOR'; }
      else if (f3 === 5 && f7 === 0){ res = (a >>> 0) >>> (b & 31); nm = 'SRL'; }
      else if (f3 === 5 && f7 === 0x20){ res = (a >> (b & 31)) >>> 0; nm = 'SRA'; }
      else if (f3 === 6){ res = (a | b) >>> 0; nm = 'OR'; }
      else if (f3 === 7){ res = (a & b) >>> 0; nm = 'AND'; }
      else return { err: '未实现 RISC-V R 型 f3=' + f3 };
      put(rd, res); next(pc + 4);
      return { text: nm + ' x' + rd + ' = 0x' + hex(res) };
    }
    if ((w & 0x7F) === 0x13){
      const f3 = (w >>> 12) & 7, imm = sx12(w >>> 20);
      const a = g(rs1);
      let res, nm;
      if (f3 === 0){ res = (a + imm) >>> 0; nm = 'ADDI'; }
      else if (f3 === 2){ res = (a < imm) ? 1 : 0; nm = 'SLTI'; }
      else if (f3 === 3){ res = ((a >>> 0) < (imm >>> 0)) ? 1 : 0; nm = 'SLTIU'; }
      else if (f3 === 4){ res = (a ^ imm) >>> 0; nm = 'XORI'; }
      else if (f3 === 6){ res = (a | imm) >>> 0; nm = 'ORI'; }
      else if (f3 === 7){ res = (a & imm) >>> 0; nm = 'ANDI'; }
      else if (f3 === 1){ res = (a << (imm & 31)) >>> 0; nm = 'SLLI'; }
      else if (f3 === 5){ const sh = (w >>> 20) & 31; const arith = (w >>> 30) & 1; res = arith ? ((a >> sh) >>> 0) : ((a >>> sh) >>> 0); nm = arith ? 'SRAI' : 'SRLI'; }
      else return { err: '未实现 RISC-V I 型 f3=' + f3 };
      put(rd, res); next(pc + 4);
      return { text: nm + ' x' + rd + ' = 0x' + hex(res) };
    }
    if ((w & 0x7F) === 0x37 || (w & 0x7F) === 0x17){
      const v = (w & 0xFFFFF000) >>> 0;
      put(rd, (w & 0x7F) === 0x37 ? v : (pc + v));
      next(pc + 4);
      return { text: ((w & 0x7F) === 0x37 ? 'LUI' : 'AUIPC') + ' x' + rd + ' = 0x' + hex(v) };
    }
    if ((w & 0x7F) === 0x03){
      const f3 = (w >>> 12) & 7, imm = sx12(w >>> 20), a = ((g(rs1) >>> 0) + imm) >>> 0;
      if (f3 === 2){ const v = HW.rw(a); put(rd, v); next(pc + 4); return { text: 'LW x' + rd + ' ← [0x' + hex(a) + '] = 0x' + hex(v) }; }
      if (f3 === 0){ const v = HW.rb(a); put(rd, sx8(v)); next(pc + 4); return { text: 'LB x' + rd + ' ← ' + sx8(v) }; }
      return { err: '未实现 RISC-V 载入 f3=' + f3 };
    }
    if ((w & 0x7F) === 0x23){
      const f3 = (w >>> 12) & 7, imm = sx12(((w >>> 25) << 5) | ((w >>> 7) & 31));
      const a = ((g(rs1) >>> 0) + imm) >>> 0;
      if (f3 === 2){ HW.ww(a, g(rs2) >>> 0); next(pc + 4); return { text: 'SW x' + rs2 + ' → [0x' + hex(a) + ']' }; }
      if (f3 === 0){ HW.wb(a, g(rs2)); next(pc + 4); return { text: 'SB' }; }
      return { err: '未实现 RISC-V 存储 f3=' + f3 };
    }
    if ((w & 0x7F) === 0x63){
      const f3 = (w >>> 12) & 7;
      let off = ((w >>> 31) << 12) | (((w >>> 7) & 1) << 11) | (((w >>> 25) & 0x3F) << 5) | (((w >>> 8) & 15) << 1);
      off = (off << 19) >> 19;
      const a = g(rs1), b = g(rs2);
      const ok = { 0: a === b, 1: a !== b, 4: a < b, 5: a >= b, 6: (a >>> 0) < (b >>> 0), 7: (a >>> 0) >= (b >>> 0) }[f3];
      if (ok === undefined) return { err: '未实现 RISC-V 分支 f3=' + f3 };
      const tgt = (pc + off) >>> 0;
      next(ok ? tgt : pc + 4);
      return { text: 'B' + f3 + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    if ((w & 0x7F) === 0x6F){
      let off = (((w >>> 31) << 20) | (((w >>> 12) & 0xFF) << 12) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3FF) << 1));
      off = (off << 11) >> 11;
      const tgt = (pc + off) >>> 0;
      put(rd, pc + 4);
      next(tgt);
      return { text: 'JAL x' + rd + ' → 0x' + hex(tgt) };
    }
    if ((w & 0x7F) === 0x67){
      const imm = sx12(w >>> 20), tgt = ((g(rs1) >>> 0) + imm) >>> 0;
      put(rd, pc + 4);
      if (tgt === 0 || tgt >= this.codeEnd){ this.halted = true; return { done: true, msg: 'JALR 返回 → 停机' }; }
      next(tgt);
      return { text: 'JALR → 0x' + hex(tgt) };
    }
    return { err: '未实现 RISC-V 指令 0x' + hex(w) };
  }
});

/* ---------------- Motorola 68k ---------------- */
const CORE_68K = new Core({
  id: 'Motorola 68k',
  nregs: 16,
  regNames: ['D0','D1','D2','D3','D4','D5','D6','D7','A0','A1','A2','A3','A4','A5','A6','SP'],
  flags: ['N','Z','V','C'],
  comment: /[;*].*$/,
  fixedLen: 4,
  pcReg: null,
  init(){ this.regs[15] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9.]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    let mn = m[1].toLowerCase();
    const ops = splitOps((m[2] || '').trim());
    const D = t => { const mm = /^d(\d)$/i.exec(String(t).trim()); if (!mm) throw new Error('应为 D0–D7：' + t); return +mm[1]; };
    const A = t => { const mm = /^a([0-6])$/i.exec(String(t).trim()); if (mm) return 8 + +mm[1]; if (/^sp$/i.test(t)) return 15; throw new Error('应为 A0–A6/SP：' + t); };
    const W = v => [(v >>> 8) & 255, v & 255];
    const W4 = (v, ext) => [(v >>> 8) & 255, v & 255, (ext >>> 24) & 255, (ext >>> 16) & 255, (ext >>> 8) & 255, ext & 255];
    const sizeL = /\.l$/.test(mn); mn = mn.replace(/\.l$/, '');
    if (mn === 'nop') return W(0x4E71);
    if (mn === 'rts') return W(0x4E75);
    if (mn === 'moveq') return W(0x7000 | (D(ops[1]) << 9) | (pnum(ops[0]) & 255));
    if (mn === 'illegal') return W(0x4AFC);
    if (mn === 'move'){
      const src = ops[0], dst = ops[1];
      if (/^#/.test(src)){ // move.l #imm,Dn
        if (!sizeL) throw new Error('只实现 move.l');
        return W4(0x203C | (D(dst) << 9), pnum(src));
      }
      if (/^d\d$/i.test(src) && /^d\d$/i.test(dst)) return W(0x2000 | (D(dst) << 9) | D(src));
      if (/^d\d$/i.test(src) && /^\(/.test(dst)) return W4(0x23C0 | (D(src) << 9), pnum(dst.replace(/[()]|\.l$/g, '')));
      if (/^\(/.test(src) && /^d\d$/i.test(dst)) return W4(0x2039 | (D(dst) << 9), pnum(src.replace(/[()]|\.l$/g, '')));
      throw new Error('move 只实现 Dn,Dn / #imm,Dn / Dn,(addr).l / (addr).l,Dn');
    }
    const ALU = { add: 0xD000, sub: 0x9000, cmp: 0xB000 };
    if (mn in ALU){
      const src = ops[0], dst = ops[1];
      const dn = D(dst);
      if (/^d\d$/i.test(src)){ const ea = D(src); return W(ALU[mn] | (dn << 9) | (sizeL ? 0x80 : 0x40) | ea); }
      if (/^#/.test(src)){ const ea = 0x3C; return W4(ALU[mn] | (dn << 9) | (sizeL ? 0x80 : 0x40) | ea, pnum(src)); }
      throw new Error('运算只实现 Dn 与 #imm 两种源操作数');
    }
    if (mn === 'addq'){ const n = pnum(ops[0]) & 7; const dst = D(ops[1]); return W(0x5000 | (n << 9) | (sizeL ? 0x80 : 0x40) | dst); }
    if (mn === 'clr') return W(0x4200 | (sizeL ? 0x80 : 0x40) | D(ops[0]));
    if (mn === 'lea'){ const a = A(ops[1]); return W4(0x41F9 | (a << 9), pnum(ops[0].replace(/[()]|\.l$/g, ''))); }
    if (mn === 'jmp' || mn === 'jsr') return W4(mn === 'jmp' ? 0x4EF9 : 0x4EB9, pnum(ops[0].replace(/[()]|\.l$/g, '')));
    const BR = { bra:0x6000, bsr:0x6100, beq:0x6700, bne:0x6600, blt:0x6D00, bgt:0x6E00, ble:0x6F00, bge:0x6C00 };
    if (mn in BR){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      let disp = tgt - (addr + 2);
      if (disp === 0) disp = 0;
      if (disp < -128 || disp > 127) throw new Error('68k 短分支超出 ±128 字节');
      return W(BR[mn] | (disp & 255));
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, w = HW.rhb(pc);
    const next = p => { this.pc = p >>> 0; };
    const setF = (res, a, b, isSub) => {
      F.N = (res >>> 31) & 1; F.Z = res === 0 ? 1 : 0;
      if (isSub){ F.C = (a >>> 0) >= (b >>> 0) ? 0 : 1; F.V = ((((a | 0) ^ (b | 0)) & ((a | 0) ^ (res | 0))) >>> 31) & 1; }
      else { F.C = ((a >>> 0) + (b >>> 0)) > 0xFFFFFFFF ? 1 : 0; F.V = ((~((a | 0) ^ (b | 0)) & ((a | 0) ^ (res | 0))) >>> 31) & 1; }
    };
    if (w === 0x4E71){ next(pc + 2); return { text: 'NOP' }; }
    if (w === 0x4AFC){ this.halted = true; return { done: true, msg: 'ILLEGAL 停机' }; }
    if (w === 0x4E75){ this.halted = true; return { done: true, msg: 'RTS 返回（无调用者）→ 停机' }; }
    if ((w & 0xF100) === 0x7000){ const dn = (w >>> 9) & 7; const v = sx8(w & 255); R[dn] = v; next(pc + 2); return { text: 'MOVEQ D' + dn + ' = ' + v }; }
    if ((w & 0xF000) === 0x2000){ // MOVE.L
      const dreg = (w >>> 9) & 7, dmode = (w >>> 6) & 7, sreg = w & 7, smode = (w >>> 3) & 7;
      if (dmode === 0 && smode === 0){ R[dreg] = R[sreg]; next(pc + 2); return { text: 'MOVE.L D' + dreg + ' ← D' + sreg }; }
      if (dmode === 0 && smode === 7 && sreg === 1){ const a = HW.rwb(pc + 2); R[dreg] = a | 0; next(pc + 6); return { text: 'MOVE.L D' + dreg + ' ← [0x' + hex(a) + '] = 0x' + hex(a) }; }
      if (dmode === 0 && smode === 7 && sreg === 4){ const v = HW.rwb(pc + 2); R[dreg] = v | 0; next(pc + 6); return { text: 'MOVE.L #0x' + hex(v) + ' → D' + dreg }; }
      if (dmode === 7 && dreg === 1 && smode === 0){ const a = HW.rwb(pc + 2); HW.wwb(a, R[sreg] >>> 0); next(pc + 6); return { text: 'MOVE.L D' + sreg + ' → [0x' + hex(a) + ']' }; }
      return { err: '未实现 MOVE.L 形式 0x' + hex(w, 4) };
    }
    const SZ = (w >>> 6) & 3;
    const ALU = (w & 0xF000);
    if (ALU === 0xD000 || ALU === 0x9000 || ALU === 0xB000){
      const dn = (w >>> 9) & 7, ea = w & 0x3F;
      const long = SZ === 2;
      let src, extra = 0;
      if (ea < 8){ src = R[ea]; }
      else if (ea === 0x3C){ src = HW.rwb(pc + 2); extra = 4; }
      else return { err: '未实现 <ea>=' + ea };
      const a = R[dn] >>> 0, b = src >>> 0;
      let res;
      if (ALU === 0xD000) res = (a + b) >>> 0;
      else if (ALU === 0x9000) res = (a - b) >>> 0;
      else res = (a - b) >>> 0;
      setF(res, a, b, ALU !== 0xD000);
      if (ALU !== 0xB000) R[dn] = long ? (res | 0) : (res & 0xFFFF);
      next(pc + 2 + extra);
      return { text: (ALU === 0xD000 ? 'ADD' : ALU === 0x9000 ? 'SUB' : 'CMP') + '.L D' + dn + (ALU === 0xB000 ? '（只设标志）' : ' = ' + (res | 0)) };
    }
    if ((w & 0xF000) === 0x5000){ const n = (w >>> 9) & 7, dn = w & 7; const a0 = R[dn] >>> 0, v = (a0 + n) >>> 0; R[dn] = v | 0; setF(v, a0, n, false); next(pc + 2); return { text: 'ADDQ D' + dn + ' +=' + n }; }
    if ((w & 0xFFC0) === 0x4200 && (w & 0x38) === 0){ const dn = w & 7; R[dn] = 0; next(pc + 2); return { text: 'CLR D' + dn }; }
    if ((w & 0xF1C0) === 0x41C0){ const an = (w >>> 9) & 7; const a = HW.rwb(pc + 2); R[8 + an] = a | 0; next(pc + 6); return { text: 'LEA A' + an + ' ← 0x' + hex(a) }; }
    if (w === 0x4EF9 || w === 0x4EB9){
      const a = HW.rwb(pc + 2);
      if (w === 0x4EB9){ R[15] = (R[15] - 4) >>> 0; HW.wwb(R[15] >>> 0, pc + 6); }
      if (a >= this.codeEnd){ this.halted = true; return { done: true, msg: 'JMP 跳出代码区 → 停机' }; }
      next(a);
      return { text: (w === 0x4EF9 ? 'JMP' : 'JSR') + ' → 0x' + hex(a) };
    }
    const isBr = (w & 0xF000) === 0x6000;
    if (isBr){
      const cond = (w >>> 8) & 15, disp = sx8(w & 255);
      const tgt = (pc + 2 + disp) >>> 0;
      let ok;
      if (cond === 0) ok = true;
      else if (cond === 1) ok = false;
      else if (cond === 7) ok = F.Z === 1;
      else if (cond === 6) ok = F.Z === 0;
      else if (cond === 13) ok = F.N === F.V;
      else if (cond === 5) ok = !(F.Z === 0 && F.N === F.V);
      else if (cond === 12) ok = F.N === F.V && F.Z === 0;
      else if (cond === 15) ok = (F.Z === 1) || (F.N !== F.V);
      else if (cond === 14) ok = F.Z === 0 && F.N === F.V;
      else if (cond === 11) ok = F.N !== F.V;
      else if (cond === 4) ok = F.C === 0;
      else if (cond === 2) ok = F.C === 0 && F.Z === 0;
      else if (cond === 3) ok = F.C === 1 || F.Z === 1;
      else ok = false;
      if (cond === 1){ // BSR: 0x61xx
        R[15] = (R[15] - 4) >>> 0; HW.wwb(R[15] >>> 0, pc + 2);
        next(tgt); return { text: 'BSR → 0x' + hex(tgt) };
      }
      next(ok ? tgt : pc + 2);
      return { text: 'B' + cond.toString(16) + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    return { err: '未实现 68k 指令 0x' + hex(w, 4) };
  }
});

/* ============================================================
   6. SuperH / M6809 / 6502
   ============================================================ */
const CORE_SH = new Core({
  id: 'SuperH',
  nregs: 16,
  regNames: ['R0','R1','R2','R3','R4','R5','R6','R7','R8','R9','R10','R11','R12','R13','R14','R15'],
  flags: ['T'],
  comment: /[;!].*$/,
  fixedLen: 2,
  pcReg: null,
  init(){ this.regs[15] = 0x8000; this.extra.pr = 0; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9/]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => { const mm = /^r(\d{1,2})$/i.exec(String(t).trim()); if (!mm || +mm[1] > 15) throw new Error('应为 R0–R15：' + t); return +mm[1]; };
    const H = v => [v & 255, (v >>> 8) & 255];
    if (mn === 'nop') return H(0x0009);
    if (mn === 'rts') return H(0x000B);
    if (mn === 'mov'){
      if (/^#/.test(ops[0])) return H(0xE000 | (R(ops[1]) << 8) | (pnum(ops[0]) & 255));
      if (/^@/.test(ops[0])) return H(0x6002 | (R(ops[1]) << 8) | (R(ops[0].slice(1)) << 4));
      if (/^@/.test(ops[1])) return H(0x2002 | (R(ops[1].slice(1)) << 8) | (R(ops[0]) << 4));
      return H(0x6003 | (R(ops[1]) << 8) | (R(ops[0]) << 4));
    }
    if (mn === 'add'){
      if (/^#/.test(ops[0])) return H(0x7000 | (R(ops[1]) << 8) | (pnum(ops[0]) & 255));
      return H(0x300C | (R(ops[1]) << 8) | (R(ops[0]) << 4));
    }
    if (mn === 'sub') return H(0x3008 | (R(ops[1]) << 8) | (R(ops[0]) << 4));
    if (mn === 'cmp/eq'){
      if (/^#/.test(ops[0])) return H(0x8800 | (pnum(ops[0]) & 255));
      return H(0x3000 | (R(ops[1]) << 8) | (R(ops[0]) << 4));
    }
    if (mn === 'bt' || mn === 'bf'){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = (tgt - (addr + 4)) >> 1;
      if (disp < -128 || disp > 127) throw new Error('SH 短分支超出范围');
      return H((mn === 'bt' ? 0x8900 : 0x8B00) | (disp & 255));
    }
    if (mn === 'bra' || mn === 'bsr'){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = (tgt - (addr + 4)) >> 1;
      return H((mn === 'bra' ? 0xA000 : 0xB000) | (disp & 0xFFF));
    }
    if (mn === 'jmp' || mn === 'jsr') return H((mn === 'jmp' ? 0x402B : 0x400B) | (R(ops[0].replace('@', '')) << 8));
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, w = HW.rh(pc);
    const next = p => { this.pc = p >>> 0; };
    if (w === 0x0009){ next(pc + 2); return { text: 'NOP' }; }
    if (w === 0x000B){ const t = this.extra.pr >>> 0; if (!t){ this.halted = true; return { done: true, msg: 'RTS（无调用者）→ 停机' }; } next(t); return { text: 'RTS → 0x' + hex(t) }; }
    if ((w & 0xF000) === 0xE000){ const n = (w >>> 8) & 15; R[n] = sx8(w & 255); next(pc + 2); return { text: 'MOV #' + sx8(w & 255) + ' → R' + n }; }
    if ((w & 0xF000) === 0x7000){ const n = (w >>> 8) & 15; R[n] = (R[n] + sx8(w & 255)) | 0; next(pc + 2); return { text: 'ADD #imm → R' + n }; }
    if ((w & 0xF00F) === 0x6003){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; R[n] = R[mm]; next(pc + 2); return { text: 'MOV R' + mm + ' → R' + n }; }
    if ((w & 0xF00F) === 0x300C){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; R[n] = (R[n] + R[mm]) | 0; next(pc + 2); return { text: 'ADD R' + mm + ' → R' + n }; }
    if ((w & 0xF00F) === 0x3008){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; R[n] = (R[n] - R[mm]) | 0; next(pc + 2); return { text: 'SUB R' + mm + ' → R' + n }; }
    if ((w & 0xF00F) === 0x3000){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; F.T = ((R[n] | 0) === (R[mm] | 0)) ? 1 : 0; next(pc + 2); return { text: 'CMP/EQ → T=' + F.T }; }
    if ((w & 0xFF00) === 0x8800){ F.T = ((R[0] & 255) === (w & 255)) ? 1 : 0; next(pc + 2); return { text: 'CMP/EQ #imm,R0 → T=' + F.T }; }
    if ((w & 0xFF00) === 0x8900 || (w & 0xFF00) === 0x8B00){
      const disp = sx8(w & 255) * 2, tgt = (pc + 4 + disp) >>> 0;
      const take = (w & 0xFF00) === 0x8900 ? F.T === 1 : F.T === 0;
      next(take ? tgt : pc + 2);
      return { text: ((w & 0xFF00) === 0x8900 ? 'BT' : 'BF') + (take ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    if ((w & 0xF000) === 0xA000 || (w & 0xF000) === 0xB000){
      const disp = sx12(w & 0xFFF) * 2, tgt = (pc + 4 + disp) >>> 0;
      if ((w & 0xF000) === 0xB000) this.extra.pr = (pc + 4) | 0;
      next(tgt);
      return { text: ((w & 0xF000) === 0xA000 ? 'BRA' : 'BSR') + ' → 0x' + hex(tgt) };
    }
    if ((w & 0xF0FF) === 0x402B || (w & 0xF0FF) === 0x400B){
      const n = (w >>> 8) & 15, tgt = R[n] & ~1;
      if ((w & 0xF0FF) === 0x400B) this.extra.pr = (pc + 4) | 0;
      if (tgt >= this.codeEnd || tgt === 0){ this.halted = true; return { done: true, msg: 'JMP 跳出代码区 → 停机' }; }
      next(tgt);
      return { text: ((w & 0xF0FF) === 0x402B ? 'JMP' : 'JSR') + ' @R' + n + ' → 0x' + hex(tgt) };
    }
    if ((w & 0xF00F) === 0x6002){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; R[n] = HW.rw(R[mm] >>> 0) | 0; next(pc + 2); return { text: 'MOV.L @R' + mm + ' → R' + n }; }
    if ((w & 0xF00F) === 0x2002){ const n = (w >>> 8) & 15, mm = (w >>> 4) & 15; HW.ww(R[n] >>> 0, R[mm] >>> 0); next(pc + 2); return { text: 'MOV.L R' + mm + ' → @R' + n }; }
    return { err: '未实现 SH 编码 0x' + hex(w, 4) };
  }
});

/* ---------------- M6809 ---------------- */
const CORE_6809 = new Core({
  id: 'M680X',
  nregs: 16,
  regNames: ['A','B','X','Y','U','S','DP','CC','PC','—','—','—','—','—','—','—'],
  flags: ['N','Z','V','C'],
  comment: /[;*].*$/,
  fixedLen: 3,
  pcReg: null,
  init(){ this.regs[7] = 0x40; this.regs[5] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const B = (...v) => v;
    const d8 = v => [v & 255];
    const d16 = v => [(v >>> 8) & 255, v & 255];
    const dir = t => pnum(t) & 255;
    const IMM = { lda:0x86, ldb:0xC6, adda:0x8B, addb:0xCB, suba:0x80, subb:0xC0, cmpa:0x81, cmpb:0xC1, ldx:0x8E };
    if (mn in IMM){
      const op = IMM[mn];
      if (mn === 'ldx') return B(op, ...d16(pnum(ops[0])));
      return B(op, ...d8(pnum(ops[0])));
    }
    const DIR = { lda:0x96, ldb:0xD6, sta:0x97, stb:0xD7 };
    if (mn in DIR) return B(DIR[mn], dir(ops[0]));
    const EXT = { lda:0xB6, ldb:0xF6, sta:0xB7, stb:0xF7 };
    if (mn in EXT) return B(EXT[mn], ...d16(pnum(ops[0]) & 0xFFFF));
    if (mn === 'inca') return B(0x4C);
    if (mn === 'deca') return B(0x4A);
    if (mn === 'incb') return B(0x5C);
    if (mn === 'decb') return B(0x5A);
    const BR = { bra:0x20, bne:0x26, beq:0x27, bsr:0x8D };
    if (mn in BR){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = tgt - (addr + 2);
      return B(BR[mn], disp & 255);
    }
    if (mn === 'lbra' || mn === 'lbne' || mn === 'lbeq'){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = (tgt - (addr + 4)) & 0xFFFF;
      if (mn === 'lbra') return B(0x16, ...d16(disp));
      return B(0x10, mn === 'lbne' ? 0x26 : 0x27, ...d16(disp));
    }
    if (mn === 'jmp' || mn === 'jsr') return B(mn === 'jmp' ? 0x7E : 0xBD, ...d16(pnum(ops[0]) & 0xFFFF));
    if (mn === 'rts') return B(0x39);
    if (mn === 'nop') return B(0x12);
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, op = HW.rb(pc);
    const A = () => R[0], Bv = () => R[1];
    const setA = v => { R[0] = (v & 0xFF) | (R[0] & ~0xFF); };
    const setB = v => { R[1] = (R[1] & ~0xFF) | (v & 0xFF); };
    const nz = v => { F.N = (v & 0x80) ? 1 : 0; F.Z = (v & 0xFF) === 0 ? 1 : 0; };
    const next = p => { this.pc = p >>> 0; };
    const dirAddr = o => ((R[7] & 0xFF) << 8) | o;
    const imm = HW.rb(pc + 1);
    if (op === 0x39){ this.halted = true; return { done: true, msg: 'RTS（无调用者）→ 停机' }; }
    if (op === 0x12){ next(pc + 1); return { text: 'NOP' }; }
    if (op === 0x86){ setA(imm); nz(imm); next(pc + 2); return { text: 'LDA #' + imm }; }
    if (op === 0xC6){ setB(imm); nz(imm); next(pc + 2); return { text: 'LDB #' + imm }; }
    if (op === 0x96 || op === 0xB6){
      const a = op === 0x96 ? dirAddr(imm) : HW.rhb(pc + 1);
      const v = HW.rb(a); setA(v); nz(v);
      next(pc + (op === 0x96 ? 2 : 3)); return { text: 'LDA [0x' + hex(a, 4) + '] = ' + v };
    }
    if (op === 0xD6 || op === 0xF6){
      const a = op === 0xD6 ? dirAddr(imm) : HW.rhb(pc + 1);
      const v = HW.rb(a); setB(v); nz(v);
      next(pc + (op === 0xD6 ? 2 : 3)); return { text: 'LDB [0x' + hex(a, 4) + '] = ' + v };
    }
    if (op === 0x97 || op === 0xB7){
      const a = op === 0x97 ? dirAddr(imm) : HW.rhb(pc + 1);
      HW.wb(a, A()); next(pc + (op === 0x97 ? 2 : 3)); return { text: 'STA [0x' + hex(a, 4) + ']' };
    }
    if (op === 0xD7 || op === 0xF7){
      const a = op === 0xD7 ? dirAddr(imm) : HW.rhb(pc + 1);
      HW.wb(a, Bv()); next(pc + (op === 0xD7 ? 2 : 3)); return { text: 'STB [0x' + hex(a, 4) + ']' };
    }
    if (op === 0x8B){ const v = (A() + imm) & 0xFF; F.C = (A() + imm) > 255 ? 1 : 0; setA(v); nz(v); next(pc + 2); return { text: 'ADDA #' + imm + ' → ' + v }; }
    if (op === 0xCB){ const v = (Bv() + imm) & 0xFF; setB(v); nz(v); next(pc + 2); return { text: 'ADDB #' + imm }; }
    if (op === 0x80){ const v = (A() - imm) & 0xFF; F.C = A() >= imm ? 0 : 1; setA(v); nz(v); next(pc + 2); return { text: 'SUBA #' + imm }; }
    if (op === 0xC0){ const v = (Bv() - imm) & 0xFF; setB(v); nz(v); next(pc + 2); return { text: 'SUBB #' + imm }; }
    if (op === 0x81){ const v = (A() - imm) & 0xFF; F.C = A() >= imm ? 0 : 1; nz(v); next(pc + 2); return { text: 'CMPA #' + imm }; }
    if (op === 0xC1){ const v = (Bv() - imm) & 0xFF; nz(v); next(pc + 2); return { text: 'CMPB #' + imm }; }
    if (op === 0x8E){ const v = HW.rhb(pc + 1); R[2] = v; nz(v >> 8); next(pc + 3); return { text: 'LDX #0x' + hex(v, 4) }; }
    if (op === 0x5C){ const v = (Bv() + 1) & 0xFF; setB(v); nz(v); next(pc + 1); return { text: 'INCB → ' + v }; }
    if (op === 0x5A){ const v = (Bv() - 1) & 0xFF; setB(v); nz(v); next(pc + 1); return { text: 'DECB → ' + v }; }
    if (op === 0x4C){ const v = (A() + 1) & 0xFF; setA(v); nz(v); next(pc + 1); return { text: 'INCA → ' + v }; }
    if (op === 0x4A){ const v = (A() - 1) & 0xFF; setA(v); nz(v); next(pc + 1); return { text: 'DECA → ' + v }; }
    const BRc = { 0x20:() => true, 0x26:() => F.Z === 0, 0x27:() => F.Z === 1 };
    if (BRc[op]){
      const disp = sx8(imm), tgt = (pc + 2 + disp) >>> 0;
      const ok = BRc[op]();
      if (op === 0x8D){ R[5] = (R[5] - 2) & 0xFFFF; HW.wb(((R[5] & 0xFF) | 0x4100), (pc + 2) >>> 8); HW.wb(((R[5] + 1) & 0xFF) | 0x4100, (pc + 2) & 255); next(tgt); return { text: 'BSR → 0x' + hex(tgt) }; }
      next(ok ? tgt : pc + 2);
      return { text: ({ 0x20:'BRA', 0x26:'BNE', 0x27:'BEQ' })[op] + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    if (op === 0x16 || op === 0x10){
      const base = op === 0x10 ? 1 : 0;
      const cond = op === 0x10 ? HW.rb(pc + 1) : 0x16;
      const disp = sx16(HW.rhb(pc + 1 + base));
      const tgt = (pc + 2 + base + disp) >>> 0;
      const ok = cond === 0x16 ? true : cond === 0x26 ? F.Z === 0 : F.Z === 1;
      next(ok ? tgt : pc + 2 + base);
      return { text: (cond === 0x16 ? 'LBRA' : cond === 0x26 ? 'LBNE' : 'LBEQ') + (ok ? ' → 0x' + hex(tgt) : ' 不跳') };
    }
    if (op === 0x7E || op === 0xBD){
      const a = HW.rhb(pc + 1);
      if (op === 0xBD){ R[5] = (R[5] - 2) & 0xFFFF; }
      if (a >= this.codeEnd){ this.halted = true; return { done: true, msg: 'JMP 跳出代码区 → 停机' }; }
      next(a); return { text: (op === 0x7E ? 'JMP' : 'JSR') + ' 0x' + hex(a, 4) };
    }
    return { err: '未实现 6809 操作码 0x' + hex(op, 2) };
  }
});

/* ---------------- MOS 6502 ---------------- */
const CORE_6502 = new Core({
  id: 'MOS 6502',
  nregs: 8,
  regNames: ['A','X','Y','SP','P_C','P_Z','P_N','P_V'],
  flags: ['C','Z','N','V'],
  comment: /;.*$/,
  fixedLen: 3,
  pcReg: null,
  init(){ this.extra.pc = 0; this.regs[3] = 0xFF; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const imm = t => /^#/.test(t);
    const B = (...v) => v;
    const val = t => pnum(String(t).replace(/^#/, ''));
    const OP = {
      lda: { i:0xA9, z:0xA5, a:0xAD }, ldx: { i:0xA2, z:0xA6, a:0xAE }, ldy: { i:0xA0, z:0xA4, a:0xAC },
      sta: { z:0x85, a:0x8D }, stx: { z:0x86, a:0x8E }, sty: { z:0x84, a:0x8C },
      adc: { i:0x69, z:0x65, a:0x6D }, sbc: { i:0xE9, z:0xE5, a:0xED },
      cmp: { i:0xC9, z:0xC5, a:0xCD }, cpx: { i:0xE0, z:0xE4, a:0xEC }, cpy: { i:0xC0, z:0xC4, a:0xCC },
      and: { i:0x29, z:0x25, a:0x2D }, ora: { i:0x09, z:0x05, a:0x0D }, eor: { i:0x49, z:0x45, a:0x4D }
    };
    if (mn in OP){
      const T = OP[mn];
      if (imm(ops[0])) return B(T.i, val(ops[0]) & 255);
      const v = val(ops[0]);
      if (v <= 0xFF) return B(T.z, v & 255);
      return B(T.a, v & 255, (v >>> 8) & 255);
    }
    const SIM = { nop:0xEA, inx:0xE8, dex:0xCA, iny:0xC8, dey:0x88, clc:0x18, sec:0x38, tax:0xAA, txa:0x8A, tay:0xA8, tya:0x98, pha:0x48, pla:0x68, rts:0x60, brk:0x00 };
    if (mn in SIM) return B(SIM[mn]);
    if (mn === 'jmp'){ const v = val(ops[0]); return B(0x4C, v & 255, (v >>> 8) & 255); }
    if (mn === 'jsr'){ const v = val(ops[0]); return B(0x20, v & 255, (v >>> 8) & 255); }
    const BR = { bne:0xD0, beq:0xF0, bcc:0x90, bcs:0xB0, bmi:0x30, bpl:0x10 };
    if (mn in BR){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const disp = tgt - (addr + 2);
      if (disp < -128 || disp > 127) throw new Error('6502 分支超出 ±128 字节');
      return B(BR[mn], disp & 255);
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, F = this.flags, pc = this.pc, op = HW.rb(pc);
    const A = () => R[0] & 255, X = () => R[1] & 255, Y = () => R[2] & 255;
    const setA = v => { R[0] = v & 255; }, setX = v => { R[1] = v & 255; }, setY = v => { R[2] = v & 255; };
    const nz = v => { F.Z = (v & 255) === 0 ? 1 : 0; F.N = (v & 0x80) ? 1 : 0; };
    const next = p => { this.pc = p >>> 0; };
    const zp = a => 0x4000 + (a & 255);
    const isZP = op !== undefined;
    const immVal = HW.rb(pc + 1);
    const zpAddr = zp(immVal);
    const absAddr = HW.rh(pc + 1);
    const RMW = { 0xA9:'LDA#', 0xA5:'LDA zp', 0xAD:'LDA abs', 0xA2:'LDX#', 0xA6:'LDX zp', 0xAE:'LDX abs', 0xA0:'LDY#', 0xA4:'LDY zp', 0xAC:'LDY abs',
                  0x85:'STA zp', 0x8D:'STA abs', 0x86:'STX zp', 0x8E:'STX abs', 0x84:'STY zp', 0x8C:'STY abs',
                  0x69:'ADC#', 0x65:'ADC zp', 0x6D:'ADC abs', 0xE9:'SBC#', 0xE5:'SBC zp', 0xED:'SBC abs',
                  0xC9:'CMP#', 0xC5:'CMP zp', 0xCD:'CMP abs', 0xE0:'CPX#', 0xE4:'CPX zp', 0xEC:'CPX abs', 0xC0:'CPY#', 0xC4:'CPY zp', 0xCC:'CPY abs',
                  0x29:'AND#', 0x25:'AND zp', 0x2D:'AND abs', 0x09:'ORA#', 0x05:'ORA zp', 0x0D:'ORA abs', 0x49:'EOR#', 0x45:'EOR zp', 0x4D:'EOR abs' };
    if (RMW[op]){
      const nm = RMW[op];
      const isImm = nm.endsWith('#'), isZp = nm.endsWith('zp'), isAbs = nm.endsWith('abs');
      const len = isImm ? 2 : isZp ? 2 : 3;
      const v = isImm ? immVal : HW.rb(isZp ? zpAddr : absAddr);
      const base = nm.split(' ')[0].replace('#','');
      if (base === 'LDA'){ setA(v); nz(v); }
      else if (base === 'LDX'){ setX(v); nz(v); }
      else if (base === 'LDY'){ setY(v); nz(v); }
      else if (base === 'STA'){ HW.wb(isZp ? zpAddr : absAddr, A()); }
      else if (base === 'STX'){ HW.wb(isZp ? zpAddr : absAddr, X()); }
      else if (base === 'STY'){ HW.wb(isZp ? zpAddr : absAddr, Y()); }
      else if (base === 'ADC'){ const s = A() + v + (F.C ? 1 : 0); F.C = s > 255 ? 1 : 0; const r = s & 255; F.V = ((~(A() ^ v) & (A() ^ r)) & 0x80) ? 1 : 0; setA(r); nz(r); }
      else if (base === 'SBC'){ const s = A() - v - (F.C ? 0 : 1); F.C = s >= 0 ? 1 : 0; const r = s & 255; F.V = (((A() ^ v) & (A() ^ r)) & 0x80) ? 1 : 0; setA(r); nz(r); }
      else if (base === 'CMP'){ const r = (A() - v) & 255; F.C = A() >= v ? 1 : 0; nz(r); }
      else if (base === 'CPX'){ const r = (X() - v) & 255; F.C = X() >= v ? 1 : 0; nz(r); }
      else if (base === 'CPY'){ const r = (Y() - v) & 255; F.C = Y() >= v ? 1 : 0; nz(r); }
      else if (base === 'AND'){ setA(A() & v); nz(A()); }
      else if (base === 'ORA'){ setA(A() | v); nz(A()); }
      else if (base === 'EOR'){ setA(A() ^ v); nz(A()); }
      next(pc + len);
      return { text: nm + '（操作数 ' + v + '）' };
    }
    const SIM = { 0xEA:'NOP', 0xE8:'INX', 0xCA:'DEX', 0xC8:'INY', 0x88:'DEY', 0x18:'CLC', 0x38:'SEC', 0xAA:'TAX', 0x8A:'TXA', 0xA8:'TAY', 0x98:'TYA', 0x48:'PHA', 0x68:'PLA', 0x60:'RTS', 0x00:'BRK' };
    if (SIM[op]){
      const nm = SIM[op];
      if (nm === 'INX'){ setX(X() + 1); nz(X()); }
      else if (nm === 'DEX'){ setX(X() - 1); nz(X()); }
      else if (nm === 'INY'){ setY(Y() + 1); nz(Y()); }
      else if (nm === 'DEY'){ setY(Y() - 1); nz(Y()); }
      else if (nm === 'CLC') F.C = 0;
      else if (nm === 'SEC') F.C = 1;
      else if (nm === 'TAX'){ setX(A()); nz(X()); }
      else if (nm === 'TXA'){ setA(X()); nz(A()); }
      else if (nm === 'TAY'){ setY(A()); nz(Y()); }
      else if (nm === 'TYA'){ setA(Y()); nz(A()); }
      else if (nm === 'PHA'){ HW.wb(0x4100 + (R[3] & 255), A()); R[3] = (R[3] - 1) & 255; }
      else if (nm === 'PLA'){ R[3] = (R[3] + 1) & 255; setA(HW.rb(0x4100 + (R[3] & 255))); nz(A()); }
      else if (nm === 'RTS'){ this.halted = true; return { done: true, msg: 'RTS（无调用者）→ 停机' }; }
      else if (nm === 'BRK'){ this.halted = true; return { done: true, msg: 'BRK 停机，A = ' + A() }; }
      next(pc + 1);
      return { text: nm };
    }
    if (op === 0x5C){ const v = (Bv() + 1) & 0xFF; setB(v); nz(v); next(pc + 1); return { text: 'INCB → ' + v }; }
    if (op === 0x5A){ const v = (Bv() - 1) & 0xFF; setB(v); nz(v); next(pc + 1); return { text: 'DECB → ' + v }; }
    if (op === 0x4C){ next(absAddr); return { text: 'JMP 0x' + hex(absAddr, 4) }; }
    if (op === 0x20){ const ret = (pc + 2) >>> 0; HW.wb(0x4100 + (R[3] & 255), (ret >>> 8) & 255); R[3] = (R[3] - 1) & 255; HW.wb(0x4100 + (R[3] & 255), ret & 255); R[3] = (R[3] - 1) & 255; next(absAddr); return { text: 'JSR 0x' + hex(absAddr, 4) }; }
    const BR = { 0xD0:['BNE', F.Z === 0], 0xF0:['BEQ', F.Z === 1], 0x90:['BCC', F.C === 0], 0xB0:['BCS', F.C === 1], 0x30:['BMI', F.N === 1], 0x10:['BPL', F.N === 0] };
    if (BR[op]){
      const [nm, ok] = BR[op], tgt = (pc + 2 + sx8(immVal)) >>> 0;
      next(ok ? tgt : pc + 2);
      return { text: nm + (ok ? ' 跳转 → 0x' + hex(tgt, 4) : ' 不跳') };
    }
    return { err: '未实现 6502 操作码 0x' + hex(op, 2) };
  }
});

/* ============================================================
   7. eBPF / WebAssembly / EVM / 语义模拟核（TriCore·C64x·xCORE）
   ============================================================ */

/* ---------------- eBPF ---------------- */
const BPF_R = ['r0','r1','r2','r3','r4','r5','r6','r7','r8','r9','r10'];
const CORE_BPF = new Core({
  id: 'BPF',
  nregs: 11,
  regNames: BPF_R,
  flags: [],
  comment: /[;#].*$/,
  fixedLen: 8,
  pcReg: null,
  init(){ this.regs[10] = 0x8000; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const R = t => { const mm = /^r(\d{1,2})$/i.exec(String(t).trim()); if (!mm || +mm[1] > 10) throw new Error('应为 r0–r10'); return +mm[1]; };
    const ins = (op, dst, src, off, imm) => [op, (src << 4) | dst, off & 0xFF, (off >> 8) & 0xFF, imm & 255, (imm >>> 8) & 255, (imm >>> 16) & 255, (imm >>> 24) & 255];
    if (mn === 'exit') return ins(0x95, 0, 0, 0, 0);
    if (mn === 'mov' || mn === 'add' || mn === 'sub' || mn === 'and' || mn === 'or' || mn === 'xor' || mn === 'mul' || mn === 'lsh' || mn === 'rsh'){
      const ALU = { add:0x07, sub:0x17, and:0x57, or:0x47, xor:0xA7, mul:0x27, lsh:0x67, rsh:0x77, mov:0xB7 }[mn];
      const dst = R(ops[0]);
      if (/^r\d+$/i.test(ops[1])) return ins(ALU + 0x08, dst, R(ops[1]), 0, 0);
      return ins(ALU, dst, 0, 0, pnum(ops[1]));
    }
    if (mn === 'ja'){
      const tgt = ident(ops[0]) ? labv(L, ops[0], addr) : pnum(ops[0]);
      const off = (tgt - (addr + 8)) / 8;
      return ins(0x05, 0, 0, off, 0);
    }
    if (mn === 'jeq' || mn === 'jne' || mn === 'jgt' || mn === 'jge' || mn === 'jlt' || mn === 'jle'){
      const OP = { jeq:0x15, jne:0x55, jgt:0x25, jge:0x35, jlt:0xA5, jle:0xB5 }[mn];
      const tgt = ident(ops[2]) ? labv(L, ops[2], addr) : pnum(ops[2]);
      const off = (tgt - (addr + 8)) / 8;
      if (/^r\d+$/i.test(ops[1])) return ins(OP + 0x08, R(ops[0]), R(ops[1]), off, 0);
      return ins(OP, R(ops[0]), 0, off, pnum(ops[1]));
    }
    if (mn === 'ldw' || mn === 'ldb' || mn === 'stw' || mn === 'stb'){
      const isLoad = mn[0] === 'l', isB = mn.endsWith('b');
      const dst = R(ops[0]);
      const mm = /^\[\s*(r\d+)\s*([+-]\s*\d+)?\s*\]$/i.exec(ops[1]);
      if (!mm) throw new Error('写成 [rX] 或 [rX-8]');
      const src = R(mm[1]), off = mm[2] ? pnum(mm[2].replace(/\s+/g, '')) : 0;
      const opc = isLoad ? (isB ? 0x69 : 0x61) : (isB ? 0x73 : 0x63);
      return ins(opc, isLoad ? dst : src, isLoad ? src : dst, off, 0);
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const R = this.regs, pc = this.pc, op = HW.rb(pc);
    const dst = HW.rb(pc + 1) & 15, src = HW.rb(pc + 1) >>> 4;
    const off = sx16(HW.rh(pc + 2)), imm = HW.rw(pc + 4) | 0;
    const next = p => { this.pc = p >>> 0; };
    if (op === 0x95){ this.halted = true; return { done: true, msg: 'EXIT 停机，R0 = ' + R[0] }; }
    const A = { 0x07:'add', 0x17:'sub', 0x57:'and', 0x47:'or', 0xA7:'xor', 0x27:'mul', 0x67:'lsh', 0x77:'rsh', 0xB7:'mov' };
    if (A[op] || A[op - 0x08]){
      const isReg = !A[op];
      const nmk = A[op] || A[op - 0x08];
      const b = isReg ? R[src] : imm;
      const a = R[dst];
      let r;
      const nm = nmk;
      if (nm === 'add') r = (a + b) | 0;
      else if (nm === 'sub') r = (a - b) | 0;
      else if (nm === 'and') r = a & b;
      else if (nm === 'or') r = a | b;
      else if (nm === 'xor') r = a ^ b;
      else if (nm === 'mul') r = Math.imul(a, b);
      else if (nm === 'lsh') r = (a << (b & 31)) | 0;
      else if (nm === 'rsh') r = (a >>> (b & 31)) | 0;
      else r = b;
      R[dst] = r;
      next(pc + 8);
      return { text: nm.toUpperCase() + ' r' + dst + ' = ' + r + ' (0x' + hex(r) + ')' };
    }
    if (op === 0x61 || op === 0x69 || op === 0x63 || op === 0x73){
      const isLoad = (op === 0x61 || op === 0x69), isB = (op === 0x69 || op === 0x73);
      const base = R[isLoad ? src : dst] >>> 0;
      const addr2 = (base + off) >>> 0;
      if (isLoad){ R[dst] = isB ? sx8(HW.rb(addr2)) : HW.rw(addr2) | 0; next(pc + 8); return { text: (isB ? 'LDB' : 'LDW') + ' r' + dst + ' ← [0x' + hex(addr2) + ']' }; }
      if (isB) HW.wb(addr2, R[src]); else HW.ww(addr2, R[src] >>> 0);
      next(pc + 8); return { text: (isB ? 'STB' : 'STW') + ' → [0x' + hex(addr2) + ']' };
    }
    if (op === 0x05){ next((pc + 8 + off * 8) >>> 0); return { text: 'JA → 0x' + hex(pc + 8 + off * 8) }; }
    const J = { 0x15:'JEQ', 0x55:'JNE', 0x25:'JGT', 0x35:'JGE', 0xA5:'JLT', 0xB5:'JLE' };
    if (J[op] || J[op - 0x08]){
      const isReg = (op & 0x08) !== 0 && !J[op];
      const nm = J[op] || J[op - 0x08];
      const b = isReg ? R[src] : imm;
      const a = R[dst];
      const ok = nm === 'JEQ' ? a === b : nm === 'JNE' ? a !== b : nm === 'JGT' ? a > b : nm === 'JGE' ? a >= b : nm === 'JLT' ? a < b : a <= b;
      const tgt = (pc + 8 + off * 8) >>> 0;
      next(ok ? tgt : pc + 8);
      return { text: nm + (ok ? ' 跳转 → 0x' + hex(tgt) : ' 不跳') };
    }
    return { err: '未实现 eBPF 操作码 0x' + hex(op, 2) };
  }
});

/* ---------------- WebAssembly ---------------- */
const CORE_WASM = new Core({
  id: 'WASM',
  nregs: 8,
  regNames: ['local0','local1','local2','local3','stackTop','—','—','—'],
  flags: [],
  comment: /;;.*$/,
  fixedLen: 1,
  pcReg: null,
  simulated: false,
  init(){ this.extra.stack = []; this.extra.blocks = []; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9_.]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const leb = v => { v = v >>> 0; const out = []; do { let b = v & 0x7F; v >>>= 7; if (v) b |= 0x80; out.push(b); } while (v); return out; };
    const SLEB = { 0x41:'i32.const' };
    if (mn === 'nop') return [0x01];
    if (mn === 'return') return [0x0F];
    if (mn === 'drop') return [0x1A];
    if (mn === 'i32.const') return [0x41, ...leb(pnum(ops[0]))];
    if (mn === 'local.get') return [0x20, ...leb(pnum(ops[0]))];
    if (mn === 'local.set') return [0x21, ...leb(pnum(ops[0]))];
    if (mn === 'local.tee') return [0x22, ...leb(pnum(ops[0]))];
    const OP = { 'i32.add':0x6A, 'i32.sub':0x6B, 'i32.mul':0x6C, 'i32.and':0x71, 'i32.or':0x72, 'i32.xor':0x73, 'i32.eqz':0x45, 'i32.eq':0x46, 'i32.ne':0x47, 'i32.lt_s':0x48, 'i32.gt_s':0x4A, 'i32.le_s':0x4C, 'i32.ge_s':0x4E };
    if (mn in OP) return [OP[mn]];
    if (mn === 'loop') return [0x03, 0x40];
    if (mn === 'block') return [0x02, 0x40];
    if (mn === 'end') return [0x0B];
    if (mn === 'br') return [0x0C, ...leb(pnum(ops[0]))];
    if (mn === 'br_if') return [0x0D, ...leb(pnum(ops[0]))];
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const E = this.extra, pc = this.pc, op = HW.rb(pc);
    const peek = () => E.stack[E.stack.length - 1] | 0;
    const push = v => E.stack.push(v | 0);
    const pop = () => E.stack.length ? E.stack.pop() : 0;
    const next = p => { this.pc = p >>> 0; };
    if (op === 0x01){ next(pc + 1); return { text: 'NOP' }; }
    if (op === 0x0F){ this.halted = true; return { done: true, msg: 'RETURN 停机，栈顶 = ' + peek() }; }
    if (op === 0x1A){ pop(); next(pc + 1); return { text: 'DROP' }; }
    if (op === 0x41){ const v = HW.rb(pc + 1); push(v); next(pc + 2); return { text: 'i32.const ' + v }; }
    if (op === 0x20 || op === 0x21){ const i = HW.rb(pc + 1); if (op === 0x20) push(this.regs[i]); else this.regs[i] = pop(); next(pc + 2); return { text: (op === 0x20 ? 'LOCAL.GET ' : 'LOCAL.SET ') + i }; }
    const BIN = { 0x6A:'ADD', 0x6B:'SUB', 0x6C:'MUL', 0x71:'AND', 0x72:'OR', 0x73:'XOR' };
    if (BIN[op]){ const b = pop(), a = pop(); const r = op === 0x6A ? (a + b) : op === 0x6B ? (a - b) : op === 0x6C ? Math.imul(a, b) : op === 0x71 ? (a & b) : op === 0x72 ? (a | b) : (a ^ b); push(r); next(pc + 1); return { text: 'i32.' + BIN[op].toLowerCase() + ' → ' + (r | 0) }; }
    if (op === 0x45){ const a = pop(); push(a === 0 ? 1 : 0); next(pc + 1); return { text: 'i32.eqz' }; }
    const CMP = { 0x46:(a,b)=>a===b, 0x47:(a,b)=>a!==b, 0x48:(a,b)=>a<b, 0x4A:(a,b)=>a>b, 0x4C:(a,b)=>a<=b, 0x4E:(a,b)=>a>=b };
    if (CMP[op]){ const b = pop(), a = pop(); push(CMP[op](a | 0, b | 0) ? 1 : 0); next(pc + 1); return { text: 'i32.cmp' }; }
    if (op === 0x02 || op === 0x03){ E.blocks.push({ kind: op === 0x03 ? 'loop' : 'block', body: pc + 2 }); next(pc + 2); return { text: op === 0x03 ? 'LOOP {' : 'BLOCK {' }; }
    if (op === 0x0B){ E.blocks.pop(); next(pc + 1); return { text: 'END' }; }
    if (op === 0x0C || op === 0x0D){
      const depth = HW.rb(pc + 1);
      const take = op === 0x0C ? true : pop() !== 0;
      if (!take){ next(pc + 2); return { text: 'br_if 不跳' }; }
      const blk = E.blocks[E.blocks.length - 1 - depth];
      if (!blk) return { err: 'br 深度越界' };
      next(blk.kind === 'loop' ? blk.body : this._afterBlock(pc));
      return { text: 'br ' + depth + ' → 0x' + hex(this.pc) };
    }
    return { err: '未实现 WASM 操作码 0x' + hex(op, 2) };
  },
  _afterBlock(pc){
    // 从当前位置向后找到匹配的 end（块嵌套计 1）
    let depth = 1, p = pc + 1;
    while (p < this.codeEnd){
      const o = HW.rb(p);
      if (o === 0x02 || o === 0x03) depth++;
      else if (o === 0x0B){ depth--; if (depth === 0) return p + 1; }
      p++;
    }
    return p;
  }
});

/* ---------------- EVM ---------------- */
const CORE_EVM = new Core({
  id: 'EVM',
  nregs: 4,
  regNames: ['栈深','栈顶','内存字','返回长度'],
  flags: [],
  comment: /;.*$/,
  fixedLen: 1,
  pcReg: null,
  init(){ this.extra.stack = []; this.extra.mem = {}; },
  encode(text, addr, L){
    const m = /^([a-zA-Z][a-zA-Z0-9]*)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) throw new Error('语法错误');
    const mn = m[1].toLowerCase(), ops = splitOps((m[2] || '').trim());
    const OP = { stop:0x00, add:0x01, mul:0x02, sub:0x03, div:0x04, mod:0x06, lt:0x10, gt:0x11, eq:0x14, and:0x16, or:0x17, xor:0x18, pop:0x50, mload:0x51, mstore:0x52, jump:0x56, jumpi:0x57, jumpdest:0x5B, return:0xF3, revert:0xFD, dup1:0x80, swap1:0x90 };
    if (mn in OP) return [OP[mn]];
    if (mn === 'push'){
      const v = pnum(ops[0]);
      const bytes = [];
      let n = 1;
      while (n < 32 && v >= Math.pow(256, n)) n++;
      for (let i = n - 1; i >= 0; i--) bytes.push(Math.floor(v / Math.pow(256, i)) & 255);
      return [0x60 + n - 1, ...bytes];
    }
    throw new Error('未实现助记符 ' + mn);
  },
  step(){
    if (this.halted) return { done: true, msg: '已停止' };
    if (this.pc >= this.codeEnd){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
    const E = this.extra, pc = this.pc, op = HW.rb(pc);
    const pop = () => { const v = E.stack.pop(); return v === undefined ? 0n : v; };
    const push = v => E.stack.push(BigInt.asUintN(256, BigInt(v)));
    const next = p => { this.pc = p >>> 0; };
    if (op === 0x00){ this.halted = true; return { done: true, msg: 'STOP 停机（返回数据 ' + (E.ret || '空') + '）' }; }
    if (op >= 0x60 && op <= 0x7F){
      const n = op - 0x5F;
      let v = 0n;
      for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(HW.rb(pc + 1 + i));
      push(v); next(pc + 1 + n);
      return { text: 'PUSH' + n + ' 0x' + v.toString(16) };
    }
    if (op === 0x01 || op === 0x02 || op === 0x03 || op === 0x04 || op === 0x06 || op === 0x10 || op === 0x11 || op === 0x14 || op === 0x16 || op === 0x17 || op === 0x18){
      const a = pop(), b = pop();
      let r;
      if (op === 0x01) r = a + b;
      else if (op === 0x02) r = a * b;
      else if (op === 0x03) r = a - b;
      else if (op === 0x04) r = b === 0n ? 0n : a / b;
      else if (op === 0x06) r = b === 0n ? 0n : a % b;
      else if (op === 0x10) r = a < b ? 1n : 0n;
      else if (op === 0x11) r = a > b ? 1n : 0n;
      else if (op === 0x14) r = a === b ? 1n : 0n;
      else if (op === 0x16) r = a & b;
      else if (op === 0x17) r = a | b;
      else r = a ^ b;
      push(r); next(pc + 1);
      return { text: '运算 → 0x' + BigInt.asUintN(256, r).toString(16) };
    }
    if (op === 0x50){ pop(); next(pc + 1); return { text: 'POP' }; }
    if (op === 0x51){ const a = Number(pop()); const v = E.mem[a] || 0n; push(v); next(pc + 1); return { text: 'MLOAD [' + a + '] = 0x' + v.toString(16) }; }
    if (op === 0x52){ const a = Number(pop()), v = pop(); E.mem[a] = v; next(pc + 1); return { text: 'MSTORE [' + a + '] ← 0x' + v.toString(16) }; }
    if (op === 0x5B){ next(pc + 1); return { text: 'JUMPDEST' }; }
    if (op === 0x56){ const t = Number(pop()); next(t); return { text: 'JUMP → ' + t }; }
    if (op === 0x57){ const t = Number(pop()), c = pop(); if (c !== 0n) { next(t); return { text: 'JUMPI 跳 → ' + t }; } next(pc + 1); return { text: 'JUMPI 不跳' }; }
    if (op === 0x80 || op === 0x90){
      if (op === 0x80){ const v = E.stack[E.stack.length - 1] || 0n; E.stack.push(v); }
      else { const n = E.stack.length; if (n >= 2){ const t = E.stack[n - 1]; E.stack[n - 1] = E.stack[n - 2]; E.stack[n - 2] = t; } }
      next(pc + 1);
      return { text: op === 0x80 ? 'DUP1' : 'SWAP1' };
    }
    if (op === 0xF3){ const off = Number(pop()), len = Number(pop()); E.ret = 'len=' + len + ' off=' + off; this.halted = true; return { done: true, msg: 'RETURN 停机，长度 ' + len + '，栈顶 0x' + BigInt.asUintN(256, E.stack[E.stack.length - 1] || 0n).toString(16) }; }
    return { err: '未实现 EVM 操作码 0x' + hex(op, 2) };
  }
});

/* ---------------- 语义模拟核（无厂商编码） ---------------- */
function makeToy(cfg){
  return new Core({
    id: cfg.id,
    nregs: 16,
    regNames: cfg.regNames,
    flags: ['Z'],
    comment: /[;#].*$/,
    fixedLen: 4,
    pcReg: null,
    simulated: true,
    init(){ this.regs[cfg.sp] = 0x8000; },
    encode(text){ return []; },
    step(){
      if (this.halted) return { done: true, msg: '已停止' };
      const idx = this.listing.findIndex(i => i.addr === this.pc);
      if (idx < 0 || idx >= this.listing.length){ this.halted = true; return { done: true, msg: 'PC 越过代码区，程序结束' }; }
      const it = this.listing[idx], txt = it.text;
      const m = /^([a-zA-Z][a-zA-Z0-9.]*)(?:\s+([\s\S]*))?$/.exec(txt);
      const mn = m[1].toLowerCase().replace(/^.*\./, ''), ops = splitOps((m[2] || '').trim());
      const R = t => { const mm = new RegExp('^' + cfg.prefix + '(\\d{1,2})$', 'i').exec(String(t).trim()); if (!mm) throw new Error('寄存器应为 ' + cfg.prefix + '0–15：' + t); return +mm[1]; };
      const go = () => { this.pc = (idx + 1 < this.listing.length) ? this.listing[idx + 1].addr : this.codeEnd; };
      try {
        if (mn === 'mov'){ this.regs[R(ops[0])] = /^#|^-?\d|^0x/.test(ops[1]) ? pnum(ops[1]) : this.regs[R(ops[1])]; go(); return { text: 'MOV ' + ops.join(',') }; }
        if (mn === 'add' || mn === 'sub' || mn === 'and' || mn === 'or' || mn === 'xor'){
          const d = R(ops[0]), a = this.regs[d], b = /^#|^-?\d|^0x/.test(ops[1]) ? pnum(ops[1]) : this.regs[R(ops[1])];
          const v = mn === 'add' ? (a + b) | 0 : mn === 'sub' ? (a - b) | 0 : mn === 'and' ? (a & b) : mn === 'or' ? (a | b) : (a ^ b);
          this.regs[d] = v; this.flags.Z = v === 0 ? 1 : 0; go();
          return { text: mn.toUpperCase() + ' → ' + v };
        }
        if (mn === 'cmp'){ const imm2 = /^#|^-?\d|^0x/.test(ops[1]); const a = this.regs[R(ops[0])], b = imm2 ? pnum(ops[1]) : this.regs[R(ops[1])]; this.flags.Z = (a - b) === 0 ? 1 : 0; go(); return { text: 'CMP Z=' + this.flags.Z }; }
        if (mn === 'ld' || mn === 'st'){
          const reg = R(ops[0]); const mm = /^\[\s*([^\]]+)\s*\]$/.exec(ops[1]);
          let a;
          if (mm){ a = /^#|^0x|^\d/.test(mm[1]) ? pnum(mm[1]) : this.regs[R(mm[1])]; } else a = pnum(ops[1]);
          if (mn === 'ld'){ this.regs[reg] = HW.rw(a) | 0; } else { HW.ww(a, this.regs[reg] >>> 0); }
          go(); return { text: mn.toUpperCase() + ' @0x' + hex(a) };
        }
        if (mn === 'beq' || mn === 'bne' || mn === 'bra' || mn === 'jmp'){
          const tgt = ident(ops[0]) ? ((this.labels[ops[0]] !== undefined ? this.labels[ops[0]] : this.pc)) : pnum(ops[0]);
          const ok = mn === 'bra' || mn === 'jmp' ? true : mn === 'beq' ? this.flags.Z === 1 : this.flags.Z === 0;
          if (ok){
            const ni = this.listing.findIndex(i => i.addr === tgt);
            this.pc = ni >= 0 ? tgt : this.codeEnd;
          } else go();
          return { text: mn.toUpperCase() + (ok ? ' → 0x' + hex(tgt) : ' 不跳') };
        }
        if (mn === 'halt' || mn === 'nop'){ if (mn === 'halt'){ this.halted = true; return { done: true, msg: 'HALT 停机' }; } go(); return { text: 'NOP' }; }
        return { err: '语义核不支持 ' + txt };
      } catch (e){ return { err: e.message }; }
    }
  });
}

const CORE_TRICORE = makeToy({ id: 'TriCore', prefix: 'd', regNames: ['D0','D1','D2','D3','D4','D5','D6','D7','D8','D9','D10','D11','D12','D13','D14','D15'], sp: 15 });
const CORE_C64X = makeToy({ id: 'TMS320C64x', prefix: 'a', regNames: ['A0','A1','A2','A3','A4','A5','A6','A7','A8','A9','A10','A11','A12','A13','A14','A15'], sp: 15 });
const CORE_XCORE = makeToy({ id: 'xCORE', prefix: 'r', regNames: ['R0','R1','R2','R3','R4','R5','R6','R7','R8','R9','R10','R11','R12','R13','R14','R15'], sp: 15 });

const ALLCORES = [CORE_ARM, CORET, CORE_A64, CORE_X86, CORE_MIPS, CORE_PPC, CORE_SPARC, CORE_Z, CORE_RV, CORE_68K, CORE_SH, CORE_6809, CORE_6502, CORE_BPF, CORE_WASM, CORE_EVM, CORE_TRICORE, CORE_C64X, CORE_XCORE];

