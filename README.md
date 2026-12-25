# Zvro Services — Project and UI Reference

> Project context for developers, designers, and AI assistants (including Perplexity). Treat this file as the current source of truth for the intended product, visual language, page structure, and implementation boundaries. When making changes, inspect the existing code first, preserve the established design system, and keep the result deployable on Cloudflare Pages.

## 1. What this project is

Zvro Services is a dark, editorial-style digital storefront and service status site. The current product categories are **R6**, **Rust**, and **HWID**. Visitors can browse categories and listings, see live service availability, join the Zvro Discord, and start checkout for configured products. Discord OAuth provides customer sign-in and checks a configured Discord guild role for access to the private dev/admin page.

The site is built as static HTML/CSS/JavaScript plus Cloudflare Pages Functions. Product, category, account, order, and status data are backed by Cloudflare D1; uploaded artwork is held in a private R2 bucket. Payment checkout is integrated with Stripe when its secrets and webhook are configured.

The project is deployed to Cloudflare Pages at `https://zvroservices.ink`. The connected GitHub repository is `0xzvro/zvro-services`.

## 2. Product and brand direction

- Brand name: **Zvro Services**.
- Core areas: **R6**, **Rust**, **HWID**.
- The public interface should feel like one cohesive storefront, not a generic dashboard template.
- Keep the layout structure editorial and deliberate: a clear header, strong large type, short supporting copy, category navigation, prominent artwork, focused content blocks, and a compact footer.
- The visual identity is dark charcoal/near-black with restrained violet accents and off-white/light catalog surfaces. Avoid introducing unrelated green accents, generic neon gradients, or a new color system without a clear design reason.
- The ZV mark/logo is part of the brand. Keep it legible and do not distort it.
- Discord should be represented in navigation with the current accessible Discord-symbol icon button, linking to `https://discord.gg/VFGTdncfqm`. Keep a usable accessible name/title for assistive technology.
- There is no About page. Do not add one unless the project owner explicitly changes this requirement.
- Categories must be actual navigable links and selectable destinations. Preserve the current R6/Rust/HWID links and category routes.

## 3. Visual system

### Palette and surfaces

Primary tokens are currently declared in `public/styles.css`:

| Token | Current value | Use |
| --- | --- | --- |
| `--bg` | `#101014` | Main dark page background |
| `--surface` | `#19191f` | Panels, status rows, cards on dark pages |
| `--surface-raised` | `#202027` | Elevated dark surface |
| `--paper` | `#f4f3f1` | Light catalog/section background and light actions |
| `--ink` | `#141418` | Text on light surfaces |
| `--muted` | `#a3a2aa` | Muted copy on dark surfaces |
| `--line` | `rgba(255,255,255,.13)` | Fine borders/dividers on dark surfaces |
| `--accent` | `#b337ff` | Violet brand accent |
| `--accent-soft` | `#c887ff` | Lighter accent, eyebrow labels, highlights |
| `--font` | `Geist, Arial, sans-serif` | Main interface typography |

The core look uses dark backgrounds, subtle 1px separators, restrained violet glow, uppercase micro-labels with generous letter spacing, and very large tight-tracked headings. Light catalog surfaces create contrast and make category/product cards easy to scan. Do not turn every section into a card: preserve generous whitespace and clear section rhythm.

### Typography and composition

- Main display headings use responsive `clamp()` sizing, tight line height, and strongly negative letter spacing.
- Eyebrows and metadata use small uppercase text, a violet dot/rule motif, and tracked lettering.
- Body copy is muted and concise with comfortable line height.
- Technical labels and numeric details may use the bundled mono font.
- Header is a compact horizontal bar with the logo at left and navigation/actions at right.
- Buttons are rectangular with small corner radii, crisp text, and clear hover/focus states.
- Artwork should be allowed to carry the visual weight of category and product cards; avoid stretching images or covering important parts of an uploaded design.

### Responsive and accessibility expectations

- Layouts must work at desktop and mobile widths. Existing CSS uses responsive grids and small-screen adjustments; retain this behavior in additions.
- Preserve semantic headings, navigation labels, visible focus states, descriptive link names, and `aria-live` regions where content changes asynchronously.
- Icon-only controls need an accessible label. Discord icon has `aria-label`, `title`, and visually-hidden text.
- Avoid relying on color alone for status: the status label/text must accompany the colored dot.
- Buttons and links should be keyboard-operable and have a visible focus style.

## 4. Pages and what each page does

### `/` — storefront landing and category selection

File: `public/index.html`

The landing page has a shared brand header, navigation, a large hero area, and a catalog section. Hero copy presents Zvro Services and directs the visitor toward browsing. The visual hero uses the brand mark inside a decorative framed/graphic area. The catalog has category navigation and three category cards for R6, Rust, and HWID. Each category card links to its actual category page. The footer returns to the store and links to status.

The HTML includes useful static fallback content so the shell remains understandable before data loads. `public/assets/js/storefront.js` hydrates category/product areas from `/api/catalog`, updates sign-in navigation for logged-in users, and starts checkout when a product button is used.

### `/categories/r6.html`, `/categories/rust.html`, `/categories/hwid.html` — category landing/listing pages

Files: `public/categories/r6.html`, `public/categories/rust.html`, `public/categories/hwid.html`

Each route has a category-specific slug on the body (`data-category-slug`), breadcrumb, category title/description, category art, listing heading, product area, and links to the other categories. The pages have a meaningful empty state when there are no active listings. The storefront script replaces/updates the static content from D1 data. The category destinations must stay real links; do not replace them with inert tabs or non-interactive labels.

`public/category.html` is also a generic category document used by the current storefront script/checkout cancel link; preserve it unless routing is intentionally revised. Product pages must remain accessible by category after content is added from the admin page.

### `/status.html` — public service status

File: `public/status.html`

This is the public status page, not an admin-only view. It displays an overall status banner, individual service components, recent incident/update history, and a last-updated indication. Data comes from `/api/status`. Its empty/setup and loading states should remain clear and styled; do not show browser-default white controls or unreadable pale text on the dark background.

Status states are `unknown`, `operational`, `degraded`, and `outage`. Incident states are `investigating`, `identified`, `monitoring`, and `resolved`. The seeded components are Storefront, Checkout, and Discord sign-in. Admin can change component names, state, notes, and incident updates.

### `/account.html` — signed-in customer account

File: `public/account.html`

Shows the current Discord-authenticated user using `/api/auth/me` and offers sign-out. The account page should remain simple and focused; don’t imply that it contains order history unless that feature is actually implemented.

### `/admin/` — private dev/admin workspace

File: `public/admin/index.html`

This page is referred to in the product as the **Dev page**. It is protected by Discord role-based admin authorization in Pages Functions. It contains four management areas:

1. **Categories** — create, edit, delete, sort, show/hide; fields include title, slug, description, image, order, visibility.
2. **Products** — create, edit, delete, assign category, set title/slug/description/USD price/order/visibility, upload artwork, and show/hide.
3. **Service status** — add/remove status components, edit service name and message, choose status, then save. It also posts and deletes incident updates.
4. **Orders** — shows recent recorded orders with product, customer email where present, amount, and state.

The visual pattern is dark panels over the dark page, with rows and form controls on darker surfaces. Inputs/selects/textareas must retain dark backgrounds and readable light text. The previous white-field bug should not return. `public/assets/js/admin.js` owns rendering, editing, upload conversion, and API calls. Keep admin workflows direct and understandable to a first-time store owner.

### `/checkout/success.html` — Stripe return page

File: `public/checkout/success.html`

Stripe returns customers here after checkout. It communicates that payment confirmation is completed by the webhook and gives a Discord support path. This page is a return/confirmation surface; it should not claim payment is final unless backend/webhook data confirms that.

## 5. Shared navigation and UI components

The shared header currently appears across pages and contains:

- Brand image and “ZVRO / SERVICES” wordmark, linked to home.
- Home/Store, Products (where relevant), and Status links.
- Discord icon button to the invite.
- Sign-in link to `/api/auth/discord/start`, which changes to an account or Dev page link when `/api/auth/me` returns an authenticated user.
- A primary browse/store action where appropriate.

The shared footer repeats the brand identity, copyright or admin context, and a context-specific link (status, products, or back to store). Maintain consistency across routes and ensure relative asset paths work on nested routes. The Discord icon currently uses an absolute path `/assets/img/discord-symbol.svg` so it resolves from nested routes.

## 6. Front-end file map

```text
public/
  index.html                    Storefront landing and category selector
  status.html                   Public status page
  account.html                  Discord account page
  category.html                 Generic category/checkout return document
  categories/
    r6.html                     R6 category page
    rust.html                   Rust category page
    hwid.html                   HWID category page
  admin/index.html              Private dev/admin interface
  checkout/success.html         Stripe return page
  styles.css                    Main brand/site/header/hero/catalog styles
  catalog.css                   Shared catalog, card, category styles and shared icon helpers
  pages.css                     Status/account/admin page-specific styles
  assets/css/app.css            Existing bundled utility/base stylesheet
  assets/fonts/fonts.css        Local font faces
  assets/js/storefront.js       Catalog hydration, sign-in navigation, checkout interaction
  assets/js/status.js           Public status rendering
  assets/js/account.js          Account fetch/render/logout
  assets/js/admin.js            Dev-page state, forms, uploads, status and orders
  assets/img/zv-logo.png        Brand mark
  assets/img/discord-symbol.svg Discord navigation symbol
  assets/img/categories/*.svg   Default category artwork
functions/
  _shared.js                    Response helpers, auth/session helpers, view mapping
  api/catalog.js                Public active catalog endpoint
  api/status.js                 Public status endpoint
  api/auth/discord/start.js     OAuth start
  api/auth/discord/callback.js  OAuth callback and role check
  api/auth/me.js                Current user/session endpoint
  api/auth/logout.js            Session deletion
  api/admin/catalog.js          Admin category/product CRUD
  api/admin/status.js           Admin status and incidents
  api/admin/orders.js           Recent orders endpoint
  api/admin/upload.js           Artwork upload endpoint
  api/media/[key].js            Public preview serving from R2
  api/checkout.js               Stripe Checkout Session creation
  api/stripe/webhook.js         Signed Stripe payment event handler
migrations/0001_init.sql        D1 schema and initial categories/status components
wrangler.toml                   Cloudflare Pages, bindings, and non-secret vars
vite.config.js                  Multi-page Vite build input/output
```

`dist/` is generated by the build. Edit source under `public/` and `functions/`, not generated output. `node_modules/` is installed dependency content and should not be manually edited.

## 7. Data and service behavior

### D1 schema

`migrations/0001_init.sql` creates:

- `categories`: slug/title/description/image references/visibility/sort order/timestamps.
- `products`: category, slug/title/description, integer cents, currency, art references, visibility/sort order/timestamps.
- `users`: Discord user ID, username, avatar, admin flag, timestamps.
- `sessions`: hashed session token, user reference, creation and expiration.
- `status_components`: name/state/message/order/update time.
- `status_incidents`: title/message/state/timestamps/resolution time.
- `orders`: product, Stripe session/payment intent, email, amount/currency/state/timestamps.

The migration seeds R6/Rust/HWID and three `unknown` status components. Existing production data is in Cloudflare D1, not in static HTML. The HTML fallback is not the source of truth once the APIs are connected.

### R2 artwork and PSD workflow

The admin artwork control accepts PNG, JPEG, and WebP. It also advertises PSD in the UI workflow. `admin.js` uses the `ag-psd` package in the browser to read the PSD’s merged canvas and create a WebP preview. The upload endpoint stores the preview and original source in R2. The public media endpoint serves the preview image, while the original PSD stays in the private bucket. If a PSD has no merged preview, the UI reports an error and asks for a flattened image export. Don’t claim that a full layered PSD editor exists: upload stores the original file and makes a preview; editing layers still requires a design application.

### Discord login and admin access

OAuth begins at `/api/auth/discord/start` and returns to `/api/auth/discord/callback`. The callback requests Discord `identify` and `guilds.members.read`, fetches the user and guild membership, then sets `users.is_admin` based on the configured admin role or optional ID allowlist. Sessions are stored as SHA-256 token hashes in D1 and sent using a secure, HttpOnly, SameSite=Lax cookie. Admin APIs use the shared `requireAdmin` check. The frontend hiding/showing a link is not an authorization boundary; server-side checks are required for all admin routes.

### Checkout and webhook

A product can be checked out only if it is active, its category is active, its price is above zero, and the Stripe secret is configured. `POST /api/checkout` creates a Stripe Checkout Session and records a pending order. Stripe webhook events update order state to paid or failed. The success page is not itself payment verification. Never place Stripe keys or Discord client secrets in public JavaScript or commit them to Git.

## 8. API route reference

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/catalog` | GET | Public active categories and products |
| `/api/status` | GET | Public components, incidents, overall state/update information |
| `/api/auth/discord/start` | GET | Begins Discord OAuth |
| `/api/auth/discord/callback` | GET | Handles Discord callback, membership/admin check, creates session |
| `/api/auth/me` | GET | Returns current user/admin state |
| `/api/auth/logout` | POST | Deletes the current session |
| `/api/admin/catalog` | GET | Admin catalog and user context |
| `/api/admin/catalog` | POST | Create/update category or product |
| `/api/admin/catalog` | DELETE | Delete category or product |
| `/api/admin/status` | GET | Admin status components and incident history |
| `/api/admin/status` | POST | Save status components or create incident |
| `/api/admin/status` | DELETE | Delete incident |
| `/api/admin/orders` | GET | Recent orders for admin |
| `/api/admin/upload` | POST | Upload preview and optional source artwork to R2 |
| `/api/media/:key` | GET | Serve public preview image |
| `/api/checkout` | POST | Create Stripe Checkout Session for an active product |
| `/api/stripe/webhook` | POST | Verify Stripe signature and update order state |

## 9. Cloudflare configuration

Cloudflare Pages project: `zvro-services`  
Build command: `npm run build`  
Build output directory: `dist`  
Repository root: repository root (no nested root directory)

`wrangler.toml` currently defines:

- `DB`: D1 binding to database `zvro-store`.
- `MEDIA`: R2 binding to bucket `zvro-media`.
- Non-secret vars including `SITE_URL`, Discord invite/client ID/guild ID/admin role ID, allowlist, and session TTL.

Required private Cloudflare Pages secrets include:

- `DISCORD_CLIENT_SECRET`
- `STRIPE_SECRET_KEY` (if live/test checkout is being used)
- `STRIPE_WEBHOOK_SECRET` (if Stripe webhook verification is being used)

`DISCORD_CLIENT_ID` is currently declared as a non-secret `[vars]` value in `wrangler.toml`; keep the deployed value aligned if it changes. Some dashboard configurations may manage variables through Wrangler instead; check the actual project settings before trying to add a duplicate dashboard variable. Never put secret values into this README, GitHub, client JS, or screenshots.

Discord application redirect URL for the custom domain:

```text
https://zvroservices.ink/api/auth/discord/callback
```

Stripe webhook URL:

```text
https://zvroservices.ink/api/stripe/webhook
```

Stripe webhook events used by the handler: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, and `checkout.session.async_payment_failed`.

## 10. Local development and deployment

Requirements: Node.js LTS and npm.

```powershell
npm install
npm run dev
```

The Vite development server is for the visual/static frontend. Cloudflare Pages Functions, OAuth, D1, R2, and Stripe API routes require the Pages local runtime:

```powershell
npm run pages:dev
```

For local OAuth, configure the local Discord callback URL `http://127.0.0.1:8788/api/auth/discord/callback` in the Discord application and place local-only variables in `.dev.vars` (ignored by Git). Apply the migration to local D1 if you need local database features.

Build:

```powershell
npm run build
```

Deploy manually through Wrangler after authentication:

```powershell
npx.cmd wrangler pages deploy dist --project-name zvro-services --branch main
```

Cloudflare Pages can also build on pushes to the connected GitHub branch. Keep source edits committed under `public/`, `functions/`, `migrations/`, or project configuration; do not commit `dist/` as the source of truth.

## 11. Change guidance for AI tools and contributors

When asked to modify this project:

1. Read this document and inspect the relevant existing page, stylesheet, and script before editing.
2. Keep the current Zvro brand, dark charcoal/violet/off-white palette, editorial layout, and shared navigation unless the owner asks for a redesign.
3. Keep R6, Rust, and HWID as real, navigable categories. New categories should be data-driven through the admin page/API, not hard-coded as decorative labels.
4. Preserve responsive layout and keyboard/accessibility behavior. Every icon-only button needs a label; forms need readable contrast and focus styles.
5. Keep admin functions protected in the Pages Function layer. Never rely only on hiding admin controls in the browser.
6. Treat D1 as the source for live catalog/status/orders and R2 as the source for uploaded artwork. Static HTML is a fallback shell.
7. Keep secrets out of Git and browser bundles. Do not invent credentials, payment state, or Discord authorization results.
8. Do not add an About page or replace Discord icon navigation with a plain text-only link without an explicit request.
9. Preserve Cloudflare Pages compatibility. The project uses Vite for static multi-page output and Pages Functions under `functions/`.
10. Explain which files changed and any setup requirement that remains. Avoid claiming a feature is production-ready if the external provider configuration or webhook has not been verified.

## 12. Known product boundaries

- Product/category content must be created or edited through the Dev page after Discord admin sign-in; seeded database values are the initial categories and empty status services.
- Checkout requires Stripe secrets and a configured webhook. A visible checkout action alone does not mean payment processing has been fully configured.
- The PSD flow generates a flattened preview and stores the source; it is not a browser-based PSD layer editor.
- Customer login currently establishes Discord identity/session. Do not imply account purchase history or automated product delivery unless such behavior is added and verified.
- Cloudflare bindings/secrets are environment configuration, not all stored in Git. Local and production environments may have different D1 databases and secrets.

## 13. Quick orientation

- Change the overall site design: `public/styles.css`.
- Change shared catalog/category presentation: `public/catalog.css`.
- Change status/admin/account page styling: `public/pages.css`.
- Change page content or shared navigation: the relevant HTML under `public/`.
- Change public catalog hydration or checkout button behavior: `public/assets/js/storefront.js`.
- Change admin interactions: `public/assets/js/admin.js`.
- Change status rendering: `public/assets/js/status.js`.
- Change login, catalog, status, upload, or checkout behavior: matching route under `functions/api/`.
- Change tables/seed data: add a new migration under `migrations/`; don’t casually rewrite an already applied production migration.
- Change Cloudflare bindings/public settings: `wrangler.toml` and the Cloudflare Pages project settings, keeping private secrets in the dashboard/secret store.
