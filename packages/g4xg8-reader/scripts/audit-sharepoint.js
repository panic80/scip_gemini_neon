// Run inside https://018gc.sharepoint.com/sites/ORG-03658-000-000 via rc.mjs eval
// Read-only inventory of existing labeled documents across G4xG8 SharePoint lists
(async () => {
  const o = location.origin, site = '/sites/ORG-03658-000-000';
  const hdrs = { Accept: 'application/json;odata=nometadata' };
  const getAll = async (url) => {
    const out = [];
    let next = o + site + url;
    while (next && out.length < 2000) {
      const r = await fetch(next, { headers: hdrs, credentials: 'include' });
      if (!r.ok) return { error: r.status, url: next };
      const j = await r.json();
      out.push(...(j.value || []));
      next = j['odata.nextLink'] || j['@odata.nextLink'] || null;
    }
    return out;
  };
  const [docs, receipts] = await Promise.all([
    getAll("/_api/web/lists/getbytitle('G4xG8 Request Documents')/items?$select=ID,FileLeafRef,DocType,DocKind,Stage,Vendor,Amount,DocNumber,ReadEdited,ConfirmedAt,IsTest,File/Length&$expand=File&$top=500"),
    getAll("/_api/web/lists/getbytitle('G4xG8 ARI Receipts')/items?$select=ID,FileName,Kind,Status,DocId,RDate,RTotal,RLitres,RStation,IsTest&$top=500"),
  ]);
  const countBy = (arr, fn) => {
    const m = {};
    for (const x of arr) { const k = fn(x) || '(blank)'; m[k] = (m[k] || 0) + 1; }
    return m;
  };
  const files = Array.isArray(docs) ? docs.filter(d => d.File?.Length) : [];
  const recs = Array.isArray(receipts) ? receipts : [];
  return JSON.stringify({
    requestDocumentsTotal: files.length,
    requestDocumentsByDocType: countBy(files, d => d.DocType),
    requestDocumentsByDocKind: countBy(files, d => d.DocKind),
    confirmedWithAmountOrVendor: files.filter(d => d.ConfirmedAt && (d.Vendor || d.Amount)).length,
    humanEditedCorrections: files.filter(d => d.ReadEdited).length,
    ariReceiptsTotal: recs.length,
    ariReceiptsByKind: countBy(recs, r => r.Kind),
    ariReceiptsByStatus: countBy(recs, r => r.Status),
    ariUniqueDocIds: new Set(recs.map(r => r.DocId).filter(Boolean)).size,
  }, null, 2);
})()
