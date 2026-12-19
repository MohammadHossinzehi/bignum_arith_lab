# bignum_arith_lab

Arbitrary precision integer arithmetic built from first principles in zero dependency JavaScript: schoolbook, Karatsuba, Toom 3 and NTT multiplication behind a tuned dispatcher, Knuth's Algorithm D and Burnikel Ziegler recursive division, Montgomery modular exponentiation, Newton square roots and divide and conquer radix conversion. Every operation is fuzz tested against JavaScript's native `BigInt`.

On top of the kernel sit a signed `Int` class, a Chudnovsky π calculator, a Lucas Lehmer Mersenne prime tester and a small exact calculator CLI.

```
$ node examples/pi.js 20000 | tail -c 40
0490755178
20000 digits in 855 ms

$ node bin/bigcalc.js "modpow(3, 10^50, 2^89 - 1)"
352300013434542070404418501
```

## Why build this when `BigInt` exists?

`BigInt` is a black box. This project opens it up. Each algorithm a production bignum library uses (GMP, CPython's `longobject.c`, V8's `bigint/`) is written here in readable form, next to the reason it exists. They are wired together the way real libraries do it, so they hand work to each other at measured crossover points. Native `BigInt` then acts as a perfect oracle for testing: any wrong carry, any bad quotient digit shows up straight away.

It is meant to be read as much as run. Use it to learn how fast multiplication really works, as a reference when you write a bignum in a language that has none, or as a base for experiments (try a new crossover, a new evaluation point set, a different NTT prime pair).

## Quick start

Requires Node 18 or newer. There is nothing to install.

```bash
git clone https://github.com/MohammadHossinzehi/bignum_arith_lab
cd bignum_arith_lab
npm test                        # 28 test groups, a few seconds
node examples/pi.js 10000       # 10,000 digits of pi
node examples/mersenne.js 2300  # Mersenne prime exponents up to 2300
node bench/bench.js             # timing table for every algorithm
node bin/bigcalc.js "100!" "isqrt(2 * 10^100)" "gcd(2^60 - 1, 2^45 - 1)"
```

As a library:

```js
import { Int, factorial, nat } from './src/index.js';

const p = Int.from(2).pow(127).sub(1);           // Mersenne prime M127
const a = Int.from('0xdeadbeefcafebabe1234');
a.modInverse(p).mul(a).mod(p).toString();         // '1'
a.modPow(p.sub(1), p).toString();                 // '1'  (Fermat)
Int.from(-7).divmod(2).map(String);               // ['-3', '-1']  BigInt semantics
Int.from(-7).floorDivmod(2).map(String);          // ['-4', '1']   Python semantics
factorial(1000).toString().length;                // 2568

// The raw kernel works on little endian arrays of 16 bit limbs:
nat.toString(nat.toom3(nat.parse('123456789'), nat.parse('987654321')));
```

## What is inside

| Area | Algorithms | File |
| --- | --- | --- |
| Representation | little endian `Array` of 16 bit limbs, trimmed, zero is `[]` | `src/nat.js` |
| Multiplication | schoolbook, half cost schoolbook squaring, Karatsuba, Toom 3 (Bodrato points and interpolation), two prime NTT with Garner CRT, blocked unbalanced multiply, dispatcher | `src/nat.js` |
| Division | single limb, Knuth Algorithm D (with the add back step), Burnikel Ziegler 2n/1n and 3n/2n recursion | `src/nat.js` |
| Number theory | Euclid and Stein binary gcd, extended gcd, modular inverse, Montgomery REDC with a 4 bit fixed window exponent | `src/nat.js`, `src/int.js` |
| Roots and powers | Newton integer square root, binary powering, product tree factorial | `src/nat.js`, `src/int.js` |
| Radix conversion | radix 2 to 36 both ways, chunked for small numbers, divide and conquer by repeated squared powers for large ones | `src/nat.js` |
| Signed integers | `Int` class with exactly BigInt's `/`, `%` and `>>` semantics, plus floor division | `src/int.js` |
| Applications | Chudnovsky π with binary splitting, Lucas Lehmer with division free reduction mod 2^p − 1, expression calculator | `src/pi.js`, `src/mersenne.js`, `bin/bigcalc.js` |

## Design notes

**16 bit limbs.** JavaScript numbers are doubles, exact up to 2^53. With 16 bit limbs the product of two limbs plus two carries is at most (2^16 − 1)^2 + 2(2^16 − 1) = 2^32 − 1. So every inner loop can use `& 0xffff` and `>>> 16` and never touch floating point division. Knuth's quotient estimate divides a 32 bit number by a 16 bit one, which is also exact. Wider limbs (26 bits, as some JS libraries use) mean fewer limbs but need `Math.floor` and `%` in the hot loops. I picked the simpler invariant that is easier to check.

**One dispatcher, mutual recursion.** `karatsuba`, `toom3` and `mulUnbalanced` never call themselves. They call `mul`, and `mul` picks the best algorithm for each sub product by its size. That is how GMP is laid out too. A Toom 3 product of 3,000 limbs splits into Karatsuba products, which split into schoolbook ones. The crossovers live in an exported, mutable `thresholds` object, so the test suite can set them to tiny values and push 300 limb operands through every path many levels deep.

**Toom 3 the Bodrato way.** It evaluates at {0, 1, −1, −2, ∞} and interpolates with Marco Bodrato's sequence: two exact divisions (by 3 and by 2), one shift and a few additions. Points at −1 and −2 make intermediate values negative, so the module has a tiny signed wrapper `{s, m}` for that one routine. The wrapper also asserts that every division is exact and every final coefficient is non negative. That turns a silent interpolation bug into a loud one.

**An NTT with no BigInt and no 128 bit tricks.** The two primes 23068673 = 11·2^21 + 1 and 7340033 = 7·2^20 + 1 are both below 2^26. So `a * b % p` is exact in plain double arithmetic. Limbs are split into bytes before the transform. A convolution coefficient is then at most len·255², which stays below P1·P2 ≈ 2^47 for every transform length the primes support (2^20 bytes). Garner's CRT rebuilds the exact coefficient with no rounding analysis needed. Operands too big for one transform fall back to Toom 3, whose sub products fit again.

**Division that keeps up with multiplication.** Algorithm D costs O(n²). Burnikel Ziegler turns a 2n by n division into two 3n/2n steps. Each step is one half size recursive division plus one half size multiplication, so division costs O(M(n) log n) and gains from Karatsuba and Toom automatically. The wrapper normalises the divisor to exactly j·2^k limbs with the top bit set, so the recursion always halves cleanly. The saturated quotient case in `div3n2n` (A1 ≥ B1) is handled exactly as in the paper.

**Montgomery multiplication.** For odd moduli, `modPow` works in Montgomery form. REDC runs limb by limb, and −m⁻¹ mod 2^16 comes from four Newton Hensel lifting steps with `Math.imul`. Even moduli use plain reduction with the same 4 bit window.

**Structure beats generality.** The Lucas Lehmer test never divides. Since 2^p ≡ 1 (mod 2^p − 1), reducing is `(x & M) + (x >> p)`. This is the same idea GIMPS uses, here without the FFT.

## Testing

`npm test` runs Node's built in test runner over four files:

* **Every multiplication algorithm** is tested by itself against `BigInt` on balanced, unbalanced and adversarial operands. Inputs include all ones limbs (the worst case for carries and for NTT coefficient size), sparse limbs, half saturated numbers and exact powers of two.
* **Forced deep recursion**: the thresholds are lowered to `karatsuba: 2, toom3: 5, ntt: 400`, so mixed size products recurse through every algorithm.
* **Division**: 400 random Algorithm D cases, plus two hand found vectors that are proven to trigger the rare "add back" correction (probability about 2/65536 per digit). Burnikel Ziegler runs both at default thresholds up to 3,000 limb dividends and with thresholds forced down to 3 limbs.
* **Signed semantics**: 500 random cases check `Int` against BigInt's `+ - * / % << >>` exactly, including negative zero handling and flooring right shifts.
* **Independent oracles**: Chudnovsky π (this library) is compared to Machin's formula (`BigInt`, a different series) at 4,000 digits. Lucas Lehmer must find exactly the 15 Mersenne prime exponents below 1300.
* **Radix conversion** round trips in radix 2, 3, 7, 10, 16 and 36 on both sides of the divide and conquer threshold, including 10^5000 + 7, whose long runs of zeros test the padding logic.

All random inputs come from a seeded generator, so any failure can be reproduced.

## Performance

`node bench/bench.js` on Node 22 (one core, microseconds or milliseconds per n×n limb product):

| limbs | bits | schoolbook | Karatsuba | Toom 3 | NTT | `mul` (auto) | native `BigInt` |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 64 | 1,024 | 21 µs | 19 µs | 19 µs | 135 µs | 18 µs | 0.2 µs |
| 512 | 8,192 | 1.44 ms | 0.52 ms | 0.53 ms | 2.0 ms | 0.50 ms | 7 µs |
| 4,096 | 65,536 | 96 ms | 12.6 ms | 13.0 ms | 19 ms | 12.8 ms | 0.2 ms |
| 16,384 | 262,144 | n/a | 138 ms | 192 ms | 87 ms | 83 ms | 1.25 ms |

The asymptotics show up just as theory says: schoolbook grows 4x per doubling, Karatsuba about 3x, and the NTT about 2x. The default crossovers (Karatsuba at 40 limbs, Toom 3 at 150, NTT at 8,000) come from runs like this one. Change `thresholds` and rerun to tune for your machine.

To be honest about the numbers: native `BigInt` is 50 to 100 times faster. V8 uses 64 bit limbs in C++ with hardware carry, and that is a gap no pure JS library closes. The aim here is clarity and correctness at the right asymptotic cost, not beating the engine.

## Possible extensions

* Precision doubling Newton reciprocal, for division in O(M(n)) and a faster `isqrt`
* Schönhage Strassen, or a three prime NTT on 16 bit digits to halve the transform length
* Lehmer or half gcd, to bring gcd below O(n²)
* Sliding window exponentiation and Barrett reduction, to compare with Montgomery

## References

* D. E. Knuth, *The Art of Computer Programming, Vol. 2*, §4.3.1 (Algorithm D) and §4.3.3
* M. Bodrato, "Towards Optimal Toom Cook Multiplication for Univariate and Multivariate Polynomials in Characteristic 2 and 0", WAIFI 2007
* C. Burnikel and J. Ziegler, "Fast Recursive Division", Max Planck Institut für Informatik research report, 1998
* P. L. Montgomery, "Modular Multiplication Without Trial Division", Math. Comp. 44, 1985
* R. P. Brent and P. Zimmermann, *Modern Computer Arithmetic*, Cambridge, 2010

## License

MIT
