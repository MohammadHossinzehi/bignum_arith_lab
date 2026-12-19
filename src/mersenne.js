// Lucas-Lehmer primality test for Mersenne numbers M = 2^p - 1.
//
// s_0 = 4, s_{k+1} = s_k^2 - 2 mod M; M is prime iff s_{p-2} = 0 (odd p).
// Reduction mod 2^p - 1 needs no division: since 2^p = 1 (mod M),
// x = (x mod 2^p) + (x >> p) (mod M), which is just a mask, a shift and an add.

import * as N from './nat.js';

function reduceMersenne(x, p, M) {
  while (N.bitLength(x) > p) x = N.add(N.lowBits(x, p), N.shr(x, p));
  return N.cmp(x, M) === 0 ? [] : x;
}

export function lucasLehmer(p) {
  if (p === 2) return true;
  if (p < 2 || p % 2 === 0) return false;
  for (let d = 3; d * d <= p; d += 2) if (p % d === 0) return false; // p itself must be prime
  const M = N.sub(N.shl([1], p), [1]);
  let s = [4];
  for (let i = 0; i < p - 2; i++) {
    s = reduceMersenne(N.sqr(s), p, M);
    // s^2 - 2: add M first if s^2 mod M < 2, keeping everything natural
    s = N.cmp(s, [2]) < 0 ? N.sub(N.add(s, M), [2]) : N.sub(s, [2]);
  }
  return s.length === 0;
}
