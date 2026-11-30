-- =====================================================================
-- Naïade – schéma initial (Supabase / PostgreSQL)
-- Modèle de sécurité : lecture protégée par RLS (comptes validés uniquement),
-- AUCUNE écriture directe sur les données métier : tout passe par des fonctions
-- (RPC) qui contrôlent le rôle de l'utilisateur et tiennent le journal.
-- =====================================================================

create type public.app_role as enum ('en_attente', 'etab', 'secteur', 'admin', 'superviseur');
create type public.closure_kind as enum ('non_prevue', 'planifiee');

-- ---------- Tables ----------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  full_name  text,
  role       public.app_role not null default 'en_attente',
  created_at timestamptz not null default now()
);

create table public.pools (
  id     uuid primary key default gen_random_uuid(),
  name   text not null unique,
  city   text,
  sort   int  not null default 0,
  active boolean not null default true
);

create table public.basins (
  id      uuid primary key default gen_random_uuid(),
  pool_id uuid not null references public.pools (id) on delete cascade,
  name    text not null,
  sort    int  not null default 0,
  active  boolean not null default true,
  unique (pool_id, name)
);

-- Rattachement des responsables d'établissement à leurs piscines
create table public.pool_managers (
  user_id uuid not null references public.profiles (id) on delete cascade,
  pool_id uuid not null references public.pools (id) on delete cascade,
  primary key (user_id, pool_id)
);

-- Déclaration d'ouverture (une par bassin et par jour, jour = date de Paris)
create table public.openings (
  id          uuid primary key default gen_random_uuid(),
  basin_id    uuid not null references public.basins (id) on delete cascade,
  day         date not null default ((now() at time zone 'Europe/Paris')::date),
  declared_by uuid references public.profiles (id) on delete set null,
  declared_at timestamptz not null default now(),
  unique (basin_id, day)
);

-- Fermetures : non prévues (horodatées) et planifiées (dates)
create table public.closures (
  id         uuid primary key default gen_random_uuid(),
  basin_id   uuid not null references public.basins (id) on delete cascade,
  kind       public.closure_kind not null,
  reason     text not null,
  note       text not null default '',
  start_at   timestamptz,          -- non prévue : début horodaté
  end_at     timestamptz,          -- non prévue : fin (null = en cours)
  start_date date,                 -- planifiée : premier jour
  end_date   date,                 -- planifiée : dernier jour (inclus)
  created_by uuid references public.profiles (id) on delete set null,
  ended_by   uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint closures_shape check (
    (kind = 'non_prevue'
       and start_at is not null and start_date is null and end_date is null
       and (end_at is null or end_at >= start_at)
       and reason in ('Pollution', 'Analyse d’eau non conforme', 'Contamination bactériologique',
                      'Ressources humaines', 'Panne technique', 'Autre'))
    or
    (kind = 'planifiee'
       and start_date is not null and end_date is not null and end_date >= start_date
       and start_at is null and end_at is null
       and reason in ('Grand nettoyage', 'Travaux', 'Vidange', 'Maintenance', 'Autre'))
  )
);
-- Un bassin ne peut avoir qu'une seule fermeture non prévue en cours
create unique index closures_one_open_per_basin
  on public.closures (basin_id) where kind = 'non_prevue' and end_at is null;
create index closures_basin_kind_idx on public.closures (basin_id, kind);
create index closures_start_idx on public.closures (start_at desc);

-- Vacances scolaires (resume_date = jour de reprise des cours)
create table public.holidays (
  id          int generated always as identity primary key,
  zone        text not null default 'C',
  label       text not null,
  start_date  date not null,
  resume_date date not null,
  unique (zone, label, start_date)
);

create table public.notification_prefs (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  on_close   boolean not null default true,
  on_reopen  boolean not null default true,
  on_plan    boolean not null default true,
  channel    text not null default 'email' check (channel in ('email', 'push', 'sms')),
  phone      text
);

-- Journal des actions (alimenté uniquement par les fonctions ci-dessous)
create table public.activity_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references public.profiles (id) on delete set null,
  actor_name text not null default 'Système',
  kind       text not null check (kind in ('open', 'close', 'reopen', 'plan', 'other')),
  message    text not null,
  pool_id    uuid references public.pools (id) on delete set null
);
create index activity_log_at_idx on public.activity_log (at desc);

-- ---------- Fonctions utilitaires (rôle courant) ----------
create function public.my_role() returns public.app_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create function public.is_active() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role <> 'en_attente' from public.profiles where id = auth.uid()), false) $$;

-- Peut déclarer ouverture / fermeture non prévue sur ce bassin ?
create function public.can_declare(p_basin uuid) returns boolean
language sql stable security definer set search_path = public as
$$
  select case public.my_role()
    when 'admin' then true
    when 'etab' then exists (
      select 1 from public.basins b
      join public.pool_managers m on m.pool_id = b.pool_id
      where b.id = p_basin and m.user_id = auth.uid())
    else false end
$$;

-- ---------- Création automatique du profil à l'inscription ----------
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email,
          coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)));
  insert into public.notification_prefs (user_id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Garde-fou : on ne peut pas retirer le dernier admin
create function public.guard_last_admin() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if old.role = 'admin' and new.role <> 'admin'
     and not exists (select 1 from public.profiles where role = 'admin' and id <> old.id) then
    raise exception 'Impossible de retirer le dernier administrateur.';
  end if;
  return new;
end $$;

create trigger profiles_guard_last_admin
  before update of role on public.profiles
  for each row execute function public.guard_last_admin();

-- ---------- Journal (interne) ----------
create function public._log(p_kind text, p_msg text, p_pool uuid) returns void
language plpgsql security definer set search_path = public as
$$
declare v_name text;
begin
  select coalesce(nullif(full_name, ''), email) into v_name from public.profiles where id = auth.uid();
  insert into public.activity_log (actor_id, actor_name, kind, message, pool_id)
  values (auth.uid(), coalesce(v_name, 'Système'), p_kind, p_msg, p_pool);
end $$;

-- ---------- Actions métier (RPC) ----------
-- 1) Déclarer l'ouverture de bassins (responsable d'établissement concerné ou admin)
create function public.declare_open(p_basin_ids uuid[]) returns void
language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if not public.is_active() then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_basin_ids) as x(id) where not public.can_declare(x.id)) then
    raise exception 'Droits insuffisants pour déclarer sur ce bassin' using errcode = '42501';
  end if;

  insert into public.openings (basin_id, declared_by)
  select distinct x.id, auth.uid() from unnest(p_basin_ids) as x(id)
  on conflict (basin_id, day) do nothing;

  for r in
    select p.id as pid, p.name as pname, array_agg(b.name order by b.sort) as names, count(*) as n,
           (select count(*) from public.basins z where z.pool_id = p.id and z.active) as total
    from public.basins b join public.pools p on p.id = b.pool_id
    where b.id = any (p_basin_ids)
    group by p.id, p.name
  loop
    perform public._log('open',
      case when r.n >= r.total then 'Ouverture déclarée (tous bassins) : ' || r.pname
           else 'Ouverture déclarée : ' || r.pname || ' / ' || array_to_string(r.names, ', ') end,
      r.pid);
  end loop;
end $$;

-- 2) Déclarer une fermeture non prévue (horodatée côté serveur)
create function public.close_unplanned(p_basin_ids uuid[], p_reason text, p_note text default '') returns void
language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if not public.is_active() then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if exists (select 1 from unnest(p_basin_ids) as x(id) where not public.can_declare(x.id)) then
    raise exception 'Droits insuffisants pour déclarer sur ce bassin' using errcode = '42501';
  end if;

  for r in
    with ins as (
      insert into public.closures (basin_id, kind, reason, note, start_at, created_by)
      select distinct x.id, 'non_prevue'::public.closure_kind, p_reason, coalesce(p_note, ''), now(), auth.uid()
      from unnest(p_basin_ids) as x(id)
      on conflict (basin_id) where kind = 'non_prevue' and end_at is null do nothing
      returning basin_id
    )
    select p.id as pid, p.name as pname, array_agg(b.name order by b.sort) as names, count(*) as n,
           (select count(*) from public.basins z where z.pool_id = p.id and z.active) as total
    from ins join public.basins b on b.id = ins.basin_id join public.pools p on p.id = b.pool_id
    group by p.id, p.name
  loop
    perform public._log('close',
      case when r.n >= r.total then 'Fermeture non prévue (piscine entière) : ' || r.pname || ' – ' || p_reason
           else 'Fermeture non prévue : ' || r.pname || ' / ' || array_to_string(r.names, ', ') || ' – ' || p_reason end,
      r.pid);
  end loop;
end $$;

-- 3) Rouvrir (clôture la fermeture non prévue et déclare l'ouverture du jour)
create function public.reopen_closures(p_closure_ids uuid[]) returns void
language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if not public.is_active() then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if exists (select 1 from public.closures c
             where c.id = any (p_closure_ids) and c.kind = 'non_prevue' and not public.can_declare(c.basin_id)) then
    raise exception 'Droits insuffisants pour rouvrir ce bassin' using errcode = '42501';
  end if;

  for r in
    with upd as (
      update public.closures
         set end_at = now(), ended_by = auth.uid()
       where id = any (p_closure_ids) and kind = 'non_prevue' and end_at is null
       returning basin_id
    ), opn as (
      insert into public.openings (basin_id, declared_by)
      select basin_id, auth.uid() from upd
      on conflict (basin_id, day) do nothing
    )
    select p.id as pid, p.name as pname, array_agg(b.name order by b.sort) as names, count(*) as n,
           (select count(*) from public.basins z where z.pool_id = p.id and z.active) as total
    from upd join public.basins b on b.id = upd.basin_id join public.pools p on p.id = b.pool_id
    group by p.id, p.name
  loop
    perform public._log('reopen',
      case when r.n >= r.total then 'Réouverture (tous bassins) : ' || r.pname
           else 'Réouverture : ' || r.pname || ' / ' || array_to_string(r.names, ', ') end,
      r.pid);
  end loop;
end $$;

-- 4) Planifier une fermeture (responsable de secteur ou admin)
create function public.plan_closure(p_basin_ids uuid[], p_reason text, p_note text, p_start date, p_end date) returns void
language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if public.my_role() not in ('secteur', 'admin') then
    raise exception 'Réservé aux responsables de secteur et aux administrateurs' using errcode = '42501';
  end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'Dates invalides'; end if;

  for r in
    with ins as (
      insert into public.closures (basin_id, kind, reason, note, start_date, end_date, created_by)
      select distinct x.id, 'planifiee'::public.closure_kind, p_reason, coalesce(p_note, ''), p_start, p_end, auth.uid()
      from unnest(p_basin_ids) as x(id)
      returning basin_id
    )
    select p.id as pid, p.name as pname
    from ins join public.basins b on b.id = ins.basin_id join public.pools p on p.id = b.pool_id
    group by p.id, p.name
  loop
    perform public._log('plan',
      'Fermeture planifiée : ' || r.pname || ' du ' || to_char(p_start, 'DD/MM/YYYY') ||
      ' au ' || to_char(p_end, 'DD/MM/YYYY') || ' – ' || p_reason, r.pid);
  end loop;
end $$;

-- 5) Supprimer des fermetures planifiées
create function public.delete_planned(p_closure_ids uuid[]) returns void
language plpgsql security definer set search_path = public as
$$
declare r record;
begin
  if public.my_role() not in ('secteur', 'admin') then
    raise exception 'Réservé aux responsables de secteur et aux administrateurs' using errcode = '42501';
  end if;

  for r in
    with del as (
      delete from public.closures where id = any (p_closure_ids) and kind = 'planifiee' returning basin_id
    )
    select p.id as pid, p.name as pname
    from del join public.basins b on b.id = del.basin_id join public.pools p on p.id = b.pool_id
    group by p.id, p.name
  loop
    perform public._log('plan', 'Fermeture planifiée supprimée : ' || r.pname, r.pid);
  end loop;
end $$;

-- ---------- Droits d'exécution ----------
revoke all on function public._log(text, text, uuid) from public, anon, authenticated;
revoke all on function public.my_role(), public.is_active(), public.can_declare(uuid) from public, anon;
revoke all on function public.declare_open(uuid[]), public.close_unplanned(uuid[], text, text),
                        public.reopen_closures(uuid[]), public.plan_closure(uuid[], text, text, date, date),
                        public.delete_planned(uuid[]) from public, anon;
grant execute on function public.my_role(), public.is_active(), public.can_declare(uuid) to authenticated;
grant execute on function public.declare_open(uuid[]), public.close_unplanned(uuid[], text, text),
                          public.reopen_closures(uuid[]), public.plan_closure(uuid[], text, text, date, date),
                          public.delete_planned(uuid[]) to authenticated;

-- ---------- Row Level Security ----------
alter table public.profiles           enable row level security;
alter table public.pools              enable row level security;
alter table public.basins             enable row level security;
alter table public.pool_managers      enable row level security;
alter table public.openings           enable row level security;
alter table public.closures           enable row level security;
alter table public.holidays           enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.activity_log       enable row level security;

revoke all on all tables in schema public from anon;

-- profiles : chacun lit son profil, l'admin lit et modifie tout (le rôle ne se change pas soi-même)
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() = 'admin');
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- référentiels : lecture pour les comptes validés, écriture admin
create policy pools_select on public.pools for select to authenticated using (public.is_active());
create policy pools_admin  on public.pools for all    to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

create policy basins_select on public.basins for select to authenticated using (public.is_active());
create policy basins_admin  on public.basins for all    to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

create policy holidays_select on public.holidays for select to authenticated using (public.is_active());
create policy holidays_admin  on public.holidays for all    to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

create policy managers_select on public.pool_managers for select to authenticated
  using (user_id = auth.uid() or public.my_role() = 'admin');
create policy managers_admin  on public.pool_managers for all    to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- données métier : lecture seule (les écritures passent par les fonctions RPC)
create policy openings_select     on public.openings     for select to authenticated using (public.is_active());
create policy closures_select     on public.closures     for select to authenticated using (public.is_active());
create policy activity_log_select on public.activity_log for select to authenticated using (public.is_active());

-- préférences de notification : chacun les siennes
create policy prefs_select on public.notification_prefs for select to authenticated using (user_id = auth.uid());
create policy prefs_insert on public.notification_prefs for insert to authenticated with check (user_id = auth.uid());
create policy prefs_update on public.notification_prefs for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- Temps réel ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table
      public.closures, public.openings, public.activity_log, public.pools, public.basins,
      public.profiles, public.pool_managers;
  end if;
end $$;


-- ===== Données de référence =====
-- Données de référence : les 15 piscines du réseau (source : montpellier.fr, « Réseau des piscines »),
-- leurs bassins (détail INDICATIF : à corriger avec les vrais bassins) et les vacances scolaires zone C.
-- Idempotent : peut être rejoué sans doublons.

insert into public.pools (name, city, sort) values
  ('Centre aquatique Neptune', 'Montpellier – Mosson', 1),
  ('Piscine Olympique Angelotti', 'Montpellier – Antigone', 2),
  ('Piscine Poséidon', 'Cournonterral', 3),
  ('Piscine Héraclès', 'Saint-Brès', 4),
  ('Piscine Suzanne Berlioux', 'Montpellier', 5),
  ('Piscine Pitot', 'Montpellier – Centre', 6),
  ('Piscine Marcel Spilliaert', 'Montpellier', 7),
  ('Piscine Les Néréides', 'Lattes', 8),
  ('Piscine Jean Vivès', 'Montpellier', 9),
  ('Piscine Jean Taris', 'Montpellier', 10),
  ('Piscine Christine Caron', 'Castelnau-le-Lez', 11),
  ('Piscine Amphitrite', 'Saint-Jean-de-Védas', 12),
  ('Piscine Alfred Nakache', 'Montpellier', 13),
  ('Piscine Alex Jany', 'Jacou', 14),
  ('Piscine Françoise et Yves Jarrousse', 'Montpellier', 15)
on conflict (name) do nothing;

insert into public.basins (pool_id, name, sort)
select p.id, v.bname, v.bsort
from (values
  ('Centre aquatique Neptune', 'Bassin intérieur', 1),
  ('Centre aquatique Neptune', 'Bassin extérieur', 2),
  ('Centre aquatique Neptune', 'Pataugeoire', 3),
  ('Piscine Olympique Angelotti', 'Bassin olympique 50 m', 1),
  ('Piscine Olympique Angelotti', 'Bassin d’apprentissage', 2),
  ('Piscine Olympique Angelotti', 'Fosse de plongée', 3),
  ('Piscine Poséidon', 'Bassin sportif', 1),
  ('Piscine Héraclès', 'Bassin sportif', 1),
  ('Piscine Héraclès', 'Pataugeoire', 2),
  ('Piscine Suzanne Berlioux', 'Bassin sportif', 1),
  ('Piscine Suzanne Berlioux', 'Bassin d’apprentissage', 2),
  ('Piscine Pitot', 'Bassin sportif', 1),
  ('Piscine Pitot', 'Bassin d’apprentissage', 2),
  ('Piscine Marcel Spilliaert', 'Grand bassin', 1),
  ('Piscine Marcel Spilliaert', 'Petit bassin', 2),
  ('Piscine Les Néréides', 'Bassin sportif', 1),
  ('Piscine Les Néréides', 'Bassin ludique', 2),
  ('Piscine Jean Vivès', 'Bassin sportif', 1),
  ('Piscine Jean Vivès', 'Bassin d’apprentissage', 2),
  ('Piscine Jean Taris', 'Bassin sportif', 1),
  ('Piscine Jean Taris', 'Bassin d’apprentissage', 2),
  ('Piscine Christine Caron', 'Bassin sportif', 1),
  ('Piscine Amphitrite', 'Bassin sportif', 1),
  ('Piscine Amphitrite', 'Bassin d’apprentissage', 2),
  ('Piscine Alfred Nakache', 'Bassin sportif', 1),
  ('Piscine Alfred Nakache', 'Bassin d’apprentissage', 2),
  ('Piscine Alex Jany', 'Bassin sportif', 1),
  ('Piscine Alex Jany', 'Bassin d’apprentissage', 2),
  ('Piscine Françoise et Yves Jarrousse', 'Bassin sportif', 1),
  ('Piscine Françoise et Yves Jarrousse', 'Bassin d’apprentissage', 2)
) as v(pname, bname, bsort)
join public.pools p on p.name = v.pname
on conflict (pool_id, name) do nothing;

-- Vacances scolaires zone C (Montpellier). resume_date = jour de reprise. Publiées jusqu'à l'été 2028 ;
-- à compléter à la parution des calendriers suivants.
insert into public.holidays (zone, label, start_date, resume_date) values
  ('C', 'Toussaint', '2025-10-18', '2025-11-03'),
  ('C', 'Noël', '2025-12-20', '2026-01-05'),
  ('C', 'Hiver', '2026-02-21', '2026-03-09'),
  ('C', 'Printemps', '2026-04-18', '2026-05-04'),
  ('C', 'Été', '2026-07-04', '2026-09-01'),
  ('C', 'Toussaint', '2026-10-17', '2026-11-02'),
  ('C', 'Noël', '2026-12-19', '2027-01-04'),
  ('C', 'Hiver', '2027-02-06', '2027-02-22'),
  ('C', 'Printemps', '2027-04-03', '2027-04-19'),
  ('C', 'Été', '2027-07-03', '2027-09-02'),
  ('C', 'Toussaint', '2027-10-23', '2027-11-08'),
  ('C', 'Noël', '2027-12-18', '2028-01-03'),
  ('C', 'Hiver', '2028-02-12', '2028-02-28'),
  ('C', 'Printemps', '2028-04-15', '2028-05-02'),
  ('C', 'Été', '2028-07-04', '2028-09-01')
on conflict (zone, label, start_date) do nothing;
