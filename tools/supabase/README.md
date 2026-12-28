# Archive & catalogue — one-time setup

`/archive` (private, password) and `/catalogue/?c=…` (secret links) store their data in a free Supabase project. The site itself stays on GitHub Pages.

## 1. Create the project
1. Sign in at https://supabase.com and create a new project (free plan; region: Frankfurt or another EU region).
2. Open **SQL Editor → New query**, paste all of `tools/supabase/schema.sql` and press **Run**.
   This creates the tables, the privacy rules, the `works` image bucket and the starting data:
   - the exhibitions from the CV
   - two career milestones (Mifal HaPais grant +5%, *Where The Rivers Go* +5%)

   The script is safe to run again.

## 2. Lock sign-ups and add Daria
1. **Authentication → Sign In / Providers → Email**: keep Email on, and turn **Allow new users to sign up** off.
2. **Authentication → Users → Add user → Create new user**: enter Daria's email and a strong password, and tick *Auto confirm*.
3. Copy the new user's **UID** and run this in the SQL editor:
   ```sql
   insert into public.admins (user_id) values ('PASTE-UID-HERE');
   ```
   Only accounts listed in `admins` can see or change anything.

## 3. Connect the site
**Project Settings → API** (or **Data API**): copy the **Project URL** and the **anon / publishable** key into `shared/supabase-config.js`:
```js
window.DS_SUPABASE = { url: 'https://xxxx.supabase.co', anonKey: 'eyJ…', bucket: 'works' };
```
Both values are meant to be public. The privacy rules in `schema.sql` protect the data, not the key.
**Never** put the `service_role` / secret key anywhere in the site.

Also set **Authentication → URL Configuration → Site URL** to `https://www.daria-shoshani.com`.

## 4. Import the March 2026 catalogue (once)
```bash
python3 -m venv /tmp/venv && /tmp/venv/bin/pip install pymupdf python-docx pillow
/tmp/venv/bin/python tools/import-march.py \
  "archive and catalouge/catalouge_March2026_compressed.pdf" \
  "archive and catalouge/Daria_Shoshani_Pricing_March2026.docx" \
  /tmp/march-import
```
Then open `daria-shoshani.com/archive`, log in, go to **Settings → Import**, and select `seed.json` together with every file in `/tmp/march-import/images/`, all in one selection.
The import creates 96 works and 113 images. It skips works that are already in the archive, so it is safe to repeat. At the end, the +10% from the milestones is applied.

## Upgrade: Gifted / Traded (projects set up before 28 Dec 2026)
Run this once in the SQL editor:
```sql
alter table public.works drop constraint if exists works_status_check;
alter table public.works add constraint works_status_check
  check (status in ('available','reserved','sold','not_for_sale','collection','gifted','traded'));
alter table public.sales add column if not exists kind text not null default 'sale';
alter table public.sales drop constraint if exists sales_kind_check;
alter table public.sales add constraint sales_kind_check check (kind in ('sale','gift','trade'));
alter table public.sales add column if not exists received text;
```

## Checks
- `node tools/check-pricing.js /tmp/march-import/seed.json` checks the pricing rules. It also lists every March price next to its price today.
- Logged out, `https://xxxx.supabase.co/rest/v1/works?select=*` with the anon key must return `[]` or an error.

## Good to know
- Free Supabase projects pause after about a week without any visits. Opening `/archive` or a catalogue link wakes them up.
  If a catalogue link must work instantly after a long quiet period, open it yourself first.
- Images are public files with random names. Sales, buyers, notes, locations, hidden works and sold works are not public.
- Backups: **Database → Backups**. The Sold page also exports a CSV.
