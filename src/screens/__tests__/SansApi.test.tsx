import React from 'react';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';

import ConnexionScreen from '../ConnexionScreen';
import WalletScreen from '../WalletScreen';
import { CourseProvider, useCourse } from '../../context/CourseContext';
import { saveSession } from '../../api/client';
import { installFakeApi } from '../../testing/fakeApi';

/**
 * Serveur injoignable : l'app s'ouvre, chaque zone de données le signale et
 * propose de recharger, et rien de faux n'est affiché à la place.
 */
const mockNavigation = { reset: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };

jest.mock('@react-navigation/native', () => {
  const { useEffect } = jest.requireActual('react');
  return {
    useNavigation: () => mockNavigation,
    useRoute: () => ({ params: {} }),
    useIsFocused: () => true,
    useFocusEffect: (cb: any) => useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View, useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) };
});
jest.mock('../../api/realtime', () => ({
  subscribeCourierFeed: jest.fn(() => () => {}),
  closeRealtime: jest.fn(),
  courierFeed: { reset: jest.fn() },
}));
jest.mock('../../services/locationTracking', () => ({
  startTracking: jest.fn(),
  stopTracking: jest.fn(),
  setTrackingMode: jest.fn(),
  syncTracking: jest.fn(),
}));

function serverDown() {
  (globalThis as any).fetch = jest.fn(async () => { throw new TypeError('Network request failed'); });
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  (SecureStore as any).__reset();
});

describe('sans serveur', () => {
  it('Connexion : propose de continuer vers le tableau de bord hors ligne', async () => {
    serverDown();
    const screen = await render(<ConnexionScreen />);

    expect(screen.queryByText('Continuer sans connexion')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('7X XXX XX XX'), '771234567');
    await fireEvent.press(screen.getByText(/Continuer/));

    await fireEvent.press(await screen.findByText('Continuer sans connexion', {}, { timeout: 8000 }));
    expect(mockNavigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'DashboardHorsLigne' }] });
  }, 20000);

  it('Connexion : un numéro inconnu ne propose pas de contourner la connexion', async () => {
    installFakeApi({ 'GET /auth/courier-exists': { body: { exists: false } }, 'POST /auth/courier-exists': { body: { exists: false } } });
    const screen = await render(<ConnexionScreen />);

    await fireEvent.changeText(screen.getByPlaceholderText('7X XXX XX XX'), '771234567');
    await fireEvent.press(screen.getByText(/Continuer/));

    await waitFor(() => expect(screen.queryByText(/Impossible|Compte introuvable|introuvable/)).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryByText('Continuer sans connexion')).toBeNull();
  }, 20000);

  it('Portefeuille : jamais de faux solde, et Réessayer recharge', async () => {
    let up = false;
    const wallet = { balanceXof: 12500, pendingXof: 0, pendingPayoutCount: 0, lifetimeEarnedXof: 40000 };
    installFakeApi({});
    const reply = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
    (globalThis as any).fetch = jest.fn(async (url: string) => {
      if (!up) throw new TypeError('Network request failed');
      if (url.includes('/entries')) return reply({ items: [], nextCursor: null });
      if (url.includes('/earnings')) return reply({ today: { totalXof: 0, count: 0 }, week: { totalXof: 0, count: 0 } });
      return reply(wallet);
    });
    const screen = await render(<WalletScreen />);

    expect(await screen.findByText('Données indisponibles', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByText('—')).toBeTruthy();

    up = true;
    await fireEvent.press(screen.getByText('Réessayer'));
    await waitFor(() => expect(screen.queryByText('Données indisponibles')).toBeNull(), { timeout: 8000 });
    expect(screen.queryByText('—')).toBeNull();
  }, 30000);

  it('Courses en cours : une coupure ne les efface pas', async () => {
    await saveSession({ token: 't1', refreshToken: 'r1', user: { id: 'u1' } });
    const course = { id: 'd1', status: 'ASSIGNED', order: { id: 'o1' } };
    (globalThis as any).fetch = jest.fn(async (url: string) => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify(url.includes('/couriers/me') && !url.includes('deliver') ? { courierAvailable: true } : [course]),
    }));

    let ctx: ReturnType<typeof useCourse>;
    function Probe() {
      ctx = useCourse();
      return <Text>{ctx.activeDeliveries.length}</Text>;
    }
    const screen = await render(<CourseProvider><Probe /></CourseProvider>);
    await waitFor(() => expect(ctx.activeDeliveries).toHaveLength(1), { timeout: 8000 });

    serverDown();
    await act(async () => { await ctx.refresh(); });

    expect(ctx.loadFailed).toBe(true);
    expect(ctx.activeDeliveries).toHaveLength(1);
    expect(screen.getByText('1')).toBeTruthy();
  }, 30000);
});
