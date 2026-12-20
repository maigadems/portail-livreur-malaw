import { Linking, Platform } from 'react-native';
import { Alert } from '../components/AppAlert';

export type LatLng = { latitude: number; longitude: number };

/**
 * Liens de guidage vocal tour par tour. La carte de l'app montre l'itinéraire,
 * mais au guidon le livreur a besoin d'une navigation parlée : on la confie à
 * Google Maps ou Waze, déjà installés sur la plupart des téléphones à Dakar.
 * Les liens https s'ouvrent dans l'app si elle est installée, sinon dans le
 * navigateur — jamais d'impasse.
 */
export function googleMapsUrl(dest: LatLng) {
  // travelmode=two-wheeler n'existe pas partout : « driving » est accepté
  // sur tous les appareils et suit les mêmes routes qu'une moto.
  return `https://www.google.com/maps/dir/?api=1&destination=${dest.latitude},${dest.longitude}&travelmode=driving`;
}

export function wazeUrl(dest: LatLng) {
  return `https://waze.com/ul?ll=${dest.latitude},${dest.longitude}&navigate=yes`;
}

/** Plans d'Apple, seulement sur iOS. */
export function appleMapsUrl(dest: LatLng) {
  return `http://maps.apple.com/?daddr=${dest.latitude},${dest.longitude}&dirflg=d`;
}

async function open(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Navigation indisponible', 'Impossible d’ouvrir l’application de navigation sur ce téléphone.');
  }
}

/** Propose Google Maps ou Waze (et Plans sur iPhone) vers la destination. */
export function openNavigation(dest: LatLng | null | undefined, label = 'la destination') {
  if (!dest || dest.latitude == null || dest.longitude == null) {
    Alert.alert('Position inconnue', `Les coordonnées de ${label} ne sont pas disponibles.`);
    return;
  }
  Alert.alert('Lancer le guidage', `Vers ${label}`, [
    { text: 'Google Maps', onPress: () => void open(googleMapsUrl(dest)) },
    { text: 'Waze', onPress: () => void open(wazeUrl(dest)) },
    ...(Platform.OS === 'ios' ? [{ text: 'Plans', onPress: () => void open(appleMapsUrl(dest)) }] : []),
    { text: 'Annuler', style: 'cancel' as const },
  ]);
}
