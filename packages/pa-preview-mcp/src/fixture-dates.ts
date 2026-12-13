const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

// SharePoint stores these ARI columns as text. The same name can have a different
// type on another list, e.g. GSRDate is a timestamp on Request Documents.
const TEXT_DATES = new Map([
  ['G4xG8 ARI Receipts', new Set(['RDate', 'GSRDate', 'BillMonth'])],
  ['G4xG8 ARI Lines', new Set(['TransDate'])],
  ['G4xG8 ARI Bills', new Set(['RunDate', 'DueDate', 'BillMonth'])],
]);

export function dateFromText(value: string): Date {
  // ISO day-only strings denote local calendar days. Explicit times and offsets
  // keep their normal meaning, including midnight UTC on a real timestamp.
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00:00' : value);
}

function hydrateDates(value: unknown): unknown {
  if (value instanceof Date) return value;
  if (typeof value === 'string' && ISO_DATE_RE.test(value)) {
    const date = dateFromText(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (Array.isArray(value)) return value.map(hydrateDates);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, hydrateDates(field)]));
  }
  return value;
}

export function hydrateFixtureRow(source: string, row: Record<string, unknown>): Record<string, unknown> {
  const textDates = TEXT_DATES.get(source);
  return Object.fromEntries(Object.entries(row).map(([key, field]) => [
    key, textDates?.has(key) ? field : hydrateDates(field),
  ]));
}
