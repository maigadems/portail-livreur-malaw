import React, { useEffect, useState } from 'react';
import {
  View, Text, Image, StyleSheet, StyleProp, ViewStyle, LayoutChangeEvent, PixelRatio, Platform,
} from 'react-native';

import { API_URL, getToken } from '../api/client';
import { Colors } from '../constants/theme';

export type MapIcon = 'restaurant' | 'home' | 'bicycle';

/** Marges (en points) entre les repères et les bords de la carte. */
export type MapPadding = { top?: number; right?: number; bottom?: number; left?: number };

/** Taille maximale acceptée par l'API (et par Mapbox) pour un côté. */
const MAX_SIDE = 1280;
const MIN_SIDE = 120;

/**
 * Coordonnées arrondies à ~10 m : la position GPS bouge de quelques mètres en
 * permanence ; sans arrondi, chaque relevé produirait une nouvelle image (et
 * une requête facturée) pour un rendu identique.
 */
const round = (v: number) => Math.round(v * 10_000) / 10_000;

/**
 * Carte statique servie par notre API (qui relaie Mapbox et garde le token).
 *
 * - L'image est demandée à la taille exacte de la vue (mesurée) : avant, une
 *   image 640×400 étirée en plein écran perdait ses bords, et avec eux les
 *   repères du livreur ou du client.
 * - `padding` éloigne repères et tracé des zones couvertes par les panneaux
 *   posés sur la carte (barre du haut, fiche du bas).
 * - Deux points → cadrage automatique sur les deux ; un seul → carte centrée.
 *
 * Sans token Mapbox côté serveur, l'API répond 204 : l'image échoue et on
 * retombe sur le visuel de repli, sans écran cassé.
 */
export default function StaticMap({
  latitude,
  longitude,
  toLatitude,
  toLongitude,
  polyline,
  fromIcon,
  toIcon,
  padding,
  label,
  style,
}: {
  latitude?: number | null;
  longitude?: number | null;
  toLatitude?: number | null;
  toLongitude?: number | null;
  /** Tracé polyline (précision 5) renvoyé par getRoute() — dessine l'itinéraire. */
  polyline?: string | null;
  fromIcon?: MapIcon;
  toIcon?: MapIcon;
  padding?: MapPadding;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [token, setToken] = useState<string | null>(null);
  // URL dont le chargement a échoué : une nouvelle carte (autre URL) retente.
  const [failedUri, setFailedUri] = useState<string | null>(null);

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.round(width);
    const h = Math.round(height);
    if (w > 0 && h > 0 && (w !== size?.width || h !== size?.height)) setSize({ width: w, height: h });
  };

  // Ratio conservé quand la vue dépasse la taille maximale : l'image reste
  // homothétique de la vue, donc rien n'est rogné par `cover`.
  const scale = size ? Math.min(1, MAX_SIDE / Math.max(size.width, size.height)) : 1;
  const reqW = size ? Math.max(MIN_SIDE, Math.round(size.width * scale)) : 0;
  const reqH = size ? Math.max(MIN_SIDE, Math.round(size.height * scale)) : 0;
  // Marges bornées : il doit toujours rester une fenêtre d'au moins 80 points
  // pour cadrer les repères, sinon Mapbox refuse l'image.
  const fit = (a: number, b: number, side: number) => {
    const room = Math.max(0, side - 80);
    const sum = a + b;
    return sum > room && sum > 0 ? [a * (room / sum), b * (room / sum)] : [a, b];
  };
  let pad = '';
  if (padding && size) {
    const [t, bo] = fit(padding.top ?? 0, padding.bottom ?? 0, size.height);
    const [r, l] = fit(padding.right ?? 0, padding.left ?? 0, size.width);
    pad = [t, r, bo, l]
      .map((v) => String(Math.min(999, Math.max(0, Math.round(v * scale)))))
      .join(',');
  }

  const lat = latitude != null ? round(latitude) : null;
  const lng = longitude != null ? round(longitude) : null;
  const toLat = toLatitude != null ? round(toLatitude) : null;
  const toLng = toLongitude != null ? round(toLongitude) : null;

  // URL calculée au rendu : rien à remettre à zéro quand les points manquent.
  let uri: string | null = null;
  if (lat != null && lng != null && reqW && reqH) {
    const params = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lng),
      width: String(reqW),
      height: String(reqH),
    });
    if (toLat != null && toLng != null) {
      params.set('toLatitude', String(toLat));
      params.set('toLongitude', String(toLng));
    }
    if (polyline) params.set('polyline', polyline);
    if (fromIcon) params.set('fromIcon', fromIcon);
    if (toIcon) params.set('toIcon', toIcon);
    if (pad && toLat != null) params.set('padding', pad);
    uri = `${API_URL}/geo/static-map?${params}`;
  }

  // Jeton relu à chaque nouvelle carte : il a pu être renouvelé entre-temps.
  useEffect(() => {
    if (!uri) return;
    let active = true;
    getToken().then((t) => { if (active) setToken(t); }).catch(() => {});
    return () => { active = false; };
  }, [uri]);

  // Sur le web, une balise <img> ne peut pas porter l'en-tête Authorization
  // (la propriété `headers` de <Image> y est ignorée) : l'API répondait 401 et
  // la carte retombait sur le visuel de repli. On télécharge donc l'image avec
  // fetch, jeton compris, et on l'affiche depuis un blob local.
  const [blobUri, setBlobUri] = useState<{ for: string; url: string } | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !uri || token == null) return undefined;
    let active = true;
    let created: string | null = null;
    fetch(uri, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.ok || res.status === 204) throw new Error(String(res.status));
        return res.blob();
      })
      .then((blob) => {
        if (!active) return;
        created = URL.createObjectURL(blob);
        setBlobUri({ for: uri, url: created });
      })
      .catch(() => { if (active) setFailedUri(uri); });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [uri, token]);

  const webReady = Platform.OS !== 'web' || blobUri?.for === uri;
  const showImage = uri != null && token != null && failedUri !== uri && webReady;
  const imageSource = Platform.OS === 'web' && blobUri
    ? { uri: blobUri.url }
    : { uri: uri as string, headers: { Authorization: `Bearer ${token}` } };

  return (
    <View style={[styles.wrap, style]} onLayout={onLayout}>
      {showImage ? (
        <Image
          source={imageSource}
          style={styles.image}
          resizeMode="cover"
          // L'image @2x est nette sur les écrans courants ; au-delà, inutile
          // de demander plus lourd sur un réseau mobile.
          resizeMethod={PixelRatio.get() > 2 ? 'resize' : 'auto'}
          onError={() => setFailedUri(uri)}
          accessibilityIgnoresInvertColors
        />
      ) : (
        <View style={styles.fallback}>
          <Text style={styles.emoji}>🗺️</Text>
          {label ? <Text style={styles.label}>{label}</Text> : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: Colors.darkGreen },
  image: { width: '100%', height: '100%' },
  fallback: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.darkGreen,
  },
  emoji: { fontSize: 44, opacity: 0.35 },
  label: {
    fontSize: 13,
    color: Colors.greenMid,
    fontFamily: 'Manrope_500Medium',
    opacity: 0.8,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
});
