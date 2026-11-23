// Event time (1.5). A record without a usable timestamp has no time. Time is never inferred.

export type Time = { known: true; epochMs: number } | { known: false };

const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/;

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  if (m === 2) return isLeapYear(y) ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

// Days since 1970-01-01 for a proleptic Gregorian date (month 1-12, valid day).
// Plain arithmetic, so years 0000 to 9999 all work and no Date object is involved.
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

// Accepts only YYYY-MM-DDTHH:MM:SS[.f{1,9}]Z (UTC). Anything else, or any out-of-range part, is unknown.
// Fractions are truncated to milliseconds. Date.parse is not used because it is lenient and implementation-defined.
export function parseIsoTimestamp(value: string): Time {
  const m = ISO_UTC.exec(value);
  if (m === null) return { known: false };
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hour = Number(m[4]);
  const minute = Number(m[5]);
  const second = Number(m[6]);
  if (month < 1 || month > 12) return { known: false };
  if (day < 1 || day > daysInMonth(year, month)) return { known: false };
  if (hour > 23 || minute > 59 || second > 59) return { known: false };
  const millis = m[7] === undefined ? 0 : Number(`${m[7]}00`.slice(0, 3));
  const seconds = ((daysFromCivil(year, month, day) * 24 + hour) * 60 + minute) * 60 + second;
  return { known: true, epochMs: seconds * 1000 + millis };
}
