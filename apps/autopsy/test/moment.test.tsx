import fc from 'fast-check';
import { cleanup, screen, waitFor } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { render } from '@testing-library/preact';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/app/App';
import { createLoader } from '../src/load/loader';
import { MAX_PARAM, parseDeepLink } from '../src/load/deeplink';
import { bundledSamples } from '../src/core';
import { readFixture } from './support/fixture';
import { renderApp } from './support/render';

afterEach(cleanup);
const incident = bundledSamples.find((b) => b.id === 'incident-gitignore')!;
const heading = () => document.getElementById('summary-heading')!;
const drawerOrder = () => document.getElementById('drawer-heading')!.getAttribute('data-event-order');

function renderWithSearch(search: string) {
  return render(
    <App search={search} makeLoader={(dispatch) => createLoader({ dispatch, nextPaint: () => Promise.resolve() })} />,
  );
}

describe('the moment', () => {
  it('[10.12] the Incident shows the callout; "Go to it" puts cursor and selection on the .gitignore write', async () => {
    renderApp();
    await userEvent.selectOptions(screen.getByLabelText('Sample'), incident.id);
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    expect(document.querySelector('.moment-text')!.textContent).toBe('The moment: the .gitignore write that adds /.kiro/');
    await userEvent.click(screen.getByRole('button', { name: 'Go to it' }));
    expect(drawerOrder()).toBe('10');
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('10');
    expect(document.querySelector('.marker.is-selected')!.getAttribute('data-event-order')).toBe('10');
    const tagged = document.querySelectorAll('.marker-moment');
    expect(tagged.length).toBe(1);
    expect(tagged[0]!.closest('.marker')!.getAttribute('data-event-order')).toBe('10');
    expect(tagged[0]!.closest('.marker')!.getAttribute('aria-label')).toContain('the moment of this sample');
  });

  it('[10.12] a sample without a moment shows no callout and no tag', async () => {
    renderApp();
    await userEvent.selectOptions(screen.getByLabelText('Sample'), 'session-tour');
    await waitFor(() => expect(heading().textContent).toBe('session-tour.jsonl'));
    expect(document.querySelector('.moment-callout')).toBeNull();
    expect(document.querySelector('.marker-moment')).toBeNull();
  });

  it('[10.12] a file the user opens never shows a callout', async () => {
    renderApp();
    await userEvent.upload(document.querySelector('input[type=file]') as HTMLInputElement, new File([readFixture('session-tour.jsonl')], 'x.jsonl'));
    await waitFor(() => expect(heading().textContent).toBe('x.jsonl'));
    expect(document.querySelector('.moment-callout')).toBeNull();
  });
});

describe('deep link', () => {
  it('[10.12] ?sample=&event= opens the sample with the cursor on that tool call', async () => {
    renderWithSearch('?sample=incident-gitignore&event=tool-0004');
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    await waitFor(() => expect(drawerOrder()).toBe('10'));
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('10');
  });

  it('[10.12] ?sample= alone opens the sample with the cursor on the first event', async () => {
    renderWithSearch('?sample=incident-gitignore');
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('0');
  });

  it('[10.12] an unknown event id leaves the cursor on the first event', async () => {
    renderWithSearch('?sample=incident-gitignore&event=nope');
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('0');
    expect(document.querySelector('.marker.is-selected')!.getAttribute('data-event-order')).toBe('0');
  });

  it('[10.12] an unknown sample id shows a notice and keeps the empty state', async () => {
    renderWithSearch('?sample=does-not-exist');
    await waitFor(() => expect(document.querySelector('.notice')!.textContent).toContain('No sample is named does-not-exist.'));
    expect(heading().textContent).toBe('No session open');
  });

  it('[12.7] the query is read once: choosing another sample later does not bring the event back', async () => {
    renderWithSearch('?sample=incident-gitignore&event=tool-0004');
    await waitFor(() => expect(drawerOrder()).toBe('10'));
    await userEvent.selectOptions(screen.getByLabelText('Sample'), 'session-tour');
    await waitFor(() => expect(heading().textContent).toBe('session-tour.jsonl'));
    await userEvent.selectOptions(screen.getByLabelText('Sample'), 'incident-gitignore');
    await waitFor(() => expect(heading().textContent).toBe(incident.fileLabel));
    expect(document.querySelector('.marker.is-cursor')!.getAttribute('data-event-order')).toBe('0');
  });

  it('[12.7] a page with no query parameters opens nothing', () => {
    renderWithSearch('');
    expect(heading().textContent).toBe('No session open');
  });

  it('[10.12] parseDeepLink takes single non-empty values and rejects the rest', () => {
    expect(parseDeepLink('?sample=a&event=b')).toEqual({ sample: 'a', event: 'b' });
    expect(parseDeepLink('sample=a')).toEqual({ sample: 'a', event: null });
    expect(parseDeepLink('?sample=&event=b')).toEqual({ sample: null, event: 'b' });
    expect(parseDeepLink('?sample=a&sample=b')).toEqual({ sample: null, event: null });
    expect(parseDeepLink(`?sample=${'x'.repeat(MAX_PARAM + 1)}`)).toEqual({ sample: null, event: null });
    expect(parseDeepLink(`?sample=${'x'.repeat(MAX_PARAM)}`).sample).toHaveLength(MAX_PARAM);
    expect(parseDeepLink(undefined)).toEqual({ sample: null, event: null });
    expect(parseDeepLink(5)).toEqual({ sample: null, event: null });
  });

  it('P-26 [10.12] for any query string parseDeepLink never throws and returns strings of at most 200 characters or null', () => {
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ unit: 'binary' }), fc.constantFrom('?%', '?%E0%A4%A', '?sample=%ff', '?&&=&=')), (q) => {
        const r = parseDeepLink(q);
        for (const v of [r.sample, r.event]) expect(v === null || (typeof v === 'string' && v.length > 0 && v.length <= MAX_PARAM)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
