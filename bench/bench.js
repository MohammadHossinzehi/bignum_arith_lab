// Times each multiplication algorithm, and division, across operand sizes.
// Use it to re-tune the crossovers in src/nat.js for your machine:
//   node bench/bench.js            (default sizes)
//   node bench/bench.js 64 256 1024
import * as N from '../src/nat.js';

const sizes = process.argv.slice(2).map(Number);
if (!sizes.length) sizes.push(16, 32, 64, 128, 256, 512, 1024, 2048, 4096);

let seed = 12345;
const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 16;
const randNat = (n) => {
  const a = Array.from({ length: n }, rand);
  a[n - 1] |= 1;
  return a;
};
const toBig = (a) => BigInt('0x' + N.toString(a, 16));

function time(fn) {
  let reps = 1;
  for (;;) {
    const t0 = performance.now();
    for (let i = 0; i < reps; i++) fn();
    const dt = performance.now() - t0;
    if (dt > 150) return (dt / reps) * 1000; // microseconds per call
    reps *= 2;
  }
}

const fmt = (us) => (us >= 1000 ? `${(us / 1000).toFixed(2)} ms` : `${us.toFixed(1)} us`).padStart(10);
const algos = [
  ['schoolbook', N.schoolbook, 4096],
  ['karatsuba', N.karatsuba, Infinity],
  ['toom3', N.toom3, Infinity],
  ['ntt', N.nttMul, Infinity],
  ['mul (auto)', N.mul, Infinity],
];

console.log(`limbs  bits    ${algos.map(([n]) => n.padStart(10)).join(' ')}   BigInt *   divmod 2n/n`);
for (const n of sizes) {
  const a = randNat(n);
  const b = randNat(n);
  const cols = algos.map(([, f, max]) => (n <= max ? fmt(time(() => f(a, b))) : '-'.padStart(10)));
  const A = toBig(a);
  const B = toBig(b);
  const big = fmt(time(() => A * B));
  const p = N.mul(a, b);
  const div = fmt(time(() => N.divmod(p, b)));
  console.log(`${String(n).padStart(5)}  ${String(n * 16).padStart(6)}  ${cols.join(' ')} ${big}   ${div}`);
}
