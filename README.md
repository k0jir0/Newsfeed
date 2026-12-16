# Newsfeed

**[Open the world news map](https://world-newsfeed.onrender.com/)** (no sign-in required)

Newsfeed lets you explore news by location, compare how publishers cover
the same story, and follow each headline to the original reporting.

## Explore the news

The reader follows your device's light or dark theme. Use the moon or sun
button beside the language selector to switch. Your choice stays in this browser.

1. **World map:** Select a marker to see reports about a place. Marker
   counts represent reports, not distinct events.
2. **Headlines:** Search for a topic, place, or publisher. Filter by source
   or time, then open related headlines to compare coverage.
3. **Sources:** Browse publishers with at least one report, check coverage and the
   last time the server retrieved an article, or visit a publisher directly.
   The directory and publisher filter automatically include a publisher again
   when coverage returns.
   **Fetching** means a check is pending. **Active** means recent coverage
   is available. **No recent coverage** means a check found no matches.
   **Unavailable** means a provider failed without usable alternative coverage,
   not that the publisher's website is down. Retrieval history is in memory
   and starts over when the service restarts.

## Coverage and locations

English prioritizes reports about the US, Canada and the UK; Hindi prioritizes
India. Within each hour of results, the reader mixes two preferred stories
with one other story when available. Mapped locations (including corrections)
come first, then unplaced stories from regional publishers. Changing language
never removes stories or changes map totals. Other languages stay newest first.
When browsing in English, each 30-headline page shows at most one report
each from The Times of India, The Hindu and Hindustan Times while other sources are available.
Extra reports appear later. Searches and publisher filters bypass this limit.

Newsfeed matches English-language headlines and links from the
[GDELT Project](https://www.gdeltproject.org/) to its publisher directory.
It samples the past seven days, with the most detail in the last 24 hours.
It supplements GDELT with [Agência Brasil's English RSS](https://agenciabrasil.ebc.com.br/en/rss/ultimasnoticias/feed.xml),
which permits reproduction with attribution. GDELT observation times take
precedence over supplemental publication dates for duplicate links.

The map uses place names in headlines. Select **Unplaced** to find reports
without a clear location. You can correct a report's location in your browser.

### Optional licensed news APIs

Both integrations are off by default. Before enabling either, obtain explicit
rights from the API and publishers for production display, caching, translation,
attribution and public delivery of link metadata through `/api/news`.
For Currents, obtain prior written caching authorization. Free developer keys
are not evidence of permission. Configure server-only Render environment variables:

| Provider | Secret | Comma-separated approved directory domains |
| --- | --- | --- |
| [NewsAPI](https://newsapi.org/terms) | `NEWSAPI_KEY` | `NEWSAPI_LICENSED_DOMAINS` |
| [Currents](https://currentsapi.services/terms) | `CURRENTS_KEY` | `CURRENTS_LICENSED_DOMAINS` |

Use exact domain names, not URLs or wildcards. A key alone enables nothing.
Each enabled provider makes one search per approved domain per refresh
(normally every 30 minutes while in use). Check quotas before enabling.
Remove the domain and restart to withdraw permission and clear cached data.

## Languages and translation

Choose from 12 interface languages. When your browser supports the selected
language pair, Newsfeed automatically translates up to 30 headlines on the
current page. Showing more requests the next 30, not the rest of the feed.
Search includes all English originals and any translations already available.

If automatic translation is unavailable, choose **MyMemory** for one
headline or up to 30 displayed headlines. Review the text before you
confirm. MyMemory stores submitted text long term and applies daily limits.
Your language choice and map corrections stay in your browser.
