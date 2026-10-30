/**
 * Canal temps réel : un seul abonnement serveur partagé par les écrans.
 *
 * Régression visée : chaque écran émettait `unsubscribe_courier` en partant,
 * ce qui retire le socket entier des rooms côté serveur — après la première
 * alerte de course, le livreur ne recevait plus rien.
 */

type Handler = (...args: any[]) => void;

class MockSocket {
  connected = false;
  active = true;
  handlers = new Map<string, Set<Handler>>();
  emitted: { event: string; data: unknown }[] = [];
  /** Réponse du serveur à `subscribe_courier` : accusé ou erreur de délai. */
  ackError: Error | null = null;
  authFn: ((cb: (data: object) => void) => void) | null = null;

  on(event: string, h: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set());
    this.handlers.get(event)!.add(h);
    return this;
  }
  off(event: string, h?: Handler) {
    if (h) this.handlers.get(event)?.delete(h);
    else this.handlers.delete(event);
    return this;
  }
  removeAllListeners() { this.handlers.clear(); return this; }
  emit(event: string, data?: unknown) { this.emitted.push({ event, data }); return this; }
  timeout() {
    return {
      emit: (event: string, data: unknown, cb: (err: unknown, ack?: unknown) => void) => {
        this.emitted.push({ event, data });
        if (this.ackError) cb(this.ackError);
        else cb(null, { joined: ['couriers:available'] });
      },
    };
  }
  connect() { return this; }
  disconnect() { this.connected = false; this.active = false; return this; }
  /** Simule un événement venu du serveur. */
  serverSends(event: string, ...args: unknown[]) {
    for (const h of [...(this.handlers.get(event) ?? [])]) h(...args);
  }
  emittedEvents() { return this.emitted.map((e) => e.event); }
}

let mockSockets: MockSocket[] = [];

jest.mock('socket.io-client', () => ({
  io: jest.fn((_url: string, opts: any) => {
    const s = new MockSocket();
    s.authFn = opts.auth;
    mockSockets.push(s);
    return s;
  }),
}));

let realtime: typeof import('../realtime');
let sessionEvents: typeof import('../sessionEvents');

beforeEach(async () => {
  jest.resetModules();
  jest.useRealTimers();
  mockSockets = [];
  realtime = require('../realtime');
  sessionEvents = require('../sessionEvents');
  await require('../client').saveSession({ token: 'jeton-1' });
});

// Coupe aussi les nouvelles tentatives d'abonnement en attente.
afterEach(() => realtime.closeRealtime());

function connect(s: MockSocket) {
  s.connected = true;
  s.serverSends('connect');
}

describe('subscribeCourierFeed', () => {
  it('partage un seul abonnement et ne quitte les rooms qu’au départ du dernier écran', () => {
    const contexte = { onDeliveryAvailable: jest.fn() };
    const offContexte = realtime.subscribeCourierFeed(contexte);
    const offAlerte = realtime.subscribeCourierFeed({});
    expect(mockSockets).toHaveLength(1);
    const s = mockSockets[0];
    connect(s);
    expect(s.emittedEvents().filter((e) => e === 'subscribe_courier')).toHaveLength(1);

    // L'alerte se ferme : le contexte doit continuer de recevoir les courses.
    offAlerte();
    expect(s.emittedEvents()).not.toContain('unsubscribe_courier');
    s.serverSends('courier:delivery-available', { deliveryId: 'd1', orderId: 'o1' });
    expect(contexte.onDeliveryAvailable).toHaveBeenCalledWith({ deliveryId: 'd1', orderId: 'o1' });

    offContexte();
    expect(s.emittedEvents()).toContain('unsubscribe_courier');
  });

  it('annonce le canal vivant après l’accusé, et à un écran arrivé ensuite', () => {
    const premier = jest.fn();
    realtime.subscribeCourierFeed({ onStatusChange: premier });
    connect(mockSockets[0]);
    expect(premier).toHaveBeenLastCalledWith(true);

    const second = jest.fn();
    realtime.subscribeCourierFeed({ onStatusChange: second });
    expect(second).toHaveBeenCalledWith(true);

    mockSockets[0].connected = false;
    mockSockets[0].serverSends('disconnect', 'transport close');
    expect(premier).toHaveBeenLastCalledWith(false);
    expect(second).toHaveBeenLastCalledWith(false);
  });

  it('réabonne après une reconnexion', () => {
    realtime.subscribeCourierFeed({});
    const s = mockSockets[0];
    connect(s);
    s.connected = false;
    s.serverSends('disconnect', 'transport close');
    connect(s);
    expect(s.emittedEvents().filter((e) => e === 'subscribe_courier')).toHaveLength(2);
  });

  it('reste « non confirmé » si le serveur n’accuse pas réception', () => {
    const status = jest.fn();
    realtime.subscribeCourierFeed({ onStatusChange: status });
    mockSockets[0].ackError = new Error('operation has timed out');
    connect(mockSockets[0]);
    expect(status).not.toHaveBeenCalledWith(true);
  });

  it('lit le jeton courant à chaque (re)connexion', async () => {
    realtime.subscribeCourierFeed({});
    await require('../client').saveSession({ token: 'jeton-2' });
    const auth = await new Promise((resolve) => mockSockets[0].authFn!(resolve));
    expect(auth).toEqual({ token: 'jeton-2' });
  });

  it('ferme le canal à la fin de session', () => {
    realtime.subscribeCourierFeed({});
    connect(mockSockets[0]);
    sessionEvents.emitSessionEnded();
    expect(mockSockets[0].connected).toBe(false);

    // Le compte suivant obtient un socket neuf.
    realtime.subscribeCourierFeed({});
    expect(mockSockets).toHaveLength(2);
  });
});

describe('subscribeToOrder', () => {
  it('prévient chaque écran et ne quitte la room qu’au dernier', () => {
    const a = jest.fn();
    const b = jest.fn();
    const offA = realtime.subscribeToOrder('o1', a);
    const offB = realtime.subscribeToOrder('o1', b);
    const s = mockSockets[0];
    connect(s);
    expect(s.emittedEvents().filter((e) => e === 'subscribe_order')).toHaveLength(1);

    s.serverSends('order:o1:status', { status: 'CANCELLED' });
    expect(a).toHaveBeenCalled();
    expect(b).toHaveBeenCalled();

    offA();
    expect(s.emittedEvents()).not.toContain('unsubscribe_order');
    offB();
    expect(s.emittedEvents()).toContain('unsubscribe_order');
  });
});
