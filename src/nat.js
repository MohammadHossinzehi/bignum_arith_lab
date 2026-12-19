// Natural number arithmetic on little endian arrays of 16 bit limbs.
//
// A natural is a plain Array of integers in [0, 65536), least significant limb
// first, with no trailing zero limbs. Zero is the empty array. Every function
// in this module treats its inputs as read only and returns a fresh, trimmed
// array unless its name says "InPlace".
//
// Why 16 bit limbs: JavaScript numbers are IEEE doubles, exact up to 2^53.
// A 16x16 bit product plus two 16 bit carries is below 2^32, so the inner
// loops can use cheap uint32 bit tricks, and a quotient digit estimate in
// Knuth's Algorithm D (a 32 bit numerator) never loses precision.

export const BITS = 16;
export const BASE = 65536;
export const MASK = 0xffff;

// Crossover points, in limbs. Tuned with bench/bench.js on Node 22; they are
// exported (and mutable) so tests can force deep recursion on small inputs.
export const thresholds = {
  karatsuba: 40, // below this, schoolbook multiplication
  toom3: 150, // below this (and above karatsuba), Karatsuba
  ntt: 8000, // at and above this, number theoretic transform
  burnikel: 50, // divisors shorter than this use plain Algorithm D
  radix: 60, // naturals shorter than this convert to/from strings directly
};

// ---------------------------------------------------------------------------
// Basics

export function trim(a) {
  let n = a.length;
  while (n > 0 && a[n - 1] === 0) n--;
  a.length = n;
  return a;
}

export const ZERO = Object.freeze([]);

export function isZero(a) {
  return a.length === 0;
}

export function fromNumber(x) {
  if (!Number.isSafeInteger(x) || x < 0) throw new RangeError(`not a safe natural: ${x}`);
  const r = [];
  while (x > 0) {
    r.push(x % BASE);
    x = Math.floor(x / BASE);
  }
  return r;
}

// Nearest double (exact when the value is below 2^53).
export function toNumber(a) {
  let x = 0;
  for (let i = a.length - 1; i >= 0; i--) x = x * BASE + a[i];
  return x;
}

export function cmp(a, b) {
  if (a.length !== b.length) return a.length < b.length ? -1 : 1;
  for (let i = a.length - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

export function bitLength(a) {
  if (a.length === 0) return 0;
  return (a.length - 1) * BITS + (32 - Math.clz32(a[a.length - 1]));
}

export function testBit(a, i) {
  const limb = i >>> 4;
  return limb < a.length && ((a[limb] >>> (i & 15)) & 1) === 1;
}

export function trailingZeros(a) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== 0) return i * BITS + (31 - Math.clz32(a[i] & -a[i]));
  }
  return 0;
}

// Low `k` limbs (trimmed) and everything from limb `k` up.
export function lowLimbs(a, k) {
  return trim(a.slice(0, k));
}
export function highLimbs(a, k) {
  return a.slice(k);
}

// hi * BASE^k + lo, where lo < BASE^k.
export function join(hi, lo, k) {
  if (hi.length === 0) return lo.slice();
  const r = new Array(k + hi.length);
  for (let i = 0; i < k; i++) r[i] = i < lo.length ? lo[i] : 0;
  for (let i = 0; i < hi.length; i++) r[k + i] = hi[i];
  return r;
}

// ---------------------------------------------------------------------------
// Addition and subtraction

export function add(a, b) {
  if (a.length < b.length) [a, b] = [b, a];
  const r = new Array(a.length + 1);
  let carry = 0;
  let i = 0;
  for (; i < b.length; i++) {
    const s = a[i] + b[i] + carry;
    r[i] = s & MASK;
    carry = s >>> 16;
  }
  for (; i < a.length; i++) {
    const s = a[i] + carry;
    r[i] = s & MASK;
    carry = s >>> 16;
  }
  r[i] = carry;
  return trim(r);
}

export function addSmall(a, x) {
  return add(a, fromNumber(x));
}

// a - b, requires a >= b.
export function sub(a, b) {
  if (b.length > a.length) throw new RangeError('natural subtraction underflow');
  const r = new Array(a.length);
  let borrow = 0;
  let i = 0;
  for (; i < b.length; i++) {
    let s = a[i] - b[i] - borrow;
    if (s < 0) {
      s += BASE;
      borrow = 1;
    } else borrow = 0;
    r[i] = s;
  }
  for (; i < a.length; i++) {
    let s = a[i] - borrow;
    if (s < 0) {
      s += BASE;
      borrow = 1;
    } else borrow = 0;
    r[i] = s;
  }
  if (borrow) throw new RangeError('natural subtraction underflow');
  return trim(r);
}

// acc += x * BASE^off, in place. acc is an untrimmed working buffer that is
// grown if a carry runs off its end.
export function addAtInPlace(acc, x, off) {
  let carry = 0;
  let i = 0;
  for (; i < x.length; i++) {
    const s = (acc[off + i] || 0) + x[i] + carry;
    acc[off + i] = s & MASK;
    carry = s >>> 16;
  }
  for (let j = off + i; carry; j++) {
    const s = (acc[j] || 0) + carry;
    acc[j] = s & MASK;
    carry = s >>> 16;
  }
  return acc;
}

function zeros(n) {
  return new Array(n).fill(0);
}

// ---------------------------------------------------------------------------
// Shifts

export function shiftLimbs(a, k) {
  if (a.length === 0) return [];
  return zeros(k).concat(a);
}

export function shl(a, s) {
  if (a.length === 0 || s === 0) return a.slice();
  const limbs = s >>> 4;
  const bits = s & 15;
  const r = zeros(limbs + a.length + 1);
  if (bits === 0) {
    for (let i = 0; i < a.length; i++) r[limbs + i] = a[i];
  } else {
    let carry = 0;
    for (let i = 0; i < a.length; i++) {
      const v = (a[i] << bits) | carry;
      r[limbs + i] = v & MASK;
      carry = v >>> 16;
    }
    r[limbs + a.length] = carry;
  }
  return trim(r);
}

export function shr(a, s) {
  const limbs = s >>> 4;
  const bits = s & 15;
  if (limbs >= a.length) return [];
  const n = a.length - limbs;
  const r = new Array(n);
  if (bits === 0) {
    for (let i = 0; i < n; i++) r[i] = a[limbs + i];
  } else {
    for (let i = 0; i < n; i++) {
      const lo = a[limbs + i] >>> bits;
      const hi = i + 1 < n ? (a[limbs + i + 1] << (16 - bits)) & MASK : 0;
      r[i] = lo | hi;
    }
  }
  return trim(r);
}

// a mod 2^k
export function lowBits(a, k) {
  const limbs = k >>> 4;
  const bits = k & 15;
  if (limbs >= a.length) return a.slice();
  const r = a.slice(0, limbs + (bits ? 1 : 0));
  if (bits) r[limbs] &= (1 << bits) - 1;
  return trim(r);
}

// ---------------------------------------------------------------------------
// Single limb (well, "small": up to 2^32 for mul, 2^37 for div) operations

export function mulSmall(a, m) {
  if (m === 0 || a.length === 0) return [];
  if (!(m >= 0 && m <= 0xffffffff && Number.isInteger(m))) throw new RangeError('mulSmall factor out of range');
  const r = new Array(a.length + 3);
  let carry = 0;
  let i = 0;
  for (; i < a.length; i++) {
    const p = a[i] * m + carry; // < 2^48 + 2^32, exact
    r[i] = p % BASE;
    carry = Math.floor(p / BASE);
  }
  while (carry > 0) {
    r[i++] = carry % BASE;
    carry = Math.floor(carry / BASE);
  }
  r.length = i;
  return trim(r);
}

// Returns [quotient, remainder] for 1 <= d < 2^37 (so rem * BASE stays exact).
export function divmodSmall(a, d) {
  if (!(d >= 1 && d < 2 ** 37 && Number.isInteger(d))) throw new RangeError('divmodSmall divisor out of range');
  const q = new Array(a.length);
  let r = 0;
  for (let i = a.length - 1; i >= 0; i--) {
    const cur = r * BASE + a[i];
    const qi = Math.floor(cur / d);
    q[i] = qi;
    r = cur - qi * d;
  }
  return [trim(q), r];
}

// ---------------------------------------------------------------------------
// Multiplication

export function schoolbook(a, b) {
  const la = a.length;
  const lb = b.length;
  if (la === 0 || lb === 0) return [];
  const r = zeros(la + lb);
  for (let i = 0; i < la; i++) {
    const ai = a[i];
    if (ai === 0) continue;
    let carry = 0;
    for (let j = 0; j < lb; j++) {
      // ai*b[j] + r + carry <= (B-1)^2 + 2(B-1) = B^2 - 1 < 2^32
      const t = ai * b[j] + r[i + j] + carry;
      r[i + j] = t & MASK;
      carry = t >>> 16;
    }
    r[i + lb] = carry;
  }
  return trim(r);
}

// Squaring with the symmetric cross terms computed once: about half the
// limb products of schoolbook(a, a).
export function sqrSchoolbook(a) {
  const n = a.length;
  if (n === 0) return [];
  const r = zeros(2 * n);
  // cross products a[i]*a[j], i < j
  for (let i = 0; i < n; i++) {
    const ai = a[i];
    if (ai === 0) continue;
    let carry = 0;
    for (let j = i + 1; j < n; j++) {
      const t = ai * a[j] + r[i + j] + carry;
      r[i + j] = t & MASK;
      carry = t >>> 16;
    }
    r[i + n] = carry;
  }
  // double them
  let c = 0;
  for (let k = 0; k < 2 * n; k++) {
    const v = r[k] * 2 + c;
    r[k] = v & MASK;
    c = v >>> 16;
  }
  // add the squares on the diagonal
  c = 0;
  for (let i = 0; i < n; i++) {
    const sq = a[i] * a[i];
    let t = r[2 * i] + (sq & MASK) + c;
    r[2 * i] = t & MASK;
    c = t >>> 16;
    t = r[2 * i + 1] + (sq >>> 16) + c;
    r[2 * i + 1] = t & MASK;
    c = t >>> 16;
  }
  return trim(r);
}

// Karatsuba: three half size products instead of four.
export function karatsuba(a, b) {
  const n = Math.max(a.length, b.length);
  const h = Math.ceil(n / 2);
  const a0 = lowLimbs(a, h);
  const a1 = highLimbs(a, h);
  const b0 = lowLimbs(b, h);
  const b1 = highLimbs(b, h);
  const z0 = mul(a0, b0);
  const z2 = mul(a1, b1);
  const z1 = sub(sub(mul(add(a0, a1), add(b0, b1)), z0), z2);
  const r = zeros(a.length + b.length + 1);
  addAtInPlace(r, z0, 0);
  addAtInPlace(r, z1, h);
  addAtInPlace(r, z2, 2 * h);
  return trim(r);
}

// --- signed helpers for Toom-3, whose evaluation at -1 and -2 goes negative
const spos = (m) => ({ s: 1, m });
function sadd(x, y) {
  if (x.s === y.s) return { s: x.s, m: add(x.m, y.m) };
  const c = cmp(x.m, y.m);
  if (c === 0) return { s: 1, m: [] };
  return c > 0 ? { s: x.s, m: sub(x.m, y.m) } : { s: y.s, m: sub(y.m, x.m) };
}
const sneg = (x) => (x.m.length ? { s: -x.s, m: x.m } : x);
const ssub = (x, y) => sadd(x, sneg(y));
const smul = (x, y) => {
  const m = mul(x.m, y.m);
  return { s: m.length ? x.s * y.s : 1, m };
};
function sdivExact(x, d) {
  const [q, r] = divmodSmall(x.m, d);
  if (r !== 0) throw new Error('Toom-3 interpolation: inexact division (bug)');
  return { s: q.length ? x.s : 1, m: q };
}
const sscale = (x, k) => ({ s: x.s, m: mulSmall(x.m, k) });
function unsign(x) {
  if (x.s < 0 && x.m.length) throw new Error('Toom-3 interpolation: negative coefficient (bug)');
  return x.m;
}

// Toom-Cook 3 way with Bodrato's evaluation points {0, 1, -1, -2, inf} and
// his optimal interpolation sequence: five products of one third size.
export function toom3(a, b) {
  const n = Math.max(a.length, b.length);
  const k = Math.ceil(n / 3);
  const split = (x) => [lowLimbs(x, k), lowLimbs(highLimbs(x, k), k), highLimbs(x, 2 * k)];
  const [a0, a1, a2] = split(a);
  const [b0, b1, b2] = split(b);

  const evaluate = (x0, x1, x2) => {
    const t = add(x0, x2);
    const p1 = spos(add(t, x1));
    const pm1 = ssub(spos(t), spos(x1));
    const pm2 = ssub(sscale(sadd(pm1, spos(x2)), 2), spos(x0));
    return [p1, pm1, pm2];
  };
  const [p1, pm1, pm2] = evaluate(a0, a1, a2);
  const [q1, qm1, qm2] = evaluate(b0, b1, b2);

  const r0 = spos(mul(a0, b0));
  let r1 = smul(p1, q1);
  const rm1 = smul(pm1, qm1);
  const rm2 = smul(pm2, qm2);
  const rinf = spos(mul(a2, b2));

  let r3 = sdivExact(ssub(rm2, r1), 3);
  r1 = sdivExact(ssub(r1, rm1), 2);
  let r2 = ssub(rm1, r0);
  r3 = sadd(sdivExact(ssub(r2, r3), 2), sscale(rinf, 2));
  r2 = ssub(sadd(r2, r1), rinf);
  r1 = ssub(r1, r3);

  const r = zeros(a.length + b.length + 2);
  addAtInPlace(r, r0.m, 0);
  addAtInPlace(r, unsign(r1), k);
  addAtInPlace(r, unsign(r2), 2 * k);
  addAtInPlace(r, unsign(r3), 3 * k);
  addAtInPlace(r, rinf.m, 4 * k);
  return trim(r);
}

// --- Number theoretic transform multiplication
//
// The limbs are split into bytes, convolved modulo two NTT friendly primes and
// recombined with Garner's CRT. Both primes are below 2^26, so a product of
// two residues is below 2^52 and `a * b % p` is exact in double arithmetic: no
// BigInt, no 15 bit splitting. With byte digits a convolution coefficient is at
// most len * 255^2, below P1 * P2 (about 2^47) for any length the transform
// supports, so the CRT value is the exact coefficient.
const P1 = 23068673; // 11 * 2^21 + 1, generator 3
const P2 = 7340033; // 7 * 2^20 + 1, generator 3
export const MAX_NTT_LOG = 20; // the 2-adicity of P2: transforms up to 2^20 bytes

const mulmod = (a, b, p) => (a * b) % p;

function powmod(b, e, p) {
  let r = 1;
  b %= p;
  while (e > 0) {
    if (e & 1) r = mulmod(r, b, p);
    b = mulmod(b, b, p);
    e = Math.floor(e / 2);
  }
  return r;
}

const rootCache = new Map();
function stageRoots(p, len, invert) {
  const key = `${p}:${len}:${invert}`;
  let w = rootCache.get(key);
  if (!w) {
    let wl = powmod(3, (p - 1) / len, p);
    if (invert) wl = powmod(wl, p - 2, p);
    w = new Float64Array(len / 2);
    w[0] = 1;
    for (let i = 1; i < len / 2; i++) w[i] = mulmod(w[i - 1], wl, p);
    rootCache.set(key, w);
  }
  return w;
}

function ntt(arr, p, invert) {
  const n = arr.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const t = arr[i];
      arr[i] = arr[j];
      arr[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const w = stageRoots(p, len, invert);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      for (let j = 0; j < half; j++) {
        const u = arr[i + j];
        const v = mulmod(arr[i + j + half], w[j], p);
        const s = u + v;
        arr[i + j] = s >= p ? s - p : s;
        const d = u - v;
        arr[i + j + half] = d < 0 ? d + p : d;
      }
    }
  }
  if (invert) {
    const ninv = powmod(n, p - 2, p);
    for (let i = 0; i < n; i++) arr[i] = mulmod(arr[i], ninv, p);
  }
}

// Longest operands (in limbs, summed) a single transform can multiply.
export const NTT_MAX_LIMBS = 1 << (MAX_NTT_LOG - 1);

export function nttMul(a, b) {
  if (a.length === 0 || b.length === 0) return [];
  const la = 2 * a.length;
  const lb = 2 * b.length;
  let n = 1;
  while (n < la + lb) n <<= 1;
  if (n > 1 << MAX_NTT_LOG) throw new RangeError('operands too large for the NTT primes');
  const load = (x) => {
    const f1 = new Float64Array(n);
    for (let i = 0; i < x.length; i++) {
      f1[2 * i] = x[i] & 0xff;
      f1[2 * i + 1] = x[i] >>> 8;
    }
    return [f1, Float64Array.from(f1)];
  };
  const [fa1, fa2] = load(a);
  const [fb1, fb2] = load(b);
  ntt(fa1, P1, false);
  ntt(fb1, P1, false);
  ntt(fa2, P2, false);
  ntt(fb2, P2, false);
  for (let i = 0; i < n; i++) {
    fa1[i] = mulmod(fa1[i], fb1[i], P1);
    fa2[i] = mulmod(fa2[i], fb2[i], P2);
  }
  ntt(fa1, P1, true);
  ntt(fa2, P2, true);

  const invP1modP2 = powmod(P1 % P2, P2 - 2, P2);
  const bytes = new Array(la + lb + 8).fill(0);
  let carry = 0;
  for (let i = 0; i < la + lb; i++) {
    const x1 = fa1[i];
    const x2 = fa2[i];
    const t = mulmod((x2 - (x1 % P2) + P2) % P2, invP1modP2, P2);
    const c = x1 + P1 * t + carry; // exact: below P1 * P2 + carry < 2^48
    bytes[i] = c % 256;
    carry = Math.floor(c / 256);
  }
  for (let i = la + lb; carry > 0; i++) {
    bytes[i] = carry % 256;
    carry = Math.floor(carry / 256);
  }
  const r = new Array(Math.ceil(bytes.length / 2));
  for (let i = 0; i < r.length; i++) r[i] = bytes[2 * i] | ((bytes[2 * i + 1] || 0) << 8);
  return trim(r);
}

// Long times short: cut the long operand into pieces the size of the short one
// so each piece product is balanced and can use the fast algorithms.
export function mulUnbalanced(a, b) {
  if (a.length < b.length) [a, b] = [b, a];
  const lb = b.length;
  const r = zeros(a.length + lb + 1);
  for (let off = 0; off < a.length; off += lb) {
    addAtInPlace(r, mul(lowLimbs(a.slice(off, off + lb), lb), b), off);
  }
  return trim(r);
}

// The dispatcher every algorithm above recurses into.
export function mul(a, b) {
  if (a.length < b.length) [a, b] = [b, a];
  const lb = b.length;
  if (lb === 0) return [];
  if (lb === 1) return mulSmall(a, b[0]);
  if (a === b) return sqr(a);
  if (lb < thresholds.karatsuba) return schoolbook(a, b);
  if (lb >= thresholds.ntt && a.length + lb <= NTT_MAX_LIMBS) return nttMul(a, b);
  if (a.length >= 2 * lb) return mulUnbalanced(a, b);
  if (lb < thresholds.toom3) return karatsuba(a, b);
  return toom3(a, b);
}

export function sqr(a) {
  const n = a.length;
  if (n === 0) return [];
  if (n < thresholds.karatsuba) return sqrSchoolbook(a);
  const copy = a.slice(); // a distinct array so mul() does not loop back here
  if (n >= thresholds.ntt && 2 * n <= NTT_MAX_LIMBS) return nttMul(a, copy);
  if (n < thresholds.toom3) return karatsuba(a, copy);
  return toom3(a, copy);
}

export function pow(a, e) {
  if (!Number.isSafeInteger(e) || e < 0) throw new RangeError('exponent must be a safe natural');
  let result = [1];
  let base = a;
  while (e > 0) {
    if (e % 2 === 1) result = mul(result, base);
    e = Math.floor(e / 2);
    if (e > 0) base = sqr(base);
  }
  return result;
}

// ---------------------------------------------------------------------------
// Division

// Knuth, TAOCP vol. 2, 4.3.1 Algorithm D. Returns [q, r].
export function divmodKnuth(a, b) {
  if (b.length === 0) throw new RangeError('division by zero');
  if (cmp(a, b) < 0) return [[], a.slice()];
  if (b.length === 1) {
    const [q, r] = divmodSmall(a, b[0]);
    return [q, fromNumber(r)];
  }
  const s = 16 - (32 - Math.clz32(b[b.length - 1]));
  const v = shl(b, s);
  const u = shl(a, s);
  const n = v.length;
  if (u.length === a.length) u.push(0);
  while (u.length < a.length + 1) u.push(0);
  const m = u.length - n;
  const q = zeros(m);
  const vTop = v[n - 1];
  const vNext = v[n - 2];
  for (let j = m - 1; j >= 0; j--) {
    const num = u[j + n] * BASE + u[j + n - 1];
    let qhat = Math.floor(num / vTop);
    let rhat = num - qhat * vTop;
    while (qhat >= BASE || qhat * vNext > rhat * BASE + u[j + n - 2]) {
      qhat--;
      rhat += vTop;
      if (rhat >= BASE) break;
    }
    // u[j..j+n] -= qhat * v
    let borrow = 0;
    let carry = 0;
    for (let i = 0; i < n; i++) {
      const p = qhat * v[i] + carry;
      carry = p >>> 16;
      let t = u[i + j] - (p & MASK) - borrow;
      if (t < 0) {
        t += BASE;
        borrow = 1;
      } else borrow = 0;
      u[i + j] = t;
    }
    let t = u[j + n] - carry - borrow;
    if (t < 0) {
      t += BASE;
      borrow = 1;
    } else borrow = 0;
    u[j + n] = t;
    if (borrow) {
      // qhat was one too large (probability about 2/BASE): add v back.
      qhat--;
      let c = 0;
      for (let i = 0; i < n; i++) {
        const s2 = u[i + j] + v[i] + c;
        u[i + j] = s2 & MASK;
        c = s2 >>> 16;
      }
      u[j + n] = (u[j + n] + c) & MASK;
    }
    q[j] = qhat;
  }
  return [trim(q), shr(trim(u.slice(0, n)), s)];
}

// Burnikel and Ziegler, "Fast Recursive Division" (1998). Divides a 2n limb
// number by an n limb one with two 3n/2n steps, each of which is one half size
// recursive division plus one half size multiplication, so division costs
// O(M(n) log n) instead of O(n^2).
function div2n1n(A, B, n) {
  if (n & 1 || n <= thresholds.burnikel) return divmodKnuth(A, B);
  const h = n >> 1;
  const B1 = highLimbs(B, h);
  const B2 = lowLimbs(B, h);
  const [Q1, R] = div3n2n(highLimbs(A, h), B, B1, B2, h);
  const [Q2, S] = div3n2n(join(R, lowLimbs(A, h), h), B, B1, B2, h);
  return [join(Q1, Q2, h), S];
}

function div3n2n(A, B, B1, B2, h) {
  const A12 = highLimbs(A, h);
  const A3 = lowLimbs(A, h);
  const A1 = highLimbs(A, 2 * h);
  let Q;
  let R1;
  if (cmp(A1, B1) < 0) {
    [Q, R1] = div2n1n(A12, B1, h);
  } else {
    // Quotient digit saturates at BASE^h - 1.
    Q = new Array(h).fill(MASK);
    R1 = add(sub(A12, shiftLimbs(B1, h)), B1);
  }
  const D = mul(Q, B2);
  let Rh = join(R1, A3, h);
  while (cmp(Rh, D) < 0) {
    // At most two corrections, by the normalisation of B.
    Rh = add(Rh, B);
    Q = sub(Q, [1]);
  }
  return [Q, sub(Rh, D)];
}

export function divmodBurnikel(a, b) {
  if (cmp(a, b) < 0) return [[], a.slice()];
  const s = b.length;
  const L = Math.max(2, thresholds.burnikel);
  let m = 1;
  while (m * L <= s) m *= 2; // block size n = j * 2^k with j <= L
  const j = Math.ceil(s / m);
  const n = j * m;
  const sigma = n * BITS - bitLength(b); // normalise: B gets exactly n limbs, top bit set
  const B = shl(b, sigma);
  const A = shl(a, sigma);
  const t = Math.max(2, Math.ceil((bitLength(A) + 1) / (n * BITS)));
  const block = (i) => lowLimbs(A.slice(i * n, (i + 1) * n), n);
  let Z = join(block(t - 1), block(t - 2), n);
  const Q = zeros((t - 1) * n + 1);
  let R = [];
  for (let i = t - 2; i >= 0; i--) {
    let Qi;
    [Qi, R] = div2n1n(Z, B, n);
    addAtInPlace(Q, Qi, i * n);
    if (i > 0) Z = join(R, block(i - 1), n);
  }
  return [trim(Q), shr(R, sigma)];
}

export function divmod(a, b) {
  if (b.length === 0) throw new RangeError('division by zero');
  if (cmp(a, b) < 0) return [[], a.slice()];
  if (b.length === 1) {
    const [q, r] = divmodSmall(a, b[0]);
    return [q, fromNumber(r)];
  }
  if (b.length < thresholds.burnikel || a.length - b.length < thresholds.burnikel) return divmodKnuth(a, b);
  return divmodBurnikel(a, b);
}

// ---------------------------------------------------------------------------
// Roots, gcd, modular exponentiation

// floor(sqrt(a)) by Newton's iteration from above: x <- (x + a/x) / 2 is
// strictly decreasing until it reaches the floor root.
export function isqrt(a) {
  if (a.length === 0) return [];
  let x = shl([1], Math.ceil(bitLength(a) / 2));
  for (;;) {
    const y = shr(add(x, divmod(a, x)[0]), 1);
    if (cmp(y, x) >= 0) return x;
    x = y;
  }
}

export function gcdEuclid(a, b) {
  while (b.length) [a, b] = [b, divmod(a, b)[1]];
  return a.slice();
}

// Stein's binary gcd: only shifts and subtractions.
export function gcdBinary(a, b) {
  if (a.length === 0) return b.slice();
  if (b.length === 0) return a.slice();
  const za = trailingZeros(a);
  const zb = trailingZeros(b);
  const k = Math.min(za, zb);
  a = shr(a, za);
  b = shr(b, zb);
  for (;;) {
    const c = cmp(a, b);
    if (c === 0) return shl(a, k);
    if (c < 0) [a, b] = [b, a];
    a = sub(a, b);
    a = shr(a, trailingZeros(a));
  }
}

export const gcd = gcdEuclid;

// Montgomery arithmetic for an odd modulus m of n limbs, R = BASE^n.
export class Montgomery {
  constructor(m) {
    if (m.length === 0 || (m[0] & 1) === 0) throw new RangeError('Montgomery modulus must be odd');
    this.m = m;
    this.n = m.length;
    // Inverse of m0 modulo 2^16 by Newton/Hensel lifting (x = m0 is right mod 8).
    let x = m[0];
    for (let i = 0; i < 4; i++) x = Math.imul(x, 2 - Math.imul(m[0], x)) & MASK;
    this.mInv = -x & MASK; // -m^{-1} mod BASE
  }

  // T * R^{-1} mod m for T < m * R.
  reduce(T) {
    const { m, n, mInv } = this;
    const t = T.slice();
    while (t.length < 2 * n + 1) t.push(0);
    for (let i = 0; i < n; i++) {
      const u = Math.imul(t[i], mInv) & MASK;
      if (u === 0) continue;
      let carry = 0;
      for (let j = 0; j < n; j++) {
        const s = u * m[j] + t[i + j] + carry;
        t[i + j] = s & MASK;
        carry = s >>> 16;
      }
      for (let k = i + n; carry; k++) {
        const s = t[k] + carry;
        t[k] = s & MASK;
        carry = s >>> 16;
      }
    }
    let r = trim(t.slice(n));
    if (cmp(r, m) >= 0) r = sub(r, m);
    return r;
  }

  toMont(a) {
    return divmod(shiftLimbs(a, this.n), this.m)[1];
  }

  fromMont(a) {
    return this.reduce(a);
  }

  mul(a, b) {
    return this.reduce(mul(a, b));
  }
}

// base^exp mod m with a fixed 4 bit window; Montgomery form for odd m.
export function modPow(base, exp, m) {
  if (m.length === 0) throw new RangeError('modulus must be positive');
  if (m.length === 1 && m[0] === 1) return [];
  base = divmod(base, m)[1];
  const bits = bitLength(exp);
  const odd = (m[0] & 1) === 1;
  const ctx = odd ? new Montgomery(m) : null;
  const mulm = odd ? (x, y) => ctx.mul(x, y) : (x, y) => divmod(mul(x, y), m)[1];
  const one = odd ? ctx.toMont([1]) : [1];
  const table = [one, odd ? ctx.toMont(base) : base];
  for (let i = 2; i < 16; i++) table.push(mulm(table[i - 1], table[1]));
  let acc = one;
  const top = Math.ceil(bits / 4) * 4;
  for (let i = top - 4; i >= 0; i -= 4) {
    for (let k = 0; k < 4; k++) acc = mulm(acc, acc);
    let w = 0;
    for (let k = 3; k >= 0; k--) w = (w << 1) | (testBit(exp, i + k) ? 1 : 0);
    if (w) acc = mulm(acc, table[w]);
  }
  return odd ? ctx.fromMont(acc) : acc;
}

// ---------------------------------------------------------------------------
// Radix conversion (divide and conquer above thresholds.radix)

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

function chunkInfo(radix) {
  let k = 1;
  let p = radix;
  while (p * radix < 2 ** 31) {
    p *= radix;
    k++;
  }
  return { k, p };
}

function toStringSmall(a, radix) {
  if (a.length === 0) return '0';
  const { k, p } = chunkInfo(radix);
  const parts = [];
  let x = a;
  while (x.length) {
    const [q, r] = divmodSmall(x, p);
    parts.push(r);
    x = q;
  }
  let s = parts[parts.length - 1].toString(radix);
  for (let i = parts.length - 2; i >= 0; i--) s += parts[i].toString(radix).padStart(k, '0');
  return s;
}

function radixPowers(radix, limitLimbs) {
  const { k, p } = chunkInfo(radix);
  const pows = [fromNumber(p)];
  const digits = [k];
  while (pows[pows.length - 1].length * 2 <= limitLimbs) {
    const last = pows[pows.length - 1];
    pows.push(sqr(last));
    digits.push(digits[digits.length - 1] * 2);
  }
  return { pows, digits };
}

export function toString(a, radix = 10) {
  if (!(radix >= 2 && radix <= 36)) throw new RangeError('radix must be in [2, 36]');
  if (a.length < thresholds.radix) return toStringSmall(a, radix);
  const { pows, digits } = radixPowers(radix, a.length);
  const rec = (x, i, pad) => {
    if (i < 0 || x.length < thresholds.radix) {
      const s = toStringSmall(x, radix);
      return pad ? s.padStart(pad, '0') : s;
    }
    if (cmp(x, pows[i]) < 0) return rec(x, i - 1, pad);
    const [q, r] = divmod(x, pows[i]);
    return rec(q, i - 1, pad ? pad - digits[i] : 0) + rec(r, i - 1, digits[i]);
  };
  return rec(a, pows.length - 1, 0);
}

function parseSmall(s, radix) {
  const { k } = chunkInfo(radix);
  let acc = [];
  let i = 0;
  const first = s.length % k || k;
  for (let end = first; end <= s.length; end += k) {
    const chunk = s.slice(i, end);
    acc = add(mulSmall(acc, radix ** chunk.length), fromNumber(parseInt(chunk, radix)));
    i = end;
  }
  return acc;
}

export function parse(s, radix = 10) {
  if (!(radix >= 2 && radix <= 36)) throw new RangeError('radix must be in [2, 36]');
  s = s.toLowerCase();
  if (s.length === 0) throw new SyntaxError('empty digit string');
  const valid = DIGITS.slice(0, radix);
  for (const ch of s) {
    if (!valid.includes(ch)) throw new SyntaxError(`invalid digit '${ch}' for radix ${radix}`);
  }
  // A digit string of length L occupies about L * log2(radix) / 16 limbs.
  const limbs = Math.ceil((s.length * Math.log2(radix)) / BITS);
  if (limbs < thresholds.radix) return parseSmall(s, radix);
  const { pows, digits } = radixPowers(radix, limbs);
  const rec = (str, i) => {
    while (i >= 0 && digits[i] >= str.length) i--;
    if (i < 0 || str.length * Math.log2(radix) < thresholds.radix * BITS) return parseSmall(str, radix);
    const cut = str.length - digits[i];
    return add(mul(rec(str.slice(0, cut), i), pows[i]), rec(str.slice(cut), i - 1));
  };
  return rec(s, pows.length - 1);
}
