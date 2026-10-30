import { useEffect, useRef } from 'react';
import { useNavigation } from '@react-navigation/native';

import { ApiError, getStoredUser } from '../api/client';
import { wasReleasedByMe } from '../api/deliveries';
import { getOrder } from '../api/orders';
import { subscribeToOrder } from '../api/realtime';
import { Alert } from '../components/AppAlert';
import { useCourse } from '../context/CourseContext';

/**
 * Garde des écrans de trajet (vers le restaurant, vers le client, remise).
 *
 * Ces écrans chargeaient la commande une fois puis n'écoutaient plus rien :
 * un client qui annulait, ou un administrateur qui réattribuait la course,
 * laissait le livreur rouler pour rien. On réagit à deux signaux :
 *  - un changement de statut de la commande (temps réel) ;
 *  - la disparition de la course de l'état de service (resynchronisation au
 *    retour au premier plan, annulation reçue par le contexte).
 * Dans les deux cas on relit la commande : c'est elle qui fait foi.
 */
export function useCourseGuard(deliveryId: string | undefined, orderId: string | undefined) {
  const navigation = useNavigation<any>();
  const { activeDeliveries, loading } = useCourse();
  // Une seule alerte, même si les deux signaux arrivent ensemble.
  const handled = useRef(false);

  const leave = (title: string, message: string) => {
    if (handled.current) return;
    handled.current = true;
    Alert.alert(title, message, [
      {
        text: 'Retour au tableau de bord',
        onPress: () => navigation.reset({ index: 0, routes: [{ name: 'DashboardEnLigne' }] }),
      },
    ]);
  };

  // Les signaux arrivent par des abonnements posés une fois : ils appellent
  // la dernière version de la vérification, tenue à jour après chaque rendu.
  const check = useRef<() => Promise<void>>(async () => {});

  const verify = async () => {
    if (!orderId || handled.current) return;
    if (deliveryId && wasReleasedByMe(deliveryId)) return;
    try {
      const [order, me] = await Promise.all([
        getOrder(orderId),
        getStoredUser<{ id: string }>().catch(() => null),
      ]);
      if (order?.status === 'CANCELLED') {
        leave('Commande annulée', "Cette commande a été annulée. Vous n'avez plus à la livrer.");
        return;
      }
      const courierId = order?.delivery?.courierId;
      if (me?.id && courierId !== undefined && courierId !== me.id && order?.status !== 'DELIVERED') {
        leave('Course retirée', "Cette course ne vous est plus attribuée. Elle a été rendue au dispatch.");
      }
    } catch (e) {
      // 403 / 404 : le serveur ne nous reconnaît plus sur cette commande.
      if (e instanceof ApiError && (e.status === 403 || e.status === 404)) {
        leave('Course retirée', "Cette course ne vous est plus attribuée.");
      }
      // Erreur réseau : on ne conclut rien, le prochain signal relira.
    }
  };

  useEffect(() => {
    check.current = verify;
  });

  useEffect(() => {
    if (!orderId) return;
    return subscribeToOrder(orderId, () => { void check.current(); });
  }, [orderId]);

  const stillMine = !deliveryId || activeDeliveries.some((d) => d.id === deliveryId);
  useEffect(() => {
    if (!loading && !stillMine) void check.current();
  }, [loading, stillMine]);
}
