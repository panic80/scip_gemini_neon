const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

export function hydrateDates(value: unknown): unknown {
  if (typeof value === 'string' && ISO_DATE_RE.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  if (Array.isArray(value)) return value.map(hydrateDates);
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
      // The receipt editor validates the OCR field RDate as literal YYYY-MM-DD text.
      result[key] = key === 'RDate' ? field : hydrateDates(field);
    }
    return result;
  }
  return value;
}
