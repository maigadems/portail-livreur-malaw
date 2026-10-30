import { ApplicationStatus, getApplication } from '../api/documents';
import type { RootStackParamList } from './index';

/**
 * Où envoyer un livreur connecté, selon l'état réel de son dossier KYC.
 *
 * Un livreur non validé ne doit pas arriver sur un tableau de bord qui lui
 * refuse tout sans expliquer. Partagé par le démarrage (Splash) et la
 * connexion (SaisirPin) : avant, seule la première aiguillait.
 */
export type HomeRoute = Extract<
  keyof RootStackParamList,
  'Documents' | 'Attente' | 'RefusCandidature' | 'DashboardEnLigne'
>;

export function routeForStatus(status: ApplicationStatus): HomeRoute {
  switch (status) {
    case 'DRAFT': return 'Documents';
    case 'SUBMITTED':
    case 'UNDER_REVIEW': return 'Attente';
    case 'REJECTED': return 'RefusCandidature';
    case 'APPROVED':
    default: return 'DashboardEnLigne';
  }
}

/**
 * Délai maximal accordé à l'appel de statut. Au-delà, on entre sur le tableau
 * de bord : un serveur lent ne doit pas bloquer l'entrée dans l'app (les
 * gardes serveur refuseront de toute façon une action interdite, avec un
 * message qui dit où en est le dossier).
 */
const APPLICATION_TIMEOUT_MS = 3000;

/** Écran d'accueil du livreur connecté ; `null` si le dossier est illisible à temps. */
export async function resolveCourierHome(): Promise<HomeRoute | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), APPLICATION_TIMEOUT_MS); });
  try {
    const payload = await Promise.race([getApplication().catch(() => null), timeout]);
    return payload ? routeForStatus(payload.application.status) : null;
  } finally {
    clearTimeout(timer);
  }
}
