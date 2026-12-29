# BILLAL STUDIO
Static website hosting: Cloudflare Workers (app + a separate origin for hosted sites) and Supabase (auth, database, storage). Needs Node.js 20+ (a computer or GitHub Codespaces).

## Setup
1. Create a project at supabase.com. In SQL Editor run all of `schema.sql`.
2. Project Settings > API Keys: copy the Project URL, publishable key and secret key.
3. Create a free account at cloudflare.com. Run `npm install` then `npx wrangler login`.
4. Put the Supabase URL in both wrangler*.toml files and the publishable key in `wrangler.toml`.
5. `npm run deploy:sites`, then copy its URL into `SITES_URL` in `wrangler.toml`.
6. `npm run deploy:app`
7. Set the secret on BOTH Workers (never put it in a file under public/):
       npx wrangler secret put SUPABASE_SECRET_KEY
       npx wrangler secret put SUPABASE_SECRET_KEY -c wrangler.sites.toml
8. Supabase > Authentication > URL Configuration: set Site URL to the app URL; add `APP_URL/**` to Redirect URLs.
9. Email: Supabase's built-in mailer is only for testing (tiny limits, team addresses). For real sign-up confirmation and password reset, add custom SMTP (for example Brevo's free plan) under Authentication > SMTP.
10. Sign up in your app, then make yourself admin in SQL Editor:
       update profiles set role='admin' where email='you@example.com';
    Admin login is at `APP_URL/#admin-login`.

Local run: copy `.dev.vars.example` to `.dev.vars`, then `npx wrangler dev`.

## URLs
Default: `https://billal-sites.NAME.workers.dev/project-slug/`. Use relative paths (`style.css`, not `/style.css`).
For `slug.yourdomain.com`: buy a domain, add it to Cloudflare, add a proxied `*` DNS record, add to `wrangler.sites.toml`
`routes = [{ pattern = "*.yourdomain.com/*", zone_name = "yourdomain.com" }]`, set `SITE_DOMAIN` in both files, redeploy.
Use a domain that is NOT the one serving your dashboard.

## Free-tier limits (check current pricing pages)
- Workers Free has daily request and tight CPU-time limits; large ZIPs can fail. Keep uploads small. A paid plan raises this.
- Supabase Free limits storage, database size and bandwidth, and pauses inactive projects.
- Each upload is capped at 40 files (change MAX_FILES only on a paid Workers plan).

## Security notes and limits
- Hosted pages run sandboxed: cookies, localStorage and service workers do not work in them.
- Uploaded code is only served as static files, never run on the server.
- No automatic malware or phishing scan: review projects in the admin panel.
- Admin lists show the latest 500 users and 1000 projects.
- "Edit project" renames; to change files use "Update website". There is no in-browser code editor.
