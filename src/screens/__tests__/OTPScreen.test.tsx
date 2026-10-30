import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

import OTPScreen from '../OTPScreen';
import { installFakeApi } from '../../testing/fakeApi';

/**
 * Inscription : le code est vérifié dès l'écran OTP, et c'est le jeton
 * d'inscription — pas le code — qui part vers la suite du parcours.
 */
const mockNavigation = { replace: jest.fn(), navigate: jest.fn(), goBack: jest.fn(), reset: jest.fn() };

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { phone: '+221771234567' } }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

async function typeCode(screen: Awaited<ReturnType<typeof render>>, code: string) {
  for (let i = 0; i < code.length; i++) {
    await fireEvent.changeText(screen.getByLabelText(`Chiffre ${i + 1} sur 6 du code`), code[i]);
  }
  await fireEvent.press(screen.getByText('Confirmer le code'));
}

beforeEach(() => jest.clearAllMocks());

describe('OTPScreen', () => {
  it('vérifie le code puis transmet le jeton d’inscription', async () => {
    const calls = installFakeApi({
      'POST /auth/verify-courier-otp': { body: { signupToken: 'jeton-inscription', expiresInSec: 1800 } },
    });
    const screen = await render(<OTPScreen />);
    await typeCode(screen, '123456');

    await waitFor(() =>
      expect(mockNavigation.replace).toHaveBeenCalledWith('ProfilInscription', {
        phone: '+221771234567',
        signupToken: 'jeton-inscription',
      }),
    );
    expect(calls[0].body).toEqual({ phone: '+221771234567', otp: '123456' });
  });

  it('signale un code faux sans quitter l’écran', async () => {
    installFakeApi({
      'POST /auth/verify-courier-otp': { status: 401, body: { code: 'OTP_INVALID', message: 'Invalid OTP' } },
    });
    const screen = await render(<OTPScreen />);
    await typeCode(screen, '000000');

    expect(await screen.findByText('Code incorrect. Vérifiez le SMS et réessayez.')).toBeTruthy();
    expect(mockNavigation.replace).not.toHaveBeenCalled();
  });
});
