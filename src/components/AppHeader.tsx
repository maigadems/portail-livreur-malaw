import React, { ReactNode } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Fonts } from '../constants/theme';
import MalawLogo from './MalawLogo';
import { goHome } from '../navigation/goHome';

type Props = {
  /** Titre de la page (ou nom du livreur sur l'accueil). */
  title?: string;
  /** Ligne sous le titre : statut, période… */
  subtitle?: ReactNode;
  /**
   * `true` : flèche de retour à gauche (pages secondaires). Sinon le logo
   * (pages principales, atteintes par la barre du bas).
   */
  back?: boolean;
  /** Éléments à droite : raccourcis, lien « Tout voir »… */
  right?: ReactNode;
  /** Contenu sous la ligne principale (interrupteur de service sur l'accueil). */
  children?: ReactNode;
  /** `inactive` : fond de l'accueil quand le livreur est hors service. */
  tone?: 'default' | 'inactive';
};

/**
 * En-tête commun à toutes les pages de l'app livreur.
 *
 * Il descend jusqu'au bord haut de l'écran : il pose lui-même la marge de la
 * barre d'état, avec sa propre couleur. Les écrans qui l'utilisent excluent
 * donc le bord `top` de leur SafeAreaView — sinon une bande de la couleur du
 * fond s'intercale entre l'écran et l'en-tête.
 */
export default function AppHeader({ title, subtitle, back, right, children, tone = 'default' }: Props) {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const onBack = () => {
    // Ouvert directement (notification, restauration de session) : pas de
    // page précédente, on retombe sur l'accueil plutôt que de ne rien faire.
    if (navigation.canGoBack()) navigation.goBack();
    else goHome(navigation);
  };

  return (
    <View
      style={[
        styles.header,
        tone === 'inactive' && styles.headerInactive,
        { paddingTop: insets.top + 10 },
      ]}
    >
      <View style={styles.row}>
        {back ? (
          <TouchableOpacity
            onPress={onBack}
            style={[styles.backBtn, tone === 'inactive' && styles.backBtnInactive]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Retour"
          >
            <Text style={styles.backArrow}>←</Text>
          </TouchableOpacity>
        ) : (
          <MalawLogo size={40} />
        )}

        <View style={styles.titleBlock}>
          {title ? (
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
          ) : null}
          {subtitle}
        </View>

        {right}
      </View>

      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: Colors.darkGreen,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 18,
  },
  headerInactive: {
    backgroundColor: Colors.inactiveHeader,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.medGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnInactive: {
    backgroundColor: Colors.inactiveSurface,
  },
  backArrow: {
    fontSize: 20,
    lineHeight: 22,
    color: Colors.cream,
    fontWeight: '700',
  },
  titleBlock: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 19,
    color: Colors.cream,
    fontFamily: Fonts.manrope.bold,
  },
});
