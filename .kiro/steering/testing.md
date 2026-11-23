---
inclusion: auto
name: testing
description: Testing rules for SpecterTrace. Use when writing specs, task lists, or tests, and when changing the core adapters, reducer or rule evaluator.
---

# Testing

Vitest runs the tests. fast-check generates inputs for property-based tests.

## Rule for specs
Every spec's task list must include property-based tests for the core invariants that the spec touches. A spec that changes core without such a task is incomplete.

## Core invariants
- **Replay is deterministic.** Reducing the same event log twice gives deeply equal state. Reducing a log in one pass or in chunks gives the same state.
- **Adapters satisfy the contract.** For any input (valid, truncated or garbage), adapter output either passes the log contract validator or is reported as a rejected record. Adapters never throw on malformed lines and never emit an invalid event.
- **Rule order does not matter**, except where Kiro's precedence says otherwise. Permuting the rules never changes the effect for a request. Precedence deny > ask > allow > evaluate is the only ordering, and the most restrictive matching effect wins.
- **Headless never yields `ask`.** In headless mode the evaluator returns `allow`, `deny`, `evaluate` or `unanswered`, never `ask`, for any rules and any request, and its result equals the interactive one with `ask` replaced by `unanswered`.
- **Exclude narrows.** Adding an `exclude` to a rule never makes it match more requests.
- **Divergence is symmetric.** The first divergence point between rule A and rule B equals the one between B and A, and is absent when the rules are identical.

## Practice
- Unit tests cover documented examples and edge cases. Properties cover the invariants above.
- Write generators (arbitraries) for events, rules and requests once in core's test utilities and reuse them.
- Failing properties get their shrunk counterexample added as a fixed regression test.
- Tests use synthetic or sanitized fixtures only, and must not read from `~/.kiro` or the network.
