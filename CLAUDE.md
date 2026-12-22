# Daria's Website

Portfolio site for visual artist Daria Shoshani (daria.l.sh@gmail.com), deployed at the custom domain via GitHub Pages. Amir (edenakshoti) is the developer collaborating with Daria.

## Stack

Vanilla HTML/CSS/JS — no build step, no framework, single-page site.

- `index.html` — all sections and markup (~51KB)
- `main.js` — all JS, ~1300 lines
- `style.css` — all styles
- `Font/` — CreatoDisplay family (OTF)
- `Images/` — gallery images + media
- `brand_assets/` — logo, CV PDF, portfolio PDF

## Site Sections (top to bottom)

Hero → Works → Archive → About → CV → Contact + Draw (overlay canvas tool)

## Key Features

**Works gallery**: image/video lightbox. Filename encodes metadata:
`Title--Year--Dimensions--SequenceNumber.ext` — parsed for captions.

**Archive**: randomized "lottery" gallery with flicker animation, historical images.

**Draw**: SVG canvas with 38+ color swatches, eraser, PNG export, uploads to ImgBB, sends via EmailJS.

**Private archive (`/archive/`)**: password login (Supabase Auth). Lists works, suggests prices, records sales and buyers, builds catalogues. Works can be marked *hidden* (visible only to Daria).

**Hidden catalogue (`/catalogue/?c=<token>`)**: opens only with a secret link, has `noindex` and nothing on the site links to it. It shows available, non-hidden works only, through the `get_catalogue(token)` database function. "Download PDF" uses print CSS for A4.

**Pricing** (`shared/pricing.js`): the base price is the March 2026 catalogue price, a price Daria set, or the formula (height + width [+ depth]) × € per linear cm for the category. On top of that: career milestones and exhibition bonuses dated after the base date. Rounded, never below a price already published; Daria's own price always wins. Run `node tools/check-pricing.js` after changing it.

**Misc**: custom cursor, hover link previews (screenshot cache), smooth scroll, mobile hamburger nav, countdown intro video, nav color-change over hero.

## Publishing

```bash
./tools/publish.sh          # stage all, commit, push to GitHub Pages
./tools/update-gallery.sh   # scan Images/ dirs, update data-images in index.html
```

After any `git commit`, the hook in `.claude/settings.local.json` auto-pushes to `origin main`.

## External Services

- **ImgBB**: hosts screenshots from the Draw feature
- **EmailJS**: sends drawings via email from the Draw tool
- **GitHub Pages**: hosting (custom domain in `CNAME` file)
- **Supabase**: database, login and images for `/archive` and `/catalogue`. Schema and setup are in `tools/supabase/`; the URL and anon key are in `shared/supabase-config.js` (public by design). Never commit the service_role key.

## Conventions

- No framework, no npm — keep it vanilla
- All JS in `main.js`, all styles in `style.css`, no splitting. Exception: `/archive` and `/catalogue` are standalone pages. They use `archive/archive.js`, `catalogue/catalogue.js` and `shared/*.js`, and load `style.css` plus `shared/catalogue.css`. The latter holds only new components, built from the site's own variables, so they look like the site.
- `archive and catalouge/` (the source pricing doc and catalogue PDF) is gitignored. Keep it out of the public repo.
- Gallery image dirs are inside `Images/` — run `update-gallery.sh` after reorganizing files
- Commit messages are short and descriptive; publishing happens via `publish.sh` or git hook
