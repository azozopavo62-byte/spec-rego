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
  for (const v of vars) {
    if (v.kind !== 'Var') p.fail('expected variable after "some"');
  }
  return { kind: 'Some', text: p.text(token), vars, negated: false, with: [] };
}

function* evalSome(_literal, env) {
  yield env;
}

defineSyntax('literal', 'some', parseSome);
defineNode('Some', evalSome);
evalCore.intercept?.('literal', 'Some', (literal, env) => evalSome(literal, env));
