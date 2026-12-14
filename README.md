# Newsfeed

A world news reader with a map, search, source and date filters, related
headlines and 12 interface languages. Every headline links to its publisher.

Both editions have the same 100 publishers, starting with Associated Press.

- **[Public edition](https://newsfeed-world.onrender.com/):** no sign-in.
  English links from the [GDELT Project](https://www.gdeltproject.org/)
  are matched to the directory. Coverage varies; the directory shows actual
  counts and links directly to each publisher, even when there are no matches.
- **Personal edition:** the original RSS and Atom feeds, including personal-use
  Google News results. Run locally or behind sign-in.

To see the exact personal collection on the public page, start the local
reader below, select **Use my local reader** on the public map, and confirm
in the local window. Keep that window open. This connects just those two
tabs, including optional local translation; the personal feed is not
uploaded to Render. Close the local window or select **Public edition**
to disconnect. Each site keeps its own language and map preferences.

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
  It sets `NEWSFEED_EDITION=public`. The server downloads only open index
  metadata and cannot serve the personal feeds. The optional local connection
  requires the exact public origin above and `http://127.0.0.1:48490`.
- **Personal:** [Deploy to Render](https://render.com/deploy?repo=https://github.com/k0jir0/Newsfeed)
  with the default [render.yaml](render.yaml). Sign in as `newsfeed` using
  the generated `NEWSFEED_PASSWORD` from **Render Dashboard > Service >
  Environment**. Only `/healthz` is public on this instance. Removing the
  password does not make the personal collection public; it prevents startup.

Each Blueprint uses a free Node web service. A sleeping service can take
about a minute to wake. Free instance hours are shared within the workspace.

Render itself never runs the Python model. Without a connected local reader,
translation uses the browser API. If a language pair is unavailable, English originals remain
readable. Sending a single headline to MyMemory is optional and requires
confirmation. Language and map corrections stay in the browser.

Do not redistribute the personal feeds. Check each publisher's terms before
adding a public source; a working RSS URL is not a grant of permission.
See [the research and operating guide](newsfeed.txt) for source selection,
limitations, licensing, data credits and verification results.
