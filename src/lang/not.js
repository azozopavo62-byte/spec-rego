// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves", "The parser",
// "The AST", "Evaluation"). The parser core hands this leaf's parse function the parser
// with the `not` token already consumed; it reads one expression literal and answers it
// with `negated: true`, the shape every other stage already reads. `with` modifiers are
// the core's, appended after this returns, and evaluation applies them before negation.
//
// Negation is failure: the negated literal holds, yielding the environment unchanged
// exactly once, when the inner literal yields nothing at all — undefined, or `false` in
// every result. The first inner result settles it the other way, so the inner iterable
// is asked for one environment and then closed; bindings the inner literal made never
// escape, because the environment yielded is the one negation was evaluated under.
//
// Errors are not caught here. A builtin error inside the negation is the call
// evaluator's: not strict, it records the error in `ctx.builtinErrors` and makes the
// call undefined, so the negation holds and the recorded error stands for strict mode
// to report; strict, the call evaluator throws it and it propagates through here. A
// conflict or `with` merge error inside the negation likewise propagates. Nothing is
// rolled back: `ctx.builtinErrors` and the rule cache keep what the inner evaluation
// left in them, as OPA's negation keeps them.
//
// An explicit body, `not { ... }`, and a parenthesised operand, `not ( ... )`, are
// handed to logic-ops (`syntaxOf('logic', 'not')`), which owns that syntax and
// decides body vs set/paren term from the imports in scope.

import * as evalCore from '../core/eval.js';
import { defineNode, defineSyntax, syntaxOf } from '../core/registry.js';

const builtinRef = (name) => ({
  kind: 'Ref',
  text: name,
  head: { kind: 'Var', name, text: name },
  path: [],
});

// `k, v in xs` after `not`: the three-argument membership call, or null when no `in`
// follows the second term (the parser is put back at the comma).
function commaIn(p, left) {
  const mark = p.mark();
  p.next();
  const second = p.parseTerm(11);
  if (!p.accept('in')) {
    p.reset(mark);
    return null;
  }
  const domain = p.parseTerm(11);
  return {
    kind: 'Call',
    text: `${left.text}, ${second.text} in ${domain.text}`,
    fn: builtinRef('internal.member_3'),
    args: [left, second, domain],
    target: null,
    infix: 'in',
  };
}

// One expression literal after `not`: a term, then optionally `=` or `:=` and a second
// term, as the parser core reads a plain literal. A keyword literal (`not some x`,
// `not not x`) is no term and fails in `parseTerm`, a parse error as OPA's.
function parseExpr(p, start) {
  let term = p.parseTerm(0);
  if (p.at(',')) term = commaIn(p, term) ?? term;
  if (p.at('=') || p.at(':=')) {
    const op = p.next();
    const right = p.parseTerm(0);
    term = {
      kind: 'Call',
      text: p.text(start),
      fn: builtinRef(op.value === ':=' ? 'assign' : 'eq'),
      args: [term, right],
      target: null,
      infix: op.value,
    };
  }
  return { kind: 'Expr', text: p.text(start), term, negated: true, with: [] };
}

function parseNot(p, token) {
  // `not { ... }` / `not ( ... )` belong to logic-ops: its parseLogicNot is
  // registered for exactly this handover and decides explicit body vs set/paren
  // term by the imports in scope. Building our own body node here bypassed it
  // (and core/negation.js, which intercepts Not evaluation, never read it).
  if (p.at('{') || p.at('(')) return syntaxOf('logic', 'not')(p, null, token);
  return parseExpr(p, token);
}

// The environments the inner literal of a negation holds under: an explicit body's
// own, else the literal with its negation stripped (`with` modifiers kept, so they
// are applied inside the negation when a caller hands them over unstripped).
function innerEnvs(literal, env) {
  if (literal.notBody) return evalCore.evalBody(literal.term.body, env);
  if (Array.isArray(literal.body)) return evalCore.evalBody(literal.body, env);
  return evalCore.evalLiteral({ ...literal, negated: false }, env);
}

function* evalNot(literal, env) {
  const it = innerEnvs(literal, env)[Symbol.iterator]();
  const step = it.next();
  it.return?.();
  if (step.done) yield env;
}

defineSyntax('literal', 'not', parseNot);
defineNode('Not', evalNot);
// The evaluation core answers a negated literal itself in a reduced way; this leaf's
// evaluator stands in front of it, as the landed leaves' evaluators do.
evalCore.intercept?.('literal', 'Not', (literal, env) => evalNot(literal, env));
