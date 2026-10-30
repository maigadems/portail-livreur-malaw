import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import SaisirPinScreen from '../SaisirPinScreen';
import { installFakeApi } from '../../testing/fakeApi';

/**
 * Parcours critique « connexion » : PIN saisi → session ouverte → écran
 * d'accueil choisi selon l'état du dossier KYC.
 */
const mockNavigation = { reset: jest.fn(), navigate: jest.fn(), goBack: jest.fn() };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { phone: '+221770000003' } }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

function serverWithApplication(status: string) {
  return installFakeApi({
    'POST /auth/login': {
      body: { token: 't1', refreshToken: 'r1', user: { id: 'u1', phone: '+221770000003', role: 'COURIER' } },
    },
    'GET /couriers/me/application': {
      body: {
        application: { id: 'a1', status },
        items: [],
        progress: { uploaded: 0, total: 3, requiredMissing: [], canSubmit: false },
      },
    },
  });
}

async function typePin(screen: Awaited<ReturnType<typeof render>>, pin: string) {
  for (const digit of pin) await fireEvent.press(screen.getByText(digit));
}

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  (SecureStore as any).__reset();
});

describe('SaisirPinScreen', () => {
  it('envoie un livreur validé sur le tableau de bord', async () => {
    const calls = serverWithApplication('APPROVED');
    const screen = await render(<SaisirPinScreen />);
    await typePin(screen, '1234');

    await waitFor(() =>
      expect(mockNavigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'DashboardEnLigne' }] }),
    );
    expect(calls[0].body).toEqual({ phone: '+221770000003', pin: '1234', role: 'COURIER' });
    // L'appel du dossier part avec le jeton tout juste obtenu.
    expect(calls[1].auth).toBe('Bearer t1');
  });

  it('envoie un dossier incomplet sur le dépôt des pièces', async () => {
    serverWithApplication('DRAFT');
    const screen = await render(<SaisirPinScreen />);
    await typePin(screen, '1234');

    await waitFor(() =>
      expect(mockNavigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Documents' }] }),
    );
  });

  it('affiche le refus du serveur et vide le PIN', async () => {
    installFakeApi({
      'POST /auth/login': { status: 401, body: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' } },
    });
    const screen = await render(<SaisirPinScreen />);
    await typePin(screen, '9999');

    expect(await screen.findByText('Numéro ou code PIN incorrect.')).toBeTruthy();
    expect(mockNavigation.reset).not.toHaveBeenCalled();
  });
});
