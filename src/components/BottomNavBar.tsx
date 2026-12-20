import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors } from '../constants/theme';

// L'onglet « Livraisons » a été retiré : l'historique des courses est le
// relevé de la page Gains (chaque course livrée y est une entrée).
type ActiveTab = 'accueil' | 'gains' | 'profil';

interface BottomNavBarProps {
  /** Onglet surligné ; absent sur une page qui n'en est pas un (Notifications…). */
  active?: ActiveTab;
  /** Conservé pour compatibilité : l'accueil est désormais unique. */
  homeScreen?: 'DashboardEnLigne';
}

function IconHome({ color }: { color: string }) {
  return (
    <Text style={{ fontSize: 22, color, lineHeight: 24, includeFontPadding: false }}>
      ⌂
    </Text>
  );
}

function IconWallet({ color }: { color: string }) {
  const s = 1.6;
  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Card top strip (flap) */}
      <View style={{ position: 'absolute', top: 4, left: 4, right: 4, height: s, backgroundColor: color, borderRadius: 1, opacity: 0.5 }} />
      {/* Card body */}
      <View style={{ position: 'absolute', top: 6, left: 2, right: 2, bottom: 3, borderWidth: s, borderColor: color, borderRadius: 3 }}>
        {/* Inner stripe */}
        <View style={{ position: 'absolute', top: 3, left: 0, right: 0, height: 4, backgroundColor: color, opacity: 0.15 }} />
      </View>
      {/* Coin */}
      <View style={{ position: 'absolute', bottom: 6, right: 5, width: 5, height: 5, borderRadius: 2.5, backgroundColor: color }} />
    </View>
  );
}

function IconUser({ color }: { color: string }) {
  const s = 1.6;
  return (
    <View style={{ width: 24, height: 24 }}>
      {/* Head */}
      <View style={{ position: 'absolute', top: 2, left: 8, width: 8, height: 8, borderRadius: 4, borderWidth: s, borderColor: color }} />
      {/* Body arc — top half of an oval */}
      <View style={{
        position: 'absolute', bottom: 1, left: 2, right: 2, height: 9,
        borderTopLeftRadius: 10, borderTopRightRadius: 10,
        borderWidth: s, borderColor: color, borderBottomWidth: 0,
      }} />
    </View>
  );
}

/**
 * Place à réserver en bas d'un contenu défilant pour qu'il ne finisse pas
 * caché sous la barre flottante (hauteur de la barre + marge + respiration).
 * À ajouter au `contentContainerStyle` de chaque écran qui l'affiche.
 */
export const NAV_BAR_SPACE = 104;
export const navBarSpace = { paddingBottom: NAV_BAR_SPACE } as const;

/** Écart minimal entre la barre et le bas de l'écran, sans encoche. */
const FLOAT_GAP = 12;

// Défaut volontairement sur le tableau de bord en ligne : c'est lui qui sait
// lire l'état réel de disponibilité et rediriger si le livreur est hors
// ligne. L'inverse renvoyait vers un écran qui ignore l'état du serveur.
//
// La barre flotte au-dessus du contenu (position absolue) : le contenu défile
// dessous, d'où `navBarSpace` dans chaque écran. Elle se cale elle-même
// au-dessus de la barre système / de l'indicateur d'accueil.
export default function BottomNavBar({ active, homeScreen = 'DashboardEnLigne' }: BottomNavBarProps) {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const tabs = [
    { key: 'accueil' as ActiveTab, label: 'Accueil', screen: homeScreen },
    { key: 'gains' as ActiveTab, label: 'Gains', screen: 'Wallet' },
    { key: 'profil' as ActiveTab, label: 'Profil', screen: 'Profil' },
  ];

  const renderIcon = (key: ActiveTab, color: string, isActive: boolean) => {
    switch (key) {
      case 'accueil':    return <IconHome color={color} />;
      case 'gains':      return <IconWallet color={color} />;
      case 'profil':     return <IconUser color={color} />;
    }
  };

  return (
    <View
      style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, FLOAT_GAP) }]}
      // La bande transparente autour de la barre laisse passer les touches
      // vers le contenu ; seule la barre elle-même les capte.
      pointerEvents="box-none"
    >
      <View style={styles.bar} accessibilityRole="tablist">
        {tabs.map((tab) => {
          const isActive = active === tab.key;
          const color = isActive ? Colors.goldLight : 'rgba(245,240,226,0.45)';
          return (
            <TouchableOpacity
              key={tab.key}
              style={[styles.tab, isActive && styles.tabActive]}
              onPress={() => navigation.navigate(tab.screen)}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6 }}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={tab.label}
            >
              {renderIcon(tab.key, color, isActive)}
              <Text style={[styles.label, { color, fontWeight: isActive ? '700' : '400' }]}>
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.nearBlack,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.18)',
    paddingVertical: 8,
    paddingHorizontal: 8,
    // Ombre portée : c'est elle qui détache la barre du contenu qui défile
    // dessous, sur les écrans clairs comme sombres.
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 52,
    borderRadius: 20,
  },
  tabActive: {
    backgroundColor: 'rgba(244,189,97,0.14)',
  },
  label: {
    fontSize: 11,
    fontFamily: 'Manrope_500Medium',
  },
});
