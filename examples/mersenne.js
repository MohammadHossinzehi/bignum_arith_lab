// node examples/mersenne.js [maxExponent]   -> Mersenne prime exponents up to the bound
import { lucasLehmer } from '../src/mersenne.js';

const max = Number(process.argv[2] || 2300);
const t0 = performance.now();
for (let p = 2; p <= max; p++) {
  if (lucasLehmer(p)) console.log(`2^${p} - 1 is prime  (${Math.ceil(p * Math.log10(2))} digits)`);
}
console.error(`searched p <= ${max} in ${(performance.now() - t0).toFixed(0)} ms`);
