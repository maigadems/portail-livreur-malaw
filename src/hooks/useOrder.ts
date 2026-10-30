import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { getOrder } from '../api/orders';

/**
 * Commande d'une course en cours, rechargée à chaque retour sur l'écran.
 *
 * Les écrans de trajet chargeaient la commande sans traiter l'échec : sur
 * une coupure, le livreur restait devant un écran vide, sans message ni
 * moyen de réessayer.
 */
export function useOrder<T = any>(orderId: string | undefined) {
  const [order, setOrder] = useState<T | null>(null);
  const [loading, setLoading] = useState(Boolean(orderId));
  const [error, setError] = useState<string | null>(
    orderId ? null : "Aucune commande n'a été transmise à cet écran.",
  );

  // Les indicateurs ne sont remis à zéro que sur « Réessayer » : au retour
  // sur l'écran, la commande déjà affichée reste visible pendant la relecture.
  const load = useCallback(
    (isActive: () => boolean) => {
      if (!orderId) return;
      getOrder(orderId)
        .then((o: T) => {
          if (!isActive()) return;
          setOrder(o);
          setError(null);
        })
        .catch((e: any) => {
          if (isActive()) setError(e?.message ?? 'Impossible de charger la commande.');
        })
        .finally(() => { if (isActive()) setLoading(false); });
    },
    [orderId],
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      load(() => active);
      return () => { active = false; };
    }, [load]),
  );

  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    load(() => true);
  }, [load]);

  return { order, loading, error, reload };
}
