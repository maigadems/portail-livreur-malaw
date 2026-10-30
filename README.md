# Malaw Livreur

Application mobile des livreurs Malaw (Dakar) : inscription et dossier de
validation, réception des courses en temps réel, trajet vers le restaurant puis
le client, remise par code à 4 chiffres, portefeuille et retraits.

Expo SDK 57 · React Native 0.86 · TypeScript. Fonctionne dans **Expo Go** (aucun
module natif personnalisé). API : `../api backend` (NestJS), contrat dans
[API_CONTRACT.md](API_CONTRACT.md). État de l'audit : [AUDIT.md](AUDIT.md).

## Installation

```bash
npm install
cp .env.example .env   # puis renseigner EXPO_PUBLIC_API_URL
npm start              # Metro sur le port 8090, ouvrir avec Expo Go
```

## Variables d'environnement

| Variable | Obligatoire | Rôle |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | oui | Adresse de l'API, suffixe `/api` compris. L'app refuse de démarrer sans elle : aucune adresse n'est codée en dur. |

En développement, la variable vient de `.env`. Pour un build EAS, elle se
déclare dans les variables d'environnement du projet sur expo.dev, environnements
`preview` et `production` (voir [eas.json](eas.json)).

**Sur un téléphone physique**, `localhost` désigne le téléphone : utiliser
l'adresse réseau de la machine qui fait tourner l'API
(`http://192.168.x.x:3000/api`, voir `ipconfig`), téléphone sur le même réseau.
Sur la machine de développement actuelle, un service VPN occupe `127.0.0.1:3000` :
passer par l'adresse réseau.

## Lancer l'API en local

Depuis `../api backend` : `docker compose up -d postgres redis`, puis
`npm run build && node dist/main.js`. Comptes de test (PIN `1234`) : livreur
`+221770000003`. En mode SMS simulé (`SMS_PROVIDER=stub`), le code OTP s'affiche
dans l'app.

## Scripts

| Commande | Rôle |
|---|---|
| `npm start` | Serveur de développement Expo (port 8090) |
| `npm run tunnel` | Idem, via tunnel (réseau différent du téléphone) |
| `npm run typecheck` | TypeScript, sans émission |
| `npm run lint` | ESLint (configuration Expo) |
| `npm test` | Jest : couche réseau, session, temps réel, parcours connexion et OTP |
| `npm run check` | Les trois précédents ; à lancer avant chaque commit |
| `npx expo export --platform android` | Vérifie que le bundle se construit (attrape des erreurs que `tsc` ne voit pas) |

## Build

```bash
npx eas build --profile preview --platform android    # APK interne pour essais
npx eas build --profile production --platform all     # stores
```

Prérequis : compte Expo/EAS, projet lié (`npx eas init`), variable
`EXPO_PUBLIC_API_URL` renseignée pour l'environnement visé.

## Repères dans le code

| Dossier | Contenu |
|---|---|
| `src/api/` | Un module par domaine. `client.ts` : seul point d'accès HTTP (délais, nouvelles tentatives, session, erreurs). `errors.ts` : messages par code serveur. `realtime.ts` : socket unique partagé. |
| `src/context/CourseContext.tsx` | État de service (courses en cours, en ligne) ; seul à piloter le suivi GPS. |
| `src/hooks/` | `useCourseGuard` (annulation pendant un trajet), `useOrder` (chargement d'une commande). |
| `src/navigation/` | Pile unique et types des paramètres ; `entry.ts` aiguille selon le dossier KYC. |
| `src/screens/` | 43 écrans. Dialogues via `components/AppAlert`, jamais l'`Alert` de React Native. |

Code et commentaires en français ; un commentaire dit pourquoi, pas quoi.
