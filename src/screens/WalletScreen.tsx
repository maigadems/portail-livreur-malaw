import React, { useCallback, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  ScrollView, ActivityIndicator, Modal, RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Colors, Fonts, Radii } from '../constants/theme';
import LoadError, { unavailable } from '../components/ui/LoadError';
import BottomNavBar, { navBarSpace } from '../components/BottomNavBar';
import AppHeader from '../components/AppHeader';
import HomeHeaderActions from '../components/HomeHeaderActions';
import { Alert } from '../components/AppAlert';
import { getActiveDeliveries, ActiveDelivery } from '../api/deliveries';
import {
  getWallet, listEntries, listPayouts,
  Wallet, LedgerEntry, LedgerEntryType, Payout,
  PAYOUT_STATUS_LABELS, PAYOUT_METHOD_LABELS, isSettled,
} from '../api/wallet';

/**
 * Page « Gains » : le relevé du portefeuille, directement.
 *
 * En tête, le solde disponible avec ce qui le compose (entrées − sorties,
 * cumulés par le serveur sur tout l'historique). Dessous, chaque mouvement :
 * les courses livrées en entrées, les retraits en sorties. Toucher une
 * course ouvre son détail — c'est ce qui remplace l'ancienne page
 * « Livraisons ».
 */

const PAGE_SIZE = 25;

type TxFilter = 'Tout' | 'Gains' | 'Retraits';
const FILTERS: TxFilter[] = ['Tout', 'Gains', 'Retraits'];

/** Natures d'écriture derrière chaque filtre. */
const FILTER_TYPES: Record<Exclude<TxFilter, 'Tout'>, LedgerEntryType[]> = {
  Gains: ['DELIVERY_EARNING', 'TIP', 'ORDER_SALE'],
  Retraits: ['WITHDRAWAL', 'WITHDRAWAL_REVERSAL'],
};

const ENTRY_ICONS: Record<LedgerEntryType, string> = {
  DELIVERY_EARNING: '🏍️',
  ORDER_SALE: '🧾',
  PLATFORM_COMMISSION: '🏷️',
  CASH_COLLECTED: '💵',
  WITHDRAWAL: '💳',
  WITHDRAWAL_REVERSAL: '↩️',
  ADJUSTMENT: '⚖️',
  CUSTOMER_REFUND: '↩️',
  TIP: '💝',
  PAYMENT_FEE: '🏷️',
};

/** Une baisse de solde inexpliquée inquiète : on dit d'où vient chaque débit. */
const ENTRY_NOTES: Partial<Record<LedgerEntryType, string>> = {
  DELIVERY_EARNING: 'Gain de la course · voir le détail',
  CASH_COLLECTED: 'Espèces encaissées pour Malaw — à reverser',
  PLATFORM_COMMISSION: 'Commission de la plateforme',
  WITHDRAWAL: 'Retrait demandé',
  WITHDRAWAL_REVERSAL: 'Retrait annulé ou refusé, montant restitué',
  ADJUSTMENT: 'Régularisation',
  TIP: 'Pourboire du client, versé en entier',
  // Débit possible depuis la phase 2.4 : remboursement imputé au livreur par
  // la DAF, déduit du prochain versement (le solde peut devenir négatif).
  CUSTOMER_REFUND: 'Remboursement client retenu — déduit du prochain versement',
};

const fmt = (n: number) => n.toLocaleString('fr-FR');

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  });

export default function WalletScreen() {
  const navigation = useNavigation<any>();
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  // Courses acceptées mais pas encore livrées : leur gain sera crédité à la
  // remise du repas.
  const [upcoming, setUpcoming] = useState<ActiveDelivery[]>([]);
  const [activeFilter, setActiveFilter] = useState<TxFilter>('Tout');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Suivi des demandes de retrait (statut, référence, motif de refus).
  const [payoutsOpen, setPayoutsOpen] = useState(false);
  const [payouts, setPayouts] = useState<Payout[] | null>(null);
  const [payoutsLoading, setPayoutsLoading] = useState(false);

  const load = useCallback(async (isActive: () => boolean) => {
    const [w, page, active] = await Promise.all([
      getWallet(),
      listEntries({ limit: PAGE_SIZE }),
      getActiveDeliveries().catch(() => [] as ActiveDelivery[]),
    ]);
    if (!isActive()) return;
    setWallet(w);
    setEntries(page.items);
    setCursor(page.nextCursor);
    setUpcoming(Array.isArray(active) ? active : []);
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    load(() => active)
      .then(() => { if (active) setLoadError(null); })
      .catch((e: any) => { if (active) setLoadError(unavailable(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [load, reloadKey]));

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    load(() => true)
      .then(() => setLoadError(null))
      .catch((e: any) => setLoadError(unavailable(e)))
      .finally(() => setRefreshing(false));
  }, [load]);

  const loadMore = useCallback(() => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    listEntries({ limit: PAGE_SIZE, cursor })
      .then((res) => {
        setEntries((prev) => [...prev, ...res.items]);
        setCursor(res.nextCursor);
      })
      .catch((e: any) => {
        Alert.alert('Chargement interrompu', e?.message ?? 'Réessayez dans un instant.');
      })
      .finally(() => setLoadingMore(false));
  }, [cursor, loadingMore]);

  const openPayouts = useCallback(() => {
    setPayoutsOpen(true);
    setPayoutsLoading(true);
    listPayouts({ limit: 30 })
      .then((res) => setPayouts(res.items))
      .catch((e: any) => {
        setPayoutsOpen(false);
        Alert.alert('Historique indisponible', e?.message ?? 'Réessayez dans un instant.');
      })
      .finally(() => setPayoutsLoading(false));
  }, []);

  const filtered = activeFilter === 'Tout'
    ? entries
    : entries.filter((e) => FILTER_TYPES[activeFilter].includes(e.type));
  const hasCash = filtered.some((e) => e.type === 'CASH_COLLECTED');

  const known = !loading && !!wallet;
  const hasTotals = known && wallet!.totalInXof != null && wallet!.totalOutXof != null;
  const pending = wallet?.pendingXof ?? 0;
  const pendingCount = wallet?.pendingPayoutCount ?? 0;
  const upcomingXof = upcoming.reduce((t, d) => t + (d.courierEarningXof ?? 0), 0);

  const openEntry = (entry: LedgerEntry) => {
    if (entry.type === 'DELIVERY_EARNING' && entry.deliveryId) {
      navigation.navigate('DetailLivraison', { deliveryId: entry.deliveryId });
    } else if (entry.type === 'WITHDRAWAL' || entry.type === 'WITHDRAWAL_REVERSAL') {
      openPayouts();
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <AppHeader title="Mes gains" right={<HomeHeaderActions />} />

      <ScrollView
        style={styles.scrollArea}
        contentContainerStyle={[styles.scrollContent, navBarSpace]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.goldLight} />
        }
      >
        {loadError ? (
          <LoadError
            message={loadError}
            onRetry={() => { setLoading(true); setReloadKey((k) => k + 1); }}
          />
        ) : null}

        {/* Solde disponible = entrées − sorties. Jamais de 0 tant qu'il n'est
            pas connu : ce serait une fausse information. */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>SOLDE DISPONIBLE</Text>
          <Text style={styles.balanceValue}>{known ? fmt(wallet!.balanceXof) : '—'}</Text>
          <Text style={styles.balanceCurrency}>FCFA</Text>

          {hasTotals ? (
            <View style={styles.flowRow}>
              <View style={styles.flowCell}>
                <Text style={styles.flowLabel}>Entrées</Text>
                <Text style={styles.flowIn}>+{fmt(wallet!.totalInXof!)}</Text>
              </View>
              <Text style={styles.flowOp}>−</Text>
              <View style={styles.flowCell}>
                <Text style={styles.flowLabel}>Sorties</Text>
                <Text style={styles.flowOut}>{fmt(wallet!.totalOutXof!)}</Text>
              </View>
            </View>
          ) : null}

          <TouchableOpacity
            style={styles.withdrawBtn}
            onPress={() => navigation.navigate('Retrait')}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.withdrawBtnText}>Demander un retrait</Text>
          </TouchableOpacity>
        </View>

        {/* Immobilisé par une demande en cours : ni disponible, ni versé. */}
        {pendingCount > 0 && (
          <TouchableOpacity style={styles.infoCard} onPress={openPayouts} activeOpacity={0.85}>
            <Text style={styles.infoIcon}>⏳</Text>
            <View style={styles.infoText}>
              <Text style={styles.infoLabel}>En cours de versement</Text>
              <Text style={styles.infoSub}>
                {pendingCount} demande{pendingCount > 1 ? 's' : ''} · voir le suivi
              </Text>
            </View>
            <Text style={styles.infoAmount}>{fmt(pending)} FCFA</Text>
          </TouchableOpacity>
        )}

        {known && wallet!.batchesEnabled && wallet!.nextBatchAt && (
          <View style={styles.infoCard}>
            <Text style={styles.infoIcon}>📅</Text>
            <View style={styles.infoText}>
              <Text style={styles.infoLabel}>Prochain versement automatique</Text>
              <Text style={styles.infoSub}>
                Le{' '}
                {new Date(wallet!.nextBatchAt).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                {' '}· besoin avant ? Instant Pay ({wallet!.instantPayFeePct ?? 3} %)
              </Text>
            </View>
          </View>
        )}

        {/* Courses en cours : gain connu, crédité à la livraison. */}
        {upcoming.length > 0 && (
          <View style={[styles.infoCard, styles.upcomingCard]}>
            <Text style={styles.infoIcon}>🏍️</Text>
            <View style={styles.infoText}>
              <Text style={[styles.infoLabel, { color: Colors.greenLight }]}>À créditer à la livraison</Text>
              <Text style={styles.infoSub}>
                {upcoming.length} course{upcoming.length > 1 ? 's' : ''} en cours
              </Text>
            </View>
            <Text style={[styles.infoAmount, { color: Colors.greenLight }]}>+{fmt(upcomingXof)} FCFA</Text>
          </View>
        )}

        <View style={styles.listHeader}>
          <Text style={styles.listTitle}>RELEVÉ</Text>
          <TouchableOpacity onPress={() => navigation.navigate('DetailsHebdos')} hitSlop={8}>
            <Text style={styles.listLink}>Par semaine →</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterRow}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f}
              style={[styles.filterPill, activeFilter === f && styles.filterPillActive]}
              onPress={() => setActiveFilter(f)}
              accessibilityRole="button"
              accessibilityState={{ selected: activeFilter === f }}
            >
              <Text style={[styles.filterPillText, activeFilter === f && styles.filterPillTextActive]}>
                {f}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {hasCash && (
          <View style={styles.noticeCard}>
            <Text style={styles.noticeIcon}>💵</Text>
            <Text style={styles.noticeText}>
              Les espèces encaissées auprès des clients appartiennent à Malaw : elles sont
              retirées de votre solde jusqu'à ce que vous les reversiez.
            </Text>
          </View>
        )}

        {loadError ? null : loading ? (
          <ActivityIndicator color={Colors.goldLight} style={{ marginVertical: 32 }} />
        ) : filtered.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyEmoji}>📭</Text>
            <Text style={styles.emptyText}>
              {activeFilter === 'Retraits'
                ? 'Aucun retrait pour le moment.'
                : activeFilter === 'Gains'
                  ? 'Vos courses livrées apparaîtront ici.'
                  : 'Aucun mouvement sur votre portefeuille.'}
            </Text>
          </View>
        ) : (
          <View style={styles.txList}>
            {filtered.map((entry) => {
              const credit = entry.amountXof >= 0;
              const note = ENTRY_NOTES[entry.type];
              const tappable =
                (entry.type === 'DELIVERY_EARNING' && !!entry.deliveryId) ||
                entry.type === 'WITHDRAWAL' ||
                entry.type === 'WITHDRAWAL_REVERSAL';
              return (
                <TouchableOpacity
                  key={entry.id}
                  style={styles.txItem}
                  onPress={() => openEntry(entry)}
                  disabled={!tappable}
                  activeOpacity={0.85}
                  accessibilityRole={tappable ? 'button' : undefined}
                >
                  <View style={styles.txIconBg}>
                    <Text style={styles.txIcon}>{ENTRY_ICONS[entry.type] ?? '•'}</Text>
                  </View>
                  <View style={styles.txInfo}>
                    <Text style={styles.txLabel} numberOfLines={2}>{entry.label}</Text>
                    {!!note && <Text style={styles.txSub}>{note}</Text>}
                    <Text style={styles.txDate}>{fmtDate(entry.createdAt)}</Text>
                  </View>
                  <View style={styles.txRight}>
                    <Text style={[styles.txAmount, { color: credit ? Colors.successDark : Colors.errorLight }]}>
                      {credit ? '+' : '−'}{fmt(Math.abs(entry.amountXof))}
                    </Text>
                    <Text style={styles.txCurrency}>FCFA</Text>
                    <Text style={styles.txBalance}>Solde {fmt(entry.balanceAfterXof)}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {!loading && !loadError && cursor && (
          <TouchableOpacity
            style={styles.moreBtn}
            onPress={loadMore}
            disabled={loadingMore}
            activeOpacity={0.85}
          >
            {loadingMore ? (
              <ActivityIndicator color={Colors.goldLight} size="small" />
            ) : (
              <Text style={styles.moreBtnText}>Charger plus</Text>
            )}
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Suivi des demandes de retrait */}
      <Modal
        visible={payoutsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPayoutsOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Mes demandes de retrait</Text>
              <TouchableOpacity
                onPress={() => setPayoutsOpen(false)}
                style={styles.modalClose}
                accessibilityRole="button"
                accessibilityLabel="Fermer"
              >
                <Text style={styles.modalCloseText}>✕</Text>
              </TouchableOpacity>
            </View>

            {payoutsLoading ? (
              <ActivityIndicator color={Colors.goldLight} style={{ paddingVertical: 32 }} />
            ) : !payouts?.length ? (
              <Text style={styles.emptyText}>Vous n'avez encore demandé aucun retrait.</Text>
            ) : (
              <ScrollView style={styles.modalList} showsVerticalScrollIndicator={false}>
                <View style={{ gap: 8 }}>
                  {payouts.map((p) => (
                    <View key={p.id} style={styles.payoutItem}>
                      <View style={styles.payoutTop}>
                        <Text style={styles.payoutAmount}>{fmt(p.amountXof)} FCFA</Text>
                        <View
                          style={[
                            styles.payoutBadge,
                            isSettled(p.status) && p.status !== 'PAID' && styles.payoutBadgeMuted,
                            p.status === 'PAID' && styles.payoutBadgePaid,
                          ]}
                        >
                          <Text style={styles.payoutBadgeText}>{PAYOUT_STATUS_LABELS[p.status]}</Text>
                        </View>
                      </View>
                      <Text style={styles.payoutMeta}>
                        {PAYOUT_METHOD_LABELS[p.method]} · {p.destination}
                      </Text>
                      <Text style={styles.payoutMeta}>
                        Demandé le {fmtDate(p.createdAt)}
                        {p.paidAt ? ` · versé le ${fmtDate(p.paidAt)}` : ''}
                      </Text>
                      {p.feeXof > 0 && (
                        <Text style={styles.payoutMeta}>
                          Frais {fmt(p.feeXof)} FCFA · net {fmt(p.netXof)} FCFA
                        </Text>
                      )}
                      {!!p.reference && <Text style={styles.payoutMeta}>Référence {p.reference}</Text>}
                      {!!p.rejectionReason && <Text style={styles.payoutReason}>{p.rejectionReason}</Text>}
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <BottomNavBar active="gains" />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.deepBlack },
  scrollArea: { flex: 1 },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
    gap: 16,
  },
  balanceCard: {
    borderRadius: Radii.xxl,
    backgroundColor: Colors.darkGreen,
    padding: 24,
    gap: 4,
    alignItems: 'center',
  },
  balanceLabel: {
    fontSize: 11,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.bold,
    letterSpacing: 1.5,
  },
  balanceValue: {
    fontSize: 46,
    lineHeight: 54,
    color: Colors.cream,
    fontFamily: Fonts.manrope.extraBold,
  },
  balanceCurrency: {
    fontSize: 16,
    color: Colors.greenMid,
    fontFamily: Fonts.manrope.semiBold,
    marginTop: -4,
  },
  flowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginTop: 12,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.1)',
    alignSelf: 'stretch',
  },
  flowCell: { alignItems: 'center', gap: 2, flex: 1 },
  flowLabel: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
  },
  flowIn: {
    fontSize: 17,
    color: Colors.successDark,
    fontFamily: Fonts.manrope.extraBold,
  },
  flowOut: {
    fontSize: 17,
    color: Colors.errorLight,
    fontFamily: Fonts.manrope.extraBold,
  },
  flowOp: {
    fontSize: 20,
    color: Colors.muted,
    fontFamily: Fonts.manrope.bold,
  },
  withdrawBtn: {
    alignSelf: 'stretch',
    height: 50,
    borderRadius: Radii.md,
    backgroundColor: Colors.goldLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  withdrawBtnText: {
    fontSize: 15,
    color: '#13351F',
    fontFamily: Fonts.manrope.bold,
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: Radii.md,
    backgroundColor: 'rgba(244,189,97,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.2)',
    padding: 14,
  },
  upcomingCard: { backgroundColor: 'rgba(169,208,182,0.08)', borderColor: 'rgba(169,208,182,0.25)' },
  infoIcon: { fontSize: 22 },
  infoText: { flex: 1, gap: 2 },
  infoLabel: {
    fontSize: 14,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.bold,
  },
  infoSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
  },
  infoAmount: {
    fontSize: 15,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.extraBold,
  },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  listTitle: {
    fontSize: 11,
    color: Colors.muted,
    fontFamily: Fonts.manrope.extraBold,
    letterSpacing: 1,
  },
  listLink: {
    fontSize: 13,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.bold,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterPill: {
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: Colors.cardDark,
    borderWidth: 1,
    borderColor: 'rgba(65,72,67,0.4)',
  },
  filterPillActive: {
    backgroundColor: Colors.goldLight,
    borderColor: Colors.goldLight,
  },
  filterPillText: {
    fontSize: 14,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
  },
  filterPillTextActive: {
    color: 'rgb(67,44,0)',
    fontFamily: Fonts.manrope.bold,
  },
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    borderRadius: Radii.md,
    backgroundColor: 'rgba(244,189,97,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.2)',
    padding: 14,
  },
  noticeIcon: { fontSize: 20 },
  noticeText: {
    flex: 1,
    fontSize: 12,
    color: Colors.cream,
    fontFamily: Fonts.manrope.medium,
    lineHeight: 18,
  },
  txList: { gap: 8 },
  txItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: Radii.md,
    backgroundColor: Colors.cardDark,
    borderWidth: 1,
    borderColor: 'rgba(65,72,67,0.3)',
    padding: 14,
  },
  txIconBg: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.darkCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txIcon: { fontSize: 20 },
  txInfo: { flex: 1, gap: 2 },
  txLabel: {
    fontSize: 14,
    color: Colors.greenLight,
    fontFamily: Fonts.manrope.bold,
  },
  txSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.manrope.regular,
  },
  txDate: {
    fontSize: 11,
    color: Colors.dimText,
    fontFamily: Fonts.manrope.regular,
  },
  txRight: { alignItems: 'flex-end' },
  txAmount: {
    fontSize: 15,
    fontFamily: Fonts.manrope.extraBold,
  },
  txCurrency: {
    fontSize: 11,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
  },
  txBalance: {
    fontSize: 10,
    color: Colors.dimText,
    fontFamily: Fonts.manrope.regular,
    marginTop: 2,
  },
  moreBtn: {
    height: 52,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: 'rgba(244,189,97,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreBtnText: {
    fontSize: 14,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.bold,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  emptyEmoji: { fontSize: 44 },
  emptyText: {
    fontSize: 14,
    color: Colors.muted,
    fontFamily: Fonts.manrope.medium,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    maxHeight: '82%',
    backgroundColor: Colors.cardDark,
    borderTopLeftRadius: Radii.xxl,
    borderTopRightRadius: Radii.xxl,
    padding: 24,
    gap: 16,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  modalTitle: {
    fontSize: 18,
    color: Colors.greenLight,
    fontFamily: Fonts.manrope.extraBold,
  },
  modalClose: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(169,208,182,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseText: { fontSize: 16, color: Colors.gold, fontWeight: '700' },
  modalList: { flexGrow: 0 },
  payoutItem: {
    borderRadius: Radii.md,
    backgroundColor: Colors.darkCard,
    borderWidth: 1,
    borderColor: 'rgba(65,72,67,0.4)',
    padding: 14,
    gap: 4,
  },
  payoutTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  payoutAmount: {
    fontSize: 18,
    color: Colors.goldLight,
    fontFamily: Fonts.manrope.extraBold,
  },
  payoutBadge: {
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: 'rgba(244,189,97,0.15)',
  },
  payoutBadgeMuted: { backgroundColor: 'rgba(255,180,171,0.15)' },
  payoutBadgePaid: { backgroundColor: 'rgba(39,174,96,0.2)' },
  payoutBadgeText: {
    fontSize: 11,
    color: Colors.cream,
    fontFamily: Fonts.manrope.bold,
  },
  payoutMeta: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.manrope.regular,
  },
  payoutReason: {
    fontSize: 12,
    color: Colors.errorLight,
    fontFamily: Fonts.manrope.semiBold,
    marginTop: 2,
  },
});
