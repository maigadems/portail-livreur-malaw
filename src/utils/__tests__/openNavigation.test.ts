jest.mock('../../components/AppAlert', () => ({ Alert: { alert: jest.fn() } }));

import { googleMapsUrl, wazeUrl } from '../openNavigation';

describe('liens de guidage', () => {
  const client = { latitude: 14.7167, longitude: -17.4677 };

  it('ouvre Google Maps en itinéraire vers le client', () => {
    expect(googleMapsUrl(client)).toBe(
      'https://www.google.com/maps/dir/?api=1&destination=14.7167,-17.4677&travelmode=driving',
    );
  });

  it('ouvre Waze en navigation directe', () => {
    expect(wazeUrl(client)).toBe('https://waze.com/ul?ll=14.7167,-17.4677&navigate=yes');
  });
});
