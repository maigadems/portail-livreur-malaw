import { installFakeApi } from '../../testing/fakeApi';

// Registre de modules neuf à chaque test (la reprise des anciens jetons n'a
// lieu qu'une fois par chargement de client.ts). Les stockages simulés sont
// relus APRÈS la remise à zéro : sinon le test et l'app n'en partagent pas.
let AsyncStorage: any;
let SecureStore: any;

beforeEach(async () => {
  jest.resetModules();
  const storage = require('@react-native-async-storage/async-storage');
  AsyncStorage = storage.default ?? storage;
  SecureStore = require('expo-secure-store');
  await AsyncStorage.clear();
  SecureStore.__reset();
});

describe('stockage de la session', () => {
  it('reprend dans le trousseau les jetons d’une version précédente', async () => {
    await AsyncStorage.multiSet([
      ['@malaw-livreur/token', 'jeton-ancien'],
      ['@malaw-livreur/refreshToken', 'refresh-ancien'],
    ]);
    const { getToken } = require('../client');

    expect(await getToken()).toBe('jeton-ancien');
    expect(await SecureStore.getItemAsync('malaw-livreur.refreshToken')).toBe('refresh-ancien');
    expect(await AsyncStorage.getItem('@malaw-livreur/token')).toBeNull();
  });

  it('ne range plus aucun jeton en clair dans AsyncStorage', async () => {
    installFakeApi({
      'POST /auth/login': { body: { token: 't1', refreshToken: 'r1', user: { id: 'u1', phone: '+221770000003' } } },
    });
    const { login } = require('../auth');
    await login('+221770000003', '1234');

    const keys = await AsyncStorage.getAllKeys();
    const values = await AsyncStorage.multiGet(keys);
    expect(values.some(([, v]: [string, string]) => v === 't1' || v === 'r1')).toBe(false);
    expect(await SecureStore.getItemAsync('malaw-livreur.token')).toBe('t1');
  });
});

describe('logout()', () => {
  it('passe hors ligne, se déconnecte, efface tout et prévient l’app', async () => {
    const { saveSession, getToken } = require('../client');
    const { onSessionEnded } = require('../sessionEvents');
    const { logout } = require('../auth');
    await saveSession({ token: 't1', refreshToken: 'r1', user: { id: 'u1' } });
    await AsyncStorage.multiSet([
      ['@malaw-livreur/currentDeliveryId', 'd1'],
      ['@malaw-livreur/ignoredDeliveries', '["d2"]'],
      ['@malaw-livreur/onboardingSeen', '1'],
    ]);
    const calls = installFakeApi({
      'PATCH /couriers/me/availability': { body: { courierAvailable: false } },
      'POST /auth/logout': { status: 204 },
    });
    const ended = jest.fn();
    onSessionEnded(ended);

    await logout();

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'PATCH /couriers/me/availability',
      'POST /auth/logout',
    ]);
    expect(calls[0].body).toEqual({ available: false });
    expect(await getToken()).toBeNull();
    expect(await AsyncStorage.getItem('@malaw-livreur/currentDeliveryId')).toBeNull();
    expect(await AsyncStorage.getItem('@malaw-livreur/ignoredDeliveries')).toBeNull();
    // L'accueil déjà vu concerne l'appareil, pas le compte.
    expect(await AsyncStorage.getItem('@malaw-livreur/onboardingSeen')).toBe('1');
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('se déconnecte même hors réseau', async () => {
    const { saveSession, getToken } = require('../client');
    const { logout } = require('../auth');
    await saveSession({ token: 't1', refreshToken: 'r1' });
    (globalThis as any).fetch = jest.fn(async () => { throw new TypeError('Network request failed'); });

    await logout();
    expect(await getToken()).toBeNull();
  });
});
