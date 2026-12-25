# Zvro Services

Zvro Services is a storefront built for Cloudflare Pages. The pages are generated from the product and category records in Cloudflare D1, and product artwork is stored in Cloudflare R2. The `public` folder contains the website; `functions` contains the Cloudflare Pages API.

## Preview on your computer

1. Install the current Node.js LTS version.
2. In this folder, run `npm install` once.
3. Run `npm run dev` and open `http://127.0.0.1:8081/`.

The Vite preview serves the visual pages. Its sign-in link shows a note because Vite does not run the Cloudflare API. Discord login, admin tools, database, image uploads, status data, and Stripe checkout use the Cloudflare Pages local runtime; run `npm run pages:dev` after setting up the bindings below.

## Cloudflare Pages setup

Connect the `0xzvro/zvro-services` GitHub repository to Cloudflare Pages. Set the build command to `npm run build` and the output folder to `dist`. Keep the repository root as the project root. Add `zvroservices.ink` under Pages → Custom domains and follow Cloudflare's DNS instructions. DNS and the Pages domain binding are managed in Cloudflare, not by this repository.

Create a D1 database named `zvro-store` and an R2 bucket named `zvro-media`. Replace the placeholder D1 `database_id` in `wrangler.toml` with the ID Cloudflare gives you. Keep the binding names `DB` and `MEDIA`. Run the SQL migration once against the database:

```powershell
npx wrangler d1 migrations apply zvro-store --remote
```

For a local Pages preview, use `npx wrangler d1 migrations apply zvro-store --local` instead.

## Discord sign-in and admin access

Create a Discord application and add this exact OAuth2 redirect URL:

`https://zvroservices.ink/api/auth/discord/callback`

In Cloudflare Pages settings, add these secrets as encrypted variables: `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET`. Set the public variable `DISCORD_GUILD_ID` to your server ID and `ADMIN_ROLE_ID` to the ID of the role that should control the dev page. Turn on Developer Mode in Discord, then copy the server and role IDs. The Discord account signing in needs the chosen role. The site requests `identify` and `guilds.members.read` so it can check that role after sign-in. You can use `ADMIN_DISCORD_IDS` as an optional comma-separated emergency allowlist, but the role check is the normal path.

For local OAuth, also add `http://127.0.0.1:8788/api/auth/discord/callback` to the Discord application's allowed redirects. Create a `.dev.vars` file in the repository root with `SITE_URL=http://127.0.0.1:8788`, `DISCORD_CLIENT_ID=...`, and `DISCORD_CLIENT_SECRET=...`, then use `npm run pages:dev`. `.dev.vars` is ignored by Git. The D1 migration must also be applied locally before the login callback can save a session.

## Stripe checkout

Create a Stripe account and set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` as encrypted Cloudflare Pages secrets. Add this webhook endpoint in Stripe:

`https://zvroservices.ink/api/stripe/webhook`

Subscribe it to `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, and `checkout.session.async_payment_failed`. Checkout buttons stay unavailable until a product has a price above zero and the Stripe key is configured. Test with Stripe test keys before switching to live keys.

## Product art, status, and admin page

Sign in with an account that has the Discord admin role, then open `/admin/`. The page can add and edit categories and products, change prices and visibility, upload images, update service status, post incident notes, and view recent orders. Uploading a PSD creates a WebP storefront preview and keeps the original PSD in R2. R2 is private; the public media endpoint only serves uploaded preview images.

The public status page is `/status.html`. Its service list and incident history are edited from the dev page. The product and status pages will show a setup message until the D1 migration and Cloudflare bindings are active.

## GitHub updates

Changes pushed to the connected GitHub `main` branch can be built by Cloudflare Pages automatically. Keep secrets in Cloudflare settings; do not commit secret keys to this repository.
