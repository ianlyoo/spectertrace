import { conformanceInfo } from '../core';
import { profileLine } from '../model/profile';

// The fixed statement of 8.1: one place, always shown.
export const STATEMENT =
  'Wards replays the recorded requests of a Kiro run under two rule sets and shows what each would have decided for every request. It does not predict what the agent would have done next.';

export function App() {
  const profile = profileLine(conformanceInfo());
  return (
    <>
      <nav class="skip-links" aria-label="Skip links">
        <a href="#editors">Skip to the rule editors</a>
        <a href="#results">Skip to the results</a>
        <a href="#strip">Skip to the divergence strip</a>
      </nav>
      <header class="app-header">
        <h1>Wards</h1>
        <p class="purpose">Test a permissions.yaml rule against a run that already happened.</p>
        <p class="statement" id="statement">
          {STATEMENT}
        </p>
        <p class="profile-line" id="profile-line">
          {profile.text}
        </p>
      </header>
      <main class="app-main" id="wards" aria-label="Wards">
        <section class="region region-editors" id="editors" aria-labelledby="editors-heading">
          <h2 id="editors-heading">Rule sets</h2>
        </section>
        <section class="region region-results" id="results" aria-labelledby="results-heading">
          <h2 id="results-heading">Results</h2>
          <p class="empty-state">
            No log is loaded. Pick a file, drop a file here, or choose a bundled sample to see what rule A and rule B would have decided for each recorded request.
          </p>
        </section>
        <section class="region region-strip" id="strip" aria-labelledby="strip-heading" hidden>
          <h2 id="strip-heading">Where the rules first differ</h2>
        </section>
      </main>
    </>
  );
}
