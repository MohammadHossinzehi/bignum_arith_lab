// Digits of pi by the Chudnovsky series with binary splitting.
//
//   1/pi = 12 * sum_k (-1)^k (6k)! (13591409 + 545140134 k) / ((3k)! (k!)^3 640320^(3k + 3/2))
//
// Binary splitting turns the series into a product tree of P, Q, T
// integers, so nearly all the work is a few huge balanced multiplications:
// exactly the regime where Toom-3 and the NTT pay off.

import { Int } from './int.js';

const C3_OVER_24 = Int.from('10939058860032000'); // 640320^3 / 24
const A = Int.from(13591409);
const B = Int.from(545140134);

function split(a, b) {
  if (b - a === 1) {
    if (a === 0) return [Int.ONE, Int.ONE, A];
    const P = Int.from(6 * a - 5).mul(2 * a - 1).mul(6 * a - 1);
    const Q = Int.from(a).pow(3).mul(C3_OVER_24);
    let T = P.mul(A.add(B.mul(a)));
    if (a & 1) T = T.negate();
    return [P, Q, T];
  }
  const m = (a + b) >> 1;
  const [Pam, Qam, Tam] = split(a, m);
  const [Pmb, Qmb, Tmb] = split(m, b);
  return [Pam.mul(Pmb), Qam.mul(Qmb), Qmb.mul(Tam).add(Pam.mul(Tmb))];
}

// Returns the string "3141592653..." holding `digits` decimal digits after
// the leading 3 (so digits + 1 characters), truncated, not rounded.
export function piDigits(digits) {
  const guard = 10;
  const prec = digits + guard;
  const terms = Math.floor(prec / 14.181647462725477) + 2; // ~14.18 digits per term
  const [, Q, T] = split(0, terms);
  const one = Int.from(10).pow(prec);
  const sqrtC = Int.from(10005).mul(one.square()).isqrt();
  const pi = Q.mul(426880).mul(sqrtC).div(T);
  return pi.toString().slice(0, digits + 1);
}
