import { AppNotification, filterNotifications } from '../notifications';

const notif = (id: string, type: string): AppNotification => ({
  id,
  type,
  title: id,
  body: '',
  readAt: null,
  createdAt: '2026-10-30T10:00:00.000Z',
});

describe('filterNotifications', () => {
  const items = [
    notif('a', 'courier_delivery_available'),
    notif('b', 'payout_paid'),
    notif('c', 'courier_kyc_approved'),
    notif('d', 'type_ajoute_plus_tard'),
  ];

  it('renvoie tout pour « all », y compris un type inconnu', () => {
    expect(filterNotifications(items, 'all').map((n) => n.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('classe chaque type dans sa famille', () => {
    expect(filterNotifications(items, 'courses').map((n) => n.id)).toEqual(['a']);
    expect(filterNotifications(items, 'paiements').map((n) => n.id)).toEqual(['b']);
    expect(filterNotifications(items, 'infos').map((n) => n.id)).toEqual(['c']);
  });
});
