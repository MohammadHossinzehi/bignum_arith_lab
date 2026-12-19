import { test } from 'node:test';
import assert from 'node:assert/strict';
import { piDigits } from '../src/pi.js';
import { lucasLehmer } from '../src/mersenne.js';

// Independent oracle: Machin's formula pi = 16 atan(1/5) - 4 atan(1/239) in
// BigInt fixed point. A different series and a different arithmetic library.
function machin(digits) {
  const guard = 20n;
  const scale = 10n ** (BigInt(digits) + guard);
  const atanInv = (x) => {
    let sum = 0n;
    let term = scale / x;
    const x2 = x * x;
    for (let k = 1n, sign = 1n; term !== 0n; k += 2n, sign = -sign) {
      sum += (sign * term) / k;
      term /= x2;
    }
    return sum;
  };
  const pi = 16n * atanInv(5n) - 4n * atanInv(239n);
  return pi.toString().slice(0, digits + 1);
}

test('Chudnovsky pi agrees with an independent Machin computation', () => {
  for (const d of [1, 50, 1000, 4000]) assert.equal(piDigits(d), machin(d), `${d} digits`);
  assert.equal(piDigits(30), '3141592653589793238462643383279');
});

test('Lucas-Lehmer finds exactly the Mersenne prime exponents below 1300', () => {
  const found = [];
  for (let p = 2; p < 1300; p++) if (lucasLehmer(p)) found.push(p);
  assert.deepEqual(found, [2, 3, 5, 7, 13, 17, 19, 31, 61, 89, 107, 127, 521, 607, 1279]);
});
