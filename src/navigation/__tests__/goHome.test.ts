import { installFakeApi } from '../../testing/fakeApi';

/**
 * Seconde passe UX (UX_AUDIT.md) : retours au tableau de bord sans empiler
 * d'écrans, et reprise de la course après une session expirée.
 */
let goHomeModule: typeof import('../goHome');

beforeEach(() => {
  jest.resetModules();
  goHomeModule = require('../goHome');
});

const nav = () => ({ reset: jest.fn() });

describe('goHome', () => {
  it('remplace toute la pile : plus de tableau de bord empilé à chaque course', () => {
    const n = nav();
    goHomeModule.goHome(n);
    expect(n.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'DashboardEnLigne' }] });
  });

  it('place la liste des courses au-dessus du tableau de bord', () => {
    const n = nav();
    goHomeModule.goHome(n, 'DashboardEnLigne', { name: 'MesCourses' });
    expect(n.reset).toHaveBeenCalledWith({
      index: 1,
      routes: [{ name: 'DashboardEnLigne' }, { name: 'MesCourses' }],
    });
  });
});

describe('reprise après expiration de la session', () => {
  const enCourse = {
    routes: [
      { key: 'd', name: 'DashboardEnLigne' },
      { key: 'c', name: 'EnRouteClient', params: { deliveryId: 'dl1', orderId: 'o1' } },
    ],
  };

  it('ramène le même livreur sur sa course', () => {
    goHomeModule.rememberRoutesBeforeExpiry(enCourse, 'u1');
    const n = nav();
    goHomeModule.finishLogin(n, 'DashboardEnLigne', 'u1');
    expect(n.reset).toHaveBeenCalledWith({
      index: 1,
      routes: [
        { name: 'DashboardEnLigne', params: undefined },
        { name: 'EnRouteClient', params: { deliveryId: 'dl1', orderId: 'o1' } },
      ],
    });
  });

  it('ouvre l’accueil prévu quand un autre livreur se connecte', () => {
    goHomeModule.rememberRoutesBeforeExpiry(enCourse, 'u1');
    const n = nav();
    goHomeModule.finishLogin(n, 'DashboardEnLigne', 'u2');
    expect(n.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'DashboardEnLigne' }] });
  });

  it('respecte le dossier : un compte non validé va sur son écran de dossier', () => {
    goHomeModule.rememberRoutesBeforeExpiry(enCourse, 'u1');
    const n = nav();
    goHomeModule.finishLogin(n, 'Attente', 'u1');
    expect(n.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Attente' }] });
  });

  it('ne sert qu’une fois', () => {
    goHomeModule.rememberRoutesBeforeExpiry(enCourse, 'u1');
    goHomeModule.finishLogin(nav(), 'DashboardEnLigne', 'u1');
    const n = nav();
    goHomeModule.finishLogin(n, 'DashboardEnLigne', 'u1');
    expect(n.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'DashboardEnLigne' }] });
  });

  it('la couche réseau transmet le livreur dont la session a expiré', async () => {
    const storage = require('@react-native-async-storage/async-storage');
    await (storage.default ?? storage).clear();
    require('expo-secure-store').__reset();
    const { saveSession, api } = require('../../api/client');
    const { onSessionExpired } = require('../../api/sessionEvents');
    await saveSession({ token: 't-vieux', refreshToken: 'r-vieux', user: { id: 'u1' } });
    installFakeApi({
      'GET /couriers/me': { status: 401, body: { code: 'UNAUTHORIZED', message: 'Unauthorized' } },
      'POST /auth/refresh': { status: 401, body: { code: 'REFRESH_TOKEN_INVALID', message: 'Invalid' } },
    });
    const expired = jest.fn();
    onSessionExpired(expired);

    await api('/couriers/me').catch(() => {});

    expect(expired).toHaveBeenCalledWith('u1');
  });
});
