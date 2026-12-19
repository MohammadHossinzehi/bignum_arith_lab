#!/usr/bin/env node
// A tiny exact integer calculator built on the library.
//
//   node bin/bigcalc.js "2^127 - 1"
//   node bin/bigcalc.js "100!" "isqrt(10^101)" "modpow(3, 10^50, 2^89 - 1)"
//
// Grammar (precedence low to high):
//   expr   := term (('+' | '-') term)*
//   term   := unary (('*' | '/' | '%') unary)*        / truncates, % is remainder
//   unary  := '-' unary | power
//   power  := postfix ('^' unary)?                    right associative
//   postfix:= atom '!'*
//   atom   := integer | '(' expr ')' | name '(' expr (',' expr)* ')'
// Functions: isqrt, gcd, modpow, modinv, bits, abs.
import { Int, factorial } from '../src/int.js';

const FUNCS = {
  isqrt: (a) => a.isqrt(),
  gcd: (a, b) => a.gcd(b),
  modpow: (a, e, m) => a.modPow(e, m),
  modinv: (a, m) => a.modInverse(m),
  bits: (a) => Int.from(a.bitLength()),
  abs: (a) => a.abs(),
};

export function evaluate(src) {
  const tokens = src.match(/0[xob][0-9a-f_]+|\d[\d_]*|[a-z]+|\S/gi) || [];
  let i = 0;
  const peek = () => tokens[i];
  const take = (t) => {
    if (t !== undefined && tokens[i] !== t) throw new SyntaxError(`expected '${t}' but found '${tokens[i] ?? 'end'}'`);
    return tokens[i++];
  };
  const expr = () => {
    let v = term();
    while (peek() === '+' || peek() === '-') v = take() === '+' ? v.add(term()) : v.sub(term());
    return v;
  };
  const term = () => {
    let v = unary();
    while (['*', '/', '%'].includes(peek())) {
      const op = take();
      const r = unary();
      v = op === '*' ? v.mul(r) : op === '/' ? v.div(r) : v.rem(r);
    }
    return v;
  };
  const unary = () => (peek() === '-' ? (take(), unary().negate()) : power());
  const power = () => {
    const base = postfix();
    if (peek() !== '^') return base;
    take();
    const e = unary();
    if (e.isNegative() || e.bitLength() > 40) throw new RangeError('exponent must be a small non negative integer');
    return base.pow(e.toNumber());
  };
  const postfix = () => {
    let v = atom();
    while (peek() === '!') {
      take();
      if (v.isNegative() || v.bitLength() > 24) throw new RangeError('factorial argument out of range');
      v = factorial(v.toNumber());
    }
    return v;
  };
  const atom = () => {
    const t = peek();
    if (t === undefined) throw new SyntaxError('unexpected end of input');
    if (t === '(') {
      take('(');
      const v = expr();
      take(')');
      return v;
    }
    if (/^\d|^0[xob]/i.test(t)) return Int.from(take());
    if (/^[a-z]+$/i.test(t)) {
      const f = FUNCS[take().toLowerCase()];
      if (!f) throw new SyntaxError(`unknown function '${t}'`);
      take('(');
      const args = [expr()];
      while (peek() === ',') {
        take(',');
        args.push(expr());
      }
      take(')');
      if (args.length !== f.length) throw new SyntaxError(`${t} takes ${f.length} argument(s)`);
      return f(...args);
    }
    throw new SyntaxError(`unexpected '${t}'`);
  };
  const v = expr();
  if (i < tokens.length) throw new SyntaxError(`unexpected '${tokens[i]}'`);
  return v;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bigcalc.js')) {
  const exprs = process.argv.slice(2);
  if (!exprs.length) {
    console.error('usage: bigcalc "<expression>" ...');
    process.exit(2);
  }
  for (const e of exprs) {
    try {
      console.log(evaluate(e).toString());
    } catch (err) {
      console.error(`${e}: ${err.message}`);
      process.exitCode = 1;
    }
  }
}
