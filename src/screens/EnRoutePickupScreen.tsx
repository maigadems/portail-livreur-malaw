import React, { useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, Linking, LayoutChangeEvent,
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
  restaurant: {
    name: string;
    address: string;
    addressDetails?: string | null;
    phone?: string | null;
    latitude?: number;
    longitude?: number;
  };
  items: { name: string; quantity: number }[];
  notes: string | null;
};

const fmtKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`);

export default function EnRoutePickupScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const insets = useSafeAreaInsets();
  const { deliveryId, orderId } = route.params ?? {};
  const { order, loading, error, reload } = useOrder<OrderDetail>(orderId);
  useCourseGuard(deliveryId, orderId);

  const dest = order?.restaurant?.latitude != null && order?.restaurant?.longitude != null
    ? { latitude: order.restaurant.latitude, longitude: order.restaurant.longitude }
    : null;
  const { myPos, trip, routeFrom, straightKm } = useLiveRoute(dest);
  const courierOnMap = routeFrom ?? myPos;
  const remainingKm = trip && !trip.estimated ? trip.distanceKm : straightKm;

  const [topH, setTopH] = useState(0);
  const [sheetH, setSheetH] = useState(0);
  const measure = (set: (n: number) => void) => (e: LayoutChangeEvent) =>
    set(Math.round(e.nativeEvent.layout.height));

  const itemsSummary = order?.items?.map((i) => `${i.quantity}× ${i.name}`).join(', ') ?? '';

  const callRestaurant = () => {
    const phone = order?.restaurant?.phone;
    if (!phone) {
      // Pas de numéro enregistré : le support fait le lien.
      navigation.navigate('Aide');
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() => {
      Alert.alert('Appel impossible', "Le numéro du restaurant n'est pas disponible.");
    });
  };

  const goBack = () => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('DashboardEnLigne'));

  return (
    <View style={styles.container}>
      {/* Carte plein écran : livreur (vélo) → restaurant, avec le tracé réel. */}
      <View style={StyleSheet.absoluteFill}>
        <StaticMap
          latitude={courierOnMap?.latitude ?? dest?.latitude}
          longitude={courierOnMap?.longitude ?? dest?.longitude}
          toLatitude={courierOnMap ? dest?.latitude : undefined}
          toLongitude={courierOnMap ? dest?.longitude : undefined}
          fromIcon={courierOnMap ? 'bicycle' : 'restaurant'}
          toIcon="restaurant"
          polyline={trip?.geometry}
          padding={{ top: topH + 40, right: 48, bottom: sheetH + 40, left: 48 }}
          label={order?.restaurant?.address ?? 'Itinéraire vers le restaurant'}
        />
      </View>

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} onLayout={measure(setTopH)}>
        <TouchableOpacity onPress={goBack} style={styles.backBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel="Retour">
          <Text style={styles.backArrow}>←</Text>
        </TouchableOpacity>
        <View style={styles.topBarCenter}>
          <Text style={styles.topBarTitle} numberOfLines={1}>{order?.restaurant?.name ?? '…'}</Text>
          <View style={styles.stepBadge}>
            <Text style={styles.stepBadgeText}>ÉTAPE 1/2 · RÉCUPÉRATION</Text>
          </View>
        </View>
        <LivreurAvatar size={40} />
      </View>

      {(trip || straightKm != null) && (
        <View style={[styles.tripBadge, { top: topH + 12 }]} pointerEvents="none">
          <Text style={styles.tripBadgeText}>
            {remainingKm != null ? fmtKm(remainingKm) : '—'}
            {trip ? ` · ${trip.durationMin} min` : ''}
            {trip?.estimated ? ' (estimé)' : ''}
          </Text>
        </View>
      )}

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]} onLayout={measure(setSheetH)}>
        {loading && !order ? (
          <ActivityIndicator color={Colors.greenLight} style={{ marginVertical: 24 }} />
        ) : error && !order ? (
          <LoadError message={error} onRetry={reload} />
        ) : (
          <>
            <View style={styles.restoRow}>
              <View style={styles.restoLogo}><Text style={{ fontSize: 24 }}>🍽️</Text></View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.restoName} numberOfLines={1}>{order?.restaurant?.name ?? '—'}</Text>
                <Text style={styles.restoAddress} numberOfLines={2}>
                  {[order?.restaurant?.address, order?.restaurant?.addressDetails].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={styles.itemCount}>{order?.items?.length ?? 0}</Text>
            </View>

            <View style={styles.orderBox}>
              <Text style={styles.orderText} numberOfLines={3}>🍛 {itemsSummary || '—'}</Text>
              {order?.notes ? (
                <Text style={styles.noteText} numberOfLines={3}>💬 {order.notes}</Text>
              ) : null}
            </View>

            <View style={styles.actionsRow}>
              <TouchableOpacity style={styles.actionBtn} onPress={callRestaurant} accessibilityRole="button">
                <Text style={styles.actionText}>📞 Appeler</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnGold]}
                onPress={() => openNavigation(dest, 'le restaurant')}
                accessibilityRole="button"
                accessibilityLabel="Lancer le guidage GPS vers le restaurant"
              >
                <Text style={[styles.actionText, styles.actionTextDark]}>🧭 Guidage</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.actionBtn, styles.actionBtnDanger]}
                onPress={() => navigation.navigate('ProblemePickup', { deliveryId, orderId })}
                accessibilityRole="button"
              >
                <Text style={styles.actionTextDanger}>⚠️ Signaler</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.arrivedBtn}
              onPress={() => navigation.replace('PickupConfirme', { deliveryId, orderId })}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <Text style={styles.arrivedBtnText}>JE SUIS ARRIVÉ AU RESTAURANT</Text>
              <Text style={{ color: 'rgb(67,44,0)', fontSize: 18 }}>→</Text>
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
  topBarTitle: { fontSize: 16, fontWeight: '800', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  stepBadge: { backgroundColor: Colors.goldLight, borderRadius: 9999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  stepBadgeText: { fontSize: 10, fontWeight: '800', color: 'rgb(67,44,0)', fontFamily: 'Manrope_500Medium' },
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
  restoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  restoLogo: { width: 46, height: 46, borderRadius: Radii.md, backgroundColor: Colors.darkGreen, alignItems: 'center', justifyContent: 'center' },
  restoName: { fontSize: 17, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  restoAddress: { fontSize: 13, color: Colors.muted, fontFamily: 'Manrope_500Medium' },
  itemCount: { fontSize: 22, fontWeight: '900', color: Colors.goldLight, fontFamily: 'Manrope_500Medium' },
  orderBox: { borderRadius: Radii.md, backgroundColor: Colors.darkGreen, padding: 12, gap: 8 },
  orderText: { fontSize: 15, fontWeight: '600', color: Colors.greenLight, fontFamily: 'Manrope_500Medium', lineHeight: 21 },
  noteText: { fontSize: 14, color: Colors.goldLight, fontFamily: 'Manrope_500Medium', lineHeight: 20 },
  actionsRow: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    flex: 1, height: 50, borderRadius: Radii.md,
    borderWidth: 1, borderColor: Colors.greenMid, backgroundColor: Colors.darkGreen,
    alignItems: 'center', justifyContent: 'center',
  },
  actionBtnGold: { backgroundColor: Colors.goldLight, borderColor: Colors.goldLight },
  actionBtnDanger: { backgroundColor: Colors.errorBg, borderColor: Colors.errorBg },
  actionText: { fontSize: 14, fontWeight: '700', color: Colors.greenLight, fontFamily: 'Manrope_500Medium' },
  actionTextDark: { color: 'rgb(67,44,0)' },
  actionTextDanger: { fontSize: 14, fontWeight: '700', color: 'rgb(255,218,214)', fontFamily: 'Manrope_500Medium' },
  arrivedBtn: {
    height: 62, borderRadius: Radii.xl, backgroundColor: Colors.goldLight,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12,
  },
  arrivedBtnText: { fontSize: 16, fontWeight: '800', color: 'rgb(67,44,0)', fontFamily: 'Manrope_500Medium' },
});
