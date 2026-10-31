# Audit UX : app livreur Malaw

> 31 octobre 2026. C'est la même passe que celle de l'app client (`portail-client/UX_AUDIT.md` §10), appliquée à l'app livreur après la Phase 2 de `AUDIT.md`.
>
> **Limite de l'audit : rien n'a été exécuté.** L'app n'a pas été lancée sur un téléphone, à ta demande. Les constats viennent de la lecture du code, et la géométrie des boutons est calculée à partir des styles.

**Vérifié** :
- `npx tsc --noEmit` sans erreur ;
- `npm run lint` sans erreur (44 avertissements, autant qu'avant) ;
- `npm test` 37 sur 37, dont 7 nouveaux dans `src/navigation/__tests__/goHome.test.ts` ;
- bundle Android (`expo export --platform android`) OK.

**Impact API** : aucun. Aucune route n'a été modifiée.

## Constats et corrections

| # | Gravité | Problème (preuve avant correction) | Impact livreur | Statut |
|---|---|---|---|---|
| L1 | **Bloquant** | Fin de course et sorties d'incident : `navigation.replace('DashboardEnLigne')` ne remplace que l'écran du dessus. Concerne `ConfirmationLivraisonScreen`, `ModalAnnulationCourseScreen`, `ProblemePickupScreen`, `ClientIntrouvableScreen`, `PauseScreen` et les deux tableaux de bord | Un tableau de bord de plus reste monté **à chaque course**. Chacun garde son abonnement temps réel, son sondage de 30 s quand le canal est coupé, et son écouteur de retour au premier plan (`DashboardEnLigneScreen.tsx:100-139`). Après une journée de service sur un Android d'entrée de gamme : requêtes en double, batterie et mémoire. Après une annulation (fenêtre posée sur l'écran de course), l'écran de la **course rendue** reste dessous, et le retour Android y ramène | **Résolu** `5fd5c37` : `navigation/goHome.ts` remplace toute la pile |
| L2 | Majeur | Session expirée en pleine course : reconnexion → tableau de bord | Le livreur doit retrouver sa course (bandeau « Reprendre ») au moment où le client l'attend | **Résolu** `5fd5c37` : même livreur → retour sur l'écran quitté. Autre compte ou dossier non validé → écran d'accueil habituel |
| L3 | Majeur | 24 boutons retour sans nom pour le lecteur d'écran. Plusieurs font 34 × 28 px (`EnRoutePickup`, `EnRouteClient`, `PickupConfirme`, `Historique`, `Profil`) | Retour manqué au pouce, souvent en roulant ou avec des gants. TalkBack annonce seulement « bouton » | **Résolu** `5fd5c37` : « Retour », zone de tap élargie de 8 px de chaque côté |
| L4 | Mineur | `BottomNavBar` : ni rôle ni état pour le lecteur d'écran, zone de tap réduite à l'icône et au libellé | L'onglet actif n'est pas annoncé | **Résolu** `5fd5c37` |
| L5 | Mineur | Tableau de bord hors ligne : icône de menu (☰) dessinée, sans action | Le livreur appuie dessus, et rien ne se passe | **Résolu** `5fd5c37` : retirée |
| L6 | Mineur | « Offres & promotions » dans les Paramètres, et type de notification « promo » | Une promesse de primes qui n'existent pas | **Résolu** `b45eab2` (même décision que pour l'app client) |

## Décisions prises sans toi (modifiables)

- **Reprise après expiration** : seulement pour le même livreur, et seulement si son dossier mène au tableau de bord. Un dossier passé « en examen » entre-temps l'envoie sur son écran de dossier.
- **« Passer à la course suivante »** ouvre `Mes courses` au-dessus d'un tableau de bord neuf : le retour mène au tableau de bord, jamais à la course livrée.
- **Le réglage `promoOptIn` reste dans le type `Settings`** : le serveur le renvoie toujours, seul l'interrupteur a disparu.

## Vérifié sans défaut

- Connexion : `SaisirPinScreen` remplaçait déjà toute la pile, donc pas de retour possible vers la connexion (le défaut de l'app client n'existe pas ici).
- Aucun calque transparent ne capte les appuis : les décors portent tous `pointerEvents="none"`.
- `TopAppBar` (bouton retour dessiné comme un menu) n'est utilisé par aucun écran, donc aucun impact. À supprimer lors d'un nettoyage.

## Reste à trancher par toi

Rien de bloquant. Valeurs déjà reportées dans `AUDIT.md` : numéro de support, adresses des CGU, URL de production, compte EAS.

## Parcours à retester sur un vrai téléphone

1. **Trois courses d'affilée** : livrer, « Retour au tableau de bord », recommencer. Ensuite, appuyer sur retour depuis le tableau de bord : l'app se ferme, aucun autre tableau de bord n'apparaît.
2. **Annuler une course** depuis « En route vers le restaurant », puis « OK » et retour Android : l'app se ferme, elle ne revient pas sur la course rendue.
3. **Problème au restaurant** et **Client introuvable** : même vérification.
4. **Deux courses en cours**, livrer la première, « Passer à la course suivante » : la liste s'ouvre ; retour → tableau de bord.
5. **Pause** puis « Reprendre » ou « Rester hors ligne » : une seule page de tableau de bord derrière.
6. **Session expirée en course** (révoquer les jetons côté serveur) : se reconnecter avec le même numéro ramène sur l'écran de la course. Avec un autre numéro, sur le tableau de bord.
7. **TalkBack activé** : chaque bouton retour est annoncé « Retour », et l'onglet actif est annoncé comme sélectionné.
8. **Paramètres** : plus d'« Offres & promotions ».
