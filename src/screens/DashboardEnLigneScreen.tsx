import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator,
  AppState, AppStateStatus,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useNavigation, useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Colors, Fonts, Radii } from '../constants/theme';
import LoadError, { unavailable } from '../components/ui/LoadError';
import BottomNavBar, { navBarSpace } from '../components/BottomNavBar';
import AppHeader from '../components/AppHeader';
import HomeHeaderActions from '../components/HomeHeaderActions';
import { me } from '../api/auth';
import { listAvailableDeliveries, assignDelivery, AvailableDelivery, ActiveDelivery, MAX_ACTIVE_DELIVERIES } from '../api/deliveries';
import { getWallet } from '../api/wallet';
import { getIgnoredIds, ignoreDelivery, pruneIgnored } from '../api/ignoredDeliveries';
import { subscribeCourierFeed } from '../api/realtime';
import { ApiError } from '../api/client';
import { useCourse } from '../context/CourseContext';
import { Alert } from '../components/AppAlert';
import { hasLocationPermission, requestLocationPermission } from '../services/locationTracking';

const fmt = (n: number) => n.toLocaleString('fr-FR');

/** Cadence du repli par sondage, tant que le canal temps réel n'est pas confirmé. */
const POLL_MS = 25_000;

/** Préférence « solde masqué » (propre au compte, effacée à la déconnexion). */
const HIDE_BALANCE_KEY = '@malaw-livreur/hideBalance';

/** « Prête depuis… » : la course naît quand le restaurant la déclare prête. */
function readySince(createdAt?: string): string | null {
  if (!createdAt) return null;
  const min = Math.floor((Date.now() - Date.parse(createdAt)) / 60_000);
  if (!Number.isFinite(min)) return null;
  if (min < 1) return "Prête à l'instant";
  if (min < 60) return `Prête depuis ${min} min`;
  const h = Math.floor(min / 60);
  return `Prête depuis ${h} h ${String(min % 60).padStart(2, '0')}`;
}

/** Œil dessiné (l'app n'embarque pas de jeu d'icônes) ; barré quand masqué. */
function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <View style={eye.box}>
      <View style={eye.lid} />
      <View style={eye.pupil} />
      {hidden ? <View style={eye.slash} /> : null}
    </View>
  );
}

export default function DashboardEnLigneScreen() {
  const navigation = useNavigation<any>();
  const isFocused = useIsFocused();
  // Disponibilité, courses en cours et suivi GPS appartiennent au contexte :
  // deux sources de vérité se contrediraient (l'écran croyait le livreur en
  // ligne alors que le serveur l'avait refusé, et inversement).
  const {
    activeDeliveries,
    current,
    online,
    atCapacity,
    live,
    refresh: refreshService,
    selectCourse,
    goOnline,
    goOffline,
  } = useCourse();
  const [courierName, setCourierName] = useState('');
  const [courierId, setCourierId] = useState('');
  const [deliveries, setDeliveries] = useState<AvailableDelivery[]>([]);
  // Solde disponible (retirable). `null` : inconnu — jamais affiché à 0.
  const [balance, setBalance] = useState<number | null>(null);
  const [hideBalance, setHideBalance] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Course en cours d'acceptation : une seule à la fois, et c'est sa carte
  // qui affiche l'attente.
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const accepting = acceptingId != null;
  const [goingOnline, setGoingOnline] = useState(false);
  const [goingOffline, setGoingOffline] = useState(false);
  const switching = goingOnline || goingOffline;

  const load = useCallback(async () => {
    try {
      const [user, items, wallet] = await Promise.all([
        me(),
        listAvailableDeliveries(),
        getWallet().catch(() => null),
      ]);
      setCourierName(user?.name ?? user?.phone ?? '');
      setCourierId(user?.id ?? '');
      // Masque les courses que CE livreur a ignorées (choix local persistant)
      // et purge de la liste ignorée celles qui ne sont plus disponibles.
      const ignored = await getIgnoredIds();
      await pruneIgnored(items.map((d) => d.id));
      // L'ordre vient du serveur (plus ancienne prête d'abord, puis la plus
      // proche) : on ne le retouche pas ici.
      setDeliveries(items.filter((d) => !ignored.includes(d.id)));
      // Un échec du solde ne remplace pas une valeur déjà connue.
      if (wallet) setBalance(wallet.balanceXof);
      setLoadError(null);
    } catch (e: any) {
      // Le tableau de bord reste utilisable, mais une liste vide se lirait
      // « aucune course » : l'échec est signalé à sa place.
      setLoadError(unavailable(e));
    } finally {
      setLoading(false);
    }
  }, []);

  /** Tout ce que l'écran affiche : sa propre liste + l'état de service. */
  const reload = useCallback(async () => {
    await Promise.all([load(), refreshService()]);
  }, [load, refreshService]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  // Choix « masquer le solde » mémorisé : un livreur qui le cache en public
  // ne doit pas le voir réapparaître à chaque ouverture.
  useEffect(() => {
    AsyncStorage.getItem(HIDE_BALANCE_KEY)
      .then((v) => setHideBalance(v === '1'))
      .catch(() => {});
  }, []);

  const toggleBalance = () => {
    setHideBalance((prev) => {
      const next = !prev;
      AsyncStorage.setItem(HIDE_BALANCE_KEY, next ? '1' : '0').catch(() => {});
      return next;
    });
  };

  // L'alerte plein écran ne doit pas surgir pendant une livraison ni quand le
  // livreur ne peut de toute façon rien accepter. Un ref évite de réabonner
  // le canal à chaque changement d'état.
  const alertGuard = useRef({ canAlert: false });
  alertGuard.current.canAlert = isFocused && online && !atCapacity && !accepting;
  // Une même course ne doit alerter qu'une fois, même si le serveur la
  // repropose (reconnexion, redispatch).
  const alerted = useRef<Set<string>>(new Set());

  /**
   * Canal temps réel : sans lui, le livreur découvrait les courses en tirant
   * l'écran vers le bas, et laissait donc passer les premières minutes — qui
   * sont exactement celles où la course est encore libre.
   */
  useEffect(() => {
    const unsubscribe = subscribeCourierFeed({
      onDeliveryAvailable: (evt) => {
        void load();
        if (!evt?.deliveryId || !evt?.orderId) return;
        if (!alertGuard.current.canAlert || alerted.current.has(evt.deliveryId)) return;
        alerted.current.add(evt.deliveryId);
        navigation.navigate('AlerteCourse', {
          deliveryId: evt.deliveryId,
          orderId: evt.orderId,
          // Net seulement : les frais bruts surestimaient le gain.
          netEarnings: evt.courierEarningXof,
          tipXof: evt.courierTipXof,
          distanceKm: evt.distanceKm,
        });
      },
      onDeliveryTaken: () => { void load(); },
      onDeliveryCancelled: () => { void reload(); },
    });
    return unsubscribe;
  }, [load, reload, navigation]);

  /**
   * Repli par sondage. Sur mobile le socket meurt en arrière-plan, et certains
   * réseaux le bloquent purement et simplement : un tableau de bord figé sans
   * avertissement coûte des courses. Dès que le canal est confirmé, le
   * sondage s'arrête — inutile de doubler les requêtes.
   */
  useEffect(() => {
    if (live) return;
    const timer = setInterval(() => { void reload(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [live, reload]);

  // Retour au premier plan : l'écran peut avoir plusieurs minutes de retard.
  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') void reload();
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [reload]);

  // Hors service, on RESTE sur cet accueil : l'en-tête passe à la couleur
  // « inactif », la liste des courses est remplacée par un encart, et
  // `alertGuard` (online requis) coupe les alertes de nouvelle course.

  const handleGoOnline = async () => {
    if (switching || online) return;
    setGoingOnline(true);
    try {
      // La position accompagne le passage en ligne : le serveur sait
      // immédiatement dans quelle zone se trouve le livreur, sans attendre
      // le premier ping périodique.
      await ensureLocationPermission();
      await goOnline();
    } catch (e: any) {
      // Le serveur refuse la mise en ligne tant que le dossier de validation
      // n'est pas approuvé, et son message dit où en est le dossier.
      const refused = e instanceof ApiError && e.status === 403;
      Alert.alert(
        refused ? 'Mise en ligne impossible' : 'Disponibilité',
        e?.message ?? "Impossible de mettre à jour votre statut pour le moment.",
        refused
          ? [
              { text: 'Plus tard', style: 'cancel' },
              { text: 'Voir mon dossier', onPress: () => navigation.navigate('StatutDocuments') },
            ]
          : [{ text: 'Compris' }],
      );
    } finally {
      setGoingOnline(false);
    }
  };

  const handleGoOffline = async () => {
    if (switching || !online) return;
    // Une course en cours interdit la pause : il faut la terminer ou
    // l'abandonner. On donne le moyen de le faire, au lieu de constater.
    if (activeDeliveries.length > 0) {
      const target = current ?? activeDeliveries[0];
      Alert.alert(
        'Course en cours',
        'Terminez votre course ou annulez-la avant de vous mettre hors ligne.',
        [
          { text: 'Plus tard', style: 'cancel' },
          {
            text: 'Annuler la course',
            style: 'destructive',
            onPress: () => openAbandon(target),
          },
        ],
      );
      return;
    }
    // Passage direct hors service, sans écran intermédiaire. Le contexte
    // prévient le serveur et arrête le suivi GPS.
    setGoingOffline(true);
    try {
      await goOffline();
    } catch (e: any) {
      Alert.alert('Disponibilité', e?.message ?? 'Impossible de vous mettre hors ligne pour le moment.');
    } finally {
      setGoingOffline(false);
    }
  };

  /**
   * Demande la permission de localisation en expliquant d'abord pourquoi.
   * Une invite système sans contexte se solde souvent par un refus définitif.
   */
  const ensureLocationPermission = async (): Promise<boolean> => {
    if (await hasLocationPermission()) return true;
    return new Promise((resolve) => {
      Alert.alert(
        'Activer la localisation',
        "Malaw utilise votre position pendant que vous êtes en ligne pour vous proposer les courses proches et permettre au client de suivre sa livraison. Le suivi s'arrête dès que vous passez hors ligne.",
        [
          { text: 'Plus tard', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Continuer', onPress: async () => resolve(await requestLocationPermission()) },
        ],
      );
    });
  };

  const ignore = async (d: AvailableDelivery) => {
    // Masque cette course localement pour ce livreur.
    setDeliveries((prev) => prev.filter((x) => x.id !== d.id));
    await ignoreDelivery(d.id).catch(() => {});
  };

  const openDelivery = (d: ActiveDelivery) => {
    selectCourse(d.id);
    navigation.navigate(
      d.status === 'IN_TRANSIT' ? 'EnRouteClient' : 'EnRoutePickup',
      { deliveryId: d.id, orderId: d.order.id },
    );
  };

  const openAbandon = (d: ActiveDelivery) => {
    selectCourse(d.id);
    navigation.navigate('ModalAnnulationCourse', { deliveryId: d.id, orderId: d.order.id });
  };

  const resumeDeliveries = () => {
    if (activeDeliveries.length === 0) return;
    // Une seule course en cours → on l'ouvre directement. Plusieurs → le
    // sélecteur "Mes courses", seul écran qui permet de passer de l'une à
    // l'autre.
    if (activeDeliveries.length === 1) {
      openDelivery(activeDeliveries[0]);
    } else {
      navigation.navigate('MesCourses');
    }
  };

  const cancelActive = () => {
    if (activeDeliveries.length === 0) return;
    if (activeDeliveries.length > 1) {
      // Avec plusieurs courses, c'est au livreur de désigner laquelle il
      // abandonne : on ne choisit pas à sa place.
      navigation.navigate('MesCourses');
      return;
    }
    openAbandon(activeDeliveries[0]);
  };

  const acceptDelivery = async (delivery: AvailableDelivery) => {
    if (!courierId || accepting) return;
    setAcceptingId(delivery.id);
    try {
      await assignDelivery(delivery.id, courierId);
      selectCourse(delivery.id);
      await refreshService();
      navigation.navigate('EnRoutePickup', { deliveryId: delivery.id, orderId: delivery.order.id });
    } catch (e: any) {
      // Course déjà prise par un autre livreur, ou erreur réseau — on
      // rafraîchit la liste plutôt que de laisser une carte obsolète.
      Alert.alert('Course indisponible', e?.message ?? "Cette course n'est plus disponible.");
      void reload();
    } finally {
      setAcceptingId(null);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      {/* En-tête commun ; sa couleur dit l'état de service d'un coup d'œil. */}
      <AppHeader
        tone={online ? 'default' : 'inactive'}
        title={courierName || '…'}
        subtitle={
          <View style={styles.statusRow}>
            <View style={[styles.onlineIndicator, !online && styles.offlineIndicator]} />
            <Text style={[styles.onlineBadgeText, !online && styles.offlineBadgeText]}>
              {online ? 'EN LIGNE' : 'HORS LIGNE'}
            </Text>
          </View>
        }
        right={<HomeHeaderActions tone={online ? 'default' : 'inactive'} />}
      >
        {/* Solde disponible, au-dessus de l'interrupteur. L'œil le remplace
            par des points (en public, au feu rouge…). */}
        <View style={styles.balanceBlock}>
          <TouchableOpacity
            style={styles.balanceTap}
            onPress={() => navigation.navigate('Wallet')}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={
              hideBalance || balance == null
                ? 'Solde disponible, ouvrir le portefeuille'
                : `Solde disponible ${fmt(balance)} francs CFA, ouvrir le portefeuille`
            }
          >
            <Text style={styles.balanceLabel}>Solde disponible</Text>
            <Text style={styles.balanceValue} numberOfLines={1}>
              {hideBalance ? '••••••' : balance == null ? '—' : fmt(balance)}
              <Text style={styles.balanceCurrency}> FCFA</Text>
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.eyeBtn, !online && styles.eyeBtnInactive]}
            onPress={toggleBalance}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={hideBalance ? 'Afficher le solde' : 'Masquer le solde'}
          >
            <EyeIcon hidden={hideBalance} />
          </TouchableOpacity>
        </View>

        {/* Toggle ACTIF / INACTIF — l'un des deux est toujours sélectionné. */}
        <View style={styles.toggleContainer}>
          <View style={styles.toggleTrack}>
            <TouchableOpacity
              style={[styles.toggleBtn, online && styles.toggleBtnActive]}
              onPress={handleGoOnline}
              disabled={switching}
              accessibilityRole="button"
              accessibilityState={{ selected: online, busy: goingOnline }}
            >
              {goingOnline ? (
                <ActivityIndicator color={Colors.greenMid} />
              ) : (
                <>
                  <View style={[styles.toggleDot, { backgroundColor: Colors.success }]} />
                  <Text style={[styles.toggleText, online && styles.toggleTextActive]}>
                    ACTIF
                  </Text>
                </>
              )}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleBtn, !online && styles.toggleBtnOffline]}
              onPress={handleGoOffline}
              disabled={switching}
              accessibilityRole="button"
              accessibilityState={{ selected: !online, busy: goingOffline }}
            >
              {goingOffline ? (
                <ActivityIndicator color={Colors.errorLight} />
              ) : (
                <>
                  <View style={[styles.toggleDot, { backgroundColor: Colors.error }]} />
                  <Text style={[styles.toggleText, !online && styles.toggleTextOffline]}>
                    INACTIF
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </AppHeader>

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, navBarSpace]}
        showsVerticalScrollIndicator={false}
      >
        {/* Bloc "Courses en cours" — imposant, en haut. Gros bouton Reprendre :
            ouvre directement s'il n'y a qu'une course, sinon la liste. */}
        {activeDeliveries.length > 0 ? (
          <View style={styles.activeBlock}>
            <View style={styles.activeBlockHeader}>
              <View style={styles.activeBlockPulse} />
              <Text style={styles.activeBlockTitle}>Courses en cours</Text>
              <View style={styles.activeBlockCount}>
                <Text style={styles.activeBlockCountText}>{activeDeliveries.length}/{MAX_ACTIVE_DELIVERIES}</Text>
              </View>
            </View>
            <Text style={styles.activeBlockSub} numberOfLines={1}>
              {activeDeliveries.length === 1
                ? (activeDeliveries[0].order?.restaurant?.name ?? 'Livraison à terminer')
                : `${activeDeliveries.length} livraisons à terminer`}
            </Text>
            <TouchableOpacity style={styles.resumeBtn} onPress={resumeDeliveries} activeOpacity={0.9}>
              <Text style={styles.resumeBtnText}>Reprendre</Text>
              <Text style={styles.resumeBtnArrow}>→</Text>
            </TouchableOpacity>
            {/* Un livreur bloqué (restaurant fermé, panne) doit pouvoir rendre
                la course : sans ce lien, il gardait un créneau occupé et ne
                pouvait plus se mettre hors ligne. */}
            <TouchableOpacity style={styles.abandonLink} onPress={cancelActive} activeOpacity={0.7}>
              <Text style={styles.abandonLinkText}>
                {activeDeliveries.length > 1 ? 'Annuler une course' : 'Annuler cette course'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Hors service : aucune course n'est proposée ni signalée. On le dit
            à la place de la liste, avec le moyen d'en sortir. */}
        {!online ? (
          <View style={styles.inactiveCard}>
            <Text style={styles.inactiveTitle}>Vous êtes inactif</Text>
            <Text style={styles.inactiveText}>
              Aucune nouvelle course ne vous est proposée et votre position n'est plus suivie.
              Appuyez sur ACTIF pour reprendre le service.
            </Text>
          </View>
        ) : atCapacity ? (
          <View style={styles.capacityCard}>
            <Text style={styles.capacityIcon}>✅</Text>
            <Text style={styles.capacityText}>
              Vous gérez déjà {MAX_ACTIVE_DELIVERIES} courses. Terminez-en une pour en accepter d'autres.
            </Text>
          </View>
        ) : (
        <View style={styles.coursesSection}>
          <View style={styles.coursesSectionHeader}>
            <Text style={styles.coursesSectionTitle}>Courses disponibles ({deliveries.length})</Text>
          </View>
          <Text style={styles.orderHint}>Les plus anciennes prêtes d'abord, puis les plus proches.</Text>

          {/* État du canal, annoncé sans emphase : une liste figée sans
              avertissement fait croire qu'il n'y a plus de courses. */}
          <View style={styles.feedRow}>
            <View style={[styles.feedDot, !live && styles.feedDotOff]} />
            <Text style={styles.feedText}>
              {live ? 'Temps réel' : 'Actualisation toutes les 25 s'}
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator color={Colors.greenMid} style={{ marginVertical: 24 }} />
          ) : loadError ? (
            <LoadError message={loadError} onRetry={() => { setLoading(true); void reload(); }} />
          ) : deliveries.length === 0 ? (
            <View style={styles.emptyCourses}>
              <Text style={styles.emptyCoursesText}>Aucune course disponible pour le moment.</Text>
            </View>
          ) : (
            /* Toutes les courses, dans l'ordre du serveur. */
            deliveries.map((d) => {
              const since = readySince(d.createdAt);
              const isAccepting = acceptingId === d.id;
              return (
                <View key={d.id} style={styles.courseCard}>
                  {since ? (
                    <View style={styles.readyBadge}>
                      <Text style={styles.readyBadgeText}>{since}</Text>
                    </View>
                  ) : null}

                  <View style={styles.routeRow}>
                    <View style={styles.routeInfo}>
                      <View style={styles.routeDot} />
                      <View style={styles.routeLine} />
                      <View style={styles.routeDestDot} />
                    </View>
                    <View style={styles.routeText}>
                      <View style={styles.routeItem}>
                        <Text style={styles.routeItemLabel} numberOfLines={1}>{d.order.restaurant.name}</Text>
                        <Text style={styles.routeItemSub} numberOfLines={1}>{d.order.restaurant.address}</Text>
                      </View>
                      <View style={styles.routeItem}>
                        <Text style={styles.routeItemLabel} numberOfLines={1}>{d.order.customer?.firstName ?? 'Client'}</Text>
                        <Text style={styles.routeItemSub} numberOfLines={2}>{d.order.deliveryAddress.line}</Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.courseStats}>
                    <View style={styles.courseStat}>
                      <Text style={styles.courseStatLabel}>Distance</Text>
                      <Text style={styles.courseStatValue}>
                        {d.distanceKm != null ? `${d.distanceKm} km` : '—'}
                      </Text>
                    </View>
                    <View style={styles.courseStatRight}>
                      <Text style={styles.courseStatLabel}>Votre gain</Text>
                      <Text style={styles.courseStatValueGold}>{fmt(d.courierEarningXof)} FCFA</Text>
                    </View>
                  </View>

                  <View style={styles.courseActions}>
                    <TouchableOpacity
                      style={styles.refuseBtn}
                      onPress={() => ignore(d)}
                      disabled={accepting}
                      accessibilityRole="button"
                      accessibilityLabel={`Ignorer la course de ${d.order.restaurant.name}`}
                    >
                      <View style={styles.refuseDot} />
                      <Text style={styles.refuseText}>Ignorer</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.acceptBtn, accepting && !isAccepting && { opacity: 0.5 }]}
                      onPress={() => acceptDelivery(d)}
                      disabled={accepting}
                      accessibilityRole="button"
                      accessibilityLabel={`Accepter la course de ${d.order.restaurant.name}, gain ${fmt(d.courierEarningXof)} francs CFA`}
                      accessibilityState={{ disabled: accepting, busy: isAccepting }}
                    >
                      {isAccepting ? (
                        <ActivityIndicator color="rgb(19,55,37)" />
                      ) : (
                        <>
                          <View style={styles.acceptDot} />
                          <Text style={styles.acceptText}>Accepter</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </View>
        )}
      </ScrollView>

      <BottomNavBar active="accueil" homeScreen="DashboardEnLigne" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.deepBlack,
  },
  inactiveCard: {
    borderRadius: Radii.xl,
    backgroundColor: 'rgba(101,50,41,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255,180,171,0.35)',
    padding: 20,
    gap: 8,
  },
  inactiveTitle: {
    fontSize: 18,
    color: Colors.errorLight,
    fontFamily: Fonts.manrope.bold,
  },
  inactiveText: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  onlineIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.success,
  },
  offlineIndicator: {
    backgroundColor: Colors.error,
  },
  onlineBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.greenMid,
    fontFamily: 'Manrope_500Medium',
  },
  offlineBadgeText: {
    color: Colors.errorLight,
  },
  toggleContainer: {
    alignItems: 'center',
  },
  toggleTrack: {
    width: 280,
    height: 56,
    borderRadius: 9999,
    backgroundColor: Colors.nearBlack,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 6,
  },
  toggleBtn: {
    flex: 1,
    height: 44,
    borderRadius: 9999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  toggleDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  toggleBtnActive: {
    backgroundColor: Colors.greenMid,
  },
  toggleBtnOffline: {
    backgroundColor: Colors.errorLight,
  },
  toggleTextOffline: {
    color: Colors.inactiveHeader,
  },
  toggleText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.greenMid,
    fontFamily: 'Manrope_500Medium',
  },
  toggleTextActive: {
    color: 'rgb(19,55,37)',
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 32,
    gap: 24,
  },
  activeBlock: {
    backgroundColor: Colors.darkGreen,
    borderRadius: 24,
    padding: 20,
    marginBottom: 20,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.4)',
  },
  activeBlockHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  activeBlockPulse: {
    width: 12, height: 12, borderRadius: 6,
    backgroundColor: Colors.goldLight,
  },
  activeBlockTitle: {
    flex: 1,
    fontSize: 18,
    color: Colors.cream,
    fontFamily: Fonts.epilogue.bold,
  },
  activeBlockCount: {
    backgroundColor: 'rgba(244,189,97,0.2)',
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  activeBlockCountText: {
    fontSize: 13,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.bold,
  },
  activeBlockSub: {
    fontSize: 14,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.medium,
  },
  resumeBtn: {
    height: 56,
    borderRadius: 100,
    backgroundColor: Colors.goldLight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  resumeBtnText: {
    fontSize: 17,
    color: '#13351F',
    fontFamily: Fonts.epilogue.bold,
  },
  resumeBtnArrow: { fontSize: 18, color: '#13351F' },
  abandonLink: {
    alignSelf: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  abandonLinkText: {
    fontSize: 13,
    color: Colors.errorLight,
    fontFamily: Fonts.manrope.semiBold,
    textDecorationLine: 'underline',
  },
  feedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -8,
  },
  feedDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.success,
  },
  feedDotOff: {
    backgroundColor: Colors.dimText,
  },
  feedText: {
    fontSize: 11,
    color: Colors.dimText,
    fontFamily: Fonts.manrope.medium,
    letterSpacing: 0.3,
  },
  capacityCard: {
    backgroundColor: Colors.cardDark,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(169,208,182,0.2)',
    padding: 20,
    alignItems: 'center',
    gap: 8,
    marginBottom: 20,
  },
  capacityIcon: { fontSize: 28 },
  capacityText: {
    fontSize: 14,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.medium,
    textAlign: 'center',
    lineHeight: 20,
  },
  coursesSection: {
    gap: 16,
  },
  coursesSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  coursesSectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.greenLight,
    fontFamily: 'Manrope_500Medium',
  },
  emptyCourses: {
    borderRadius: Radii.xl,
    backgroundColor: Colors.nearBlack,
    borderWidth: 1,
    borderColor: 'rgb(65,72,67)',
    padding: 24,
    alignItems: 'center',
  },
  emptyCoursesText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.muted,
    fontFamily: 'Manrope_500Medium',
    textAlign: 'center',
  },
  courseCard: {
    borderRadius: Radii.xl,
    backgroundColor: Colors.nearBlack,
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.45)',
    padding: 20,
    gap: 14,
  },
  routeInfo: {
    alignItems: 'center',
    gap: 4,
    paddingTop: 4,
  },
  routeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.goldLight,
  },
  routeLine: {
    width: 2,
    height: 40,
    backgroundColor: Colors.goldLight,
    opacity: 0.4,
  },
  routeDestDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: Colors.goldLight,
  },
  routeText: {
    flex: 1,
    gap: 16,
  },
  routeItem: {
    gap: 2,
  },
  routeItemLabel: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.greenLight,
    fontFamily: 'Manrope_500Medium',
  },
  routeItemSub: {
    fontSize: 12,
    fontWeight: '400',
    color: Colors.muted,
    fontFamily: 'Manrope_500Medium',
  },
  courseStats: {
    borderTopWidth: 1,
    borderTopColor: 'rgb(65,72,67)',
    paddingTop: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  courseStat: {
    gap: 4,
  },
  courseStatRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  courseStatLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.muted,
    fontFamily: 'Manrope_500Medium',
  },
  courseStatValue: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.greenLight,
    fontFamily: 'Manrope_500Medium',
  },
  courseStatValueGold: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.goldLight,
    fontFamily: 'Manrope_500Medium',
  },
  courseActions: {
    flexDirection: 'row',
    gap: 16,
  },
  refuseBtn: {
    flex: 1,
    height: 64,
    borderRadius: Radii.sm,
    borderWidth: 2,
    borderColor: 'rgb(255,180,171)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  refuseDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: 'rgb(255,180,171)',
  },
  refuseText: {
    fontSize: 16,
    fontWeight: '700',
    color: 'rgb(255,180,171)',
    fontFamily: 'Manrope_500Medium',
  },
  acceptBtn: {
    flex: 1,
    height: 64,
    borderRadius: Radii.sm,
    backgroundColor: Colors.greenMid,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  acceptDot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: 'rgba(19,55,37,0.4)',
  },
  acceptText: {
    fontSize: 16,
    fontWeight: '900',
    color: 'rgb(19,55,37)',
    fontFamily: 'Manrope_500Medium',
  },
  routeRow: {
    flexDirection: 'row',
    gap: 14,
  },
  readyBadge: {
    alignSelf: 'flex-start',
    borderRadius: 9999,
    backgroundColor: 'rgba(244,189,97,0.15)',
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  readyBadgeText: {
    fontSize: 12,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.bold,
  },
  orderHint: {
    fontSize: 12,
    color: Colors.dimText,
    fontFamily: Fonts.manrope.medium,
    marginTop: -8,
  },
  balanceBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  balanceTap: {
    flex: 1,
    gap: 2,
  },
  balanceLabel: {
    fontSize: 12,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.semiBold,
    letterSpacing: 0.3,
  },
  balanceValue: {
    fontSize: 30,
    color: Colors.cream,
    fontFamily: Fonts.manrope.extraBold,
    letterSpacing: 0.5,
  },
  balanceCurrency: {
    fontSize: 16,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.semiBold,
  },
  eyeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.medGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eyeBtnInactive: {
    backgroundColor: Colors.inactiveSurface,
  },
});

const eye = StyleSheet.create({
  box: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lid: {
    position: 'absolute',
    width: 22,
    height: 13,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.cream,
  },
  pupil: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.cream,
  },
  slash: {
    position: 'absolute',
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: Colors.cream,
    transform: [{ rotate: '-40deg' }],
  },
});
