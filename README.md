# Naïade – prototype opérationnel (GitHub Pages + Supabase)

Suivi de l'état d'ouverture des piscines de Montpellier Méditerranée Métropole : déclaration des ouvertures / fermetures, supervision en direct, planning annuel, tableau de bord, journal horodaté, notifications, comptes et rôles.

- **Site** : HTML/CSS/JS statique (dossier `site/`), hébergé sur GitHub Pages.
- **Base de données, comptes, temps réel** : Supabase (dossier `supabase/`).

```
site/                      → le site (config.js à renseigner)
supabase/migrations/       → 1) schéma + droits (RLS) + fonctions   2) piscines, bassins, vacances zone C
supabase/seed_demo.sql     → OPTIONNEL : données fictives pour une démonstration
supabase/schema_complet.sql→ les deux migrations réunies en un seul script (alternative : un seul copier-coller dans le SQL Editor)
supabase/functions/notify/ → OPTIONNEL : envoi d'e-mails (non testé)
.github/workflows/pages.yml→ déploiement automatique sur GitHub Pages
```

## Mise en route (≈ 20 minutes)

### 1. Créer le projet Supabase
1. Sur <https://supabase.com>, créer un projet (région UE, par exemple Paris ou Francfort). Noter le mot de passe de la base.
2. **SQL Editor** → *New query* → coller le contenu de `supabase/migrations/20261128000000_init.sql` → *Run*.
3. Idem avec `supabase/migrations/20261128000100_reference_data.sql` (15 piscines, 30 bassins indicatifs, vacances zone C).
4. *(Démo uniquement)* Idem avec `supabase/seed_demo.sql` : fermetures fictives 2026-2028 et ouvertures du jour. **À exécuter une seule fois**, et pas en production.

### 2. Régler l'authentification
*Authentication → Providers → Email* : laisser l'e-mail activé.
- Recommandé : garder **Confirm email** activé (un lien est envoyé à l'inscription).
- Pour un accès restreint aux agents : désactiver les inscriptions libres (*Authentication → Sign In / Providers → Allow new users to sign up*) et créer les comptes par *Invite user*. Sinon, tout nouveau compte arrive en statut « en attente » et ne voit **aucune donnée** tant qu'un admin ne l'a pas validé.
- *Authentication → URL Configuration* : renseigner **Site URL** avec l'adresse GitHub Pages (étape 4), par exemple `https://<compte>.github.io/<depot>/`, pour que les liens des e-mails (confirmation, mot de passe oublié) reviennent sur le site.
- Les e-mails d'authentification du service gratuit sont limités en volume : prévoir un SMTP dédié (*Project Settings → Authentication → SMTP*) pour un usage réel.

### 3. Créer le premier administrateur
1. Ouvrir le site, **Créer un compte** avec votre e-mail, confirmer l'e-mail.
2. Dans le SQL Editor :
   ```sql
   update public.profiles set role = 'admin' where email = 'vous@exemple.fr';
   ```
3. Recharger le site : l'onglet **Administration** apparaît. Vous y validez les autres comptes (rôle) et rattachez chaque responsable d'établissement à ses piscines.

Rôles : `etab` (déclare sur ses piscines), `secteur` (planifie les fermetures, voit tout), `superviseur` (lecture seule), `admin` (tout, gère les comptes), `en_attente` (aucun accès).

### 4. Publier sur GitHub
1. Ouvrir `site/config.js` et renseigner **Project URL** et clé **anon public** (*Supabase → Project Settings → API*).
   La clé anon est publique par conception ; ne mettez **jamais** la clé `service_role` dans le site.
2. Créer un dépôt GitHub et y pousser tout ce dossier (branche `main`).
3. *Settings → Pages → Build and deployment → Source : **GitHub Actions***. Le workflow publie `site/` à chaque push ; l'adresse s'affiche dans l'onglet *Actions*.
   (Un dépôt privé nécessite une offre GitHub payante pour utiliser Pages ; le site reste de toute façon accessible à qui connaît l'URL, c'est la connexion qui protège les données.)
4. Reporter l'adresse obtenue dans *Supabase → Authentication → URL Configuration* (étape 2).

### 5. Tester
Ouvrir le site sur deux appareils avec deux comptes : une fermeture déclarée sur l'un apparaît en direct sur l'autre (badge « ● En direct »). Le bouton « 📱 Ouvrir sur téléphone » génère un QR code vers le site.

## Sécurité – ce qui est en place
- Toutes les écritures passent par des **fonctions SQL** qui vérifient le rôle et le rattachement à la piscine ; aucune écriture directe sur les fermetures, ouvertures et le journal.
- **RLS** sur toutes les tables ; le rôle anonyme n'a accès à rien ; un compte non validé ne voit rien.
- Le journal est alimenté par la base (auteur et heure non falsifiables par le client). Les dates d'ouverture suivent l'heure de Paris.
- Impossible de retirer le dernier administrateur.
- Pas de promotion automatique en admin : uniquement par SQL (étape 3) ou par un admin existant.

## Limites connues du prototype
- **Non testé de bout en bout sur un vrai projet Supabase** : le SQL a été validé sur PostgreSQL (46 contrôles de droits et d'actions) et l'interface sur un client Supabase simulé, mais pas la bibliothèque Supabase, le temps réel ni l'authentification réels. Prévoir une courte recette (étape 5).
- La bibliothèque supabase-js est chargée depuis jsDelivr (dernière version 2.x, compatible avec les clés « publishable »). Pour s'en passer, télécharger `supabase.js` dans `site/` et adapter la balise `<script>` d'`index.html`.
- Les 30 bassins sont **indicatifs** : à corriger dans la table `basins` (Table Editor) ; les noms des piscines sont à valider.
- Notifications : alertes **à l'écran** en direct. E-mail via `supabase/functions/notify` (optionnel, **non testé**) : déployer la fonction (`supabase functions deploy notify --no-verify-jwt`), définir les secrets `RESEND_API_KEY`, `MAIL_FROM`, `WEBHOOK_SECRET`, puis créer un *Database Webhook* sur `INSERT` de `activity_log` avec l'en-tête `x-webhook-secret`. SMS et push ne sont pas implémentés.
- Pas encore de gestion des associations ni du personnel à redéployer.
- Le service gratuit de Supabase met un projet inactif en pause après une semaine sans activité.
- Données personnelles : le projet stocke noms et e-mails d'agents. Voir avec le DPO/la DSI avant un usage réel (hébergement, durée de conservation).
