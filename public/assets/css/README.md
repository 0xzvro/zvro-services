# Styles

Each page links, in order: `assets/fonts/fonts.css`, `styles.css`, then its own page stylesheet.
`styles.css` only imports the four shared files:

- `tokens.css`: every color, size, radius, shadow and timing
- `base.css`: reset and element defaults (margins are 0, headings use the type scale)
- `components.css`: `.container`, `.eyebrow`, `.sr-only`, `.button` / `.page-button` (add `secondary`, `danger`, `small`), `.field`, `.input`, `.skeleton`
- `shell.css`: header, mobile menu, footer

## Header and footer

The markup is in `public/partials/`. `vite.config.js` inserts it where a page has these comments:

```html
<!-- header active="status" -->          store or status
<!-- header section="store" -->          highlights Store on a page inside it, such as a category
<!-- header logout="account-logout" -->  sign-out button with this id, replacing the sign-in link
<!-- footer -->
```

Keep `<main id="main" tabindex="-1">` on every page. The skip link points to it.
`assets/js/shell.js` runs the mobile menu and loads with the footer.
The sign-in link (`.login-link`) is updated by `storefront.js`, so pages with that link must load it.

## Cart link

`shell.css` styles `.cart-link` and `.cart-count`. Place this just before the Discord link in `partials/header.html`:

```html
<a class="cart-link" href="/cart.html" aria-label="Cart" title="Cart"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2.2l2.3 11h10.3L20 7.5H6"/><circle cx="8.8" cy="19.2" r="1.3"/><circle cx="16.6" cy="19.2" r="1.3"/></svg><span class="cart-count" data-cart-count aria-hidden="true" hidden></span></a>
```

Hide the count when the cart is empty, and put the number in the link's `aria-label`.
