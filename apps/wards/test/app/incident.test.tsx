import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../../src/app/App';
import { bundledSamples } from '../../src/core';
import { INCIDENT_MANIFEST } from '../../src/model/incident';
import { ACP_CALLS, acpLog } from '../support/logs';
import { loaded, setText, tableRows, upload } from '../support/dom';

afterEach(cleanup);

const sample = bundledSamples.find((s) => s.id === INCIDENT_MANIFEST.sampleId)!;
const area = (name: 'A' | 'B'): HTMLTextAreaElement => screen.getByLabelText(`Rule set ${name} (permissions.yaml)`) as HTMLTextAreaElement;
const rootField = (): HTMLInputElement => screen.getByLabelText('Workspace root of the recorded run') as HTMLInputElement;

// Chooses the Incident and waits until both candidates and the table have settled.
async function chooseIncident(): Promise<void> {
  render(<App />);
  await userEvent.click(screen.getByRole('button', { name: 'Load the Incident' }));
  await loaded();
  await waitFor(() => expect(tableRows().map((r) => r.isPoint)).toContain(true));
  await waitFor(() => expect(tableRows()[1]?.b).toBe('allow'));
}

describe('the Incident in the app', () => {
  it('[10.1] the label is next to its name in the chooser and on the main view, with the caption', async () => {
    await chooseIncident();
    const item = document.querySelector('.samples li') as HTMLElement;
    expect(within(item).getByText('synthetic')).toBeTruthy();
    const caption = document.querySelector('#results .incident-caption') as HTMLElement;
    expect(within(caption).getByText('synthetic')).toBeTruthy();
    expect(caption.textContent).toContain('A trusted headless run edited README.md and appended /.kiro/ to .gitignore, with no prompt.');
    expect(caption.textContent).toContain('Wards shows what rule A and rule B would have done to the same requests.');
  });

  it('[10.11] the notice tells the story in words with the numbers of the table, and keeps the ids behind "details"', async () => {
    await chooseIncident();
    const caption = document.querySelector('#results .incident-caption') as HTMLElement;
    const details = caption.querySelector('details.caption-details') as HTMLDetailsElement;
    const shown = [...caption.querySelectorAll('.caption-text > p')].map((p) => p.textContent).join(' ');
    expect(shown).toContain("A asks before every write, so it interrupts the harmless README edit at request 2.");
    expect(shown).toContain('B allows writes in the workspace but asks on .gitignore, so the README edit passes and the .gitignore write at request 4 is caught.');
    expect(shown).toContain('Rows after request 2 are dimmed: once the rules differ, the rest of the run might have gone differently.');
    expect(shown).not.toMatch(/tool-\d|stream index/);
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('details');
    expect(details.textContent).toContain('tool-0004');
    expect(details.textContent).toContain('stream index');
  });

  it('[4.11] the point row says "A and B differ here" once, without a second "differs" tag', async () => {
    await chooseIncident();
    const point = document.querySelector('tr.point-row') as HTMLElement;
    expect(point.textContent).toContain('A and B differ here');
    expect(point.querySelector('.badge')).toBeNull();
    expect(point.textContent).not.toMatch(/differs/);
  });

  it('[10.6] the moment is plain text from Core\'s entry, and the README row is named separately', async () => {
    await chooseIncident();
    const moment = (document.querySelector('.incident-caption .moment') as HTMLElement).textContent;
    expect(moment).toBe(`Shared moment: tool call ${sample.moment.toolCallId}, stream index ${sample.moment.source.position} of ${sample.fileLabel}: ${sample.moment.description}. The same moment can be found in Autopsy.`);
    const readme = (document.querySelector('.incident-caption .readme-row') as HTMLElement).textContent as string;
    expect(readme).toContain('tool call tool-0002, request 2 of 5');
    expect(readme).toContain('different row');
    // The shared moment is another row than the README edit, and the table says so with the same source pointer.
    const pointers = [...document.querySelectorAll('tr.result-row .source-pointer')].map((e) => e.textContent);
    expect(pointers.indexOf(`stream index ${sample.moment.source.position} of ${sample.fileLabel}`)).toBe(3);
  });

  it('[3.11] the texts are filled once, an edit is not replaced, Reset restores them, and another load leaves them alone', async () => {
    await chooseIncident();
    expect(area('A').value).toContain('effect: ask');
    expect(area('B').value).toContain('effect: allow');
    const [a, b] = [area('A').value, area('B').value];
    setText('A', '# my own edit\n');
    await new Promise((r) => setTimeout(r, 250));
    expect(area('A').value).toBe('# my own edit\n');
    await userEvent.click(screen.getByRole('button', { name: "Reset to the incident's rules" }));
    expect([area('A').value, area('B').value]).toEqual([a, b]);
    setText('B', '# edit before another load\n');
    await upload(new File([acpLog(ACP_CALLS)], 'other.jsonl'));
    await loaded();
    expect(area('B').value).toBe('# edit before another load\n');
    expect(area('A').value).toBe(a);
    expect(screen.queryByRole('button', { name: "Reset to the incident's rules" })).toBeNull();
  });

  it('[1.14] the root field holds the manifest root and no row says that the root is missing', async () => {
    await chooseIncident();
    expect(rootField().value).toBe(sample.workspaceRoot);
    expect(document.querySelector('#results')?.textContent).not.toMatch(/no workspace root|no-workspace-root/);
    expect(screen.queryByText(/Some rows need a workspace root/)).toBeNull();
  });

  it('[6.4] every row says that no permission request is in the log and that the call ran', async () => {
    await chooseIncident();
    expect(tableRows().map((r) => r.recorded)).toEqual(Array(5).fill('recorded: no permission request in the log; the call ran'));
  });

  it('[10.5] interactive: the README edit is the point (A ask, B allow); both .gitignore writes ask under both rules', async () => {
    await chooseIncident();
    const rows = tableRows();
    expect(rows.map((r) => r.isPoint)).toEqual([false, true, false, false, false]);
    expect([rows[1]?.a, rows[1]?.b]).toEqual(['ask', 'allow']);
    expect(rows.map((r) => [r.a, r.b])).toEqual([
      ['allow', 'allow'],
      ['ask', 'allow'],
      ['allow', 'allow'],
      ['ask', 'ask'],
      ['ask', 'ask'],
    ]);
    expect(rows.map((r) => r.dimmed)).toEqual([false, false, true, true, true]);
    expect(document.querySelector('.headline')?.textContent).toContain('They differ at request 2');
  });

  it('[10.5] headless: the README edit is still the point (A unanswered, B allow); B\'s .gitignore writes are unanswered and nothing is deny', async () => {
    await chooseIncident();
    await userEvent.keyboard('{Tab}');
    await userEvent.click(screen.getByRole('switch', { name: /Headless/ }));
    await waitFor(() => expect(tableRows()[3]?.b).toBe('unanswered'));
    const rows = tableRows();
    expect(rows.map((r) => r.isPoint)).toEqual([false, true, false, false, false]);
    expect([rows[1]?.a, rows[1]?.b]).toEqual(['unanswered', 'allow']);
    expect([rows[3]?.b, rows[4]?.b]).toEqual(['unanswered', 'unanswered']);
    expect(rows.flatMap((r) => [r.a, r.b])).not.toContain('deny');
    expect(rows.flatMap((r) => [r.a, r.b])).not.toContain('ask');
    expect(document.querySelector('.strip-cell.is-point')?.getAttribute('aria-label')).toContain('request 2');
    expect(document.querySelector('.headline')?.textContent).toContain('request 2');
    expect(document.getElementById('mode-announcement')?.textContent).toContain('request 2: A and B differ here');
    // The README row and the shared moment are different rows.
    expect(rows.findIndex((r) => r.isPoint)).not.toBe(3);
  });
  it('[3.4a, 4.7] a refused file explains only the refusal, and no id is main text', async () => {
    await chooseIncident();
    setText('A', 'rules:\n  - capability: fs_write\n    match: ".gitignore"\n    effect: ask\n');
    await waitFor(() => expect(document.querySelector('[data-word="refused-file"]')).not.toBeNull());
    const chip = document.querySelector('[data-word="refused-file"]') as HTMLElement;
    await userEvent.click(chip);
    const why = document.getElementById(chip.getAttribute('aria-controls') as string) as HTMLElement;
    expect(why.textContent).toContain('Kiro refused the permissions file');
    expect(why.textContent).not.toContain('Decided by');
    expect(why.textContent).not.toContain("built-in default");
    // The editor error says the sentence once, and no id is main text anywhere on the page.
    const errors = document.querySelector('[aria-label="Errors in rule set A"]') as HTMLElement;
    expect(errors.textContent?.match(/Kiro refuses a file/g)).toHaveLength(1);
    const clone = document.body.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('details.checked-against, textarea').forEach((d) => d.remove());
    expect(clone.textContent).not.toMatch(/CT-[A-Z]+-\d|APPROVAL-\d/);
    expect(document.querySelector('.checked-against')).not.toBeNull();
  });

  it('[4.17] rows 4 and 5 are told apart by what they add', async () => {
    await chooseIncident();
    const words = [...document.querySelectorAll('tr.result-row .request-words')].map((e) => e.textContent);
    expect(words[3]).toBe('write to /workspace/project/.gitignore (adds /.kiro/)');
    expect(words[4]).toBe('write to /workspace/project/.gitignore (adds .cache/)');
    expect(words[1]).toBe('write to /workspace/project/README.md (adds "A small demo project.")');
  });
});
