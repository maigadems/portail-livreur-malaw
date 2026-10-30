import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Fonts } from '../constants/theme';

/**
 * Bandeau affiché tant que le téléphone n'a plus d'accès à Internet.
 *
 * Sans lui, une coupure ressemblait à une panne de l'app : listes figées,
 * boutons qui échouent un par un. Le livreur sait désormais que les données
 * affichées peuvent dater et que ses actions attendront le réseau.
 *
 * `isInternetReachable` vaut null tant que le système n'a pas testé l'accès :
 * on n'affiche rien dans le doute, pour ne pas alarmer au démarrage.
 */
export default function NetworkBanner() {
  const net = useNetInfo();
  const insets = useSafeAreaInsets();
  const offline = net.isConnected === false || net.isInternetReachable === false;
  if (!offline) return null;

  return (
    <View
      style={[styles.banner, { paddingTop: insets.top + 6 }]}
      pointerEvents="none"
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.text}>
        Hors connexion — les informations affichées peuvent dater. Reconnexion automatique.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingBottom: 8,
    paddingHorizontal: 16,
    backgroundColor: Colors.error,
    zIndex: 1000,
    elevation: 1000,
  },
  text: { color: '#FFFFFF', fontSize: 13, textAlign: 'center', fontFamily: Fonts.manrope.bold },
});
