/**
 * Retours au tableau de bord, et reprise après une session expirée.
 *
 * `navigation.replace('DashboardEnLigne')` ne remplaçait que l'écran du
 * dessus. En fin de course, la pile devenait [Tableau de bord, Tableau de
 * bord] : un tableau de bord de plus par course, chacun gardant son canal
 * temps réel, son sondage et son écouteur de premier plan. Après une
 * annulation (fenêtre posée sur l'écran de course), l'écran de la course
 * rendue restait sous le nouveau tableau de bord, et le retour Android y
 * ramenait.
 */
type Nav = { reset: (state: { index: number; routes: { name: string; params?: object }[] }) => void };

type Dashboard = 'DashboardEnLigne' | 'DashboardHorsLigne';

/** Remplace toute la pile par le tableau de bord, éventuellement suivi d'un écran. */
export function goHome(
  navigation: Nav,
  dashboard: Dashboard = 'DashboardEnLigne',
  then?: { name: string; params?: object },
): void {
  const routes: { name: string; params?: object }[] = [{ name: dashboard }];
  if (then) routes.push(then);
  navigation.reset({ index: routes.length - 1, routes });
}

// Écrans d'avant la connexion ou du dossier : jamais restaurés.
const NOT_RESTORED = new Set([
  'Splash', 'Inscription', 'OTP', 'Connexion', 'Onboarding', 'ProfilInscription',
  'CreerPin', 'SaisirPin', 'Documents', 'Attente', 'ApprobationReussie',
  'RefusCandidature', 'ModalDeconnexion',
]);

let pending: { userId: string | null; routes: { name: string; params?: object }[] } | null = null;

/**
 * Appelé par la modale « session expirée » : mémorise la pile en cours (et le
 * livreur concerné) avant d'envoyer vers la connexion.
 */
export function rememberRoutesBeforeExpiry(
  rootState: { routes?: { name: string; params?: object }[] } | undefined,
  userId: string | null,
): void {
  const routes = (rootState?.routes ?? [])
    .filter((r) => !NOT_RESTORED.has(r.name))
    .map(({ name, params }) => ({ name, params }));
  pending = routes.length ? { userId, routes } : null;
}

/**
 * Fin de connexion. Le livreur dont la session avait expiré retrouve l'écran
 * qu'il quittait (souvent sa course en cours), à condition que ce soit le
 * même compte et que son dossier mène bien au tableau de bord. Sinon,
 * l'écran d'accueil prévu par son dossier.
 */
export function finishLogin(navigation: Nav, home: string, userId: string | null): void {
  const saved = pending;
  pending = null;
  const restorable = saved && home === 'DashboardEnLigne' && saved.userId != null && saved.userId === userId;
  if (!restorable) {
    navigation.reset({ index: 0, routes: [{ name: home }] });
    return;
  }
  const first = saved.routes[0].name;
  const routes = first === 'DashboardEnLigne' || first === 'DashboardHorsLigne'
    ? saved.routes
    : [{ name: 'DashboardEnLigne' }, ...saved.routes];
  navigation.reset({ index: routes.length - 1, routes });
}
