import { saveSession } from '../client';
import { assignDelivery, setAvailability } from '../deliveries';
import { installFakeApi } from '../../testing/fakeApi';

beforeEach(async () => {
  await saveSession({ token: 't1', refreshToken: 'r1' });
});

describe('setAvailability', () => {
  it('n’envoie que les champs acceptés par le serveur', async () => {
    const calls = installFakeApi({ 'PATCH /couriers/me/availability': { body: {} } });
    // Position telle que la renvoie le GPS, précision comprise.
    const pos = { latitude: 14.69, longitude: -17.44, accuracy: 12 };

    await setAvailability(true, pos);

    // `accuracy` faisait rejeter la mise en ligne (forbidNonWhitelisted).
    expect(calls[0].body).toEqual({ available: true, latitude: 14.69, longitude: -17.44 });
  });
});

describe('assignDelivery', () => {
  it('considère la course acceptée si la réponse s’est perdue mais que le serveur l’a attribuée', async () => {
    let assigned = false;
    (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
      if (url.endsWith('/deliveries/d1/assign')) {
        assigned = true;
        throw new TypeError('Network request failed');
      }
      if (url.endsWith('/couriers/me/active-deliveries')) {
        const body = assigned ? [{ id: 'd1', status: 'ASSIGNED', order: { id: 'o1' } }] : [];
        return { ok: true, status: 200, text: async () => JSON.stringify(body) };
      }
      throw new Error(`inattendu ${init?.method} ${url}`);
    });

    await expect(assignDelivery('d1', 'u1')).resolves.toMatchObject({ id: 'd1' });
  });

  it('propage l’échec si la course n’a pas été attribuée', async () => {
    installFakeApi({ 'GET /couriers/me/active-deliveries': { body: [] } });
    const fetchMock = (globalThis as any).fetch;
    (globalThis as any).fetch = jest.fn(async (url: string, init: any) => {
      if (url.endsWith('/assign')) throw new TypeError('Network request failed');
      return fetchMock(url, init);
    });

    await expect(assignDelivery('d1', 'u1')).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('laisse passer le 409 « course prise » tel quel', async () => {
    installFakeApi({
      'POST /deliveries/d1/assign': {
        status: 409,
        body: { code: 'CONFLICT', message: "Cette course vient d'être prise par un autre livreur." },
      },
    });
    await expect(assignDelivery('d1', 'u1')).rejects.toMatchObject({
      status: 409,
      message: "Cette course vient d'être prise par un autre livreur.",
    });
  });
});
