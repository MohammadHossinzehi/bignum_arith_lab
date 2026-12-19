// node examples/pi.js [digits]   -> prints pi and the time it took
import { piDigits } from '../src/pi.js';

const digits = Number(process.argv[2] || 10000);
const t0 = performance.now();
const s = piDigits(digits);
const ms = performance.now() - t0;
console.log(`3.${s.slice(1)}`);
console.error(`\n${digits} digits in ${ms.toFixed(0)} ms`);
