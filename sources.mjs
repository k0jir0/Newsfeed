// Name, site, publisher feed. Omitted feeds use a personal Google News RSS search.
// November 2026 Press Gazette / Similarweb top 50, with AP moved to the front.
const benchmark = [
  ["Associated Press", "apnews.com"],
  ["BBC News", "bbc.com", "https://feeds.bbci.co.uk/news/rss.xml"],
  ["The New York Times", "nytimes.com", "https://rss.nytimes.com/services/xml/rss/nyt/HomePage.xml"],
  ["CNN", "cnn.com"],
  ["MSN", "msn.com"],
  ["The Guardian", "theguardian.com", "https://www.theguardian.com/international/rss"],
  ["Google News", "news.google.com", "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en"],
  ["The Times of India", "indiatimes.com", "https://timesofindia.indiatimes.com/rssfeedstopstories.cms"],
  ["Yahoo Finance", "finance.yahoo.com"],
  ["Fox News", "foxnews.com", "https://moxie.foxnews.com/google-publisher/latest.xml"],
  ["Daily Mail", "dailymail.com", "https://www.dailymail.co.uk/articles.rss"],
  ["Substack", "substack.com"],
  ["People", "people.com"],
  ["NBC News", "nbcnews.com", "https://feeds.nbcnews.com/nbcnews/public/news"],
  ["Yahoo News", "news.yahoo.com", "https://news.yahoo.com/rss/"],
  ["NDTV", "ndtv.com", "https://feeds.feedburner.com/ndtvnews-top-stories"],
  ["CNBC", "cnbc.com", "https://www.cnbc.com/id/100003114/device/rss/rss.html"],
  ["New York Post", "nypost.com", "https://nypost.com/feed/"],
  ["The Wall Street Journal", "wsj.com", "https://feeds.content.dowjones.io/public/rss/RSSWorldNews"],
  ["CBS News", "cbsnews.com", "https://www.cbsnews.com/latest/rss/main"],
  ["Oneindia", "oneindia.com"],
  ["USA Today", "usatoday.com"],
  ["Reuters", "reuters.com"],
  ["The Washington Post", "washingtonpost.com", "https://feeds.washingtonpost.com/rss/world"],
  ["Sacnilk", "sacnilk.com"],
  ["ABC Australia", "abc.net.au", "https://www.abc.net.au/news/feed/51120/rss.xml"],
  ["Al Jazeera", "aljazeera.com", "https://www.aljazeera.com/xml/rss/all.xml"],
  ["Forbes", "forbes.com"],
  ["CBC News", "cbc.ca", "https://www.cbc.ca/webfeed/rss/rss-topstories"],
  ["NPR", "npr.org", "https://feeds.npr.org/1001/rss.xml"],
  ["The Independent", "independent.co.uk", "https://www.independent.co.uk/news/world/rss"],
  ["The Telegraph", "telegraph.co.uk"],
  ["The Indian Express", "indianexpress.com", "https://indianexpress.com/feed/"],
  ["news.com.au", "news.com.au"],
  ["News18", "news18.com", "https://www.news18.com/commonfeeds/v1/eng/rss/world.xml"],
  ["India Today", "indiatoday.in", "https://www.indiatoday.in/rss/home"],
  ["The Hindu", "thehindu.com", "https://www.thehindu.com/news/international/feeder/default.rss"],
  ["ABC News", "abcnews.com", "https://abcnews.go.com/abcnews/topstories"],
  ["Business Insider", "businessinsider.com", "https://www.businessinsider.com/rss"],
  ["Drudge Report", "drudgereport.com", "https://feedpress.me/drudgereportfeed"],
  ["Rediff", "rediff.com", "https://www.rediff.com/rss/newsrss.xml"],
  ["Hindustan Times", "hindustantimes.com", "https://www.hindustantimes.com/feeds/rss/latest/rssfeed.xml"],
  ["The Hill", "thehill.com", "https://thehill.com/feed/"],
  ["BuzzFeed", "buzzfeed.com", "https://www.buzzfeed.com/index.xml"],
  ["Bloomberg", "bloomberg.com", "https://feeds.bloomberg.com/markets/news.rss"],
  ["Variety", "variety.com", "https://variety.com/feed/"],
  ["Newsweek", "newsweek.com", "https://www.newsweek.com/rss"],
  ["The Sun", "thesun.co.uk", "https://www.thesun.co.uk/feed/"],
  ["Politico", "politico.com", "https://rss.politico.com/politics-news.xml"],
  ["Sky News", "news.sky.com", "https://feeds.skynews.com/feeds/rss/home.xml"]
];

const international = [
  ["Financial Times", "ft.com", "https://www.ft.com/world?format=rss"],
  ["Euronews", "euronews.com", "https://www.euronews.com/rss?level=theme&name=news"],
  ["Deutsche Welle", "dw.com", "https://rss.dw.com/rdf/rss-en-all"],
  ["France 24", "france24.com", "https://www.france24.com/en/rss"],
  ["RFI English", "rfi.fr", "https://www.rfi.fr/en/rss"],
  ["Le Monde in English", "lemonde.fr", "https://www.lemonde.fr/en/rss/une.xml"],
  ["El Pais English", "english.elpais.com", "https://feeds.elpais.com/mrss-s/pages/ep/site/english.elpais.com/portada"],
  ["The Irish Times", "irishtimes.com", "https://www.irishtimes.com/arc/outboundfeeds/rss/?outputType=xml"],
  ["The Kyiv Independent", "kyivindependent.com", "https://kyivindependent.com/news-archive/rss/"],
  ["The Moscow Times", "themoscowtimes.com", "https://www.themoscowtimes.com/rss/news"],
  ["SWI swissinfo.ch", "swissinfo.ch"],
  ["UN News", "news.un.org", "https://news.un.org/feed/subscribe/en/news/all/rss.xml"],
  ["Al Arabiya English", "english.alarabiya.net"],
  ["Arab News", "arabnews.com", "https://www.arabnews.com/rss.xml"],
  ["Middle East Eye", "middleeasteye.net", "https://www.middleeasteye.net/rss"],
  ["The Times of Israel", "timesofisrael.com", "https://www.timesofisrael.com/feed/"],
  ["Anadolu Agency", "aa.com.tr", "https://www.aa.com.tr/en/rss/default?cat=world"],
  ["Daily Sabah", "dailysabah.com", "https://www.dailysabah.com/rssFeed/world"],
  ["The Japan Times", "japantimes.co.jp", "https://www.japantimes.co.jp/feed/"],
  ["South China Morning Post", "scmp.com", "https://www.scmp.com/rss/91/feed"],
  ["Channel NewsAsia", "channelnewsasia.com", "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml"],
  ["The Straits Times", "straitstimes.com", "https://www.straitstimes.com/news/world/rss.xml"],
  ["Bangkok Post", "bangkokpost.com", "https://www.bangkokpost.com/rss/data/topstories.xml"],
  ["The Philippine Star", "philstar.com", "https://www.philstar.com/rss/headlines"],
  ["Taipei Times", "taipeitimes.com", "https://www.taipeitimes.com/xml/index.rss"],
  ["Yonhap News Agency", "en.yna.co.kr", "https://en.yna.co.kr/RSS/news.xml"],
  ["Dawn", "dawn.com", "https://www.dawn.com/feeds/home"],
  ["The Daily Star", "thedailystar.net"],
  ["The Kathmandu Post", "kathmandupost.com"],
  ["The Jakarta Post", "thejakartapost.com"],
  ["RNZ Pacific", "rnz.co.nz", "https://www.rnz.co.nz/rss/pacific.xml"],
  ["The New Zealand Herald", "nzherald.co.nz", "https://www.nzherald.co.nz/arc/outboundfeeds/rss/section/world/?outputType=xml"],
  ["The Sydney Morning Herald", "smh.com.au", "https://www.smh.com.au/rss/feed.xml"],
  ["Fiji Times", "fijitimes.com.fj"],
  ["Africanews", "africanews.com", "https://www.africanews.com/feed/rss"],
  ["allAfrica", "allafrica.com", "https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf"],
  ["Daily Maverick", "dailymaverick.co.za"],
  ["Mail & Guardian", "mg.co.za"],
  ["Premium Times Nigeria", "premiumtimesng.com", "https://www.premiumtimesng.com/feed"],
  ["The Guardian Nigeria", "guardian.ng"],
  ["The Star Kenya", "the-star.co.ke"],
  ["Addis Standard", "addisstandard.com"],
  ["Global News", "globalnews.ca", "https://globalnews.ca/feed/"],
  ["CTV News", "ctvnews.ca"],
  ["PBS NewsHour", "pbs.org", "https://www.pbs.org/newshour/feeds/rss/headlines"],
  ["Mexico News Daily", "mexiconewsdaily.com", "https://mexiconewsdaily.com/feed/"],
  ["Buenos Aires Herald", "buenosairesherald.com", "https://buenosairesherald.com/feed/"],
  ["Agencia Brasil (English)", "agenciabrasil.ebc.com.br", "https://agenciabrasil.ebc.com.br/en/rss/ultimasnoticias/feed.xml"],
  ["MercoPress", "en.mercopress.com", "https://en.mercopress.com/rss"],
  ["Jamaica Observer", "jamaicaobserver.com", "https://www.jamaicaobserver.com/feed/"]
];

export const sources = [...benchmark, ...international].map(([name, domain, feed], index) => ({
  name, domain, benchmark: index < benchmark.length,
  indexed: !feed || domain === "news.google.com",
  feed: feed ?? `https://news.google.com/rss/search?q=site%3A${domain}%20when%3A7d&hl=en-US&gl=US&ceid=US:en`
}));

// Public redistribution is opt-in. A direct RSS feed alone is not permission.
export const publicSources = [
  {
    name: "Global Voices", domain: "globalvoices.org", feed: "https://globalvoices.org/feed/",
    requireAuthor: true, license: "CC BY 3.0", terms: "https://creativecommons.org/licenses/by/3.0/"
  },
  {
    name: "Pressenza", domain: "pressenza.com", feed: "https://www.pressenza.com/feed/",
    requireAuthor: true, license: "CC 4.0", terms: "https://www.pressenza.com/about-us/"
  },
  {
    name: "SAnews.gov.za", domain: "sanews.gov.za", feed: "https://www.sanews.gov.za/rss.xml",
    terms: "https://www.sanews.gov.za/content/user-policy"
  },
  {
    name: "GOV.UK", domain: "gov.uk", feed: "https://www.gov.uk/search/news-and-communications.atom",
    license: "OGL v3.0", terms: "https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/"
  },
  {
    name: "European Commission", domain: "ec.europa.eu",
    feed: "https://ec.europa.eu/commission/presscorner/api/rss?language=en&pagesize=20",
    license: "CC BY 4.0", terms: "https://creativecommons.org/licenses/by/4.0/"
  },
  {
    name: "NASA", domain: "nasa.gov", feed: "https://www.nasa.gov/news-release/feed/",
    terms: "https://www.nasa.gov/nasa-brand-center/images-and-media/"
  },
  {
    name: "U.S. Geological Survey", domain: "usgs.gov",
    feed: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/significant_month.atom",
    terms: "https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits"
  }
].map(source => ({ ...source, indexed: false, benchmark: false, publisherLinksOnly: true }));
