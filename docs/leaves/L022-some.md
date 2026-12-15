# L022-some

`some x, y`: declared locals and their scope.

## What it registers

- `defineSyntax('literal', 'some', parse)` — the parser core consumes the `some`
  token and hands over the parser; the parse function reads a comma-separated
  list of variables and answers `{kind: 'Some', vars, negated: false, with: []}`,
  each variable a `Var` term under its source name (`_` included). Anything that
  is not an identifier is a parse error. `with` modifiers are appended by the
  core afterwards.
- `defineNode('Some', evaluate)` — yields the environment unchanged, once.
- An intercept on the `Some` literal kind, standing in front of the evaluation
  core's own answer, so a negated or `with`-modified declaration reaches the same
  no-op.

## Semantics

The declaration binds nothing at evaluation time; what it means is compile-time,
and the stages that give it meaning have landed with its parent:

- The `locals` stage (L012-assign) declares each variable in the body's scope,
  renames it apart from every other name on its checking copy, and reports a
  declared variable nothing uses: `declared var <x> unused` (a `some _` is
  exempt).
- The modules stage reports a variable declared twice or after its assignment
  (`var <x> declared above`, `var <x> assigned above`) — so duplicates are kept
  in `vars` as written for it to refuse — and keeps a declared name a local when
  resolving the body's refs and calls, so it shadows a rule or import of the
  same name in the declaring body.

A declared local takes its value from a later literal that binds it (`=`, a ref
index, a call output); until then it is unbound, and a use that needs it bound
is the safety stage's `var <x> is unsafe`.

## `some … in`

When `in` follows the first variable, or the second, the parse answers the
`SomeIn` node (`key` null or the first variable, `value`, `domain`) exactly as
the parser core's fallback builds it, so `some x in xs` and `some k, v in xs`
keep working until the membership leaves (L023/L024) land and take the node and
its pattern syntax (`some [x] in xs`) over. A third variable before `in` leaves
the `in` for the parser core, which refuses it.

Known limit: `some input` / `some data` parse as ordinary declarations; no
landed stage yet reports the shadowing of a root document by a `some`
declaration, and evaluation does not bind the name, so the document is still
what a later bare `input` reads.
