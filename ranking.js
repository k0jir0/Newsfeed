const preferences = new Map([
  ["en", {
    label: "Prioritizing US, Canadian and UK news",
    countries: new Set(["US", "CA", "GB"]),
    publishers: new Set([
      "apnews.com", "nytimes.com", "cnn.com", "finance.yahoo.com", "foxnews.com", "people.com",
      "nbcnews.com", "news.yahoo.com", "cnbc.com", "nypost.com", "wsj.com", "cbsnews.com",
      "usatoday.com", "washingtonpost.com", "forbes.com", "npr.org", "abcnews.com",
      "businessinsider.com", "drudgereport.com", "thehill.com", "buzzfeed.com", "bloomberg.com",
      "variety.com", "newsweek.com", "politico.com", "pbs.org",
      "cbc.ca", "globalnews.ca", "ctvnews.ca",
      "bbc.com", "theguardian.com", "dailymail.com", "independent.co.uk", "telegraph.co.uk",
      "thesun.co.uk", "news.sky.com", "ft.com"
    ])
  }],
  ["hi", {
    label: "भारत की खबरों को प्राथमिकता",
    countries: new Set(["IN"]),
    publishers: new Set([
      "indiatimes.com", "ndtv.com", "oneindia.com", "sacnilk.com", "indianexpress.com",
      "news18.com", "indiatoday.in", "thehindu.com", "rediff.com", "hindustantimes.com"
    ])
  }]
]);

export const preferenceLabel = language => preferences.get(language)?.label ?? "";

// Input is newest first. Never promote an older hour over a fresher one.
export function rankReports(reports, language, placeOf) {
  const preference = preferences.get(language);
  if (!preference) return reports;
  const ranked = [];
  for (let i = 0; i < reports.length;) {
    const cutoff = reports[i].time - 3600000;
    const local = [], unplaced = [], world = [];
    do {
      const report = reports[i++];
      const place = placeOf(report);
      if (preference.countries.has(place?.code)) local.push(report);
      else if (!place && preference.publishers.has(report.source)) unplaced.push(report);
      else world.push(report);
    } while (i < reports.length && reports[i].time > cutoff);

    const preferred = local.concat(unplaced);
    for (let p = 0, w = 0; p < preferred.length || w < world.length;) {
      if (p < preferred.length) ranked.push(preferred[p++]);
      if (p < preferred.length) ranked.push(preferred[p++]);
      if (w < world.length) ranked.push(world[w++]);
    }
  }
  return ranked;
}
