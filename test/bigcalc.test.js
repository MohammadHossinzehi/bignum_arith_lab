import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../bin/bigcalc.js';

test('calculator precedence, associativity and functions', () => {
  const ev = (s) => evaluate(s).toString();
  assert.equal(ev('1 + 2 * 3'), '7');
  assert.equal(ev('2^3^2'), '512');
  assert.equal(ev('-2^2'), '-4');
  assert.equal(ev('(1 + 2) * -3'), '-9');
  assert.equal(ev('-7 / 2'), '-3');
  assert.equal(ev('-7 % 2'), '-1');
  assert.equal(ev('5!'), '120');
  assert.equal(ev('3!!'), '720');
  assert.equal(ev('2^127 - 1'), (2n ** 127n - 1n).toString());
  assert.equal(ev('isqrt(10^40)'), (10n ** 20n).toString());
  assert.equal(ev('gcd(2^40, 6^20)'), (2n ** 20n).toString());
  assert.equal(ev('modpow(2, 0x10, 1000)'), '536');
  assert.equal(ev('modinv(3, 7)'), '5');
  assert.equal(ev('bits(255)'), '8');
  assert.throws(() => evaluate('1 +'), SyntaxError);
  assert.throws(() => evaluate('foo(1)'), SyntaxError);
  assert.throws(() => evaluate('(1'), SyntaxError);
});
