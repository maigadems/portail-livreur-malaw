import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { Colors, Fonts, Radii } from '../../constants/theme';

/**
 * Échec de chargement, avec le message du serveur (ou du réseau) et un
 * bouton pour réessayer. Un écran resté vide après une coupure laissait le
 * livreur sans savoir s'il devait attendre, revenir ou appeler le support.
 */
/** Message d'un échec de chargement, prêt pour LoadError. */
export const unavailable = (e: any): string => e?.message ?? 'Réessayez dans un instant.';

export default function LoadError({
  message,
  onRetry,
  style,
  onLight = false,
}: {
  message: string;
  onRetry?: () => void;
  style?: StyleProp<ViewStyle>;
  /** Sur un fond clair : le texte rose pâle y serait illisible. */
  onLight?: boolean;
}) {
  return (
    <View style={[styles.box, style]} accessibilityRole="alert">
      <Text style={[styles.title, onLight && styles.textOnLight]}>Données indisponibles</Text>
      <Text style={[styles.message, onLight && styles.textOnLight]}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity
          style={styles.button}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Réessayer le chargement"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Text style={styles.buttonText}>Réessayer</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    borderRadius: Radii.md,
    backgroundColor: 'rgba(147,0,10,0.22)',
    padding: 16,
    gap: 12,
    alignItems: 'flex-start',
  },
  title: { color: Colors.errorLight, fontSize: 15, fontFamily: Fonts.manrope.bold },
  message: { color: Colors.errorLight, fontSize: 14, lineHeight: 20, fontFamily: Fonts.manrope.medium },
  textOnLight: { color: Colors.errorBg },
  button: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: Radii.md,
    backgroundColor: Colors.goldLight,
    justifyContent: 'center',
  },
  buttonText: { color: 'rgb(67,44,0)', fontSize: 15, fontFamily: Fonts.manrope.bold },
});
