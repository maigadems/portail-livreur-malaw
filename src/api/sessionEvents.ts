/**
 * Événements de session, de la couche API vers le reste de l'app.
 *
 * - `expired` : le serveur a refusé de renouveler la session. Affiche
 *   l'invite de reconnexion (SessionExpiredModal).
 * - `started` / `ended` : connexion, inscription, déconnexion ou expiration.
 *   Ce qui vit au-delà d'un écran (état de service, canal temps réel, suivi
 *   GPS) s'y abonne pour démarrer avec le bon compte et ne rien laisser
 *   tourner après son départ.
 */
type Listener = () => void;

const expiredListeners = new Set<Listener>();
const startedListeners = new Set<Listener>();
const endedListeners = new Set<Listener>();

function subscribe(set: Set<Listener>, listener: Listener): () => void {
  set.add(listener);
  return () => { set.delete(listener); };
}

function emit(set: Set<Listener>) {
  for (const listener of [...set]) listener();
}

export const onSessionExpired = (l: Listener) => subscribe(expiredListeners, l);
export const onSessionStarted = (l: Listener) => subscribe(startedListeners, l);
export const onSessionEnded = (l: Listener) => subscribe(endedListeners, l);

export function emitSessionExpired(): void {
  emit(expiredListeners);
  emit(endedListeners);
}

export const emitSessionStarted = () => emit(startedListeners);
export const emitSessionEnded = () => emit(endedListeners);
