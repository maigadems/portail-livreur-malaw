import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Colors, Fonts } from '../constants/theme';
import { unreadCount } from '../api/notifications';

const BUTTON_BG = Colors.medGreen;
const ICON = Colors.cream;

/** Cloche dessinée : l'app n'embarque pas de jeu d'icônes. */
function BellIcon() {
  return (
    <View style={icon.box}>
      <View style={icon.bellDome} />
      <View style={icon.bellRim} />
      <View style={icon.bellClapper} />
    </View>
  );
}

/** Roue dentée : quatre barres croisées, un disque, un moyeu évidé. */
function GearIcon({ holeColor }: { holeColor: string }) {
  return (
    <View style={icon.box}>
      {[0, 45, 90, 135].map((deg) => (
        <View key={deg} style={[icon.gearTooth, { transform: [{ rotate: `${deg}deg` }] }]} />
      ))}
      <View style={icon.gearDisc} />
      <View style={[icon.gearHole, { backgroundColor: holeColor }]} />
    </View>
  );
}

/**
 * Raccourcis de l'en-tête d'accueil : notifications et paramètres.
 *
 * Le compteur de non-lus est relu à chaque retour sur l'accueil — c'est là
 * que le livreur revient après avoir consulté son fil. Un échec réseau laisse
 * simplement la cloche sans pastille : ce n'est pas une information critique.
 */
export default function HomeHeaderActions({ tone = 'default' }: { tone?: 'default' | 'inactive' }) {
  const navigation = useNavigation<any>();
  const [unread, setUnread] = useState(0);
  const btnBg = tone === 'inactive' ? Colors.inactiveSurface : BUTTON_BG;
  const ringColor = tone === 'inactive' ? Colors.inactiveHeader : Colors.darkGreen;

  useFocusEffect(
    useCallback(() => {
      let active = true;
      unreadCount()
        .then((n) => { if (active) setUnread(n); })
        .catch(() => {});
      return () => { active = false; };
    }, []),
  );

  const badge = unread > 99 ? '99+' : String(unread);

  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={[styles.btn, { backgroundColor: btnBg }]}
        onPress={() => navigation.navigate('Notifications')}
        activeOpacity={0.8}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={
          unread > 0 ? `Notifications, ${unread} non lue${unread > 1 ? 's' : ''}` : 'Notifications'
        }
      >
        <BellIcon />
        {unread > 0 ? (
          <View style={[styles.badge, { borderColor: ringColor }]}>
            <Text style={styles.badgeText}>{badge}</Text>
          </View>
        ) : null}
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: btnBg }]}
        onPress={() => navigation.navigate('Parametres')}
        activeOpacity={0.8}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel="Paramètres"
      >
        <GearIcon holeColor={btnBg} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  btn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: BUTTON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    backgroundColor: Colors.goldLight,
    borderWidth: 2,
    borderColor: Colors.darkGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontSize: 10,
    lineHeight: 12,
    color: Colors.nearBlack,
    fontFamily: Fonts.manrope.extraBold,
  },
});

const icon = StyleSheet.create({
  box: {
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellDome: {
    position: 'absolute',
    top: 2,
    width: 14,
    height: 14,
    borderTopLeftRadius: 7,
    borderTopRightRadius: 7,
    borderWidth: 2,
    borderBottomWidth: 0,
    borderColor: ICON,
  },
  bellRim: {
    position: 'absolute',
    top: 15,
    width: 18,
    height: 2,
    borderRadius: 1,
    backgroundColor: ICON,
  },
  bellClapper: {
    position: 'absolute',
    top: 18,
    width: 5,
    height: 3,
    borderBottomLeftRadius: 3,
    borderBottomRightRadius: 3,
    backgroundColor: ICON,
  },
  gearTooth: {
    position: 'absolute',
    width: 4,
    height: 20,
    borderRadius: 1,
    backgroundColor: ICON,
  },
  gearDisc: {
    position: 'absolute',
    width: 15,
    height: 15,
    borderRadius: 7.5,
    backgroundColor: ICON,
  },
  gearHole: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
