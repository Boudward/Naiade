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
