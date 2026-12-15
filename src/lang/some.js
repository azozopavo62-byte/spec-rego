// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves",
// "The parser"). This leaf reads the declaration; when `in` follows the first
// term, or the second, it hands over to the `some in` entry (L024-some-in,
// already landed), whose key and value are terms, not only variables
// (`some {"foo": x} in xs`, `some "foo", x in obj`), read tighter than `in`
// itself. Handing over is the whole point: building a SomeIn node here would
// bypass that leaf's parser and regress its cases.
//
// The declaration itself binds nothing: evaluation yields the environment
// unchanged, exactly once. What `some` means is compile-time: the locals stage
// (L012-assign) declares each variable in the body's scope and reports a
// declared variable nothing uses; duplicates are kept in `vars` as written for
// the declaration stages to refuse. This leaf refuses only a non-variable in a
// plain declaration, a parse error as OPA's.

import * as compileCore from '../core/compile.js';
import * as evalCore from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

function parseSome(p, token) {
  const first = p.parseTerm(11);
  if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first);
  const vars = [first];
  while (p.at(',')) {
    if (vars.length === 1) {
      // `some k, v in xs` is the membership leaf's; `some x, y` is ours.
      const mark = p.mark();
      p.next();
      const second = p.parseTerm(11);
      if (p.at('in')) return syntaxOf('literal', 'some in')(p, token, first, second);
      p.reset(mark);
    }
    p.next();
    vars.push(p.parseTerm(11));
  }
  for (let i = 0; i < vars.length; i++) {
    const v = vars[i];
    // `some input` / `some data`: parseTerm reads a root Ref; hand it back as a
    // Var so the locals/modules stages report it, as the fallback does.
    if (v.kind === 'Ref' && v.path?.length === 0 && (v.head?.name === 'input' || v.head?.name === 'data')) {
      vars[i] = { kind: 'Var', name: v.head.name, text: v.text };
    } else if (v.kind !== 'Var') p.fail('expected variable after "some"');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

function* evalSome(_literal, env) {
  yield env;
}

// `some foo; foo == input.foos[foo]`: OPA's planner evaluates the ref first, and
// iterating it binds foo, so the comparison finds the fixpoint. This tree
// evaluates a comparison's left side first, where the unbound foo gives nothing.
// The comparison is symmetric, so a declared variable standing alone on the left
// of `==`/`!=` whose other side holds it inside a ref is written the other way
// round, after every compile stage has judged the program as written. (Restored
// in v2: v1 dropped this fearing a clash with L031-safety, but safety only
// reorders literals; without the swap the fixpoint cases fail.)
function holdsVar(term, name) {
  if (term === null || typeof term !== 'object' || term.kind === 'Scalar') return false;
  if (term.kind === 'Var') return term.name === name;
  return Object.values(term).some((child) =>
    Array.isArray(child) ? child.some((item) => holdsVar(item, name)) : holdsVar(child, name));
}

function refHolds(term, name) {
  if (term === null || typeof term !== 'object' || term.kind === 'Scalar' || term.kind === 'Var') return false;
  if (term.kind === 'Ref') return holdsVar(term, name);
  return Object.values(term).some((child) =>
    Array.isArray(child) ? child.some((item) => refHolds(item, name)) : refHolds(child, name));
}

function fixBody(body) {
  const declared = new Set();
  for (const lit of body) if (lit?.kind === 'Some') lit.vars.forEach((v) => declared.add(v.name));
  if (declared.size === 0) return;
  for (const lit of body) {
    const term = lit?.kind === 'Expr' ? lit.term : null;
    if (term?.kind !== 'Call' || term.target?.kind !== 'builtin') continue;
    if (term.target.name !== 'equal' && term.target.name !== 'neq') continue;
    const [left, right] = term.args;
    if (left?.kind === 'Var' && declared.has(left.name) && refHolds(right, left.name)) {
      term.args = [right, left];
    }
  }
}

function walk(value) {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    if (value.some((item) => item?.kind === 'Some')) fixBody(value);
    value.forEach(walk);
    return;
  }
  if (value.kind === 'Scalar') return;
  Object.values(value).forEach(walk);
}

compileCore.afterStages?.((program) => walk(program));

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
evalCore.intercept?.('literal', 'Some', (literal, env) => evalSome(literal, env));
