import * as N from '../src/nat.js';

// xorshift128+ style deterministic generator so failures reproduce.
export function rng(seed = 0x9e3779b9) {
  let s0 = seed >>> 0 || 1;
  let s1 = (seed * 2654435761) >>> 0 || 2;
  return () => {
    let x = s0;
    const y = s1;
    s0 = y;
    x ^= x << 11;
    x ^= x >>> 8;
    s1 = (x ^ y ^ (y >>> 19)) >>> 0;
    return s1;
  };
}

export const toBig = (a) => (a.length ? BigInt('0x' + N.toString(a, 16)) : 0n);
export const fromBig = (v) => N.parse(v.toString(16), 16);

// Random natural with exactly `limbs` limbs, mixing in adversarial shapes:
// all ones limbs, sparse limbs and long runs of zeros stress carries and the
// quotient digit corrections in division.
export function randNat(next, limbs) {
  if (limbs === 0) return [];
  const shape = next() % 6;
  const a = new Array(limbs);
  for (let i = 0; i < limbs; i++) {
    const r = next() & 0xffff;
    if (shape === 0) a[i] = 0xffff;
    else if (shape === 1) a[i] = r % 7 === 0 ? r : 0;
    else if (shape === 2) a[i] = i < limbs / 2 ? 0xffff : r;
    else if (shape === 3) a[i] = i === limbs - 1 ? 0x8000 : 0;
    else a[i] = r;
  }
  if (a[limbs - 1] === 0) a[limbs - 1] = 1 + (next() % 0xffff);
  return a;
}

export function withThresholds(over, fn) {
  const saved = { ...N.thresholds };
  Object.assign(N.thresholds, over);
  try {
    return fn();
  } finally {
    Object.assign(N.thresholds, saved);
  }
}
