import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Int, factorial } from '../src/int.js';
import { rng } from './helpers.js';

function randBig(next, maxLimbs) {
  const limbs = next() % maxLimbs;
  let v = 0n;
  for (let i = 0; i < limbs; i++) v = (v << 16n) | BigInt(next() & 0xffff);
  return next() & 1 ? -v : v;
}

test('construction and printing', () => {
  assert.equal(Int.from('-0x_ff').toString(), '-255');
  assert.equal(Int.from('0b1011').toNumber(), 11);
  assert.equal(Int.from('+1_000_000').toString(), '1000000');
  assert.equal(Int.from(-0).isNegative(), false);
  assert.equal(Int.parse('-zz', 36).toString(), '-1295');
  assert.equal(Int.from(-123456789n).toBigInt(), -123456789n);
  assert.equal(Int.from(255).toString(16), 'ff');
  assert.throws(() => Int.from(1.5), RangeError);
  assert.throws(() => Int.from(2 ** 60), RangeError);
});

test('signed arithmetic has exactly BigInt semantics', () => {
  const next = rng(1234);
  for (let t = 0; t < 500; t++) {
    const A = randBig(next, 40);
    const B = randBig(next, 40);
    const a = Int.from(A);
    const b = Int.from(B);
    assert.equal(a.add(b).toBigInt(), A + B);
    assert.equal(a.sub(b).toBigInt(), A - B);
    assert.equal(a.mul(b).toBigInt(), A * B);
    assert.equal(a.cmp(b), A < B ? -1 : A > B ? 1 : 0);
    const k = next() % 80;
    assert.equal(a.shl(k).toBigInt(), A << BigInt(k));
    assert.equal(a.shr(k).toBigInt(), A >> BigInt(k));
    if (B !== 0n) {
      assert.equal(a.div(b).toBigInt(), A / B);
      assert.equal(a.rem(b).toBigInt(), A % B);
      const [fq, fr] = a.floorDivmod(b);
      assert.equal(fq.toBigInt() * B + fr.toBigInt(), A);
      assert.ok(fr.isZero() || fr.isNegative() === B < 0n);
    }
  }
});

test('pow, isqrt, gcd and extended gcd', () => {
  assert.equal(Int.from(-3).pow(5).toBigInt(), -243n);
  assert.equal(Int.from(-3).pow(4).toBigInt(), 81n);
  const next = rng(99);
  for (let t = 0; t < 100; t++) {
    const A = randBig(next, 30);
    const B = randBig(next, 30);
    const [g, x, y] = Int.from(A).extendedGcd(B);
    assert.equal(A * x.toBigInt() + B * y.toBigInt(), g.toBigInt());
    assert.equal(g.toBigInt(), Int.from(A).gcd(B).toBigInt());
  }
  assert.throws(() => Int.from(-4).isqrt(), RangeError);
});

test('modular inverse and modPow, including negative exponents', () => {
  const p = Int.from(2).pow(127).sub(1); // Mersenne prime
  const a = Int.from('123456789123456789123456789');
  const inv = a.modInverse(p);
  assert.equal(a.mul(inv).mod(p).toString(), '1');
  assert.equal(a.modPow(-1, p).toString(), inv.toString());
  assert.equal(a.modPow(p.sub(1), p).toString(), '1');
  assert.equal(Int.from(-5).mod(3).toString(), '1');
  assert.throws(() => Int.from(6).modInverse(9), RangeError);
});

test('factorial via product tree', () => {
  let f = 1n;
  for (let i = 2n; i <= 1000n; i++) f *= i;
  assert.equal(factorial(1000).toBigInt(), f);
  assert.equal(factorial(0).toString(), '1');
});
