import fc from 'fast-check';

// 100 runs by default; set FC_RUNS to run more (for example FC_RUNS=1000).
// fast-check prints the failing seed and path in its error message, so a failure can be replayed.
const runs = Number.parseInt(process.env['FC_RUNS'] ?? '', 10);
fc.configureGlobal({ numRuns: Number.isFinite(runs) && runs > 0 ? runs : 100 });
