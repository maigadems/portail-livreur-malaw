# Audit — application mobile « Malaw Livreur » (`portail-livreur`)

> **Mise à jour 2026-10-30 (fin de phase 2)** : le bilan de chaque constat, les
> problèmes découverts pendant les corrections, ce qui reste et les tests à faire
> sur appareil sont en [§9](#9-bilan-de-la-phase-2) et [§10](#10-tests-manuels-sur-appareil-réel).
> Les sections 1 à 8 restent l'audit initial, inchangé.

Date : 2026-10-30. Audit en lecture seule, aucun fichier de code modifié.
Périmètre : `portail-livreur` (commit `1079a3f`, arbre propre) et les routes de
`api backend` qu'il consomme (arbre **non commité** : 25 fichiers modifiés,
2 migrations nouvelles, voir §8).

Légende des sévérités : **Critique** = le livreur perd son travail, sa session ou
ne peut plus livrer ; **Important** = fonctionnalité fausse ou fragile en
production ; **Mineur** = dette, confort, cohérence.

---

## 1. Architecture

- **Stack** : Expo SDK 57, React Native 0.86, React 19, TypeScript 6. Pas de
  linter, pas de tests, pas de `eas.json`, pas de `README`, pas de `.env.example`.
- **Navigation** : une seule pile `@react-navigation/stack` (`src/navigation/index.tsx`),
  43 écrans, `RootStackParamList` typé… mais tous les écrans font
  `useNavigation<any>()`, donc le typage des paramètres n'est jamais vérifié.
- **État** : `CourseContext` (courses actives, en ligne, canal temps réel, pilote
  du suivi GPS) ; le reste est de l'état local d'écran.
- **Réseau** : `src/api/client.ts` (fetch + refresh de jeton + `ApiError`), un
  module par domaine dans `src/api/`, Socket.IO dans `src/api/realtime.ts`.
- **Stockage local** : AsyncStorage (jetons, utilisateur, course courante,
  courses ignorées, accueil vu, pause).
- **Thème** : `src/constants/theme.ts` (`Colors`, `Radii`, `Spacing`, `Fonts`),
  polices Epilogue + Manrope, dialogues via `components/AppAlert`.

```
Écrans (43) ──► CourseContext ──► services/locationTracking (GPS 60 s / 5 min)
     │               │
     ▼               ▼
 src/api/* ──► client.ts (fetch, refresh) ──► API REST  /api/*
     └──────► realtime.ts (Socket.IO /realtime) ──► OrdersGateway
```

---

## 2. Inventaire des écrans

Statut : ✅ complet · 🟡 partiel · 🔴 cassé. Aucun écran n'est encore une
maquette à données factices, à deux résidus près (ProfilScreen).

| Écran | Statut | Source | Problèmes |
|---|---|---|---|
| Splash | ✅ | API (dossier KYC) | — |
| Inscription | ✅ | API | — |
| OTP | 🟡 | API | Code non vérifié avant la fin de l'inscription (§4 I-8) |
| Connexion | ✅ | API | — |
| SaisirPin | 🟡 | API | Ignore l'état du dossier, envoie toujours au tableau de bord (I-5) |
| ProfilInscription | ✅ | local | — |
| CreerPin | ✅ | API | — |
| Documents | 🔴 | API | Erreur `tsc` (C-6) |
| Attente / ApprobationReussie / RefusCandidature | ✅ | API | — |
| StatutDocuments | 🔴 | API | Erreur `tsc` (C-6) |
| Onboarding | ✅ | local | — |
| DashboardEnLigne | 🔴 | API + WS | Mise en ligne refusée (C-3), flux temps réel coupé (C-4) |
| DashboardHorsLigne | 🔴 | API | Mise en ligne refusée (C-3) |
| Pause | 🔴 | API | Reprise refusée (C-3) |
| CoursesDisponibles | 🟡 | API + WS | Coupe le flux temps réel en partant (C-4) |
| MesCourses | ✅ | contexte | — |
| AlerteCourse | 🟡 | API + WS | Coupe le flux temps réel en partant (C-4) ; `me()` à chaque acceptation |
| EnRoutePickup | 🔴 | API | « Problème au restaurant » ouvert sans course (C-5) ; ne voit pas une annulation (I-4) |
| PickupConfirme | 🔴 | API | Idem C-5, I-4 |
| ProblemePickup | 🟡 | API | Correct, mais inatteignable avec ses paramètres (C-5) |
| EnRouteClient | 🔴 | API | Erreur `tsc` (C-6) ; I-4 |
| AttenteClient | ✅ | API | I-4 |
| CodeConfirmationLivraison | 🔴 | API | Un code faux déconnecte le livreur (C-1) |
| ClientIntrouvable | ✅ | API | — |
| ConfirmationLivraison | 🟡 | API | Affiche le brut comme « gains » (I-1) |
| ModalAnnulationCourse | ✅ | API | — |
| ModalDeconnexion | 🟡 | API | Reste « en ligne » côté serveur après déconnexion (I-3) |
| Wallet | 🟡 | API | Gains brut vs solde net (I-1) |
| Retrait / Transactions | ✅ | API | — |
| RecuCourse / DetailsHebdos / Historique / DetailLivraison | 🟡 | API | Montants bruts présentés comme gains (I-1) |
| Profil | 🔴 | API | Changement de photo refusé (I-6), badge « 3 » et statut documents en dur (I-7), aucun état chargement/erreur |
| ModifierProfil | ✅ | API | — |
| Parametres | 🟡 | API | PIN actuel faux = déconnexion (C-1) ; liens CGU vides (à fournir) |
| Evaluations / Notifications | ✅ | API | — |
| Aide | 🟡 | local | Numéro support factice `+221XXXXXXXXX` (à fournir) |
| Litige | 🟡 | API | Aucun suivi des litiges déposés (`listMyDisputes` jamais utilisé) |

---

## 3. Contrat API

Toutes les routes appelées par l'app **existent** côté serveur. Les écarts sont
de forme, de sémantique ou d'usage.

| Endpoint | Utilisé par | Existe | Écart |
|---|---|---|---|
| `POST /auth/send-otp`, `/auth/courier-exists` | Inscription, OTP, Connexion | ✅ | — |
| `POST /auth/register-courier` | CreerPin | ✅ | OTP vérifié seulement ici, TTL 300 s (I-8) |
| `POST /auth/login` `{role:'COURIER'}` | SaisirPin | ✅ | — |
| `POST /auth/refresh` | client.ts | ✅ | Échec réseau traité comme session perdue (C-2) |
| `POST /auth/logout` | ModalDeconnexion | ✅ | Ne passe pas le livreur hors ligne (I-3) |
| `GET /auth/me` | Dashboard, AlerteCourse, CoursesDisponibles | ✅ | Appelé à chaque acceptation (inutile) |
| `PUT /users/me` | ModifierProfil, Profil | ✅ | Profil envoie une data-URL, refusée par `IsManagedImageUrl` (I-6) |
| `GET/PUT /users/me/settings` | Parametres, AlerteCourse | ✅ | — |
| `PATCH /users/me/pin`, `DELETE /users/me` | Parametres | ✅ | **401** `PIN_INCORRECT` ⇒ l'app se déconnecte (C-1) |
| `POST /uploads/image` | Documents, ModifierProfil, ClientIntrouvable | ✅ | — |
| `PATCH /couriers/me/availability` | CourseContext | ✅ | **`accuracy` envoyé, refusé par le DTO** ⇒ 400 (C-3) |
| `PATCH /couriers/me/location` | locationTracking | ✅ | — |
| `GET /couriers/me/active-deliveries` | CourseContext | ✅ | Renvoie la ligne `Restaurant` complète (I-9) |
| `GET /couriers/me/active-delivery` | — | ✅ | Code mort côté app (route « legacy ») |
| `GET /couriers/me/deliveries` | Historique, DetailsHebdos, Litige | ✅ | Pas de gain net par course (I-1) ; 50 max, sans pagination |
| `GET /couriers/me/earnings` | Dashboard, Wallet, Confirmation | ✅ | **Somme des `deliveryFee` bruts** alors que le wallet crédite le net (I-1) ; semaine commençant le dimanche |
| `GET /couriers/me/profile` | Dashboard, Profil, … | ✅ | — |
| `GET /couriers/me/application`, `POST documents`, `POST application/submit` | parcours KYC | ✅ | — |
| `GET documents/:type/file`, `DELETE documents/:type` | — | ✅ | Exposés côté app, jamais utilisés |
| `GET wallet`, `GET wallet/entries`, `POST/GET/DELETE payouts` | Wallet, Retrait, Transactions | ✅ | — |
| `PUT /couriers/me/payout-method` | — | ✅ | Jamais utilisé (le moyen n'est pas mémorisé) |
| `GET /couriers/me/reviews[/summary]` | Evaluations | ✅ | — |
| `GET /deliveries/available` | Dashboard, CoursesDisponibles | ✅ | Pas de rayon : 50 courses de toute la ville |
| `GET /deliveries/abandon-reasons` | — | ✅ | L'app duplique la liste en dur (`ABANDON_REASONS`) |
| `GET /deliveries/:id`, `POST :id/assign`, `POST :id/abandon`, `PATCH :id/location` | cycle de course | ✅ | — |
| `GET /orders/:id`, `PATCH /orders/:id/status` | cycle de course | ✅ | **401** « Invalid delivery code » (anglais, sans `code`) (C-1) |
| `GET /notifications…`, `PATCH read`, `read-all`, `DELETE` | Notifications | ✅ | `unread-count` jamais utilisé (badge en dur) |
| `POST /disputes/orders/:orderId` | Litige, ProblemePickup, ClientIntrouvable | ✅ | — |
| `GET /disputes/mine` | — | ✅ | Jamais utilisé : le livreur ne voit pas l'issue de ses litiges |
| `GET /geo/route`, `GET /geo/static-map` | écrans de trajet, StaticMap | ✅ | — |
| WS `subscribe_courier` / `unsubscribe_courier` | 4 abonnés | ✅ | Le désabonnement d'un écran coupe les autres (C-4) |
| WS `subscribe_order` | — | ✅ | Jamais utilisé |

**Format d'erreur serveur** (modifié, non commité) :
`{ statusCode, error, code, message, …extras, path, timestamp }`. Le champ
`code` est stable et destiné à être traduit par les apps ; `client.ts` l'ignore
et affiche `message`, parfois en anglais (« Delivery not found », « Courier
role required », messages de validation).

---

## 4. Incohérences et bugs

### Critique

**C-1 — Un code de livraison faux déconnecte le livreur.**
Le serveur répond 401 à un mauvais code (`api backend/src/orders/orders.service.ts:504`).
`client.ts` traite tout 401 comme un jeton expiré : refresh (réussi), rejeu (401
encore), puis `clearSession()` + modale « Session expirée »
(`src/api/client.ts:134-144`). Même effet avec un PIN actuel faux au changement
de PIN ou à la suppression du compte (`api backend/src/users/users.service.ts:73,193`).
Le livreur est éjecté devant le client, avec la commande en main.

**C-2 — Une coupure réseau pendant le refresh efface la session.**
`src/api/client.ts:135-143` : tout échec de `refreshSession()` — y compris
réseau (statut 0), 429 ou 500 — vide la session. Le jeton d'accès dure 30 min :
sur un réseau intermittent, le livreur est déconnecté plusieurs fois par jour.
Aucun délai d'expiration (`timeout`) non plus sur `fetch` (`client.ts:85`) : une
requête peut rester pendue indéfiniment.

**C-3 — Passer en ligne échoue dès que le GPS répond.**
`goOnline()` envoie la position complète `{latitude, longitude, accuracy}`
(`src/context/CourseContext.tsx:160-161`, `src/services/locationTracking.ts:65`).
`SetAvailabilityDto` n'a pas `accuracy` et le `ValidationPipe` est en
`forbidNonWhitelisted` (`api backend/src/main.ts:150-153`) ⇒ 400 « property
accuracy should not exist ». Touche DashboardEnLigne, DashboardHorsLigne et Pause.
Ça ne passe que si la localisation est refusée.

**C-4 — Après la première alerte, le livreur ne reçoit plus de course.**
Quatre écrans s'abonnent au même socket (`CourseContext`, `DashboardEnLigne`,
`CoursesDisponibles`, `AlerteCourse`). Chaque désabonnement émet
`unsubscribe_courier` (`src/api/realtime.ts:128`), et le serveur retire alors **le
socket entier** des rooms (`api backend/src/realtime/orders.gateway.ts:217-223`).
Dès qu'AlerteCourse se ferme, plus aucun événement n'arrive ; or `live` reste
vrai dans le contexte, donc le sondage de secours du tableau de bord reste
coupé (`DashboardEnLigneScreen.tsx:126-130`). Aggravants :
- `getSocket()` recrée le socket s'il n'est pas **encore** connecté
  (`realtime.ts:39-44`) : sur réseau lent, le deuxième abonné tue le socket du premier ;
- le jeton est figé dans le handshake (`realtime.ts:46-54`) : après 30 min,
  toute reconnexion est refusée ;
- `CourseContext` s'abonne une seule fois au démarrage (`CourseContext.tsx:131-139`) :
  si l'app démarre déconnectée, il ne s'abonne jamais après la connexion.

**C-5 — « Problème au restaurant » s'ouvre sans la course.**
`navigation.navigate('ProblemePickup')` sans paramètres
(`src/screens/EnRoutePickupScreen.tsx:151`, `src/screens/PickupConfirmeScreen.tsx:190`).
L'écran affiche « Aucune course n'a été transmise » et ne peut ni signaler ni
libérer la course. Le seul chemin de secours prévu pour un restaurant fermé
mène donc à une impasse. Cause racine : `useNavigation<any>()` partout.

**C-6 — L'app ne compile pas.** `npx tsc --noEmit` : 3 erreurs,
`StyleSheet.absoluteFillObject` a disparu avec RN 0.86
(`DocumentsScreen.tsx:980`, `EnRouteClientScreen.tsx:216`,
`StatutDocumentsScreen.tsx:488`). À l'exécution, le spread de `undefined` ne
plante pas mais les calques (carte, aperçu de document) perdent leur positionnement.

### Important

**I-1 — Gains affichés ≠ argent crédité.** La migration non commitée
`20261025120000_financial_workflow` introduit une commission livreur
(`FIXED 150` FCFA par défaut) déduite au crédit du wallet. Mais
`GET /couriers/me/earnings` additionne les `deliveryFee` bruts
(`api backend/src/couriers/couriers.service.ts:339-349`), et l'app présente
`deliveryFee` comme « Gains de cette course » (`ConfirmationLivraisonScreen.tsx:73,112`),
idem RecuCourse, DetailsHebdos, Historique, Dashboard et Wallet. Le livreur voit
150 FCFA de plus par course que ce qu'il peut retirer. Cela contredit aussi la
décision « 100 % des frais au livreur » de `PLAN-LIVREUR.md` (question Q1).

**I-2 — Jetons en clair dans AsyncStorage** (`src/api/client.ts:16-18`).
Le jeton de rafraîchissement (30 jours) est lisible sur un appareil rooté ou
dans une sauvegarde.

**I-3 — La déconnexion laisse le livreur « en ligne ».** `logout()` (`src/api/auth.ts:88-96`)
ne remet pas `courierAvailable` à faux, n'arrête pas le suivi GPS, ne ferme pas
le socket (`closeRealtime` n'est jamais appelé) et ne vide pas `CourseContext`
(un autre compte connecté ensuite hérite de l'état). Même chose sur expiration
de session. Côté serveur, aucun livreur silencieux n'est jamais remis hors ligne.

**I-4 — Une course annulée n'interrompt pas les écrans de trajet.**
EnRoutePickup, PickupConfirme, EnRouteClient et AttenteClient chargent la
commande une fois et n'écoutent ni le contexte ni `subscribeToOrder` (jamais
utilisé). Le livreur continue de rouler vers un client qui a annulé.

**I-5 — La connexion ignore le dossier KYC.** `SaisirPinScreen.tsx:46` envoie
toujours au tableau de bord ; seul le Splash aiguille selon le dossier. Un
livreur non validé arrive sur un tableau de bord qui refuse tout.

**I-6 — Changement de photo depuis le profil refusé.** `ProfilScreen.tsx:38-41`
envoie la data-URL brute à `PUT /users/me` ; le serveur exige une URL déposée
via `/uploads/image` (ModifierProfil le fait correctement).

**I-7 — Résidus en dur dans ProfilScreen** : badge Notifications `'3'` et
statut Documents toujours « ok » (`ProfilScreen.tsx:58,62`). Pas d'état de
chargement ni d'erreur.

**I-8 — OTP vérifié trop tard.** L'OTP saisi n'est vérifié qu'à
`register-courier`, après le profil, la photo et le PIN (`OTPScreen.tsx:60-63`).
TTL de 300 s : un livreur un peu lent ou qui s'est trompé d'un chiffre
recommence tout.

**I-9 — Fuite de données restaurant.** `activeDeliveries` inclut
`restaurant: true` (`couriers.service.ts:121`) : la ligne entière, dont le
numéro de versement et les paramètres de commission du restaurant, part chez le livreur.

**I-10 — Messages d'erreur non maîtrisés.** Le champ `code` du serveur est
ignoré ; des messages anglais ou techniques s'affichent tels quels.

**I-11 — Aucun filet qualité** : pas de linter, pas de test, pas de script
`typecheck`, pas de `eas.json`, pas de `README`, pas de `.env.example`. URL de
production en dur en repli (`src/api/client.ts:14`), contraire à la règle 3.

### Mineur

- **M-1** `useNavigation<any>()` dans 47 fichiers : les paramètres de navigation ne sont pas vérifiés (cause de C-5).
- **M-2** Deux fonctions `uploadDocument` de sens différent (`api/documents.ts`, `api/uploads.ts`).
- **M-3** Code mort : `getActiveDelivery`, `getRefreshToken`, `getDocumentFile`, `deleteDocument`, `unreadCount`, `listMyDisputes`, `savePayoutMethod`, `subscribeToOrder`, `closeRealtime`, `trackingMode`.
- **M-4** `ABANDON_REASONS` dupliqué en dur alors que `GET /deliveries/abandon-reasons` existe.
- **M-5** `CourseContext` interroge l'API avant toute connexion (401 silencieux au démarrage).
- **M-6** Accessibilité : 1 seul `accessibilityLabel` pour 187 `TouchableOpacity` ; 84 tailles de police < 12 px.
- **M-7** Semaine des gains commençant le dimanche (usage local : lundi).
- **M-8** `AlerteCourse` appelle `me()` à chaque acceptation : un aller-retour de plus au moment le plus disputé.

---

## 5. Ce qui manque pour la production

| Domaine | Manque |
|---|---|
| Sécurité | Jetons en stockage chiffré (SecureStore) ; nettoyage complet à la déconnexion ; pas d'URL de prod en dur |
| Session | Refresh tolérant aux coupures ; distinction « session expirée » / « mauvais code » ; reprise propre après expiration |
| Réseau faible | Délai d'expiration des requêtes ; nouvelle tentative des lectures ; bannière « hors connexion » ; canal temps réel qui survit au renouvellement du jeton |
| États d'écran | Chargement / erreur / vide / réessayer homogènes (Profil, une partie des écrans d'historique) ; composant partagé plutôt qu'au cas par cas |
| Formulaires | Validation alignée sur les DTO (numéro de retrait 6–64 car., montant entier ≥ minimum) avant envoi |
| Argent | Gains nets cohérents partout avec le wallet |
| Suivi | Liste « Mes litiges » et leur issue ; badge de notifications réel |
| Qualité | Linter, `tsc` en script, tests unitaires (réseau, modèles), tests d'intégration (connexion, tableau de bord) |
| Livraison | `eas.json` (profils dev / preview / production, variable `EXPO_PUBLIC_API_URL` par profil), `README`, `.env.example` |
| Accessibilité | Libellés sur les actions du cycle de course, cibles ≥ 44 pt, textes clés ≥ 12 px |

---

## 6. Décisions API à trancher

| # | Écart | Recommandation | Raison / impact |
|---|---|---|---|
| D1 | Code de livraison faux = 401 | **API** : 400 + `code: DELIVERY_CODE_INVALID` (message français). **App** : ne tenter un refresh que si `code` vaut `UNAUTHORIZED` | Un 401 doit signifier « jeton invalide ». Aucun autre client n'utilise ce passage (le portail restaurant ne livre pas). Le côté app protège aussi `PIN_INCORRECT` sans toucher l'API |
| D2 | `accuracy` refusé par `availability` | **App** : n'envoyer que `latitude`/`longitude` | Correction locale immédiate, aucune incidence ailleurs |
| D3 | Gains bruts vs net | **API** : `earnings` calculé depuis les écritures `DELIVERY_EARNING` du ledger ; ajout d'un `courierEarningXof` (estimé avant livraison, réel après) dans les réponses de course. **App** : afficher ce champ | Une seule vérité (le ledger). Ajout de champ = rétrocompatible. Dépend de Q1 |
| D4 | `restaurant` complet exposé | **API** : `select` limité (nom, adresse, coordonnées, téléphone) | Fuite de données ; l'app n'utilise que ces champs |
| D5 | Désabonnement temps réel global | **App** : un seul abonnement partagé avec compteur de références dans `realtime.ts` ; jeton fourni à chaque reconnexion (`auth` en fonction) | Pas de changement serveur nécessaire |
| D6 | Livreur resté « en ligne » | **App** : `goOffline` au mieux avant `logout`. **API** (option) : `logout` passe le livreur hors ligne, et une tâche périodique remet hors ligne les livreurs muets depuis plus de 15 min | L'app peut être tuée sans se déconnecter : seul le serveur garantit la cohérence du dispatch. Voir Q4 |
| D7 | OTP vérifié trop tard | **API** : `verify-otp` renvoie un `signupToken` signé (30 min) accepté par `register-courier` à la place de `otp` (les deux restent acceptés). **App** : vérifier dès l'écran OTP | Erreur visible tout de suite, plus d'expiration pendant la saisie. Rétrocompatible. Voir Q5 |
| D8 | Messages d'erreur | **App** : table `code` → message français, repli sur `message` | Le serveur fournit déjà `code`, rien à changer |
| D9 | Motifs d'abandon en double | **App** : garder la liste locale (icônes, `blaming`) mais la vérifier au démarrage contre `abandon-reasons` | Un appel de plus pour peu de gain : priorité basse |

---

## 7. Plan d'exécution proposé

Chaque étape = un commit dans le dépôt concerné, après `tsc`, lint et tests au vert.

| # | Étape | Validation |
|---|---|---|
| E0 | **Socle qualité** : corriger C-6 (`absoluteFill`), scripts `typecheck` / `lint` / `test`, ESLint (`eslint-config-expo`), Jest (`jest-expo`), `.env.example` | `npm run typecheck && npm run lint && npm test` verts ; `npx expo export` réussit |
| E1 | **Couche réseau** : délai d'expiration, nouvelle tentative des GET, refresh seulement sur `UNAUTHORIZED`, coupure réseau ≠ session perdue, `ApiError.code` + messages français | Tests unitaires : 401 → refresh → rejeu ; `PIN_INCORRECT` sans refresh ; refresh hors ligne conserve la session ; délai dépassé |
| E2 | **API code de livraison** (D1) + test backend | Test du service ; dans l'app, code faux = message, pas de déconnexion |
| E3 | **Cycle de session** : jetons en SecureStore (migration depuis AsyncStorage), déconnexion et expiration complètes (I-3), contexte réinitialisé à la connexion, aiguillage KYC partagé Splash / SaisirPin (I-5) | Test d'intégration du parcours de connexion ; après déconnexion : hors ligne côté serveur, plus de ping GPS, socket fermé |
| E4 | **Temps réel** (C-4, D5) : abonnement partagé, jeton dynamique, `live` fiable | Tests unitaires avec socket simulé ; manuel : trois alertes successives reçues, puis encore après 35 min |
| E5 | **Cycle de course** : C-3 (D2), C-5, I-4 (réaction à l'annulation), M-8, `useNavigation` typé sur les écrans du cycle | Scénario complet : en ligne → alerte → acceptation → problème restaurant → abandon ; annulation client pendant le trajet |
| E6 | **Gains nets** (D3, I-1) et `select` restaurant (D4) — API puis app | Après une livraison : gain affiché = écriture `DELIVERY_EARNING` = variation du solde |
| E7 | **Profil et suivi** : I-6, I-7 (badge réel via `unread-count`), liste « Mes litiges », nettoyage du code mort | Changement de photo depuis le profil ; badge = nombre réel ; un litige résolu est visible |
| E8 | **OTP précoce** (D7, si validé) | Mauvais code signalé dès l'écran OTP ; inscription possible après 6 min de saisie |
| E9 | **États transverses** : bannière hors connexion, chargement / erreur / vide / réessayer sur les écrans manquants, accessibilité du cycle de course | Revue écran par écran en mode avion |
| E10 | **Livrables** : `API_CONTRACT.md`, `README.md`, `eas.json`, suppression de l'URL de prod en dur, mise à jour de cet audit, liste des tests sur appareil | Build `preview` EAS installable ; documents relus |

---

## 8. Questions ouvertes

1. **Commission livreur** : la migration non commitée `financial_workflow`
   prélève 150 FCFA fixes par course. Est-ce voulu (et la décision « 100 % au
   livreur » est caduque), ou faut-il remettre la valeur par défaut à 0 ?
2. **Backend non commité** : 25 fichiers modifiés et 2 migrations d'un autre
   chantier (finances, admin). Préférez-vous les commiter vous-même avant que je
   touche l'API, ou que je travaille par-dessus en ne commitant que mes propres
   modifications ?
3. **Nouvelles dépendances** : `expo-secure-store` (jetons), `@react-native-community/netinfo`
   (bannière hors connexion), `jest-expo` + `@testing-library/react-native`,
   `eslint-config-expo`. Toutes compatibles Expo Go. D'accord ?
4. **Hors ligne automatique côté serveur** (D6) : remettre hors ligne un
   livreur sans signe de vie depuis 15 min — d'accord, et avec quel délai ?
5. **OTP** (D7) : d'accord pour le `signupToken`, ou préférez-vous seulement
   un renvoi de code sans perte de saisie côté app ?
6. **Valeurs à fournir** : numéro du support (WhatsApp et appel), URLs des CGU
   et de la politique de confidentialité, URL de l'API de production, compte
   Expo/EAS pour les builds.

**Réponses (2026-10-30)** : 1. la commission de 150 FCFA est voulue ; 2. backend
commité tel quel puis travail par-dessus ; 3. dépendances acceptées ; 4. pas de
passage hors ligne automatique côté serveur ; 5. `signupToken` retenu ;
6. valeurs reportées.

---

## 9. Bilan de la phase 2

Commits `portail-livreur` : `cdd7a55` → `4ee732d` (10 étapes). Commits
`api backend` : `bc69869`, `86700e0`, `a8d9d1e` (le commit `e74b4b4` est
l'instantané de l'existant ; `bcfbd11` vient de la session « app client »).
À l'arrivée : `npm run check` vert (typecheck, lint 0 erreur, 30 tests),
bundle Android construit ; backend 117 tests verts.

### 9.1 Constats de l'audit

| Réf. | Statut | Correction |
|---|---|---|
| C-1 code faux / PIN faux = déconnexion | ✅ | API : 400 `DELIVERY_CODE_INVALID`. App : refresh seulement sur 401 `UNAUTHORIZED` (protège aussi `PIN_INCORRECT`) |
| C-2 coupure pendant le refresh | ✅ | Session conservée sauf refus explicite du serveur ; délai de 15 s ; lectures retentées |
| C-3 mise en ligne refusée | ✅ | `setAvailability` n'envoie que latitude/longitude |
| C-4 flux temps réel coupé | ✅ | Socket unique, abonnement partagé à compteur, jeton relu à chaque reconnexion, `live` fondé sur l'accusé |
| C-5 « Problème au restaurant » sans course | ✅ | Paramètres transmis depuis les deux écrans |
| C-6 `tsc` cassé | ✅ | Positionnement explicite à la place d'`absoluteFillObject` |
| I-1 gains bruts vs net | ✅ | `courierEarningXof` sur chaque course, gains totaux tirés du ledger, reçu détaillé (frais − commission) |
| I-2 jetons en clair | ✅ | SecureStore, reprise automatique des anciens jetons |
| I-3 déconnexion incomplète | ✅ | Hors ligne côté serveur d'abord, puis GPS arrêté, socket fermé, données du compte effacées |
| I-4 annulation ignorée en trajet | ✅ | `useCourseGuard` sur les 5 écrans de trajet et de remise |
| I-5 connexion sans aiguillage KYC | ✅ | `navigation/entry.ts` partagé avec le Splash |
| I-6 photo de profil refusée | ✅ | Dépôt puis enregistrement de l'URL |
| I-7 badge et statut en dur | ✅ | Non-lus réels, état réel du dossier, erreur + « Réessayer » |
| I-8 OTP vérifié trop tard | ✅ | `POST /auth/verify-courier-otp` + `signupToken` 30 min |
| I-9 restaurant complet exposé | ✅ | Sélection limitée (`COURIER_RESTAURANT_SELECT`) |
| I-10 messages anglais | ✅ | Traduction par `code` (`src/api/errors.ts`) |
| I-11 aucun filet qualité | ✅ | ESLint, Jest, scripts, `.env.example`, `eas.json`, README, plus d'URL en dur |
| M-1 navigation non typée | 🟡 | Paramètres vérifiés sur les écrans corrigés ; `useNavigation<any>` reste ailleurs |
| M-2 homonyme `uploadDocument` | ✅ | `uploadKycImage` |
| M-3 code mort | ✅ | Retiré, sauf `getDocumentFile` / `deleteDocument` gardés pour l'écran de dossier |
| M-4 motifs d'abandon dupliqués | ⏸ | Inchangé (priorité basse, liste identique au serveur) |
| M-5 appels avant connexion | ✅ | Le contexte ne charge rien sans session |
| M-6 accessibilité | 🟡 | Alerte de course, cases OTP, erreurs de chargement ; le reste des écrans n'a pas été repris |
| M-7 semaine du dimanche | ✅ | Lundi |
| M-8 `me()` à l'acceptation | ✅ | Identifiant de session |

### 9.2 Découverts pendant les corrections

| Gravité | Constat | Statut |
|---|---|---|
| **Critique (sécurité)** | Les routes livreur incluaient la commande entière, **`deliveryCodePlain` compris** : courses disponibles, en cours, historique et `GET /deliveries/:id`. Tout livreur validé pouvait lire le code de remise et confirmer une livraison sans le client. | ✅ `couriers/courier-view.ts` (`86700e0`) |
| Important | `GET /deliveries/:id` refusait (403) une course encore libre : l'alerte de nouvelle course ne chargeait jamais son détail. | ✅ vue restreinte pour un livreur validé |
| Important | Réponse perdue à l'acceptation, au départ ou à la remise : l'app annonçait un échec alors que le serveur avait enregistré l'action. | ✅ vérification de l'état réel avant de conclure |
| Important | Vérification au restaurant : chaque retour sur l'écran décochait la liste. | ✅ |
| Mineur | Texte « code valable 10 minutes » (5 en réalité), promesse « 100 % des frais » dans l'aide et l'accueil. | ✅ |
| Contexte | La session « app client » a supprimé le paiement en espèces (`bcfbd11`). Les débits `CASH_COLLECTED` ne concernent plus que les anciennes commandes ; l'aide le dit. | — |

### 9.3 Ce qui reste

- **Valeurs à fournir** (reportées) : numéro du support (`AideScreen.tsx`, `SUPPORT_PHONE`),
  URLs des CGU et de la confidentialité (`ParametresScreen.tsx`), URL de l'API de
  production et compte EAS (variable `EXPO_PUBLIC_API_URL` des environnements `preview`/`production`).
- **Pas encore vérifié de bout en bout** : aucun scénario n'a été joué avec le
  backend réel et un téléphone dans cette phase (base Docker arrêtée côté
  machine de développement). Les corrections sont couvertes par tests unitaires et
  d'intégration simulés ; la liste du §10 est à jouer avant mise en production.
- Typage de la navigation (`useNavigation<any>`) sur les écrans non repris ; accessibilité générale (libellés, tailles de police < 12 px).
- 44 avertissements ESLint hérités (règles du React Compiler, variables inutilisées).
- `SMS_PROVIDER=stub` : l'OTP s'affiche à l'écran — à basculer sur Twilio pour la production.

---

## 10. Tests manuels sur appareil réel

À jouer sur un Android d'entrée de gamme en 3G, avec le backend accessible par
l'adresse réseau, l'app client et la console admin ouvertes.

**Inscription et dossier**
1. Nouveau numéro → code saisi faux : message immédiat sur l'écran OTP, pas de passage au profil.
2. Bon code, puis rester plus de 5 min sur le profil → l'inscription aboutit quand même.
3. Numéro déjà livreur à l'écran OTP → proposition « Me connecter ».
4. Pièces déposées en 3G (photo de plusieurs Mo) → pas d'abandon avant 90 s, message clair sinon.
5. Connexion d'un livreur au dossier incomplet / en examen / refusé → arrive sur Documents / Attente / Refus, jamais sur le tableau de bord.

**Session**
6. Mettre à jour l'app depuis une version précédente avec un livreur connecté → reste connecté.
7. Laisser l'app ouverte plus de 30 min, puis agir → pas de déconnexion.
8. Mode avion pendant 1 min puis action → bandeau « Hors connexion », message réseau, session conservée ; au retour du réseau, bandeau retiré et état à jour.
9. Déconnexion avec position active → la console admin montre le livreur hors ligne ; plus aucun ping GPS côté serveur.
10. Changer le PIN avec un PIN actuel faux → « Code PIN incorrect », toujours connecté.

**Service et courses**
11. Passer en ligne avec la localisation autorisée → succès (échouait avant).
12. Recevoir une alerte, la refuser ; en recevoir une deuxième puis une troisième → toutes arrivent (avant : plus rien après la première). Recommencer après 35 min d'inactivité.
13. L'alerte affiche le restaurant, l'adresse et le **gain net** (frais − 150).
14. Deux téléphones acceptent la même course → l'un réussit, l'autre lit « course prise ».
15. Accepter avec le réseau coupé juste après l'appui → si le serveur a attribué la course, l'app l'ouvre au lieu d'afficher une erreur.
16. Depuis « En route vers le restaurant » : « Signaler un problème » → la course est identifiée, le litige et l'abandon passent.
17. Cocher des articles, ouvrir « Problème », revenir → les cases restent cochées.
18. Le client annule pendant le trajet → alerte « Commande annulée », retour au tableau de bord.
19. Code de remise faux → « Code incorrect… », livreur toujours connecté ; bon code → écran de fin avec le gain net.
20. Après livraison : gain affiché = ligne du relevé (Transactions) = hausse du solde ; « Gains du jour » cohérent.

**Sécurité**
21. Avec un compte livreur, appeler `GET /api/deliveries/available` et `GET /api/deliveries/:id` (Swagger) pour une commande prête : aucun `deliveryCodePlain` ni `deliveryCodeHash` dans la réponse.

**Divers**
22. Profil : changer la photo → enregistrée ; badge Notifications = nombre réel ; pièce refusée → indicateur « ! ».
23. Litige : la liste « Mes signalements » montre la réponse du support après résolution dans la console.
24. TalkBack activé sur l'alerte de course : « Accepter la course, gain … francs CFA » annoncé.
