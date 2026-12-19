import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../src/nat.js';
import { rng, toBig, fromBig, randNat, withThresholds } from './helpers.js';

const eqBig = (nat, big, msg) => assert.equal(toBig(nat), big, msg);

test('representation invariants: trimmed, zero is empty', () => {
  assert.deepEqual(N.fromNumber(0), []);
  assert.deepEqual(N.sub([5, 1], [5, 1]), []);
  assert.deepEqual(N.add([0xffff, 0xffff], [1]), [0, 0, 1]);
  assert.equal(N.toNumber(N.fromNumber(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
  assert.throws(() => N.sub([1], [2]), RangeError);
  assert.throws(() => N.fromNumber(-1), RangeError);
});

test('add, sub, compare and shifts match BigInt', () => {
  const next = rng(11);
  for (let t = 0; t < 300; t++) {
    const a = randNat(next, next() % 30);
    const b = randNat(next, next() % 30);
    const A = toBig(a);
    const B = toBig(b);
    eqBig(N.add(a, b), A + B);
    if (A >= B) eqBig(N.sub(a, b), A - B);
    assert.equal(N.cmp(a, b), A < B ? -1 : A > B ? 1 : 0);
    const s = next() % 100;
    eqBig(N.shl(a, s), A << BigInt(s));
    eqBig(N.shr(a, s), A >> BigInt(s));
    eqBig(N.lowBits(a, s), A & ((1n << BigInt(s)) - 1n));
    assert.equal(N.bitLength(a), A.toString(2).length - (A === 0n ? 1 : 0));
  }
});

test('small operand multiply and divide', () => {
  const next = rng(12);
  for (let t = 0; t < 200; t++) {
    const a = randNat(next, next() % 25);
    const m = next() >>> 0;
    const d = 1 + (next() % 2 ** 30) * 64;
    eqBig(N.mulSmall(a, m), toBig(a) * BigInt(m));
    const [q, r] = N.divmodSmall(a, d);
    eqBig(q, toBig(a) / BigInt(d));
    assert.equal(BigInt(r), toBig(a) % BigInt(d));
  }
});

const ALGOS = { schoolbook: N.schoolbook, karatsuba: N.karatsuba, toom3: N.toom3, nttMul: N.nttMul, mulUnbalanced: N.mulUnbalanced, mul: N.mul };

for (const [name, f] of Object.entries(ALGOS)) {
  test(`${name} matches BigInt on balanced, unbalanced and adversarial operands`, () => {
    const next = rng(name.length * 977);
    const sizes = [[1, 1], [2, 1], [5, 5], [17, 16], [41, 40], [100, 3], [160, 155], [333, 200], [700, 650]];
    for (const [la, lb] of sizes) {
      for (let t = 0; t < 3; t++) {
        const a = randNat(next, la);
        const b = randNat(next, lb);
        eqBig(f(a, b), toBig(a) * toBig(b), `${name} ${la}x${lb}`);
      }
    }
  });
}

test('deep recursion: tiny thresholds force every algorithm to call every other', () => {
  withThresholds({ karatsuba: 2, toom3: 5, ntt: 400 }, () => {
    const next = rng(99);
    for (let t = 0; t < 60; t++) {
      const a = randNat(next, 1 + (next() % 300));
      const b = randNat(next, 1 + (next() % 300));
      eqBig(N.mul(a, b), toBig(a) * toBig(b));
      eqBig(N.toom3(a, b), toBig(a) * toBig(b));
      eqBig(N.sqr(a), toBig(a) ** 2n);
    }
  });
});

test('squaring paths agree with multiplication', () => {
  const next = rng(5);
  for (const n of [1, 3, 39, 40, 120, 151, 600, 1500]) {
    const a = randNat(next, n);
    eqBig(N.sqrSchoolbook(a), toBig(a) ** 2n);
    eqBig(N.sqr(a), toBig(a) ** 2n);
  }
});

test('NTT on large operands (above the default crossover)', () => {
  const next = rng(77);
  const a = randNat(next, 6000);
  const b = randNat(next, 4500);
  eqBig(N.nttMul(a, b), toBig(a) * toBig(b));
  const ones = new Array(3000).fill(0xffff); // worst case convolution coefficients
  eqBig(N.nttMul(ones, ones), toBig(ones) ** 2n);
});

test('pow', () => {
  eqBig(N.pow([3], 0), 1n);
  eqBig(N.pow([3], 1000), 3n ** 1000n);
  eqBig(N.pow(fromBig(123456789012345678901234567890n), 37), 123456789012345678901234567890n ** 37n);
});

function checkDiv(div, a, b, label) {
  const [q, r] = div(a, b);
  eqBig(q, toBig(a) / toBig(b), `${label} quotient`);
  eqBig(r, toBig(a) % toBig(b), `${label} remainder`);
}

test('Knuth Algorithm D, including the rare add back step', () => {
  const next = rng(21);
  for (let t = 0; t < 400; t++) {
    const lb = 1 + (next() % 12);
    const a = randNat(next, lb + (next() % 12));
    const b = randNat(next, lb);
    checkDiv(N.divmodKnuth, a, b, 'knuth');
  }
  // Classic add back trigger (Hacker's Delight test vector scaled to 16 bits).
  checkDiv(N.divmodKnuth, [0, 0, 0x8000, 0x7fff], [1, 0, 0x8000], 'addback');
  checkDiv(N.divmodKnuth, [0, 0xfffe, 0, 0x8000], [0xffff, 0, 0x8000], 'addback2');
  assert.throws(() => N.divmod([1], []), RangeError);
});

test('Burnikel-Ziegler recursive division matches BigInt', () => {
  const next = rng(31);
  for (const [la, lb] of [[120, 60], [400, 150], [1000, 333], [1500, 1499], [2400, 700], [3000, 51]]) {
    for (let t = 0; t < 3; t++) checkDiv(N.divmodBurnikel, randNat(next, la), randNat(next, lb), `bz ${la}/${lb}`);
  }
  withThresholds({ burnikel: 3, karatsuba: 4, toom3: 9 }, () => {
    for (let t = 0; t < 80; t++) {
      const lb = 2 + (next() % 70);
      checkDiv(N.divmod, randNat(next, lb + (next() % 90)), randNat(next, lb), 'bz forced');
    }
  });
});

test('isqrt is the floor square root', () => {
  const next = rng(41);
  for (let t = 0; t < 100; t++) {
    const a = randNat(next, next() % 80);
    const s = toBig(N.isqrt(a));
    const A = toBig(a);
    assert.ok(s * s <= A && (s + 1n) * (s + 1n) > A);
  }
  // perfect squares and their neighbours
  const x = 0xfedcba9876543210fedcban;
  eqBig(N.isqrt(fromBig(x * x)), x);
  eqBig(N.isqrt(fromBig(x * x - 1n)), x - 1n);
});

test('gcd: Euclid and binary agree with BigInt Euclid', () => {
  const g = (a, b) => (b ? g(b, a % b) : a);
  const next = rng(51);
  for (let t = 0; t < 120; t++) {
    const c = randNat(next, 1 + (next() % 6));
    const a = N.mul(randNat(next, next() % 20), c);
    const b = N.mul(randNat(next, next() % 20), c);
    const G = g(toBig(a), toBig(b));
    eqBig(N.gcdEuclid(a, b), G);
    eqBig(N.gcdBinary(a, b), G);
  }
});

test('Montgomery modPow (odd moduli) and plain modPow (even moduli)', () => {
  const ref = (b, e, m) => {
    let r = 1n % m;
    b %= m;
    for (; e > 0n; e >>= 1n) {
      if (e & 1n) r = (r * b) % m;
      b = (b * b) % m;
    }
    return r;
  };
  const next = rng(61);
  for (let t = 0; t < 80; t++) {
    const a = randNat(next, next() % 50);
    const e = randNat(next, next() % 12);
    const m = randNat(next, 1 + (next() % 50));
    eqBig(N.modPow(a, e, m), ref(toBig(a), toBig(e), toBig(m)));
  }
  // Fermat: a^(p-1) = 1 mod p for the Mersenne prime 2^521 - 1
  const p = N.sub(N.shl([1], 521), [1]);
  eqBig(N.modPow([12345], N.sub(p, [1]), p), 1n);
  eqBig(N.modPow([7], [], [10]), 1n);
  eqBig(N.modPow([7], [5], [1]), 0n);
});

test('radix conversion round trips for every radix, small and divide and conquer', () => {
  const next = rng(71);
  for (const limbs of [0, 1, 5, 59, 60, 200, 900]) {
    const a = randNat(next, limbs);
    const A = toBig(a);
    for (const radix of [2, 3, 7, 10, 16, 36]) {
      const s = N.toString(a, radix);
      assert.equal(s, A.toString(radix), `toString ${limbs} limbs radix ${radix}`);
      eqBig(N.parse(s, radix), A, `parse ${limbs} limbs radix ${radix}`);
    }
  }
  // numbers with many zero digits stress the padding in the recursion
  const big = 10n ** 5000n + 7n;
  assert.equal(N.toString(fromBig(big)), big.toString());
  eqBig(N.parse('000' + big.toString()), big);
  assert.throws(() => N.parse('12a'), SyntaxError);
  assert.throws(() => N.parse(''), SyntaxError);
});

test('nttMul refuses operands beyond the transform length the primes support', () => {
  const big = new Array(N.NTT_MAX_LIMBS / 2 + 1).fill(1);
  assert.throws(() => N.nttMul(big, big), RangeError);
});
