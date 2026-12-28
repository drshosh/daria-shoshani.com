-- =========================================
-- DARIA SHOSHANI — ARCHIVE & CATALOGUE
-- Supabase schema. Run once in the SQL editor (safe to re-run).
-- Everything is private to the owner (rows in public.admins).
-- The public catalogue only reads through get_catalogue(token).
-- =========================================

-- ---------- owner ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------- works ----------
create table if not exists public.works (
  id              uuid primary key default gen_random_uuid(),
  import_key      text unique,
  title           text not null,
  year            int,
  category        text not null default 'paper'
                  check (category in ('paper','painting','textile','sculpture','print','installation','video')),
  medium          text,
  height          numeric,
  width           numeric,
  depth           numeric,
  parts           int not null default 1,
  dims_note       text,
  framed          boolean not null default false,
  location        text,
  images          text[] not null default '{}',
  description     text,
  notes           text,
  status          text not null default 'available'
                  check (status in ('available','reserved','sold','not_for_sale','collection','gifted','traded')),
  hidden          boolean not null default false,
  base_price      numeric,
  base_source     text not null default 'formula' check (base_source in ('formula','manual','march2026')),
  base_date       date not null default current_date,
  production_cost numeric not null default 0,
  price_override  numeric,
  price_on_request boolean not null default false,
  current_price   numeric,
  sort_order      int not null default 0,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.exhibitions (
  id         uuid primary key default gen_random_uuid(),
  title      text not null,
  venue      text,
  city       text,
  date       date,
  kind       text not null default 'group'
             check (kind in ('solo','duo','group','institutional','fair','screening')),
  created_at timestamptz not null default now()
);

create table if not exists public.work_exhibitions (
  work_id       uuid references public.works (id) on delete cascade,
  exhibition_id uuid references public.exhibitions (id) on delete cascade,
  primary key (work_id, exhibition_id)
);

create table if not exists public.milestones (
  id           uuid primary key default gen_random_uuid(),
  date         date not null default current_date,
  title        text not null,
  kind         text,
  increase_pct numeric not null default 0,
  created_at   timestamptz not null default now()
);

create table if not exists public.price_history (
  id      uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete cascade,
  date    timestamptz not null default now(),
  price   numeric not null,
  reason  text
);
create index if not exists price_history_work on public.price_history (work_id);

create table if not exists public.sales (
  id             uuid primary key default gen_random_uuid(),
  work_id        uuid references public.works (id) on delete set null,
  work_title     text,
  date           date not null default current_date,
  price          numeric,
  currency       text not null default 'EUR',
  buyer_name     text,
  buyer_contact  text,
  channel        text,
  commission_pct numeric,
  notes          text,
  created_at     timestamptz not null default now()
);

-- Gifted / traded (added Dec 2026). Also upgrades projects created before.
alter table public.works drop constraint if exists works_status_check;
alter table public.works add constraint works_status_check
  check (status in ('available','reserved','sold','not_for_sale','collection','gifted','traded'));
alter table public.sales add column if not exists kind text not null default 'sale';
alter table public.sales drop constraint if exists sales_kind_check;
alter table public.sales add constraint sales_kind_check check (kind in ('sale','gift','trade'));
alter table public.sales add column if not exists received text;

create table if not exists public.catalogues (
  id          uuid primary key default gen_random_uuid(),
  token       text not null unique
              default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  title       text not null default 'Catalogue',
  intro       text,
  work_ids    uuid[],          -- null = every available work
  show_prices boolean not null default true,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.settings (
  id   int primary key default 1 check (id = 1),
  data jsonb not null default '{}'
);

-- ---------- row level security: owner only ----------
do $$
declare t text;
begin
  foreach t in array array['admins','works','exhibitions','work_exhibitions','milestones',
                           'price_history','sales','catalogues','settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated
                    using (public.is_owner()) with check (public.is_owner())', t);
    execute format('revoke all on public.%I from anon', t);
    -- newer projects don't grant table access by default; RLS above still limits it to the owner
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
grant usage on schema public to authenticated;

-- ---------- public catalogue (the only thing anon can call) ----------
-- Returns only available, non-hidden works. Never: buyers, sales, notes,
-- location, hidden or sold works.
create or replace function public.get_catalogue(p_token text) returns json
language sql stable security definer set search_path = public as $$
  select json_build_object(
    'title', c.title,
    'intro', c.intro,
    'created_at', c.created_at,
    'show_prices', c.show_prices,
    'works', coalesce((
      select json_agg(json_build_object(
          'id', w.id, 'title', w.title, 'year', w.year, 'category', w.category,
          'medium', w.medium, 'height', w.height, 'width', w.width, 'depth', w.depth,
          'dims_note', w.dims_note, 'framed', w.framed, 'images', w.images,
          'description', w.description,
          'price', case when c.show_prices and not w.price_on_request then w.current_price end,
          'price_on_request', w.price_on_request,
          'exhibited', exists (select 1 from public.work_exhibitions we where we.work_id = w.id)
        ) order by
          case when c.work_ids is null then w.sort_order
               else array_position(c.work_ids, w.id) end,
          w.year desc nulls last, w.title)
      from public.works w
      where w.status = 'available'
        and not w.hidden
        and (c.work_ids is null or w.id = any (c.work_ids))
    ), '[]'::json)
  )
  from public.catalogues c
  where c.token = p_token and c.active and length(p_token) >= 32;
$$;

revoke all on function public.get_catalogue(text) from public;
grant execute on function public.get_catalogue(text) to anon, authenticated;
revoke all on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- ---------- image storage ----------
insert into storage.buckets (id, name, public)
values ('works', 'works', true)
on conflict (id) do nothing;

drop policy if exists works_owner_insert on storage.objects;
drop policy if exists works_owner_update on storage.objects;
drop policy if exists works_owner_delete on storage.objects;
create policy works_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'works' and public.is_owner());
create policy works_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'works' and public.is_owner());
create policy works_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'works' and public.is_owner());

-- ---------- seed data ----------
insert into public.settings (id, data) values (1, '{}') on conflict (id) do nothing;

insert into public.milestones (date, title, kind, increase_pct)
select * from (values
  ('2026-12-20'::date, 'Mifal HaPais Council for the Culture and Arts — exhibition grant', 'grant', 5),
  ('2026-12-20'::date, 'Where The Rivers Go — with Ariel Shefi, Fiktive Kollektiv, Vienna', 'duo', 5)
) v (date, title, kind, increase_pct)
where not exists (select 1 from public.milestones);

-- Exhibitions from the CV (dates are the year; edit to the opening date if you like).
insert into public.exhibitions (title, venue, city, date, kind)
select * from (values
  ('Where The Rivers Go', 'Fiktive Kollektiv (with Ariel Shefi)', 'Vienna', null::date, 'duo'),
  ('Today I am Paper Tomorrow I''m Stone', 'Hamiffal Gallery', 'Jerusalem', null, 'solo'),
  ('Long Time No See', 'Wasserwasser (with Lorenz Kunath)', 'Vienna', '2025-01-01', 'duo'),
  ('Long Time No See', 'Studio Archivio Fratelli M. (with Lorenz Kunath)', 'Rome', '2025-01-01', 'duo'),
  ('1+1=11', 'RUFA Space', 'Rome', '2024-01-01', 'solo'),
  ('Borne From Egg', 'Teatro Sala Umberto (with Alexandra Fongaro)', 'Rome', '2023-01-01', 'duo'),
  ('Nameless Cave', 'Caffarella Park (with Giulio Gamba)', 'Rome', '2023-01-01', 'duo'),
  ('Miksha', 'Fortress Gallery', 'Tel Aviv', '2025-01-01', 'group'),
  ('Women, Work, and Sustainability', 'Bread and Roses Gallery', 'Tel Aviv', '2025-01-01', 'group'),
  ('Roma', 'Acer Roma and ANCE Giovani', 'Rome', '2025-01-01', 'group'),
  ('Waypoint', 'Barbur Gallery', 'Jerusalem', '2025-01-01', 'group'),
  ('Acqua: di vita - di conflitto', 'Fondazione Magis', 'Rome', '2024-01-01', 'group'),
  ('Unstable Realities', 'MAXXI Museum of Contemporary Art', 'Rome', '2024-01-01', 'institutional'),
  ('Cosa è Arte', 'Fondazione Pastificio Cerere', 'Rome', '2023-01-01', 'institutional'),
  ('Elem', 'Jaffa Well House', 'Jaffa', '2023-01-01', 'group'),
  ('Il Timore Delle Bestie', 'Passamonti Gallery', 'Rome', '2023-01-01', 'group'),
  ('Past, Pass, Future', 'Export Gallery', 'Jerusalem', '2023-01-01', 'group'),
  ('Vedrò come luccica il buio', 'Casa Cent''anni', 'Rome', '2022-01-01', 'group'),
  ('Export 001', 'Export', 'Tel Aviv', '2022-01-01', 'group')
) v (title, venue, city, date, kind)
where not exists (select 1 from public.exhibitions);
