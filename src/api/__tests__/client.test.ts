import AsyncStorage from '@react-native-async-storage/async-storage';

import { ApiError, api, apiPublic, getToken, saveSession } from '../client';
import { onSessionExpired } from '../sessionEvents';

type Reply = { status: number; body?: unknown } | 'network-error';

/** Simule `fetch` : chaque appel consomme la réponse suivante de la liste. */
function mockFetch(replies: Reply[]) {
  const calls: { url: string; init: any }[] = [];
  (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
    calls.push({ url, init });
    const next = replies.shift();
    if (!next) throw new Error(`Appel inattendu : ${url}`);
    if (next === 'network-error') throw new TypeError('Network request failed');
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      text: async () => (next.body === undefined ? '' : JSON.stringify(next.body)),
    };
  });
  return calls;
}

const unauthorized = { status: 401, body: { statusCode: 401, code: 'UNAUTHORIZED', message: 'Unauthorized' } };

beforeEach(async () => {
  jest.useRealTimers();
  await AsyncStorage.clear();
  await saveSession({ token: 'ancien', refreshToken: 'rt', user: { id: 'u1' } });
});

describe('api() — session', () => {
  it('renouvelle un jeton expiré puis rejoue la requête', async () => {
    const calls = mockFetch([
      unauthorized,
      { status: 200, body: { token: 'neuf', refreshToken: 'rt2' } },
      { status: 200, body: { ok: true } },
    ]);

    await expect(api('/couriers/me/profile')).resolves.toEqual({ ok: true });
    expect(calls[1].url).toMatch(/\/auth\/refresh$/);
    expect(calls[2].init.headers.Authorization).toBe('Bearer neuf');
    expect(await getToken()).toBe('neuf');
  });

  it('ne touche pas à la session sur un PIN incorrect (401 PIN_INCORRECT)', async () => {
    const expired = jest.fn();
    const off = onSessionExpired(expired);
    const calls = mockFetch([
      { status: 401, body: { code: 'PIN_INCORRECT', message: 'Code PIN actuel incorrect.' } },
    ]);

    const err = await api('/users/me/pin', { method: 'PATCH', body: {} }).catch((e) => e);
    off();

    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe('PIN_INCORRECT');
    expect(err.message).toBe('Code PIN incorrect.');
    expect(calls).toHaveLength(1);
    expect(expired).not.toHaveBeenCalled();
    expect(await getToken()).toBe('ancien');
  });

  it('garde la session si le renouvellement échoue faute de réseau', async () => {
    const expired = jest.fn();
    const off = onSessionExpired(expired);
    // POST /auth/refresh n'est jamais rejoué : un seul échec réseau suffit.
    mockFetch([unauthorized, 'network-error']);

    const err = await api('/couriers/me/wallet', { method: 'POST' }).catch((e) => e);
    off();

    expect(err.status).toBe(0);
    expect(err.code).toBe('NETWORK');
    expect(expired).not.toHaveBeenCalled();
    expect(await getToken()).toBe('ancien');
  });

  it('efface la session et prévient l’interface si le serveur refuse le renouvellement', async () => {
    const expired = jest.fn();
    const off = onSessionExpired(expired);
    mockFetch([
      unauthorized,
      { status: 401, body: { code: 'REFRESH_TOKEN_INVALID', message: 'Invalid refresh token' } },
    ]);

    await expect(api('/couriers/me/profile', { method: 'POST' })).rejects.toBeInstanceOf(ApiError);
    off();

    expect(expired).toHaveBeenCalledTimes(1);
    expect(await getToken()).toBeNull();
  });
});

describe('rawRequest — réseau instable', () => {
  it('retente une lecture après une coupure, jamais une écriture', async () => {
    mockFetch(['network-error', { status: 200, body: { items: [] } }]);
    await expect(apiPublic('/deliveries/available')).resolves.toEqual({ items: [] });

    const calls = mockFetch(['network-error', { status: 200, body: {} }]);
    await expect(apiPublic('/deliveries/x/assign', { method: 'POST' })).rejects.toMatchObject({ status: 0 });
    expect(calls).toHaveLength(1);
  });

  it('abandonne après le délai d’attente avec un message explicite', async () => {
    (globalThis as any).fetch = jest.fn(
      (_url: string, init: any) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    const err = await apiPublic('/auth/login', { method: 'POST', timeoutMs: 20 }).catch((e) => e);
    expect(err.code).toBe('TIMEOUT');
    expect(err.message).toMatch(/trop de temps/);
  });
});

describe('messages d’erreur', () => {
  it('traduit un code générique et garde un message métier français', async () => {
    mockFetch([{ status: 404, body: { code: 'NOT_FOUND', message: 'Delivery not found' } }]);
    await expect(apiPublic('/deliveries/x', { method: 'POST' })).rejects.toMatchObject({
      message: "Cet élément n'existe plus.",
    });

    const refus = "Votre dossier est en cours de vérification. Vous pourrez livrer dès qu'il sera validé.";
    mockFetch([{ status: 403, body: { code: 'FORBIDDEN', message: refus } }]);
    await expect(apiPublic('/couriers/me/availability', { method: 'PATCH' })).rejects.toMatchObject({
      message: refus,
    });
  });

  it('ne laisse jamais sortir le texte d’une erreur 500', async () => {
    mockFetch([{ status: 500, body: { code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur.' } }]);
    await expect(apiPublic('/x', { method: 'POST' })).rejects.toMatchObject({
      message: 'Le serveur a rencontré un problème. Réessayez dans un instant.',
    });
  });
});
