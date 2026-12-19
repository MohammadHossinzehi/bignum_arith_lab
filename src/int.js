// Signed arbitrary precision integers on top of the natural number kernel.
// The semantics deliberately mirror JavaScript's BigInt (truncating division,
// remainder takes the dividend's sign, >> floors) so BigInt is a drop in test
// oracle.

import * as N from './nat.js';

export class Int {
  // neg: boolean, mag: trimmed natural. Zero is never negative.
  constructor(neg, mag) {
    this.mag = mag;
    this.neg = mag.length === 0 ? false : neg;
    Object.freeze(this);
  }

  static from(v) {
    if (v instanceof Int) return v;
    if (typeof v === 'bigint') {
      const neg = v < 0n;
      const hex = (neg ? -v : v).toString(16);
      return new Int(neg, N.parse(hex, 16));
    }
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v)) throw new RangeError(`not a safe integer: ${v}`);
      return new Int(v < 0, N.fromNumber(Math.abs(v)));
    }
    if (typeof v === 'string') return Int.parse(v);
    throw new TypeError(`cannot convert ${typeof v} to Int`);
  }

  // Accepts an optional sign and 0x / 0o / 0b prefixes when radix is 10,
  // and ignores underscores used as digit separators.
  static parse(s, radix = 10) {
    let str = s.trim().replace(/_/g, '');
    let neg = false;
    if (str[0] === '-' || str[0] === '+') {
      neg = str[0] === '-';
      str = str.slice(1);
    }
    if (radix === 10 && /^0[xob]/i.test(str)) {
      radix = { x: 16, o: 8, b: 2 }[str[1].toLowerCase()];
      str = str.slice(2);
    }
    return new Int(neg, N.parse(str, radix));
  }

  static get ZERO() {
    return ZERO;
  }
  static get ONE() {
    return ONE;
  }

  isZero() {
    return this.mag.length === 0;
  }
  isNegative() {
    return this.neg;
  }
  isOdd() {
    return this.mag.length > 0 && (this.mag[0] & 1) === 1;
  }
  sign() {
    return this.isZero() ? 0 : this.neg ? -1 : 1;
  }
  negate() {
    return new Int(!this.neg, this.mag);
  }
  abs() {
    return this.neg ? new Int(false, this.mag) : this;
  }
  bitLength() {
    return N.bitLength(this.mag);
  }

  cmp(o) {
    o = Int.from(o);
    if (this.neg !== o.neg) return this.neg ? -1 : 1;
    const c = N.cmp(this.mag, o.mag);
    return this.neg ? -c : c;
  }
  eq(o) {
    return this.cmp(o) === 0;
  }
  lt(o) {
    return this.cmp(o) < 0;
  }

  add(o) {
    o = Int.from(o);
    if (this.neg === o.neg) return new Int(this.neg, N.add(this.mag, o.mag));
    const c = N.cmp(this.mag, o.mag);
    if (c === 0) return ZERO;
    return c > 0 ? new Int(this.neg, N.sub(this.mag, o.mag)) : new Int(o.neg, N.sub(o.mag, this.mag));
  }
  sub(o) {
    return this.add(Int.from(o).negate());
  }
  mul(o) {
    o = Int.from(o);
    return new Int(this.neg !== o.neg, N.mul(this.mag, o.mag));
  }
  square() {
    return new Int(false, N.sqr(this.mag));
  }
  pow(e) {
    return new Int(this.neg && e % 2 === 1, N.pow(this.mag, e));
  }

  // Truncating division, like BigInt's / and %.
  divmod(o) {
    o = Int.from(o);
    const [q, r] = N.divmod(this.mag, o.mag);
    return [new Int(this.neg !== o.neg, q), new Int(this.neg, r)];
  }
  div(o) {
    return this.divmod(o)[0];
  }
  rem(o) {
    return this.divmod(o)[1];
  }

  // Floor division: remainder takes the divisor's sign (Python's // and %).
  floorDivmod(o) {
    o = Int.from(o);
    let [q, r] = this.divmod(o);
    if (!r.isZero() && r.neg !== o.neg) {
      q = q.sub(ONE);
      r = r.add(o);
    }
    return [q, r];
  }

  // Least non negative residue modulo a positive m.
  mod(m) {
    m = Int.from(m);
    if (m.sign() <= 0) throw new RangeError('modulus must be positive');
    const r = this.rem(m);
    return r.neg ? r.add(m) : r;
  }

  shl(k) {
    if (k < 0) return this.shr(-k);
    return new Int(this.neg, N.shl(this.mag, k));
  }
  // Arithmetic (flooring) shift, like BigInt's >>.
  shr(k) {
    if (k < 0) return this.shl(-k);
    if (!this.neg) return new Int(false, N.shr(this.mag, k));
    // floor(-m / 2^k) = -ceil(m / 2^k) = -(((m - 1) >> k) + 1)
    return new Int(true, N.add(N.shr(N.sub(this.mag, [1]), k), [1]));
  }

  gcd(o) {
    return new Int(false, N.gcd(this.mag, Int.from(o).mag));
  }

  // Returns [g, x, y] with a*x + b*y = g = gcd(a, b) >= 0.
  extendedGcd(o) {
    o = Int.from(o);
    let [r0, r1] = [this.abs(), o.abs()];
    let [s0, s1] = [ONE, ZERO];
    let [t0, t1] = [ZERO, ONE];
    while (!r1.isZero()) {
      const [q, r] = r0.divmod(r1);
      [r0, r1] = [r1, r];
      [s0, s1] = [s1, s0.sub(q.mul(s1))];
      [t0, t1] = [t1, t0.sub(q.mul(t1))];
    }
    return [r0, this.neg ? s0.negate() : s0, o.neg ? t0.negate() : t0];
  }

  modInverse(m) {
    m = Int.from(m);
    const [g, x] = this.mod(m).extendedGcd(m);
    if (!g.eq(ONE)) throw new RangeError('not invertible: gcd(a, m) != 1');
    return x.mod(m);
  }

  modPow(e, m) {
    e = Int.from(e);
    m = Int.from(m);
    if (m.sign() <= 0) throw new RangeError('modulus must be positive');
    if (e.neg) return this.modInverse(m).modPow(e.negate(), m);
    return new Int(false, N.modPow(this.mod(m).mag, e.mag, m.mag));
  }

  isqrt() {
    if (this.neg) throw new RangeError('square root of a negative number');
    return new Int(false, N.isqrt(this.mag));
  }

  toString(radix = 10) {
    return (this.neg ? '-' : '') + N.toString(this.mag, radix);
  }
  toBigInt() {
    const v = BigInt('0x' + N.toString(this.mag, 16));
    return this.neg ? -v : v;
  }
  toNumber() {
    const x = N.toNumber(this.mag);
    return this.neg ? -x : x;
  }
  [Symbol.for('nodejs.util.inspect.custom')]() {
    return `Int(${this.toString()})`;
  }
}

const ZERO = new Int(false, []);
const ONE = new Int(false, [1]);

export function factorial(n) {
  // Product tree: balanced multiplications keep the fast algorithms busy.
  const prod = (lo, hi) => {
    if (hi - lo < 8) {
      let r = [1];
      for (let i = lo; i <= hi; i++) r = N.mulSmall(r, i);
      return r;
    }
    const mid = Math.floor((lo + hi) / 2);
    return N.mul(prod(lo, mid), prod(mid + 1, hi));
  };
  return new Int(false, n < 2 ? [1] : prod(2, n));
}
