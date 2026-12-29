# Zvro Services — Project and UI Reference

> Project context for developers, designers, and AI assistants (including Perplexity). Treat this file as the current source of truth for the intended product, visual language, page structure, and implementation boundaries. When making changes, inspect the existing code first, preserve the established design system, and keep the result deployable on Cloudflare Pages.

## 1. What this project is

Zvro Services is a dark, editorial-style digital storefront and service status site. The current product categories are **R6**, **Rust**, and **HWID**. Visitors can browse categories and listings, see live service availability, join the Zvro Discord, and start checkout for configured products. Customers sign in with Discord or with a code sent by email. Discord OAuth also checks a configured Discord guild role for access to the private dev/admin page.

The site is built as static HTML/CSS/JavaScript plus Cloudflare Pages Functions. Product, category, account, order, and status data are backed by Cloudflare D1; uploaded artwork is held in a private R2 bucket. Payment checkout is integrated with Stripe when its secrets and webhook are configured.

The project is deployed to Cloudflare Pages at `https://zvroservices.ink`. The connected GitHub repository is `0xzvro/zvro-services`.

## 2. Product and brand direction

- Brand name: **Zvro Services**.
- Core areas: **R6**, **Rust**, **HWID**.
- The public interface should feel like one cohesive storefront, not a generic dashboard template.
- Keep the layout structure editorial and deliberate: a clear header, strong large type, short supporting copy, category navigation, prominent artwork, focused content blocks, and a compact footer.
- The visual identity is black, grey, and white. The only bright colors are the five status colors, plus red for errors and delete buttons. Avoid boxed-in, blocky layouts: use spacing, soft fills, and rounded shapes instead of borders.
- The ZV mark/logo is part of the brand. Keep it legible and do not distort it.
- Discord should be represented in navigation with the current accessible Discord-symbol icon button, linking to `https://discord.gg/VFGTdncfqm`. Keep a usable accessible name/title for assistive technology.
- There is no About page. Do not add one unless the project owner explicitly changes this requirement.
- Categories must be actual navigable links and selectable destinations. Preserve the current R6/Rust/HWID links and category routes.

## 3. Visual system

### Palette and surfaces

All tokens (color, type, spacing, radii, shadows, motion) are declared in `public/assets/css/tokens.css`. The main ones:

| Token | Use |
| --- | --- |
| `--color-bg`, `--color-surface`, `--color-surface-2`, `--color-surface-3` | Backgrounds, stepping up from near-black |
| `--color-text`, `--color-text-soft`, `--color-text-muted` | Text, all AA contrast on every surface |
| `--color-accent-soft`, `--color-accent-ink` | Near-white main buttons and the text on them |
| `--color-fill` | Quiet buttons and icon buttons |
| `--color-status-*` | Operational (green), updating (yellow), down (red), maintenance (blue), limited (orange) |
| `--font-sans`, `--font-mono` | Geist and Geist Mono |

`public/assets/css/README.md` explains the stylesheet order, shared classes, and the header and footer.

### Typography and composition

- Main display headings use responsive `clamp()` sizing, tight line height, and strongly negative letter spacing.
- Eyebrows and metadata use small uppercase mono text with light tracking.
- Body copy is muted and concise with comfortable line height.
- Technical labels and numeric details may use the bundled mono font.
- Header is a compact horizontal bar with the logo at left and navigation/actions at right.
- Buttons are pills with crisp text and clear hover and focus states.
- Artwork should be allowed to carry the visual weight of category and product cards; avoid stretching images or covering important parts of an uploaded design.

### Responsive and accessibility expectations

- Layouts must work at desktop and mobile widths. Existing CSS uses responsive grids and small-screen adjustments; retain this behavior in additions.
- Preserve semantic headings, navigation labels, visible focus states, descriptive link names, and `aria-live` regions where content changes asynchronously.
- Icon-only controls need an accessible label. Discord icon has `aria-label`, `title`, and visually-hidden text.
- Avoid relying on color alone for status: the status label/text must accompany the colored dot.
- Buttons and links should be keyboard-operable and have a visible focus style.

## 4. Pages and what each page does

Link to pages without `.html`. Cloudflare Pages redirects the `.html` addresses, which costs an extra trip. Any address that doesn't exist gets `public/404.html` with a real 404.

`vite.config.js` adds a link preview (title, description, picture), a canonical address and the early font and catalog loads to every page's head. For products and categories, `functions/product.js`, `functions/category.js` and `functions/categories/[slug].js` replace the preview with the saved name, price and picture, because Discord and search engines don't run scripts. `functions/sitemap.xml.js` lists the public pages.

### `/` — storefront landing and category selection

File: `public/index.html`

The landing page has a hero with one main action, a live status strip from `/api/status`, three category cards (R6, Rust, HWID) that link to their pages, and the products.

The HTML includes useful static fallback content so the shell remains understandable before data loads. `public/assets/js/storefront.js` hydrates category/product areas from `/api/catalog`, updates sign-in navigation for logged-in users, and shows an “Add to cart” button for each product.

### `/categories/r6`, `/categories/rust`, `/categories/hwid` — category landing/listing pages

Files: `public/categories/r6.html`, `public/categories/rust.html`, `public/categories/hwid.html`

Each route has a category-specific slug on the body (`data-category-slug`), breadcrumb, category title/description, category art, listing heading, product area, and links to the other categories. The pages have a meaningful empty state when there are no active listings. The storefront script replaces/updates the static content from D1 data. The category destinations must stay real links; do not replace them with inert tabs or non-interactive labels.

`public/category.html` is also a generic category document used by the current storefront script/checkout cancel link; preserve it unless routing is intentionally revised. Product pages must remain accessible by category after content is added from the admin page.

### `/status` — public service status

File: `public/status.html`

This is the public status page, not an admin-only view. It displays an overall status banner, individual service components, recent incident/update history, and a last-updated indication. Data comes from `/api/status`. Its empty/setup and loading states should remain clear and styled; do not show browser-default white controls or unreadable pale text on the dark background.

Service states are `operational`, `updating`, `down`, `maintenance`, and `limited`, plus `unknown` until one is set. Products use the same five. A product that is `down` or in `maintenance` can't be bought (`saleBlock` in `public/assets/js/statuses.js`, which checkout also uses); an order placed before that is still delivered. Incident states are `investigating`, `identified`, `monitoring`, and `resolved`. The seeded components are Storefront, Checkout, and Discord sign-in. Admin can change component names, state, notes, and incident updates.

### `/account` — signed-in customer account

File: `public/account.html`

Shows the signed-in customer using `/api/auth/me`, their store balance using `/api/balance` (`assets/js/balance.js`), their past orders using `/api/orders`, and sign-out. Each order shows its payment state and, for each product, its keys, download link, and any note from an admin. Customers only ever see their own orders. Signed-out visitors get the sign-in choices here (`assets/js/sign-in.js`).

### `/product?slug=<product slug>` — product page

Files: `public/product.html`, `public/assets/js/product-page.js`

Every product card links here. The page shows the artwork, full description (line breaks are kept), price, status and stock, an "Add to cart" button, and up to three more products from the same category. A product with license lengths also has a choice of lengths, which sets the price and stock shown; its card says "From" and links here instead of adding to the cart. Data comes from `/api/catalog`; the card and the page share `buyArea()` in `storefront.js`. Changing a product's slug on the Dev page changes its link.

### `/cart` — cart

Files: `public/cart.html`, `public/assets/js/cart-page.js`, `public/assets/js/cart.js`

The header’s cart button and every `data-cart-add` button open a small panel (`assets/js/cart-panel.js`) with the items, total and checkout. `cart-view.js` holds what the panel and this page share. The cart is kept in the browser as product ids, license lengths and quantities only. Titles and prices come from `/api/catalog`, and the server prices the order again at checkout. Checking out needs a sign-in, because keys and downloads are delivered to the customer’s account.

### `/admin/` — private dev/admin workspace

File: `public/admin/index.html`

This page is referred to in the product as the **Dev page**. It is protected by Discord role-based admin authorization in Pages Functions. It opens with an overview: what stops the store from selling or delivering, and the last 30 days of sales. Below it are seven management areas:

1. **Categories** — create, edit, delete, sort, show/hide; fields include title, slug, description, image, order, visibility.
2. **Products** — create, edit, delete, assign category, change the price and status in the list, set title/slug/description/USD price/order/visibility, upload artwork, show/hide, and give a price to each license length.
3. **Service status** — add/remove status components, edit service name and message, choose status, then save. It also posts, updates and deletes incidents.
4. **Automatic delivery** — per product: an uploaded file or a download link, and a stock of keys for each license length, one given out per unit sold.
5. **Orders** — shows recent orders with customer, products, amount, payment and delivery state. An admin can deliver by hand, deliver from stock, or send a failed Discord message or email again, search every order, and mark one as refunded, which takes its key and download off the customer’s account. It sends no money, but an order paid from a store balance gets its money back there.
6. **Balances** — what customers have on their store balance, with every change. An admin can add or take money, with a note that the customer sees.
7. **Loader and Discord bot** — holds the Zvro Loader `.exe` that customers get with their order and from `/getloader`, and adds the slash commands to the server.

The visual pattern is dark panels over the dark page, with rows and form controls on darker surfaces. Inputs/selects/textareas must retain dark backgrounds and readable light text. The previous white-field bug should not return. `public/assets/js/admin.js` owns rendering, editing, upload conversion, and API calls. Keep admin workflows direct and understandable to a first-time store owner.

### `/checkout/success` — Stripe return page

File: `public/checkout/success.html`

Stripe returns customers here after checkout. It asks `/api/checkout` whether the webhook has confirmed the payment and delivered the order, and links to the account page. This page is a return/confirmation surface; it should not claim payment is final unless backend/webhook data confirms that.

## 5. Shared navigation and UI components

The header and footer are written once, in `public/partials/`. `vite.config.js` inserts them where a page has a `<!-- header -->` or `<!-- footer -->` comment. The header contains:

- The ZV mark and name, linked to home.
- Links, Store and Status unless changed on the Dev page. Categories are reached from the home page and the footer.
- A cart button, which opens a small cart panel.
- The Discord icon button to the invite.
- A sign-in link to `/api/auth/discord/start`, or to the account page when email sign-in is on. It changes to a "My account" link when `/api/auth/me` returns a user. Admins open the Dev page from their account page.

Below 680px the links move into a menu, run by `public/assets/js/shell.js`. The footer links to the categories, status, and Discord.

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
  checkout/crypto.html          Crypto payment page
  product.html                  Product page
  cart.html                     Cart page
  partials/                     Shared header and footer
  styles.css                    Imports the shared stylesheets
  catalog.css                   Home, category, and product styles
  assets/css/tokens.css         Design tokens
  assets/css/                   Base, components, header/footer, status, cart, account, and Dev page styles
  assets/fonts/fonts.css        Local font faces
  assets/js/storefront.js       Catalog hydration, sign-in navigation, checkout interaction
  assets/js/status.js           Public status rendering
  assets/js/account.js          Account fetch/render/logout
  assets/js/sign-in.js          Discord and email sign-in choices
  assets/js/site-content.js     Editable storefront text: originals, limits, HTML
  assets/js/admin-site.js       Storefront editor on the Dev page
  assets/js/admin.js            Dev-page state, forms, uploads, status and orders
  assets/img/zv-logo.png        Brand mark
  assets/img/discord-symbol.svg Discord navigation symbol
  assets/img/categories/*.svg   Default category artwork
functions/
  _middleware.js                Puts the text saved on the Dev page into every page
  _site.js                      Reads that text from D1
  _shared.js                    Response helpers, auth/session helpers, view mapping
  api/catalog.js                Public active catalog endpoint
  api/status.js                 Public status endpoint
  api/auth/discord/start.js     OAuth start
  api/auth/discord/callback.js  OAuth callback and role check
  _roles.js                     Admin role checks with Discord
  _accounts.js                  Linking Discord and email to one account
  _email.js                     Sends codes and orders through Resend
  api/auth/email/start.js       Sends a sign-in code, with limits
  api/auth/email/verify.js      Checks the code and signs in
  api/auth/me.js                Current user/session endpoint
  api/auth/logout.js            Session deletion
  api/admin/catalog.js          Admin category/product CRUD
  api/admin/status.js           Admin status and incidents
  api/admin/orders.js           Recent orders endpoint
  api/admin/upload.js           Artwork upload endpoint
  api/media/[key].js            Public preview serving from R2
  api/checkout.js               Stripe Checkout Session creation
  _chains.js                    Coins, prices, and reading the blockchains
  _crypto.js                    Matches crypto payments to orders
  _loader.js                    Key lookup for Zvro Loader, and which files only it gets
  _discord.js                   Bot requests, signatures and command setup
  _automod.js                   The /automod panel and Discord's word filter rule
  _staff-keys.js                Keys that staff make with /genkey
  _loader-app.js                The Zvro Loader program for orders and /getloader
  api/discord/interactions.js   Answers the slash commands
  _keygen.js                    Makes, suspends and restores license keys in Keygen
  api/crypto/[order].js         State of a crypto payment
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
- `orders`: customer, first product, Stripe session/payment intent, email, amount/currency/state/timestamps.

`migrations/0003_order_items_and_delivery.sql` adds:

- `order_items`: each product in an order with the title, price and quantity it was sold at, and its delivery.
- `product_delivery`: whether a product gives out keys, and its download link or, since `0007_product_files.sql`, its uploaded file.
- `product_keys`: key stock. A key with an `order_item_id` belongs to that customer and is never given out again.

`migrations/0004_home_hero.sql` adds `home_hero`, one optional row with the home page's top section as edited on the Dev page. With no row, the text and artwork in `public/index.html` are shown. `functions/index.js` puts the saved version into the page on the server, and `functions/api/admin/home.js` (GET, POST, DELETE, admins only) reads, saves and resets it. The editor is `public/assets/js/admin-home.js`; it repeats the original text, so change it together with `index.html`.

`migrations/0005_email_sign_in.sql` adds `users.email` and `email_codes`, and `0006_linked_sign_in.sql` adds `email_logins` and `sessions.method`. See Email login below.

`migrations/0010_keygen.sql` adds `product_delivery.key_source`, `keygen_products`, `keygen_policies` and `keygen_keys`. See Keygen below.

`migrations/0011_store_balance.sql` adds `balance_entries` and `orders.kind`. See Store balance below.

`migrations/0012_site_content.sql` adds `site_content`, one optional row with everything edited under Storefront on the Dev page: browser tab, header, home page headings, how buying works, questions, footer and page names. It is JSON that holds only the parts that differ from `BUILT_IN` in `public/assets/js/site-content.js`, which has the original text, the limits and the HTML for each part. `vite.config.js` builds the pages from it, `functions/_middleware.js` puts the saved version into every page on the server, and `public/assets/js/admin-site.js` is the editor.

Shared links follow the home page: the title and text are its headline and paragraph, and the picture is drawn from its top section and the header by `public/assets/js/admin-share.js`. That runs on the Dev page after each save, and when the page opens and the picture no longer matches. `/api/admin/share-card` stores it as `card` in `site_content`. Until then links show `assets/img/social.png`.

`public/_routes.json` keeps static files under `/assets/` from going through the middleware.

Apply new migrations before deploying the code that uses them: `npx wrangler d1 migrations apply zvro-store --remote`.

The migration seeds R6/Rust/HWID and three `unknown` status components. Existing production data is in Cloudflare D1, not in static HTML. The HTML fallback is not the source of truth once the APIs are connected.

### R2 artwork and PSD workflow

The admin artwork control accepts PNG, JPEG, and WebP. It also advertises PSD in the UI workflow. `admin.js` uses the `ag-psd` package in the browser to read the PSD’s merged canvas and create a WebP preview. The upload endpoint stores the preview and original source in R2. The public media endpoint serves the preview image, while the original PSD stays in the private bucket. Every other picture is saved as WebP, at most 2000 pixels wide or tall, by `assets/js/admin-pictures.js`, and its original goes to the private source files. If a PSD has no merged preview, the UI reports an error and asks for a flattened image export. Don’t claim that a full layered PSD editor exists: upload stores the original file and makes a preview; editing layers still requires a design application.

### Product files

The Dev page uploads a product's download file with `assets/js/admin-files.js` and `/api/admin/files`. The browser sends it in 10 MB parts, because Cloudflare refuses requests over 100 MB, and R2 joins them. The largest file is 2 GB, set in both of those files. Files are stored in the private bucket under `file-…`, which `/api/media` refuses to serve.

Customers download through `/api/download/<order item id>`. On every request it checks that the signed-in customer owns that order line, and that it is paid and delivered. Signed-out visitors go to the account page, which starts the download after they sign in. Replacing the file deletes the old one, and earlier buyers get the new one. If a product has both a file and a link, the file is used.

### Discord login and admin access

OAuth begins at `/api/auth/discord/start` and returns to `/api/auth/discord/callback`. The callback requests Discord `identify` and `guilds.members.read`, fetches the user and guild membership, then sets `users.is_admin` based on the configured admin role or optional ID allowlist. Sessions are stored as SHA-256 token hashes in D1 and sent using a secure, HttpOnly, SameSite=Lax cookie. Admin APIs use the shared `requireAdmin` check. The frontend hiding/showing a link is not an authorization boundary; server-side checks are required for all admin routes.

### Email login

Email login is off, and hidden, until the `RESEND_API_KEY` secret exists. `/api/auth/email/start` sends a 6-digit code through Resend, and `/api/auth/email/verify` signs the customer in and creates the account the first time.

- An account with only an email has `email:<uuid>` in `users.discord_id`, so sessions and orders work the same way for both kinds. `users.email` is only read for accounts made before migration 0006.
- One account can have both. `email_logins` (migration 0006) says which account an address opens, and `functions/_accounts.js` holds the rules. Accounts are linked only from the account page, after the customer proves both: a Discord session plus an emailed code, or an email session plus a Discord sign-in. A matching address alone never links anything.
- An account with Discord always has the Discord id in `users.discord_id`. If the email already had its own account, its orders move to the Discord account and the email account ends. An address or Discord account that is already linked elsewhere is refused.
- `/api/auth/unlink` removes the way that is not in use now, so the customer always keeps one that works. Orders stay.
- `sessions.method` records how each session was opened. After an email sign-in, the Dev page opens only if the store's bot confirms the admin role of the linked Discord account (`adminAccess()` in `_shared.js`, `_roles.js`). The role is read again at most a minute later, anything unconfirmed is refused, and it closes `ADMIN_SESSION_TTL_SECONDS` after signing in. This means an admin's mailbox can open the Dev page.
- A code works once, for 10 minutes, only in the browser that asked for it, with 5 tries. The database keeps only hashes of it.
- Limits: one code each 30 seconds, 5 an hour and 10 a day per address; 8 an hour and 20 a day per network; `EMAIL_DAILY_CODES` (80) a day in total, so that some of Resend's free 100 a day are left for orders. Raise it in `wrangler.toml` after upgrading Resend. `email_codes` holds addresses and network addresses for these limits, and rows older than a day are deleted when the next code is sent.
- Email sessions last 7 days. Discord sessions keep `ADMIN_SESSION_TTL_SECONDS`.
- Delivered orders are also emailed to the account's address, never to one typed at checkout. `order_items.discord_state` records that email too.

### License lengths

A product can be sold for 1 day, 3 days, 1 week, 1 month or lifetime, each with its own price and its own keys. The list is in `public/assets/js/licenses.js`, which the functions import too. Add a length there and nothing else has to change, but never change an id, because keys and orders are stored with it.

- `product_licenses` (migration 0009) holds the prices. A product with no rows has one price, `products.price_cents`. With rows, saving the product sets `price_cents` to the lowest one, for everything that says "From".
- `product_keys.license` and `order_items.license` say which length a key is for and which one was bought. A customer only gets a key for the length they paid for. An empty value means a product without lengths.
- The order line's title includes the length, such as "Rust Pro (1 week)", so the account page, emails, Discord messages and the Dev page all show it.
- If a length is taken off sale, its unused keys and waiting orders stay on the Dev page. The download is the same for every length.
- The store does not show when a license ends. Keys from Keygen are timed there, and pasted keys by the system that made them.

### Keygen

Each product gets its keys from a pasted list or from [Keygen](https://keygen.sh), chosen on the Dev page (`product_delivery.key_source`, migration 0010). Keygen is off until the `KEYGEN_TOKEN` secret exists. `KEYGEN_ACCOUNT_ID` is in `wrangler.toml`. The code is `functions/_keygen.js`.

- Saving a product with Keygen makes one Keygen product for it and one policy for each length it is sold for. Their ids are in `keygen_products` and `keygen_policies`. If one is deleted in Keygen, it is made again.
- When an order is paid, the store picks random keys, saves them in `keygen_keys`, and then asks Keygen to make licenses with exactly those keys. Asking again after a lost answer therefore never makes a second one. The customer gets the keys once all of the line's keys exist.
- If Keygen can't make a key, the paid order waits, and the Dev page says why. Visits to the store try again, at most once a minute for each order, and so does "Deliver now". While a paid order waits because the plan is full or the token is refused, Keygen products show as out of stock. A short outage does not stop sales.
- Marking an order as refunded suspends its keys, and undoing it turns them on again.
- The time starts when a key is first activated on a PC (the policy's `expirationBasis` is `FROM_FIRST_ACTIVATION`), not when it is bought or merely checked. 1 month is 2,629,746 seconds, Keygen's own value. Zvro Loader links each key to the first PC that uses it. Re-saving a product under Automatic delivery updates the basis on policies made by an older version.
- Only the order number is sent to Keygen, nothing about the customer. So every key counts by itself toward the plan's limit of active users.
- Keygen revokes an admin token when that admin changes their password, two-factor sign-in or permissions. Make a new one and replace the secret.

A program checks a key with this request. It needs no token, and no token may ever be put in a program.

```http
POST https://api.keygen.sh/v1/accounts/<KEYGEN_ACCOUNT_ID>/licenses/actions/validate-key
Content-Type: application/vnd.api+json
Accept: application/vnd.api+json

{ "meta": { "key": "<the customer's key>", "scope": { "product": "<product ID from the Dev page>" } } }
```

Open the program only if `meta.valid` is `true`. Otherwise `meta.code` says why, such as `EXPIRED`, `SUSPENDED`, `NOT_FOUND` or `PRODUCT_SCOPE_MISMATCH`. The product is required, so a key for one product can't open another. `data.attributes.expiry` is the end date, or `null` for lifetime. To catch a faked server, verify the [response signature](https://keygen.sh/docs/api/signatures/) with the account's public key.

### Zvro Loader

Zvro Loader is the Windows app that starts what customers bought. Files of products with Keygen keys are given out only through it: the account page, emails and `/api/download` never show them. `LOADER_ONLY` in `functions/_loader.js` is that rule. To release or update a product, upload its file under Automatic delivery on the Dev page. The app gets the newest one on every start.

- `POST /api/loader/activate` links a key to the PC (`device`, a hash made by the app) with the `KEYGEN_TOKEN` secret, and returns the key's Keygen product. The Keygen policies allow one PC for each key. To move a customer to a new PC, delete the machine in Keygen.
- `POST /api/loader/download` checks the key, product and PC with Keygen, then streams the file from R2. There is no link to share.
- Both only accept keys that this store made and whose order is still paid, so guessed keys never reach Keygen's daily request limit. A key made by hand in the Keygen dashboard does not work in the app.
- The app itself is uploaded once, under Loader and Discord bot on the Dev page (`functions/_loader-app.js`). `/api/download/loader` gives it to signed-in customers with a paid order. The account page, emails and Discord messages link there, and `/getloader` sends the same file. Upload a new version to replace it everywhere.

### Discord commands

The store's bot has slash commands that Pages Functions answer, so no bot program has to run anywhere. "Add to server" under Loader and Discord bot on the Dev page registers them and gives Discord the address `/api/discord/interactions`. Press "Update commands" after changing `connectCommands()` in `functions/_discord.js`.

- `/genkey product length amount` makes up to 10 keys, for staff only: the `ADMIN_ROLE_ID` role or `ADMIN_DISCORD_IDS`. Discord also hides it from members when the admin role has a permission they don't, but the check in the function is what protects it.
- The keys are a paid order of $0 with `stripe_session_id` starting with `staff:` and the staff member's name in `payment_intent_id`. So they work in Zvro Loader, show under Orders, and can be turned off there. They don't count as sales.
- `/getloader` sends the uploaded loader to staff, to the customer role (`CUSTOMER_ROLE_ID`, or the role called Customer), and to anyone with a paid order on that Discord account.
- `/automod` shows the blocked words to staff, with buttons to add and remove them and to turn the filter on or off. `functions/_automod.js` keeps them in a rule of Discord's own AutoMod, so Discord blocks the message before anyone sees it and nothing has to read the chat. The rule is the only copy of the list. The admin role is exempt. The bot needs the Manage Server permission.
- Every reply is only visible to the person who used the command.
- Requests are refused unless Discord signed them in the last five minutes. The public key is read with the bot token. Replies are filled in after the first answer, because Discord only waits three seconds.

### Checkout and webhook

A product can be checked out only if it is active, its category is active, and its price is above zero. Stripe is offered only when `CARD_PAYMENTS` is `"on"` in `wrangler.toml` and both Stripe secrets are set. It is off now, at the owner’s request, so checkout is crypto only. `POST /api/checkout` takes the cart, records a pending order for the signed-in customer, and creates a Stripe Checkout Session. Stripe webhook events update order state to paid or failed.

When an order is paid, `functions/_delivery.js` gives each product its keys and download in one transaction. Repeated events change nothing. If there are not enough keys, the order waits, and adding keys on the Dev page delivers waiting orders oldest first. Products with no keys, file or link are delivered by hand. If the `DISCORD_BOT_TOKEN` secret is set, the customer also gets a direct message if they have Discord, and an email if they have an email and `RESEND_API_KEY` is set. If neither arrives, the Dev page shows it and the profile still has everything.

The success page is not itself payment verification. Never place Stripe keys or Discord client secrets in public JavaScript or commit them to Git.

### Crypto payments

Customers can pay with Bitcoin, SOL or ETH instead of Stripe. USDT on Ethereum (ERC-20) is built but off, because `CRYPTO_USDT_ETH_ADDRESS` is empty. The money goes straight to the store's own receiving addresses, now from a Coinbase account, whose public addresses are the `CRYPTO_*` values in `wrangler.toml`. An empty address turns that coin off. ETH and USDT also stay off until the `BLOCKSCOUT_API_KEY` secret exists. The site never holds a private key or recovery phrase, so it can't move or refund anything.

- `POST /api/checkout` with a `coin` records a pending order and sends the customer to `/checkout/crypto?order=<id>`. Bitcoin, SOL and ETH use the current Coinbase price, or Kraken's if Coinbase is down. One USDT always counts as one dollar.
- Each order asks for a slightly different amount, usually less than 20 cents over the price. The exact amount is how `functions/_crypto.js` recognizes the payment, so a payment of any other amount is never matched.
- The price holds for 60 minutes. Payments made up to 90 minutes after checkout (24 hours for Bitcoin) still count. After that the order fails.
- Bitcoin needs one confirmation. Solana payments must be finalized, and Ethereum payments about 3 minutes old. Then the order is paid and delivered like a Stripe one.
- `functions/_chains.js` reads the public services: mempool.space and blockstream.info, public Solana RPC servers, and Blockscout. It looks when a payment page is open and when anyone loads the store or the Dev page, at most every 10 seconds per coin, or 20 on Ethereum to stay within Blockscout's free plan. With no visitors, `.github/workflows/check-payments.yml` loads the catalog about every 10 minutes, which does the same. GitHub turns that schedule off after 60 days without a commit; turn it on again under Actions.
- The Orders panel on the Dev page lists money that matched no order, and has "Mark as paid" for crypto orders.
- `migrations/0008_crypto_payments.sql` adds `crypto_payments` (what each order asks for), `crypto_transactions` (what arrived), and `crypto_checks`.

### Store balance

Customers can add $5 to $500 to a balance with crypto and pay for whole orders from it. It is store credit: it can't be cashed out or sent to someone else. The code is `functions/_balance.js`, which also holds those limits.

- The balance is never stored as a number. It is the sum of the account's rows in `balance_entries` (migration 0011), in US cents. Never edit or delete a row; add one that corrects it.
- A top-up is a row in `orders` with `kind = 'topup'` and no `order_items`, so it uses the same crypto payments, unmatched list and "Mark as paid" as a purchase. It points at a hidden product and category, both `store-balance`, which the Dev page leaves out. Don't delete them.
- The money is added in the same transaction that marks the top-up as paid, and a unique index allows one top-up row for each order. The customer gets the dollar amount they chose, whatever the coin does later.
- `POST /api/checkout` with `balance: true` saves the order, takes the money and marks it as paid in one transaction, or does nothing. The check that there is enough money is part of the statement that takes it, so the balance can't go below zero. The page sends `totalCents`, so a changed price is refused, and `attempt`, so trying again after a lost answer can't pay twice.
- Marking an order as refunded puts its money back on the balance if it was paid from there. Refunding a top-up takes the money off, and is refused if it was already spent; send the crypto back by hand.
- Linking or removing a way to sign in moves the balance with the orders.
- Sales on the Dev page count a purchase from a balance, not the top-up, so nothing is counted twice.

## 8. API route reference

| Route | Method | Purpose |
| --- | --- | --- |
| `/api/catalog` | GET | Public active categories and products |
| `/api/status` | GET | Public components, incidents, overall state/update information |
| `/api/auth/discord/start` | GET | Begins Discord OAuth |
| `/api/auth/discord/callback` | GET | Handles Discord callback, membership/admin check, creates session |
| `/api/auth/email/start` | POST | Sends a sign-in code by email |
| `/api/auth/email/verify` | POST | Checks the code, then creates a session or adds the email to a Discord account |
| `/api/auth/unlink` | POST | Removes one of two ways to sign in |
| `/api/auth/me` | GET | Returns current user/admin state |
| `/api/auth/logout` | POST | Deletes the current session |
| `/api/admin/catalog` | GET | Admin catalog and user context |
| `/api/admin/catalog` | POST | Create/update category or product |
| `/api/admin/catalog` | DELETE | Delete category or product |
| `/api/admin/status` | GET | Admin status components and incident history |
| `/api/admin/status` | POST | Save status components or create incident |
| `/api/admin/status` | DELETE | Delete an incident, or a service with `kind: "component"` |
| `/api/admin/orders` | GET | Recent orders for admin |
| `/api/admin/orders` | POST | Mark a crypto order as paid, mark an order as refunded, dismiss an unmatched payment, deliver by hand, deliver from stock, or resend the Discord message or email |
| `/api/admin/delivery` | GET, POST, DELETE | Download links and key stock |
| `/api/admin/files` | POST, PUT, DELETE | Upload, replace or remove a product's download file |
| `/api/download/:item` | GET | A delivered product's file, for the customer who bought it |
| `/api/download/loader` | GET | Zvro Loader itself, for customers with a paid order |
| `/api/loader/activate` | POST | Zvro Loader: links a key to a PC |
| `/api/loader/download` | POST | Zvro Loader: streams a product's file after checking its key |
| `/api/discord/interactions` | POST | Discord sends the bot's slash commands here |
| `/api/admin/discord` | GET, POST, PUT, DELETE | Add the commands to the server; upload or remove Zvro Loader |
| `/api/orders` | GET | The signed-in customer’s own orders |
| `/api/balance` | GET | The signed-in customer’s balance, its history and open top-ups |
| `/api/balance` | POST | Start adding money with a crypto payment |
| `/api/admin/balances` | GET, POST | Customers’ balances and history; add or take money |
| `/api/admin/share-card` | POST | Save the picture for shared links that the Dev page drew |
| `/api/admin/site` | GET, POST | Read or save the storefront's text, links and small pictures |
| `/api/admin/home` | GET, POST, DELETE | Read, save or reset the home page's top section |
| `/api/admin/upload` | POST | Upload preview and optional source artwork to R2 |
| `/api/media/:key` | GET | Serve public preview image |
| `/api/checkout` | POST | Create an order from the cart, with a Stripe Checkout Session or a crypto payment, or paid from the balance |
| `/api/checkout` | GET | Payment and delivery state of the customer’s own checkout |
| `/api/crypto/:order` | GET | What to send for the customer’s own crypto order, and whether it has arrived |
| `/api/stripe/webhook` | POST | Verify Stripe signature and update order state |

## 9. Cloudflare configuration

`public/_headers` sets the security headers. Its Content-Security-Policy only allows scripts and connections from the store itself, so a new outside service has to be added there first. Files with a hashed name are in `/assets/built/` and are cached for a year.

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
- `DISCORD_BOT_TOKEN` (optional: the bot token of the same Discord application used for sign-in, for delivery messages and for opening the Dev page after an email sign-in. The bot must be in the server)
- `RESEND_API_KEY` (optional: a Resend key with Sending access for `mail.zvroservices.ink`. Turns on email login and order emails)
- `SOLANA_RPC_URL` (optional: a private Solana RPC address, such as a free Helius one. The public servers limit busy callers)
- `KEYGEN_TOKEN` (optional: an admin token from Keygen. Lets Keygen make the license keys)
- `BLOCKSCOUT_API_KEY` (optional: a free key from dev.blockscout.com. Turns on ETH, and USDT if it has an address)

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
2. Keep the current Zvro brand, black, grey, and white palette, editorial layout, and shared navigation unless the owner asks for a redesign.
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
- Refunds are recorded by hand on the Dev page.
- The PSD flow generates a flattened preview and stores the source; it is not a browser-based PSD layer editor.
- Refunds made in Stripe do not update an order yet, and stopping a refunded customer’s key is up to the service that issued it.
- Bounced emails are not reported back to the site; look in the Resend dashboard.
- Discord only lets the bot message customers who share a server with it and accept direct messages.
- Cloudflare bindings/secrets are environment configuration, not all stored in Git. Local and production environments may have different D1 databases and secrets.

## 13. Quick orientation

- Change colors, type, or spacing across the site: `public/assets/css/tokens.css`.
- Change shared catalog/category presentation: `public/catalog.css`.
- Change status and account styling: `public/assets/css/service-pages.css`. Dev page styling: `public/assets/css/admin.css`.
- Change the header, footer, questions, steps or tab text: the Dev page, or the originals in `public/assets/js/site-content.js`. Other page content: the relevant HTML under `public/`. Header and footer layout: `public/partials/`.
- Change public catalog hydration or checkout button behavior: `public/assets/js/storefront.js`.
- Change admin interactions: `public/assets/js/admin.js`.
- Change status rendering: `public/assets/js/status.js`.
- Change login, catalog, status, upload, or checkout behavior: matching route under `functions/api/`.
- Change tables/seed data: add a new migration under `migrations/`; don’t casually rewrite an already applied production migration.
- Change Cloudflare bindings/public settings: `wrangler.toml` and the Cloudflare Pages project settings, keeping private secrets in the dashboard/secret store.
