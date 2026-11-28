// Fixed values of the app. One place for the outbound links and the sample that the empty state offers first.

/** The repository, linked from the top bar. A plain link; the app makes no request to it. */
export const REPO_URL = 'https://github.com/ianlyoo/spectertrace';

/** The sister app, relative to this page, so it works under any sub-path (12.2). */
export const WARDS_HREF = '../wards/';

/** The id of Core's Incident sample, the first thing the empty state offers. */
export const INCIDENT_SAMPLE_ID = 'incident-gitignore';

/** The four samples shown first: the Incident, the real session, the session tour and the ACP stream tour (3.13). */
export const HERO_SAMPLE_IDS: readonly string[] = [INCIDENT_SAMPLE_ID, 'real-t45-approval-log', 'session-tour', 'acp-tour'];
