# Newsfeed

A world news reader with a map, search, source and date filters, related
headlines and 12 interface languages. Every headline links to its publisher.

- **[Public edition](https://newsfeed-world.onrender.com/):** no sign-in.
  Seven sources provide international reporting, official releases and
  significant earthquake updates. See **Sources** for credits and terms.
- **Personal edition:** the original 100-source collection, including
  personal-use Google News RSS results. Run locally or behind sign-in.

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

## Deploy on Render

Choose one Blueprint for each instance:

- **Public:** set the Blueprint path to [render-public.yaml](render-public.yaml).
  It sets `NEWSFEED_EDITION=public`. Only the separate public source list
  is fetched. No password is needed, and visitors cannot switch editions.
- **Personal:** [Deploy to Render](https://render.com/deploy?repo=https://github.com/k0jir0/Newsfeed)
  with the default [render.yaml](render.yaml). Sign in as `newsfeed` using
  the generated `NEWSFEED_PASSWORD` from **Render Dashboard > Service >
  Environment**. Only `/healthz` is public on this instance. Removing the
  password does not make the personal collection public; it prevents startup.

Each Blueprint uses a free Node web service. A sleeping service can take
about a minute to wake. Free instance hours are shared within the workspace.

Render uses the browser's translation API where available, not the local
Python model. If a language pair is unavailable, English originals remain
readable. Sending a single headline to MyMemory is optional and requires
confirmation. Language and map corrections stay in the browser.

Do not redistribute the personal feeds. Check each publisher's terms before
adding a public source; a working RSS URL is not a grant of permission.
See [the research and operating guide](newsfeed.txt) for source selection,
limitations, licensing, data credits and verification results.
