import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { emitSessionExpired } from './sessionEvents';
import { NETWORK_ERROR_MESSAGE, TIMEOUT_ERROR_MESSAGE, messageFor } from './errors';

/**
 * Adresse de l'API, fournie par `EXPO_PUBLIC_API_URL` (fichier `.env` en
 * développement, profil `eas.json` pour un build). Aucune adresse de
 * production n'est codée en dur : un build sans variable viserait le mauvais
 * serveur en silence, mieux vaut qu'il échoue tout de suite.
 *
 * Attention sur appareil physique : « localhost » désigne le téléphone
 * lui-même, il faut l'adresse réseau de la machine de développement.
 */
function readApiUrl(): string {
  const url = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (!url) {
    throw new Error(
      'EXPO_PUBLIC_API_URL manquante : copiez .env.example en .env et renseignez l’adresse de l’API.',
    );
  }
  return url.replace(/\/+$/, '');
}

export const API_URL = readApiUrl();

// ---------- token & session storage ----------

/**
 * Les jetons vont dans le trousseau chiffré du système (Keychain / Keystore) :
 * en AsyncStorage, le jeton de rafraîchissement — valable 30 jours — était
 * lisible dans une sauvegarde ou sur un téléphone rooté. Le profil affiché
 * (nom, téléphone) n'est pas un secret et reste en AsyncStorage.
 *
 * SecureStore n'existe pas sur le web (aperçu `expo start --web`) : on s'y
 * replie sur AsyncStorage.
 */
const TOKEN_KEY = 'malaw-livreur.token';
const REFRESH_KEY = 'malaw-livreur.refreshToken';
const USER_KEY = '@malaw-livreur/user';
/** Emplacements d'avant le passage au trousseau, repris une seule fois. */
const LEGACY_TOKEN_KEY = '@malaw-livreur/token';
const LEGACY_REFRESH_KEY = '@malaw-livreur/refreshToken';

const secure = {
  get: (key: string) =>
    Platform.OS === 'web' ? AsyncStorage.getItem(key) : SecureStore.getItemAsync(key),
  set: (key: string, value: string) =>
    Platform.OS === 'web' ? AsyncStorage.setItem(key, value) : SecureStore.setItemAsync(key, value),
  remove: (key: string) =>
    Platform.OS === 'web' ? AsyncStorage.removeItem(key) : SecureStore.deleteItemAsync(key),
};

let migration: Promise<void> | null = null;

/**
 * Déplace dans le trousseau les jetons d'une version précédente de l'app,
 * pour que la mise à jour ne déconnecte personne.
 */
function migrateLegacyTokens(): Promise<void> {
  if (!migration) {
    migration = (async () => {
      const [[, token], [, refresh]] = await AsyncStorage.multiGet([LEGACY_TOKEN_KEY, LEGACY_REFRESH_KEY]);
      if (!token && !refresh) return;
      if (token && !(await secure.get(TOKEN_KEY))) await secure.set(TOKEN_KEY, token);
      if (refresh && !(await secure.get(REFRESH_KEY))) await secure.set(REFRESH_KEY, refresh);
      await AsyncStorage.multiRemove([LEGACY_TOKEN_KEY, LEGACY_REFRESH_KEY]);
    })().catch(() => {
      // Échec de lecture : on retentera au prochain accès.
      migration = null;
    });
  }
  return migration;
}

export type Session = {
  token?: string;
  refreshToken?: string;
  user?: Record<string, unknown>;
};

export async function saveSession({ token, refreshToken, user }: Session) {
  if (token) await secure.set(TOKEN_KEY, token);
  if (refreshToken) await secure.set(REFRESH_KEY, refreshToken);
  if (user) await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
}

export async function getToken() {
  await migrateLegacyTokens();
  return secure.get(TOKEN_KEY);
}

async function getRefreshToken() {
  await migrateLegacyTokens();
  return secure.get(REFRESH_KEY);
}

export async function getStoredUser<T = Record<string, unknown>>(): Promise<T | null> {
  const raw = await AsyncStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as T) : null;
}

/**
 * Données locales propres au compte connecté. Un autre livreur qui se
 * connecte sur le même téléphone ne doit hériter ni de la course en cours,
 * ni des courses masquées, ni de la pause de son prédécesseur.
 * (`onboardingSeen` reste : il concerne l'appareil, pas le compte.)
 */
const ACCOUNT_KEYS = [
  '@malaw-livreur/currentDeliveryId',
  '@malaw-livreur/ignoredDeliveries',
  // Ancien écran Pause (retiré) : purgé chez ceux qui l'avaient encore.
  '@malaw-livreur/pauseUntil',
  // Choix « masquer le solde » de l'accueil.
  '@malaw-livreur/hideBalance',
];

export async function clearSession() {
  await Promise.all([
    secure.remove(TOKEN_KEY),
    secure.remove(REFRESH_KEY),
    AsyncStorage.multiRemove([USER_KEY, LEGACY_TOKEN_KEY, LEGACY_REFRESH_KEY, ...ACCOUNT_KEYS]),
  ]);
}

// ---------- error type ----------

export class ApiError extends Error {
  /** 0 = le serveur n'a pas répondu (réseau coupé ou délai dépassé). */
  status: number;
  /** Code stable du serveur (`INVALID_CREDENTIALS`…), ou `NETWORK` / `TIMEOUT`. */
  code: string | null;
  body: unknown;
  constructor(message: string, status: number, body: unknown, code: string | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.code = code ?? (typeof (body as any)?.code === 'string' ? (body as any).code : null);
  }
}

/** Vrai quand l'échec vient du réseau et non d'un refus du serveur. */
export function isNetworkError(e: unknown): boolean {
  return e instanceof ApiError && e.status === 0;
}

// ---------- core fetch wrapper ----------

export type RequestOptions = {
  method?: string;
  body?: unknown;
  token?: string | null;
  headers?: Record<string, string>;
  /** Délai maximal d'attente de la réponse. 15 s par défaut, plus pour un dépôt de fichier. */
  timeoutMs?: number;
};

const DEFAULT_TIMEOUT_MS = 15_000;
/**
 * Pauses avant chaque nouvelle tentative d'une lecture. Sur réseau mobile,
 * une requête perdue réussit très souvent à la seconde tentative.
 */
const RETRY_DELAYS_MS = [600, 1800];
const RETRYABLE_STATUSES = new Set([0, 502, 503, 504]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchOnce(
  path: string,
  { method = 'GET', body, token, headers, timeoutMs = DEFAULT_TIMEOUT_MS }: RequestOptions,
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body != null ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    const timedOut = controller.signal.aborted;
    throw new ApiError(
      timedOut ? TIMEOUT_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE,
      0,
      null,
      timedOut ? 'TIMEOUT' : 'NETWORK',
    );
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data: any = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }

  if (!res.ok) {
    throw new ApiError(messageFor(res.status, data), res.status, data);
  }
  return data;
}

/**
 * Une requête, retentée si c'est une lecture et que l'échec est transitoire.
 * Une écriture n'est jamais rejouée automatiquement : le serveur a pu
 * l'appliquer avant que la réponse se perde (une course acceptée deux fois,
 * un retrait demandé deux fois).
 */
async function rawRequest(path: string, options: RequestOptions = {}) {
  const isRead = (options.method ?? 'GET').toUpperCase() === 'GET';
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchOnce(path, options);
    } catch (e) {
      const retryable = e instanceof ApiError && RETRYABLE_STATUSES.has(e.status);
      if (!isRead || !retryable || attempt >= RETRY_DELAYS_MS.length) throw e;
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

let refreshing: Promise<string> | null = null;

async function refreshSession(): Promise<string> {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) throw new ApiError('Session expirée', 401, null, 'REFRESH_TOKEN_INVALID');
      const data = await rawRequest('/auth/refresh', { method: 'POST', body: { refreshToken } });
      await saveSession(data);
      return data.token as string;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

/**
 * Un 401 ne veut pas toujours dire « jeton expiré » : le serveur l'utilise
 * aussi pour un PIN actuel faux. Seul le code générique `UNAUTHORIZED`
 * (posé par la garde JWT) justifie un renouvellement de session — sinon un
 * PIN mal saisi déconnectait le livreur.
 */
function isExpiredToken(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401 && (e.code == null || e.code === 'UNAUTHORIZED');
}

/**
 * Le renouvellement a-t-il été refusé par le serveur (session réellement
 * perdue) ? Un échec réseau, un 429 ou un 5xx n'en dit rien : la session est
 * peut-être encore valide, on la garde.
 */
function isSessionRejected(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 401 || e.status === 403);
}

/**
 * Requête authentifiée. Joint le jeton stocké ; sur un jeton expiré, tente
 * un renouvellement puis rejoue la requête une fois.
 */
export async function api(path: string, options: RequestOptions = {}) {
  const token = await getToken();
  try {
    return await rawRequest(path, { ...options, token });
  } catch (e) {
    if (!token || !isExpiredToken(e)) throw e;

    let newToken: string;
    try {
      newToken = await refreshSession();
    } catch (refreshError) {
      if (isSessionRejected(refreshError)) {
        // Lu avant l'effacement : à la reconnexion du même livreur, l'app le
        // ramène sur l'écran qu'il quittait (sa course, souvent).
        const expired = await getStoredUser<{ id?: string }>().catch(() => null);
        await clearSession();
        emitSessionExpired(expired?.id ?? null);
        throw e;
      }
      throw refreshError;
    }
    return rawRequest(path, { ...options, token: newToken });
  }
}

/** Requête sans session (connexion, inscription). */
export function apiPublic(path: string, options: RequestOptions = {}) {
  return rawRequest(path, options);
}
