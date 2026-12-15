// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves",
// "The parser", "The AST", "Compile stages", "Evaluation"). The parser core hands
// this leaf's parse function the parser with the `some` token already consumed; it
// reads a comma-separated list of variables and answers a `Some` literal holding
// them as `Var` terms. `with` modifiers are the core's, appended after this returns.
//
// The declaration itself binds nothing: evaluation yields the environment unchanged,
// exactly once. What `some` means is compile-time. The `locals` stage (L012-assign)
// declares each variable in the body's scope, renames it apart from every other
// name on its checking copy, and reports a declared variable nothing uses
// (`declared var <x> unused`); the modules stage reports a variable declared twice
// or after its assignment (`var <x> declared above`, `var <x> assigned above`) and
// keeps the name a local when it resolves the body's refs and calls, so a `some`
// local shadows a rule or import of the same name in the body that declares it.
// Duplicates are therefore kept in `vars` as written, for those stages to refuse;
// this leaf refuses only what is not a variable at all, a parse error as OPA's.
//
// `some x in xs` and `some k, v in xs` are the membership leaf's literal (L024):
// when `in` follows the first variable, or the second, this parse answers the
// `SomeIn` node the parser core's fallback answers, key and value as the variables
// read and the domain as the term after `in`, so the form keeps working until that
// leaf lands and its evaluator takes the node over. A pattern in place of a
// variable (`some [x] in xs`) is that leaf's syntax, not this one's.

import * as compileCore from '../core/compile.js';
import * as evalCore from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';

// One declared variable: an identifier, `_` included, kept under its source name
// (the locals stage gives it a name of its own). Anything else is a parse error.
function parseVar(p) {
  const tok = p.peek();
  if (tok.type !== 'ident') p.fail('expected variable after "some"');
  p.next();
  return { kind: 'Var', name: tok.value, text: tok.text };
}

const someIn = (p, start, key, value) => ({
  kind: 'SomeIn',
  text: p.text(start),
  key,
  value,
  domain: p.parseTerm(0),
  negated: false,
  with: [],
});

function parseSome(p, token) {
  const vars = [parseVar(p)];
  if (p.accept('in')) return someIn(p, token, null, vars[0]);
  while (p.accept(',')) {
    vars.push(parseVar(p));
    if (vars.length === 2 && p.accept('in')) return someIn(p, token, vars[0], vars[1]);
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
// round, after every compile stage has judged the program as written.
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
// The evaluation core answers a `Some` literal itself; this leaf's evaluator stands
// in front of it, as the landed leaves' evaluators do, so a negated or `with`-
// modified declaration reaches the same no-op.
evalCore.intercept?.('literal', 'Some', (literal, env) => evalSome(literal, env));
