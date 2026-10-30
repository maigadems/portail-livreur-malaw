# Contrat d'API — application livreur

État au 2026-10-30. Décrit les routes de `api backend` **réellement appelées** par
`portail-livreur`, telles qu'elles se comportent aujourd'hui. Documentation
interactive complète du serveur : Swagger sur `<origine>/docs`.

## Conventions

- Préfixe : toutes les routes sont sous `/api` (`EXPO_PUBLIC_API_URL` inclut ce suffixe).
- Authentification : `Authorization: Bearer <jeton d'accès>` (30 min), sauf mention « public ».
  Jeton de rafraîchissement : 30 jours, stocké dans le trousseau du système (SecureStore).
- Montants : francs CFA entiers (`…Xof`, `deliveryFee`, `total`). Jamais de décimales.
- Le serveur rejette tout champ inconnu dans un corps de requête (400).

### Format d'erreur

```json
{ "statusCode": 400, "error": "Bad Request", "code": "DELIVERY_CODE_INVALID",
  "message": "Code de livraison incorrect.", "path": "/api/orders/…/status", "timestamp": "…" }
```

- `code` est stable ; l'app le traduit (`src/api/errors.ts`). Sinon elle affiche `message`
  (refus métier rédigés en français : KYC, course prise, suppression bloquée…).
- 5xx : l'app n'affiche jamais le texte du serveur.

### Comportement réseau de l'app (`src/api/client.ts`)

| Situation | Comportement |
|---|---|
| Réponse en plus de 15 s (90 s pour un dépôt de fichier) | Abandon, `code: TIMEOUT` |
| Lecture (GET) en échec réseau ou 502/503/504 | 2 nouvelles tentatives (0,6 s puis 1,8 s) |
| Écriture en échec réseau | Jamais rejouée automatiquement ; l'écran vérifie l'état réel (acceptation, départ, remise) |
| 401 avec `code: UNAUTHORIZED` | Renouvellement de session (`POST /auth/refresh`) puis rejeu unique |
| 401 avec un autre code (`PIN_INCORRECT`…) | Erreur métier, la session est conservée |
| Renouvellement refusé (401/403) | Session effacée, invite de reconnexion |
| Renouvellement impossible (réseau, 429, 5xx) | Session conservée |

## Authentification et compte

| Méthode et route | Écran | Corps | Réponse / erreurs |
|---|---|---|---|
| `POST /auth/send-otp` (public) | Inscription, OTP | `{ phone }` | `{ success, devOtp? }` (`devOtp` en mode SMS simulé) ; `OTP_RATE_LIMITED`, 429 |
| `POST /auth/verify-courier-otp` (public) — **nouveau** | OTP | `{ phone, otp }` | `{ signupToken, expiresInSec: 1800 }` ; `OTP_INVALID`, `OTP_EXPIRED`, `OTP_TOO_MANY_ATTEMPTS`, 409 `ACCOUNT_EXISTS` |
| `POST /auth/register-courier` (public) | CreerPin | `{ phone, signupToken, name, pin, vehicleType: moto\|velo\|voiture, vehicleBrand?, vehiclePlate?, avatarUrl? }` — `otp` reste accepté à la place de `signupToken` | `{ token, refreshToken, user }` ; 401 `SIGNUP_TOKEN_INVALID`, 409 compte existant |
| `POST /auth/courier-exists` (public) | Connexion | `{ phone }` | `{ exists }` |
| `POST /auth/login` (public) | SaisirPin | `{ phone, pin, role: "COURIER" }` | `{ token, refreshToken, user }` ; 401 `INVALID_CREDENTIALS`, 429 |
| `POST /auth/refresh` (public) | client.ts | `{ refreshToken }` | nouvelle paire ; 401 `REFRESH_TOKEN_INVALID` |
| `POST /auth/logout` | ModalDeconnexion | — | 204 |
| `GET /auth/me` | Dashboard, CoursesDisponibles | — | utilisateur |
| `PUT /users/me` | Profil, ModifierProfil | `{ name?, avatarUrl? }` — `avatarUrl` = URL renvoyée par `/uploads/image` | utilisateur |
| `GET` / `PUT /users/me/settings` | Parametres, AlerteCourse | `{ pushEnabled?, smsEnabled?, emailEnabled?, promoOptIn?, soundEnabled?, vibrationEnabled?, preferredLanguage? }` | préférences |
| `PATCH /users/me/pin` | Parametres | `{ currentPin, newPin }` | 401 `PIN_INCORRECT`, `PIN_UNCHANGED` |
| `DELETE /users/me` | Parametres | `{ pin, reason? }` | `ACCOUNT_DELETE_BLOCKED` (course ou solde en cours), 401 `PIN_INCORRECT` |
| `POST /uploads/image` | Documents, ModifierProfil, Profil, ClientIntrouvable | `{ file: data-URL image, kind: "avatar"\|"kyc" }` | `{ url, publicId, width, height, thumbUrl }` ; `kyc` = accès restreint |

## Dossier de validation (KYC)

| Méthode et route | Écran | Notes |
|---|---|---|
| `GET /couriers/me/application` | Splash, SaisirPin, Documents, Attente, Refus, StatutDocuments, Profil | `{ application: { status: DRAFT\|SUBMITTED\|UNDER_REVIEW\|APPROVED\|REJECTED, rejectionReason }, items[], progress: { uploaded, total, requiredMissing, canSubmit } }` |
| `POST /couriers/me/documents` | Documents, StatutDocuments | `{ type, file, expiresAt?, reference? }` ; remplace la pièce du même type |
| `POST /couriers/me/application/submit` | Documents | 400 si pièce obligatoire manquante (liste dans le message) |
| `GET /couriers/me/documents/:type/file`, `DELETE /couriers/me/documents/:type` | — | Exposés dans `api/documents.ts`, pas encore utilisés par un écran |

Tant que le dossier n'est pas `APPROVED` : `PATCH availability {available:true}` et
`POST /deliveries/:id/assign` → 403 (message explicatif), `GET /deliveries/available` → liste vide.

## Service et courses

Toutes les courses renvoyées au livreur portent **`courierEarningXof`** : frais de
livraison moins commission Malaw (150 FCFA fixes par défaut, réglable par
l'administration). Montant crédité si la course est livrée, estimation au taux
actuel sinon, 0 si annulée. Le code de remise (`deliveryCodePlain`/`deliveryCodeHash`)
n'apparaît **jamais** dans ces réponses.

| Méthode et route | Écran | Notes |
|---|---|---|
| `PATCH /couriers/me/availability` | CourseContext | `{ available, latitude?, longitude? }` — pas d'autre champ (400) |
| `PATCH /couriers/me/location` | suivi GPS (5 min en ligne) | `{ latitude, longitude, accuracy? }` ; 400 si hors ligne → le suivi s'arrête |
| `GET /couriers/me/active-deliveries` | CourseContext | 0 à 3 courses, plus ancienne d'abord ; restaurant limité à nom, adresse, repère, téléphone, coordonnées |
| `GET /couriers/me/deliveries` | Historique, DetailsHebdos, Litige | 50 dernières |
| `GET /couriers/me/earnings` | Dashboard, Wallet, Confirmation | `{ today, week, allTime }` × `{ count, totalXof }`, **nets** (écritures du portefeuille) ; semaine du lundi |
| `GET /couriers/me/profile` | Dashboard, Profil | identité, véhicule, `rating`, `ratingCount`, `stats` |
| `GET /deliveries/available` | Dashboard, CoursesDisponibles, Historique | `{ items }` ; prénom du client seulement ; `distanceKm` si position connue |
| `GET /deliveries/:id` | Alerte, Problème, Confirmation, Reçu, Détail | Livreur assigné, client ou admin ; **un livreur validé peut aussi lire une course encore libre** (vue restreinte) ; 403 sinon |
| `POST /deliveries/:id/assign` | Alerte, Dashboard, CoursesDisponibles | `{ courierId }` ; 409 course prise, 403 dossier, 400 limite de 3 |
| `POST /deliveries/:id/abandon` | ModalAnnulation, ProblemePickup, ClientIntrouvable | `{ reason, details? }` — motifs : `RESTAURANT_CLOSED ORDER_NOT_READY RESTAURANT_ISSUE CUSTOMER_UNREACHABLE ADDRESS_UNREACHABLE ACCIDENT` (non imputables), `VEHICLE_BREAKDOWN TOO_FAR PERSONAL_REASON OTHER` (imputables) |
| `PATCH /deliveries/:id/location` | suivi GPS (60 s en course) | `{ latitude, longitude, accuracy? }` |
| `GET /orders/:id` | écrans de trajet, garde de course | Commande (sans code de remise pour le livreur) |
| `PATCH /orders/:id/status` | PickupConfirme, CodeConfirmation | `{ status: "IN_TRANSIT" }` puis `{ status: "DELIVERED", deliveryCode }` ; code faux → **400 `DELIVERY_CODE_INVALID`** (était 401) |

## Portefeuille

| Méthode et route | Écran | Notes |
|---|---|---|
| `GET /couriers/me/wallet` | Wallet, Retrait | `{ balanceXof, pendingXof, lifetimeEarnedXof, minWithdrawalXof, fees, payoutMethod, payoutNumber, pendingPayoutCount }` |
| `GET /couriers/me/wallet/entries?limit&cursor` | Transactions | `{ items, nextCursor }` ; types `DELIVERY_EARNING CASH_COLLECTED WITHDRAWAL WITHDRAWAL_REVERSAL ADJUSTMENT…` |
| `POST /couriers/me/payouts` | Retrait | `{ amountXof (entier ≥ minimum), method: WAVE\|ORANGE_MONEY\|BANK_TRANSFER, destination (6–64) }` ; validé puis payé à la main par l'administration |
| `GET /couriers/me/payouts` | Wallet | historique des demandes |
| `DELETE /couriers/me/payouts/:id` | Retrait | annulation possible tant que `REQUESTED` ; le montant revient au solde |

## Suivi, avis, signalements, carte

| Méthode et route | Écran | Notes |
|---|---|---|
| `GET /notifications?limit`, `GET /notifications/unread-count`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` | Notifications, Profil (badge) | |
| `GET /couriers/me/reviews?limit&cursor`, `GET /couriers/me/reviews/summary` | Evaluations | auteur = prénom seul |
| `POST /disputes/orders/:orderId` | Litige, ProblemePickup, ClientIntrouvable | `{ category, subject, description }` ; `DISPUTE_ALREADY_OPEN` |
| `GET /disputes/mine` | Litige | `{ items }` avec statut et `resolution` |
| `GET /geo/route`, `GET /geo/static-map` | écrans de trajet, StaticMap | clé Mapbox côté serveur uniquement ; `estimated: true` si Mapbox indisponible |

## Temps réel (Socket.IO, espace `/realtime`)

Connexion à l'origine de l'API (sans `/api`), `auth: { token }` relu à chaque
(re)connexion. Un seul socket et **un seul abonnement serveur par sujet** pour toute
l'app (`src/api/realtime.ts`).

| Émis par l'app | Effet |
|---|---|
| `subscribe_courier` (accusé `{ joined }`) / `unsubscribe_courier` | rooms `couriers:available` et `courier:<id>` — le désabonnement retire le socket entier : émis seulement au départ du dernier écran abonné |
| `subscribe_order { orderId }` / `unsubscribe_order` | room de la commande (livreur assigné autorisé) |

| Reçu | Usage |
|---|---|
| `courier:delivery-available` `{ deliveryId, orderId, restaurantName, deliveryFee, … }` | ouvre l'alerte ; le gain affiché vient de `GET /deliveries/:id` (l'événement porte les frais bruts) |
| `courier:delivery-taken` `{ deliveryId }` | retire la course des listes, ferme l'alerte |
| `courier:delivery-cancelled` `{ deliveryId, orderId }` | resynchronise l'état de service |
| `order:<id>:status` | la garde de course relit la commande (annulation, réattribution) |

Le canal n'est jamais la seule source : sondage de secours tant que l'abonnement
n'est pas confirmé, resynchronisation au retour au premier plan et au retour du réseau.
