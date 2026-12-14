# Newsfeed

A personal world news reader for 100 English-language sources. Filter reports
by place, source or date, compare related headlines and choose from 12 interface
languages. Every headline links to its publisher.

## Run locally

Use Node.js 22.12 or later. From the repository root:

```sh
npm ci --ignore-scripts
npm test
npm start
```

Open [the reader](http://127.0.0.1:48490/). For optional offline translation
in all 11 non-English languages, run `npm run setup-translation` with Python
and `venv` installed, then restart the reader. The setup verifies a roughly
633 MB model download. The model is for non-commercial research only.

## Deploy a personal instance

[Deploy to Render](https://render.com/deploy?repo=https://github.com/k0jir0/Newsfeed)

The [Blueprint](render.yaml) uses one free Node web service. After deployment,
open the service's HTTPS URL and sign in with username `newsfeed` and the
generated `NEWSFEED_PASSWORD` from **Render Dashboard > Service > Environment**.
Keep that value private. Only the `/healthz` check is public. A sleeping free
service may take about a minute to wake.

Render uses the browser's translation API where available, not the local
Python model. If a language pair is unavailable, English originals remain
readable. Sending a single headline to MyMemory is optional and requires
confirmation. Language and map corrections stay in the browser.

The source code is public; the feeds are **not** licensed for unrestricted
redistribution. Use this reader only for personal, non-commercial reading.
See [the research and operating guide](newsfeed.txt) for source selection,
limitations, licensing, data credits and verification results.
