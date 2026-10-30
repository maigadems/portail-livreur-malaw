/**
 * Messages affichés au livreur pour les codes d'erreur du serveur.
 *
 * Le serveur renvoie un `code` stable (api backend/src/common/errors.ts) en
 * plus d'un `message`, souvent anglais ou technique pour les erreurs
 * génériques. On ne traduit ici que les codes dont le message serveur n'est
 * pas présentable. Les autres (refus KYC, course déjà prise, suppression de
 * compte bloquée, validations d'un formulaire…) portent déjà une explication
 * en français, propre au cas : on la garde.
 */
export const ERROR_MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Votre session a expiré. Reconnectez-vous.',
  NOT_FOUND: "Cet élément n'existe plus.",
  ALREADY_EXISTS: 'Cet élément existe déjà.',
  PAYLOAD_TOO_LARGE: 'Le fichier est trop lourd. Choisissez une image plus légère.',
  TOO_MANY_REQUESTS: 'Trop de tentatives. Patientez une minute avant de réessayer.',
  DB_REQUEST_FAILED: 'La demande a été refusée par le serveur.',
  INTERNAL_ERROR: 'Le serveur a rencontré un problème. Réessayez dans un instant.',

  INVALID_CREDENTIALS: 'Numéro ou code PIN incorrect.',
  ACCOUNT_EXISTS: 'Un compte livreur existe déjà pour ce numéro. Connectez-vous.',
  ACCOUNT_NOT_FOUND: "Aucun compte livreur n'existe pour ce numéro.",
  REFRESH_TOKEN_INVALID: 'Votre session a expiré. Reconnectez-vous.',
  OTP_NOT_PENDING: 'Aucun code en attente pour ce numéro. Demandez un nouveau code.',
  OTP_EXPIRED: 'Ce code a expiré. Demandez-en un nouveau.',
  OTP_INVALID: 'Code incorrect. Vérifiez le SMS et réessayez.',
  OTP_TOO_MANY_ATTEMPTS: 'Trop de codes erronés. Demandez un nouveau code.',
  OTP_RATE_LIMITED: 'Trop de codes demandés. Réessayez un peu plus tard.',
  SIGNUP_TOKEN_INVALID: "La vérification de votre numéro a expiré. Recommencez l'inscription.",

  PIN_INCORRECT: 'Code PIN incorrect.',
  PIN_UNCHANGED: "Le nouveau code PIN doit être différent de l'actuel.",
  ORDER_NOT_FOUND: "Cette commande n'existe plus.",
  DELIVERY_CODE_INVALID: 'Code incorrect. Demandez au client de vous relire son code à 4 chiffres.',
  DISPUTE_ALREADY_OPEN: 'Un signalement est déjà en cours pour cette commande.',
};

export const NETWORK_ERROR_MESSAGE =
  'Connexion impossible. Vérifiez votre réseau puis réessayez.';
export const TIMEOUT_ERROR_MESSAGE =
  'Le serveur met trop de temps à répondre. Vérifiez votre réseau puis réessayez.';

/** Message à afficher pour une réponse d'erreur du serveur. */
export function messageFor(status: number, body: any): string {
  const code = typeof body?.code === 'string' ? body.code : undefined;
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];

  const raw = body?.message;
  const serverMessage = Array.isArray(raw) ? raw.join('\n') : typeof raw === 'string' ? raw : '';
  if (status >= 500) return ERROR_MESSAGES.INTERNAL_ERROR;
  if (serverMessage) return serverMessage;
  return `Erreur ${status}. Réessayez dans un instant.`;
}
