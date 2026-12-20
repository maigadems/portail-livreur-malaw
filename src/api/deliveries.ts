import { api, isNetworkError } from './client';

/**
 * Livraisons — GET /deliveries/available, POST /deliveries/:id/assign,
 * PATCH /couriers/me/availability, GET /couriers/me/active-delivery.
 */

/** Ce que touche le livreur : frais moins commission Malaw. Estimé tant que la course n'est pas livrée, 0 si annulée. */
type CourierEarning = {
  courierEarningXof: number;
  /** Pourboire laissé par le client, versé en entier au livreur. Absent d'un serveur ancien. */
  courierTipXof?: number;
};

export type AvailableDelivery = CourierEarning & {
  id: string;
  status: string;
  distanceKm?: number;
  createdAt?: string;
  order: {
    id: string;
    /** Envoyé seulement pour une commande en espèces : c'est ce que le livreur encaisse. */
    total?: number;
    paymentMethod?: string;
    /** Base de la part du livreur ; le reste de la commande ne le regarde pas. */
    deliveryFee: number;
    restaurant: { name: string; latitude: number; longitude: number; address: string };
    deliveryAddress: { latitude: number; longitude: number; line: string };
    customer?: { firstName: string | null };
  };
};

export async function listAvailableDeliveries(): Promise<AvailableDelivery[]> {
  const data = await api('/deliveries/available');
  return data?.items ?? [];
}

export type DeliveryDetail = CourierEarning & {
  id: string;
  status: string;
  createdAt: string;
  deliveredAt: string | null;
  order: {
    id: string;
    /** Envoyé seulement pour une commande en espèces : c'est ce que le livreur encaisse. */
    total?: number;
    paymentMethod?: string;
    /** Base de la part du livreur ; le reste de la commande ne le regarde pas. */
    deliveryFee: number;
    notes?: string | null;
    // Le serveur inclut le restaurant et l'adresse en entier : les
    // coordonnées servent à tracer la carte de l'alerte et du trajet.
    restaurant: { name: string; address: string; latitude: number; longitude: number };
    deliveryAddress: { line: string; latitude: number; longitude: number };
    customer: { id: string; name: string | null; phone: string } | null;
    /** Sans prix : le livreur voit ce qu'il transporte, pas ce que ça coûte. */
    items: { id: string; name: string; quantity: number }[];
  };
};

export function getDelivery(id: string): Promise<DeliveryDetail> {
  return api(`/deliveries/${encodeURIComponent(id)}`);
}

/**
 * Le livreur accepte une course — POST /deliveries/:id/assign { courierId }.
 *
 * Si la réponse se perd, le serveur a pu attribuer la course : annoncer un
 * échec laisserait une course acceptée sans livreur qui le sache. On vérifie
 * auprès de la liste de ses courses avant de conclure.
 */
export async function assignDelivery(deliveryId: string, courierId: string) {
  try {
    return await api(`/deliveries/${encodeURIComponent(deliveryId)}/assign`, {
      method: 'POST',
      body: { courierId },
    });
  } catch (e) {
    if (isNetworkError(e)) {
      const mine = await getActiveDeliveries().catch(() => null);
      if (mine?.some((d) => d.id === deliveryId)) return mine.find((d) => d.id === deliveryId);
    }
    throw e;
  }
}

export function setAvailability(available: boolean, coords?: { latitude: number; longitude: number }) {
  // Champs choisis un par un : le serveur rejette tout champ inconnu (400).
  // Passer la position GPS complète, avec sa précision (`accuracy`),
  // empêchait toute mise en ligne dès que la localisation était autorisée.
  return api('/couriers/me/availability', {
    method: 'PATCH',
    body: {
      available,
      ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
    },
  });
}

export type ActiveDelivery = CourierEarning & {
  id: string;
  status: string;
  createdAt: string;
  order: {
    id: string;
    /** Envoyé seulement pour une commande en espèces : c'est ce que le livreur encaisse. */
    total?: number;
    paymentMethod?: string;
    /** Base de la part du livreur ; le reste de la commande ne le regarde pas. */
    deliveryFee: number;
    restaurant: { name: string; address: string; latitude: number; longitude: number };
    deliveryAddress: { line: string; latitude: number; longitude: number };
    customer: { id: string; name: string | null; phone: string } | null;
  };
};

/** Toutes les courses en cours du livreur (0 à 3), triées ancien → récent. */
export function getActiveDeliveries(): Promise<ActiveDelivery[]> {
  return api('/couriers/me/active-deliveries');
}

/** Nombre max de courses simultanées côté client (aligné sur le backend). */
export const MAX_ACTIVE_DELIVERIES = 3;

/**
 * Abandon d'une course déjà acceptée.
 *
 * Sans cela, un livreur bloqué (restaurant fermé, client introuvable, panne)
 * garde la course indéfiniment : elle occupe un de ses trois créneaux et
 * l'empêche de se mettre hors ligne. La course repart au dispatch et
 * redevient disponible pour les autres.
 */
export type AbandonReason =
  | 'RESTAURANT_CLOSED'
  | 'ORDER_NOT_READY'
  | 'RESTAURANT_ISSUE'
  | 'CUSTOMER_UNREACHABLE'
  | 'ADDRESS_UNREACHABLE'
  | 'ACCIDENT'
  | 'VEHICLE_BREAKDOWN'
  | 'TOO_FAR'
  | 'PERSONAL_REASON'
  | 'OTHER';

/**
 * Motifs proposés au livreur. Les valeurs sont celles du serveur
 * (`abandon-reasons.ts`) : toute divergence ferait rejeter la demande.
 *
 * `blaming` indique que l'abandon sera retenu dans son taux de fiabilité.
 * On l'affiche honnêtement au moment du choix plutôt que de le lui
 * apprendre après coup — mais sans trier la liste par pénalité, pour ne pas
 * inciter à déclarer un faux motif.
 */
export const ABANDON_REASONS: {
  value: AbandonReason;
  label: string;
  icon: string;
  blaming: boolean;
}[] = [
  { value: 'RESTAURANT_CLOSED', label: 'Le restaurant est fermé', icon: '🚪', blaming: false },
  { value: 'ORDER_NOT_READY', label: "La commande n'est pas prête", icon: '⏰', blaming: false },
  { value: 'RESTAURANT_ISSUE', label: 'Autre problème au restaurant', icon: '🍽️', blaming: false },
  { value: 'CUSTOMER_UNREACHABLE', label: 'Client injoignable', icon: '📵', blaming: false },
  { value: 'ADDRESS_UNREACHABLE', label: 'Adresse introuvable', icon: '🧭', blaming: false },
  { value: 'ACCIDENT', label: 'Accident ou urgence', icon: '🚨', blaming: false },
  { value: 'VEHICLE_BREAKDOWN', label: 'Panne de véhicule', icon: '🛠️', blaming: true },
  { value: 'TOO_FAR', label: 'Course trop éloignée', icon: '📍', blaming: true },
  { value: 'PERSONAL_REASON', label: 'Convenance personnelle', icon: '🙋', blaming: true },
  { value: 'OTHER', label: 'Autre', icon: '💬', blaming: true },
];

/**
 * Courses que le livreur vient de relâcher lui-même. Les écrans de trajet
 * encore ouverts dessous voient la course disparaître : ils ne doivent pas
 * l'annoncer comme « retirée », l'écran d'abandon l'a déjà confirmé.
 */
const releasedByMe = new Set<string>();

export function wasReleasedByMe(deliveryId: string): boolean {
  return releasedByMe.has(deliveryId);
}

export async function abandonDelivery(
  deliveryId: string,
  input: { reason: AbandonReason; details?: string },
) {
  releasedByMe.add(deliveryId);
  try {
    return await api(`/deliveries/${encodeURIComponent(deliveryId)}/abandon`, {
      method: 'POST',
      body: input,
    });
  } catch (e) {
    releasedByMe.delete(deliveryId);
    throw e;
  }
}
