# gilliannhaigh.com

Gillian N. Haigh's portfolio: a static copy of her Squarespace site, plus an editor at `/admin/` that she signs in to with Google.

- **The site** is plain HTML built from `content/` and `media/`, hosted free on GitHub Pages. Every address is the same as on Squarespace.
- **The editor** is part of the site. When she presses Publish, a small Cloudflare Worker checks who she is and saves her changes here as one commit. GitHub then rebuilds the site, which takes about two minutes.

```
content/       site.json (name, menu, home page) and one JSON file per page
media/         images, at most 2500 px wide
src/           turns content into HTML; assets/ has the site's CSS, JavaScript and fonts
admin/         the editor
worker/        sign-in, saving, contact form
dev/           local preview server
tools/         the one-time import from Squarespace
legacy/        the earlier prototype; not published
```

## Try it on your computer

```bash
npm install
```

```bash
npm run dev
```

The site is at http://localhost:4000 and the editor at http://localhost:4000/admin/. No accounts are needed. Locally, Publish changes the files in this folder; use git to undo.

`npm test` runs the tests. `npm run build` writes the finished site to `dist/`.

## Put the site online

1. Merge to `main`.
2. In the repository, go to **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Run **Actions → Publish site**, or push anything. The first run takes a few minutes because it resizes every image.

It will be at https://stethem.com/gillians-static-site/ until the domain moves. (GitHub uses the account's own domain instead of `rsteth.github.io`.) Google sign-in only works over `https`, so if that address opens as `http`, tick **Enforce HTTPS** in the Pages settings of the repository that owns `stethem.com`.

## Connect the editor

You need about 20 minutes, a Google account, and a free Cloudflare account.

### 1. Google: who is signing in

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project.
2. Open **Google Auth Platform**. Give the app a name, choose **External**, then under **Audience** press **Publish app**. Only basic sign-in is used, so Google doesn't need to review it.
3. Under **Clients**, create a **Web application** client. Add these **Authorized JavaScript origins**, and no redirect URIs:
   - `https://stethem.com`
   - `https://gilliannhaigh.com`
   - `https://www.gilliannhaigh.com`
4. Copy the client ID, which ends in `.apps.googleusercontent.com`. It isn't secret. Put it in both `site.config.json` (`googleClientId`) and `worker/wrangler.toml` (`GOOGLE_CLIENT_ID`).

### 2. GitHub: permission to save

Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) for **only this repository**, with **Contents: Read and write** and **Actions: Read-only**. Pick a long expiry and set a reminder: when it runs out, publishing stops until you make a new one.

### 3. Cloudflare: the server

In the `worker` folder:

```bash
npx wrangler login
```

```bash
npx wrangler deploy
```

That prints the server's address, like `https://gillian-site-editor.NAME.workers.dev`. Put it in `site.config.json` as `apiUrl`. Then set the secrets. Each command asks for the value; don't put any of them in a file, because this repository is public.

```bash
npx wrangler secret put GITHUB_TOKEN
```

```bash
npx wrangler secret put ALLOWED_EMAILS
```

```bash
npx wrangler secret put SESSION_SECRET
```

- `ALLOWED_EMAILS`: the Google accounts that may edit, separated by commas. Hers, and yours if you want.
- `SESSION_SECRET`: at least 32 random characters. `openssl rand -base64 32` makes one. Changing it signs everyone out.

Commit `site.config.json` and `worker/wrangler.toml` to `main`. The editor is then live at `/admin/`.

### 4. Contact form

The form needs an email service. [Resend](https://resend.com) is free for this. Sign up **with the address that should receive messages**, since without a verified domain it only delivers to its own account's address. Create an API key, then:

```bash
npx wrangler secret put RESEND_API_KEY
```

```bash
npx wrangler secret put CONTACT_TO
```

Until this is done, the form tells visitors it can't be submitted.

## Fonts

The original uses two Adobe fonts, Proxima Nova and AW Conqueror Didot, through Squarespace's licence. They can't be copied into this repository. The site uses close open-licensed matches (Metropolis and Bodoni Moda) scaled to the same widths.

For the real ones, anyone with a Creative Cloud subscription can make a web project at [fonts.adobe.com](https://fonts.adobe.com) with both families (Proxima Nova in 400, 400 italic, 500, 600, 700 and 700 italic). Put its ID in `site.config.json` as `adobeFontsKit`. Nothing else changes.

## Move the domain

Do this last, once she's happy with the copy.

1. Check for anything changed on Squarespace since the import. `npm run import` fetches everything again, but **it overwrites `content/`**, so only use it before she starts using the new editor.
2. Save the full-size originals from Squarespace. This repository has 2500 px versions; some originals are over 8000 px.
3. In **Settings → Pages**, set the custom domain to `gilliannhaigh.com`.
4. At the domain's DNS (Squarespace Domains), remove the existing website records and add:
   - `A` records for `@`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - a `CNAME` for `www`: `rsteth.github.io`
   - leave any `MX` records alone, or email stops working
5. When the certificate is ready, tick **Enforce HTTPS**.
6. Cancel the Squarespace **website** plan, but keep the **domain** registration.

## Differences from the original, on purpose

- On the 2020 page, the last thumbnail is squashed to a sliver on Squarespace. Here it shows properly.
- On phones, the 3D tour on the Headline Gallery page fits the screen instead of running off it.
- Images have useful descriptions for screen readers and search engines instead of file names.
