import { describe, expect, it } from 'vitest';
import { visiblePdfPages } from './pdf-pages';

describe('local PDF review', () => {
  const pages = ['first receipt', 'second receipt'];

  it('follows the one-based page of the current receipt without losing the full document', () => {
    expect(visiblePdfPages(pages, 2)).toEqual(['second receipt']);
    expect(visiblePdfPages(pages, 1)).toEqual(['first receipt']);
    expect(visiblePdfPages(pages, null)).toEqual(pages);
  });

  it.each([0, -1, 1.5, 3, Number.NaN])('never substitutes another receipt for page %s', page => {
    expect(visiblePdfPages(pages, page)).toEqual([]);
  });
});
