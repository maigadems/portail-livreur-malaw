import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Linking, ActivityIndicator, LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import { Colors, Radii } from '../constants/theme';
import LivreurAvatar from '../components/LivreurAvatar';
import StaticMap from '../components/StaticMap';
import { useOrder } from '../hooks/useOrder';
import LoadError from '../components/ui/LoadError';
import { Alert } from '../components/AppAlert';
import { useCourseGuard } from '../hooks/useCourseGuard';
import { useLiveRoute } from '../hooks/useLiveRoute';
import { openNavigation } from '../utils/openNavigation';

type OrderDetail = {
  customer: { name: string | null; phone: string } | null;
  deliveryAddress: { line: string; city?: string | null; latitude?: number; longitude?: number };
  items: unknown[];
  notes?: string | null;
};

/** Le client est considéré atteint sous ce seuil — le bouton « Arrivé » reste
 *  disponible avant, c'est une aide visuelle, pas un verrou. */
const ARRIVED_THRESHOLD_KM = 0.08;

const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`);

export default function EnRouteClientScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { deliveryId, orderId } = route.params ?? {};
  const { order, loading, error, reload } = useOrder<OrderDetail>(orderId);
  useCourseGuard(deliveryId, orderId);

  const dest = order?.deliveryAddress?.latitude != null && order?.deliveryAddress?.longitude != null
    ? { latitude: order.deliveryAddress.latitude, longitude: order.deliveryAddress.longitude }
    : null;
  const { myPos, trip, routeFrom, straightKm } = useLiveRoute(dest);

  // Hauteurs réelles de la barre du haut et de la fiche du bas : la carte
  // cadre l'itinéraire dans l'espace visible entre les deux.
  const [topH, setTopH] = useState(0);
  const [sheetH, setSheetH] = useState(0);
  const measure = (set: (n: number) => void) => (e: LayoutChangeEvent) =>
    set(Math.round(e.nativeEvent.layout.height));

  const remainingKm = trip && !trip.estimated ? trip.distanceKm : straightKm;
  const arrived = remainingKm != null && remainingKm <= ARRIVED_THRESHOLD_KM;
  const courierOnMap = routeFrom ?? myPos;

  const callClient = () => {
    const phone = order?.customer?.phone;
    if (!phone) {
      Alert.alert('Appel impossible', "Le numéro du client n'est pas disponible.");
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert('Appel impossible', "Le numéro du client n'est pas disponible.");
    });
  };

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('DashboardEnLigne'));

  return (
    <View style={styles.container}>
      {/* Carte plein écran : livreur (vélo) → client (maison), avec le tracé
          réel. Les marges la cadrent entre la barre du haut et la fiche. */}
      <View style={StyleSheet.absoluteFill}>
        <StaticMap
          latitude={courierOnMap?.latitude ?? dest?.latitude}
          longitude={courierOnMap?.longitude ?? dest?.longitude}
          toLatitude={courierOnMap ? dest?.latitude : undefined}
          toLongitude={courierOnMap ? dest?.longitude : undefined}
          fromIcon={courierOnMap ? 'bicycle' : 'home'}
          toIcon="home"
          polyline={trip?.geometry}
          padding={{ top: topH + 40, right: 48, bottom: sheetH + 40, left: 48 }}
          label={dest ? 'Itinéraire vers le client' : 'Position du client inconnue'}
        />
      </View>

      {/* Barre du haut */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} onLayout={measure(setTopH)}>
        <TouchableOpacity onPress={goBack} style={styles.backBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel="Retour">
          <Text style={styles.backArrow}>←</Text>
        </TouchableOpacity>
        <View style={styles.topBarCenter}>
          <Text style={styles.topBarAddress} numberOfLines={1}>{order?.deliveryAddress?.line ?? '…'}</Text>
          <View style={styles.stepIndicator}>
            <View style={styles.stepIndicatorDot} />
            <Text style={styles.stepIndicatorText}>ÉTAPE 2/2 · LIVRAISON</Text>
          </View>
        </View>
        <LivreurAvatar size={40} />
      </View>

      {/* Trajet restant, posé sous la barre du haut */}
      {(trip || straightKm != null) && (
        <View style={[styles.tripBadge, { top: topH + 12 }]} pointerEvents="none">
          <Text style={styles.tripBadgeText}>
            {remainingKm != null ? fmtKm(remainingKm) : '—'}
            {trip ? ` · ${trip.durationMin} min` : ''}
            {trip?.estimated ? ' (estimé)' : ''}
          </Text>
        </View>
      )}

      {/* Fiche du bas */}
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]} onLayout={measure(setSheetH)}>
        {loading && !order ? (
          <ActivityIndicator color={Colors.greenLight} style={{ marginVertical: 24 }} />
        ) : error && !order ? (
          <LoadError message={error} onRetry={reload} />
        ) : (
          <>
            <View style={styles.clientRow}>
              <View style={styles.clientAvatar}><Text style={{ fontSize: 22 }}>👤</Text></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.clientName} numberOfLines={1}>{order?.customer?.name ?? 'Client'}</Text>
                <Text style={styles.clientAddress} numberOfLines={2}>
                  {[order?.deliveryAddress?.line, order?.deliveryAddress?.city].filter(Boolean).join(', ')}
                </Text>
              </View>
              <View style={styles.orderTag}>
                <Text style={styles.orderTagText}>{order?.items?.length ?? 0} art.</Text>
              </View>
            </View>

            {/* Consignes du client (note au livreur, précisions des plats). */}
            {order?.notes ? (
              <View style={styles.noteBox}>
                <Text style={styles.noteIcon}>💬</Text>
                <Text style={styles.noteText} numberOfLines={3}>{order.notes}</Text>
              </View>
            ) : null}

            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.actionBtn} onPress={callClient} activeOpacity={0.8} accessibilityRole="button">
                <Text style={styles.actionIcon}>📞</Text>
                <Text style={styles.actionText}>Appeler</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnGold]}
                onPress={() => openNavigation(dest, 'le client')}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Lancer le guidage GPS vers le client"
              >
                <Text style={styles.actionIcon}>🧭</Text>
                <Text style={[styles.actionText, styles.actionTextDark]}>Guidage GPS</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.arrivedBtn, arrived && styles.arrivedBtnHighlight]}
              onPress={() => navigation.replace('AttenteClient', { deliveryId, orderId })}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.arrivedBtnText}>JE SUIS ARRIVÉ</Text>
              <Text style={{ color: Colors.cream, fontSize: 18 }}>📍</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.deliveredBtn}
              onPress={() => navigation.replace('CodeConfirmationLivraison', { deliveryId, orderId })}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.deliveredBtnText}>Marquer comme livré</Text>
              <Text style={{ color: 'rgb(67,44,0)', fontSize: 18 }}>✓</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.nearBlack },
  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0,
    backgroundColor: 'rgba(0,18,7,0.86)',
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 20, paddingBottom: 12, gap: 12,
    borderBottomLeftRadius: 24, borderBottomRightRadius: 24,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.08)', justifyContent: 'center', alignItems: 'center' },
  backArrow: { fontSize: 20, color: Colors.cream, fontWeight: '600' },
  topBarCenter: { flex: 1, gap: 4 },
  topBarAddress: { fontSize: 14, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  stepIndicator: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(169,208,182,0.14)', borderRadius: 9999,
    paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start',
  },
  stepIndicatorDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.greenLight },
  stepIndicatorText: { fontSize: 10, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  tripBadge: {
    position: 'absolute', alignSelf: 'center',
    borderRadius: 9999, backgroundColor: 'rgba(0,18,7,0.88)',
    paddingHorizontal: 14, paddingVertical: 7,
  },
  tripBadgeText: { fontSize: 13, fontWeight: '700', color: Colors.goldLight, fontFamily: 'Manrope_500Medium' },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    backgroundColor: Colors.nearBlack,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 18, gap: 12,
    shadowColor: '#000', shadowOffset: { width: 0, height: -6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 12,
  },
  clientRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  clientAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  clientName: { fontSize: 17, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  clientAddress: { fontSize: 13, color: Colors.muted, fontFamily: 'Manrope_500Medium' },
  orderTag: { borderRadius: Radii.sm, backgroundColor: Colors.goldLight, paddingHorizontal: 10, paddingVertical: 6 },
  orderTagText: { fontSize: 13, fontWeight: '700', color: 'rgb(67,44,0)', fontFamily: 'Manrope_500Medium' },
  noteBox: { flexDirection: 'row', gap: 10, borderRadius: Radii.md, backgroundColor: Colors.darkGreen, padding: 12 },
  noteIcon: { fontSize: 16 },
  noteText: { flex: 1, fontSize: 14, color: Colors.goldLight, fontFamily: 'Manrope_500Medium', lineHeight: 20 },
  actionsRow: { flexDirection: 'row', gap: 10 },
  actionBtn: {
    flex: 1, height: 52, borderRadius: Radii.md,
    borderWidth: 1, borderColor: Colors.greenMid, backgroundColor: Colors.darkGreen,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  actionBtnGold: { backgroundColor: Colors.goldLight, borderColor: Colors.goldLight },
  actionIcon: { fontSize: 18 },
  actionText: { fontSize: 15, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  actionTextDark: { color: 'rgb(67,44,0)' },
  arrivedBtn: {
    height: 60, borderRadius: Radii.xl,
    backgroundColor: Colors.darkGreen, borderWidth: 2, borderColor: Colors.greenMid,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  /** Le livreur est tout près du client : on met le bouton en avant. */
  arrivedBtnHighlight: { borderColor: Colors.goldLight, backgroundColor: Colors.successDark },
  arrivedBtnText: { fontSize: 18, fontWeight: '800', color: Colors.cream, fontFamily: 'Manrope_500Medium' },
  deliveredBtn: {
    height: 54, borderRadius: Radii.xl, backgroundColor: Colors.goldLight,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  deliveredBtnText: { fontSize: 16, fontWeight: '700', color: 'rgb(67,44,0)', fontFamily: 'Manrope_500Medium' },
});
