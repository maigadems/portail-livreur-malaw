import { io, Socket } from 'socket.io-client';

import { API_URL, api, getToken } from './client';
import { onSessionEnded } from './sessionEvents';

/**
 * Canal temps réel du livreur.
 *
 * Deux usages distincts :
 *  - le dispatch : on écoute les courses qui deviennent disponibles, au lieu
 *    de rafraîchir un écran en boucle ;
 *  - le suivi d'une course acceptée : on est prévenu des changements de
 *    statut de la commande (annulation par le client, par exemple).
 *
 * Le serveur reste la seule source de vérité : à la réception d'un
 * événement, on recharge depuis l'API plutôt que de se fier à sa charge
 * utile. Cela évite de diverger si un message se perd ou arrive dans le
 * désordre, et c'est le motif déjà retenu dans les autres applications.
 *
 * Le socket ne remplace pas un rafraîchissement de secours : sur mobile il
 * meurt en arrière-plan et derrière certains réseaux. Les écrans gardent un
 * rechargement périodique tant que `live` n'est pas confirmé.
 *
 * Un seul socket et un seul abonnement serveur par sujet, partagés par tous
 * les écrans : `unsubscribe_courier` retire le socket ENTIER des rooms côté
 * serveur. Quand chaque écran s'abonnait et se désabonnait pour son compte,
 * la fermeture de l'alerte de course coupait le flux du tableau de bord.
 */

/** Origine du serveur : l'adresse de l'API sans son suffixe « /api ». */
const ORIGIN = API_URL.replace(/\/api\/?$/, '');

/** Délai d'attente de l'accusé d'abonnement avant de réessayer. */
const ACK_TIMEOUT_MS = 5000;
const REJOIN_DELAY_MS = 3000;

let socket: Socket | null = null;

/**
 * Socket unique, créé à la première demande. Le jeton est relu à chaque
 * (re)connexion : figé dans le handshake, il expirait au bout de 30 min et
 * toutes les reconnexions suivantes étaient refusées.
 */
function getSocket(): Socket {
  if (socket) return socket;

  const s = io(`${ORIGIN}/realtime`, {
    // `polling` en repli : certains réseaux mobiles et proxys bloquent les
    // websockets. Mieux vaut un canal dégradé que pas de canal du tout.
    transports: ['websocket', 'polling'],
    auth: (cb) => {
      getToken()
        .then((token) => cb({ token }))
        .catch(() => cb({}));
    },
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  s.on('connect', () => {
    courierFeed.join();
    for (const orderId of orderListeners.keys()) s.emit('subscribe_order', { orderId });
  });

  s.on('disconnect', (reason) => {
    courierFeed.setLive(false);
    // Le serveur coupe lui-même un socket dont le jeton est refusé (expiré),
    // et socket.io ne se reconnecte pas seul dans ce cas. Un appel d'API
    // renouvelle la session si besoin ; on se reconnecte ensuite.
    if (reason === 'io server disconnect' && socket === s) {
      api('/auth/me')
        .catch(() => undefined)
        .finally(() => {
          if (socket === s && hasSubscribers()) s.connect();
        });
    }
  });

  s.on('courier:delivery-available', (evt: AvailableDeliveryEvent) =>
    courierFeed.dispatch((h) => h.onDeliveryAvailable?.(evt)),
  );
  s.on('courier:delivery-taken', (evt: { deliveryId: string }) =>
    courierFeed.dispatch((h) => h.onDeliveryTaken?.(evt)),
  );
  s.on('courier:delivery-cancelled', (evt: { deliveryId: string; orderId: string; reason?: string }) =>
    courierFeed.dispatch((h) => h.onDeliveryCancelled?.(evt)),
  );

  socket = s;
  return s;
}

function hasSubscribers() {
  return courierFeed.size() > 0 || orderListeners.size > 0;
}

/** Ferme le canal — sinon il reste ouvert avec le jeton du compte parti. */
export function closeRealtime() {
  courierFeed.reset();
  orderListeners.clear();
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}

onSessionEnded(closeRealtime);

// ---------- flux de dispatch ----------

export type AvailableDeliveryEvent = {
  deliveryId: string;
  orderId: string;
  restaurantName?: string;
  restaurantAddress?: string;
  deliveryAddress?: string;
  deliveryFee?: number;
  /** Gain net du livreur (frais moins la commission figée). Absent d'un serveur ancien. */
  courierEarningXof?: number;
  /** Pourboire du client, en plus du gain. */
  courierTipXof?: number;
  distanceKm?: number;
};

export type CourierFeedHandlers = {
  /** Une course vient d'être proposée au dispatch. */
  onDeliveryAvailable?: (evt: AvailableDeliveryEvent) => void;
  /** Une course a été prise par quelqu'un : la retirer de la liste. */
  onDeliveryTaken?: (evt: { deliveryId: string }) => void;
  /** Une course qui m'était attribuée a été annulée. */
  onDeliveryCancelled?: (evt: { deliveryId: string; orderId: string; reason?: string }) => void;
  /** Vrai quand l'abonnement est confirmé par le serveur, faux quand il tombe. */
  onStatusChange?: (live: boolean) => void;
};

const courierFeed = (() => {
  const handlers = new Set<CourierFeedHandlers>();
  let live = false;
  let rejoinTimer: ReturnType<typeof setTimeout> | null = null;

  const setLive = (next: boolean) => {
    if (live === next) return;
    live = next;
    for (const h of [...handlers]) h.onStatusChange?.(next);
  };

  /**
   * Abonnement serveur. L'accusé est la seule preuve que le canal est vivant :
   * sans lui (serveur pas encore prêt juste après la connexion, message
   * perdu), on réessaie plutôt que de croire le canal ouvert.
   */
  const join = () => {
    const s = socket;
    if (!s?.connected || handlers.size === 0) return;
    s.timeout(ACK_TIMEOUT_MS).emit('subscribe_courier', {}, (err: unknown, ack: unknown) => {
      if (socket !== s || handlers.size === 0) return;
      if (!err && ack) {
        setLive(true);
        return;
      }
      setLive(false);
      if (rejoinTimer) clearTimeout(rejoinTimer);
      rejoinTimer = setTimeout(() => { rejoinTimer = null; join(); }, REJOIN_DELAY_MS);
    });
  };

  const reset = () => {
    if (rejoinTimer) clearTimeout(rejoinTimer);
    rejoinTimer = null;
    setLive(false);
    handlers.clear();
  };

  return {
    size: () => handlers.size,
    setLive,
    join,
    reset,
    dispatch: (fn: (h: CourierFeedHandlers) => void) => {
      for (const h of [...handlers]) fn(h);
    },
    add(h: CourierFeedHandlers) {
      handlers.add(h);
      // Un écran qui arrive après l'ouverture du canal doit connaître son état.
      if (live) h.onStatusChange?.(true);
      if (handlers.size === 1) {
        const s = getSocket();
        if (s.connected) join();
        else if (!s.active) s.connect();
      }
    },
    remove(h: CourierFeedHandlers) {
      if (!handlers.delete(h)) return;
      if (handlers.size > 0) return;
      // Dernier écran parti : alors seulement on quitte les rooms.
      if (rejoinTimer) clearTimeout(rejoinTimer);
      rejoinTimer = null;
      live = false;
      socket?.emit('unsubscribe_courier', {});
    },
  };
})();

/**
 * S'abonne au flux de dispatch. Renvoie une fonction de désabonnement.
 *
 * Tant que `onStatusChange(true)` n'est pas arrivé, l'écran doit continuer de
 * se fier à son rafraîchissement périodique.
 */
export function subscribeCourierFeed(handlers: CourierFeedHandlers): () => void {
  // Copie : le même objet passé deux fois compte pour deux abonnés.
  const entry = { ...handlers };
  courierFeed.add(entry);
  return () => courierFeed.remove(entry);
}

// ---------- suivi d'une commande ----------

export type OrderStatusEvent = {
  orderId: string;
  status: string;
  from?: string | null;
  at?: string;
};

const orderListeners = new Map<string, Set<() => void>>();

/**
 * S'abonne aux changements de statut d'une commande que le livreur a
 * acceptée. Le serveur autorise déjà le livreur assigné sur cette room.
 *
 * `onChange` est volontairement appelé sans la charge utile : l'appelant
 * doit recharger la commande depuis l'API.
 */
export function subscribeToOrder(orderId: string, onChange: () => void): () => void {
  const s = getSocket();
  let set = orderListeners.get(orderId);
  if (!set) {
    set = new Set();
    orderListeners.set(orderId, set);
    const event = `order:${orderId}:status`;
    s.on(event, () => {
      for (const l of [...(orderListeners.get(orderId) ?? [])]) l();
    });
    if (s.connected) s.emit('subscribe_order', { orderId });
    else if (!s.active) s.connect();
  }
  const listener = () => onChange();
  set.add(listener);

  return () => {
    const current = orderListeners.get(orderId);
    if (!current?.delete(listener) || current.size > 0) return;
    orderListeners.delete(orderId);
    socket?.off(`order:${orderId}:status`);
    socket?.emit('unsubscribe_order', { orderId });
  };
}
