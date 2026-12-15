# L021-not

Negation: `not expr`, undefined as true.

## What it registers

- `defineSyntax('literal', 'not', parse)` — the parser core consumes the `not`
  token and hands over the parser; the parse function reads one expression literal
  (a term, optionally `=`/`:=` and a second term, built as the `eq`/`assign` call
  exactly as the core reads a plain literal; `k, v in xs` as the
  `internal.member_3` call) and answers it with `negated: true`. `with` modifiers
  are appended by the core afterwards and applied before negation. A keyword
  literal after `not` (`not some x`, `not not x`) is a parse error.
- `defineNode('Not', evaluate)` — takes the literal with its negation stripped
  (the core dispatch's shape) and yields the environment unchanged, once, iff the
  inner literal yields nothing.
- An intercept on the `Not` literal kind, standing in front of the evaluation
  core's reduced negation, as the landed leaves' evaluators stand in front of the
  core's.

## Semantics

Negation is failure: it holds when the inner expression is undefined or `false`
in every result, and fails at the first result that holds. The inner iterable is
asked for one environment and closed, so a later inner error or conflict is never
reached once the inner literal has held. Bindings made inside never escape: the
environment yielded is the one negation was evaluated under.

Errors are not caught. A builtin error inside the negation is the call
evaluator's business: not strict, it is recorded in `ctx.builtinErrors` and the
call is undefined, so the negation holds and the recorded error stands (strict
mode reports the first recorded error for the whole query); strict, the call
evaluator throws and the error propagates through the negation. Conflict and
`with` merge errors inside propagate likewise. `ctx.builtinErrors` and the rule
cache are not rolled back.

Unsafe variables inside a negation, and `:=` inside one
(`cannot assign vars inside negated expression`), are compile stages' errors
(the modules safety check and the L012 locals stage); this leaf only parses the
form so those stages can see it.

## Explicit body

`not { ... }` holds when the body yields nothing. It is carried as a negated
`Expr` marked `notBody`, its term an array comprehension over the body, so name
resolution, the locals stage's nested scope, and the call/ref checks walk the
body as a comprehension's; the evaluator reads the body directly and never
evaluates the comprehension term, so it does not wait on the comprehension
leaves. A `{` that does not read as a body (`not {1, 2}`, `not {"a": 1}`) backs
out to the set/object term reading.

Known limits: variables used only inside an explicit body are not safety-checked
by the current modules stage (its negated check reads the literal's term), and
`not (a or b)` grouping is the logic-ops leaf's.
