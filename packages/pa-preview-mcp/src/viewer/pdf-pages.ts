/** Canvas PDFViewer.Page is one-based. An absent binding keeps the full scrollable document. */
export function visiblePdfPages<T>(pages: readonly T[], pageNumber: number | null): readonly T[] {
  if (pageNumber === null) return pages;
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) return [];
  return pages.slice(pageNumber - 1, pageNumber);
}
