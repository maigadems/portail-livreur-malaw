import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';

import { getRoute, GeoRoute } from '../api/location';
import { getCurrentPosition, watchPositionLocally } from '../services/locationTracking';

type LatLng = { latitude: number; longitude: number };

/**
 * Recalcul de l'itinéraire au plus une fois toutes les 15 s : le GPS remonte
 * une position toutes les quelques secondes, mais chaque calcul est facturé
 * et un tracé ne change pas visiblement plus vite que ça.
 */
export const ROUTE_REFRESH_MS = 15_000;

/** Écart (en km, à vol d'oiseau) au-delà duquel on recalcule sans attendre. */
const FORCE_REFRESH_KM = 0.3;

function distanceKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Position du livreur suivie en continu tant que l'écran est affiché, et
 * itinéraire réel jusqu'à `dest`, recalculé au fil du trajet.
 *
 * `routeFrom` est la position utilisée pour le DERNIER itinéraire : la carte
 * s'appuie dessus (et non sur chaque relevé GPS) pour que le repère du
 * livreur et le tracé restent cohérents, et pour ne pas recharger l'image à
 * chaque mouvement.
 */
export function useLiveRoute(dest: LatLng | null | undefined) {
  const [myPos, setMyPos] = useState<LatLng | null>(null);
  const [trip, setTrip] = useState<GeoRoute | null>(null);
  const [routeFrom, setRouteFrom] = useState<LatLng | null>(null);
  const last = useRef<{ at: number; from: LatLng | null; destKey: string }>({ at: 0, from: null, destKey: '' });
  // Le relevé GPS change toutes les quelques secondes : annuler la requête à
  // chaque changement jetterait presque toutes les réponses. On ne garde que
  // la plus récente, et rien après le démontage.
  const mounted = useRef(true);
  const requestId = useRef(0);
  useEffect(() => () => { mounted.current = false; }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    getCurrentPosition().then((p) => { if (active && p) setMyPos(p); }).catch(() => {});
    const stop = watchPositionLocally((p) => { if (active) setMyPos(p); });
    return () => { active = false; stop(); };
  }, []));

  const destLat = dest?.latitude ?? null;
  const destLng = dest?.longitude ?? null;

  useEffect(() => {
    if (!myPos || destLat == null || destLng == null) return;
    const destKey = `${destLat},${destLng}`;
    const now = Date.now();
    const moved = last.current.from ? distanceKm(last.current.from, myPos) : Infinity;
    const due = now - last.current.at >= ROUTE_REFRESH_MS || moved >= FORCE_REFRESH_KM
      || last.current.destKey !== destKey;
    if (!due) return;
    last.current = { at: now, from: myPos, destKey };
    const id = ++requestId.current;
    const from = myPos;
    const current = () => mounted.current && id === requestId.current;
    getRoute(from, { latitude: destLat, longitude: destLng })
      .then((r) => { if (current()) { setTrip(r); setRouteFrom(from); } })
      // Sans itinéraire (hors ligne), la carte montre quand même les deux
      // points, sans tracé.
      .catch(() => { if (current()) setRouteFrom(from); });
  }, [myPos, destLat, destLng]);

  /** Distance restante à vol d'oiseau, toujours à jour (même entre deux calculs). */
  const straightKm = myPos && destLat != null && destLng != null
    ? distanceKm(myPos, { latitude: destLat, longitude: destLng })
    : null;

  return { myPos, trip, routeFrom, straightKm };
}
