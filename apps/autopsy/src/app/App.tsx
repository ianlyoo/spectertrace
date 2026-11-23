export function App() {
  return (
    <div class="app">
      <nav class="skip-links" aria-label="Skip links">
        <a href="#timeline-heading">Skip to timeline</a>
        <a href="#drawer-heading">Skip to drawer</a>
        <a href="#trail-heading">Skip to decision trail</a>
        <a href="#issues-heading">Skip to issues</a>
      </nav>
      <header class="app-header">
        <div class="load-controls">
          <h1>Autopsy</h1>
        </div>
        <div class="summary" id="summary"></div>
      </header>
      <div class="notice-area" id="notice-area"></div>
      <main class="app-main" id="main">
        <section class="panel timeline-region" aria-labelledby="timeline-heading">
          <h2 id="timeline-heading" tabindex={-1}>
            Timeline
          </h2>
          <div class="timeline-scroll"></div>
        </section>
        <section class="panel drawer" aria-labelledby="drawer-heading">
          <h2 id="drawer-heading" tabindex={-1}>
            Drawer
          </h2>
        </section>
        <aside class="side" aria-label="Decision trail and issues">
          <section class="panel" aria-labelledby="trail-heading">
            <h2 id="trail-heading" tabindex={-1}>
              Decision trail
            </h2>
          </section>
          <section class="panel" aria-labelledby="issues-heading">
            <h2 id="issues-heading" tabindex={-1}>
              Issues
            </h2>
          </section>
        </aside>
      </main>
    </div>
  );
}
