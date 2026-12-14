export function articleURL(value) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  }
  return url;
}

// Keep the newest headline as the anchor: a chain of partial matches is not one event.
export function groupReports(reports) {
  const sorted = reports.map(r => ({ ...r })).sort((a, b) => b.time - a.time);
  const index = new Map();
  for (const [id, report] of sorted.entries()) {
    const terms = new Set(report.title.toLowerCase().match(/[\p{L}\d]{3,}/gu)
      ?.filter(w => !/^(?:the|and|with|from|for|this|that|how|after|says|news|live|updates)$/.test(w)));
    report.group = id;
    if (!report.time || terms.size < 4) continue;
    const matches = new Map();
    for (const term of terms) {
      for (const anchor of index.get(term) ?? []) {
        if (anchor.time - report.time > 86400000) continue;
        if (anchor.place && report.place && anchor.place.name !== report.place.name) continue;
        matches.set(anchor, (matches.get(anchor) ?? 0) + 1);
      }
    }
    for (const [anchor, shared] of matches) {
      if (shared >= 4 && shared / (anchor.size + terms.size - shared) >= 0.6) {
        report.group = anchor.id;
        break;
      }
    }
    if (report.group !== id) continue;
    const anchor = { id, time: report.time, size: terms.size, place: report.place };
    for (const term of terms) {
      if (!index.has(term)) index.set(term, []);
      index.get(term).push(anchor);
    }
  }
  return sorted;
}
