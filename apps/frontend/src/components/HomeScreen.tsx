import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Image,
  useWindowDimensions
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { colors, fontStack, radii } from '../theme/colors';
import { DESKTOP_MIN_WIDTH, TABLET_MIN_WIDTH, isCompactWidth } from '../theme/breakpoints';
import { FavoriteItem, MediaType, WatchHistoryItem } from '../types';
import { ContinueWatchingRow } from './ContinueWatchingRow';
import { NewContentItem, matchesNewContentItem } from '../services/NewContentService';

interface HomeScreenProps {
  vod: any[];
  series: any[];
  newContent: NewContentItem[];
  history: WatchHistoryItem[];
  favorites: FavoriteItem[];
  loading?: boolean;
  onPressItem: (item: any, type: MediaType, initialSeekTime?: number) => void;
  onToggleFavorite: (item: any) => void;
  onPressHistoryItem?: (item: WatchHistoryItem) => void;
  onRemoveHistoryItem?: (id: string) => void;
  onNavigate: (tab: 'live' | 'vod' | 'series' | 'favorites') => void;
}

type HeroSource =
  | { kind: 'history'; item: WatchHistoryItem }
  | { kind: 'vod'; item: any }
  | { kind: 'series'; item: any };

export const HomeScreen: React.FC<HomeScreenProps> = ({
  vod,
  series,
  newContent = [],
  history,
  favorites,
  loading = false,
  onPressItem,
  onToggleFavorite,
  onPressHistoryItem,
  onRemoveHistoryItem,
  onNavigate
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= DESKTOP_MIN_WIDTH;
  const isTablet = width >= TABLET_MIN_WIDTH && !isDesktop;
  const sectionTitleSize = isDesktop ? 24 : isTablet ? 22 : 20;

  // --- Hero cinematografico: primo contenuto con locandina ---
  // Priorità: primo elemento della cronologia (con locandina), poi
  // primo film VOD, poi prima serie. Senza locandina non c'è hero e
  // resta l'intestazione "LA TUA LIBRERIA / Home".
  const hero: HeroSource | null = (() => {
    if (onPressHistoryItem) {
      const firstHistory = history.find((entry) => entry?.poster);
      if (firstHistory) return { kind: 'history', item: firstHistory };
    }
    const firstVod = vod.find((item) => item?.stream_icon || item?.cover);
    if (firstVod) return { kind: 'vod', item: firstVod };
    const firstSeries = series.find((item) => item?.stream_icon || item?.cover);
    if (firstSeries) return { kind: 'series', item: firstSeries };
    return null;
  })();

  const heroPoster = hero
    ? hero.kind === 'history'
      ? hero.item.poster
      : hero.item.stream_icon || hero.item.cover
    : null;
  // Per la cronologia i metadati (anno, genere, descrizione) vivono
  // nell'oggetto originale salvato in rawItem.
  const heroRaw: any = hero
    ? hero.kind === 'history'
      ? hero.item.rawItem || {}
      : hero.item
    : {};
  const heroType: MediaType | null = hero
    ? hero.kind === 'history'
      ? hero.item.type
      : hero.kind
    : null;
  const heroTitle = hero
    ? hero.item.title || heroRaw.name || heroRaw.title || 'Senza titolo'
    : '';
  const heroYear = heroRaw.year || heroRaw.releaseDate
    ? String(heroRaw.year || heroRaw.releaseDate).slice(0, 4)
    : '';
  const heroGenre = heroRaw.genre || heroRaw.category_name || '';
  const heroPlot = heroRaw.plot || heroRaw.overview || heroRaw.description || '';
  const heroKickerLabel = heroType === 'series' ? 'SERIE TV' : 'FILM';
  const heroKicker = heroYear ? `${heroKickerLabel} • ${heroYear}` : heroKickerLabel;
  const heroMeta = [heroYear, heroGenre].filter(Boolean).join(' • ');
  const heroHeight = isDesktop ? 520 : isTablet ? 460 : 420;
  const heroPadding = isDesktop ? 32 : isTablet ? 24 : 20;
  const heroTitleSize = isDesktop ? 44 : isTablet ? 34 : 30;

  const renderHero = () => {
    if (!hero || !heroPoster || !heroType) return null;
    const isHistory = hero.kind === 'history';
    const isSeries = hero.kind === 'series';
    const primaryLabel = isHistory ? 'Riprendi' : isSeries ? 'Vedi dettagli' : 'Riproduci';
    const primaryIcon = isSeries ? 'information-circle-outline' : 'play';
    const showMoreInfo = !isSeries;
    return (
      <View style={[styles.hero, { height: heroHeight }]} testID="home-hero">
        <Image source={{ uri: heroPoster }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        <LinearGradient
          colors={[
            'rgba(0, 0, 0, 0.45)',
            'rgba(0, 0, 0, 0)',
            'rgba(0, 0, 0, 0.45)',
            colors.background
          ]}
          locations={[0, 0.3, 0.65, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
        <View style={[styles.heroContent, { paddingHorizontal: heroPadding }]}>
          <Text style={styles.heroKicker}>{heroKicker}</Text>
          <Text style={[styles.heroTitle, { fontSize: heroTitleSize, lineHeight: Math.round(heroTitleSize * 1.08) }]} numberOfLines={2}>
            {heroTitle}
          </Text>
          {!!heroMeta && (
            <Text style={styles.heroMeta}>{heroMeta}</Text>
          )}
          {!!heroPlot && (
            <Text style={styles.heroPlot} numberOfLines={3}>
              {heroPlot}
            </Text>
          )}
          <View style={styles.heroActions}>
            <TouchableOpacity
              style={styles.heroPrimaryButton}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${primaryLabel} ${heroTitle}`}
              onPress={() => {
                if (isHistory) {
                  onPressHistoryItem?.(hero.item);
                } else if (isSeries) {
                  onPressItem(hero.item, 'series');
                } else {
                  onPressItem(hero.item, 'vod', 0);
                }
              }}
            >
              <Ionicons name={primaryIcon} size={18} color={colors.onPrimary} />
              <Text style={styles.heroPrimaryText}>{primaryLabel}</Text>
            </TouchableOpacity>
            {showMoreInfo && (
              <TouchableOpacity
                style={styles.heroSecondaryButton}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Più info su ${heroTitle}`}
                onPress={() => onPressItem(hero.item, heroType)}
              >
                <Ionicons name="information-circle-outline" size={18} color={colors.textPrimary} />
                <Text style={styles.heroSecondaryText}>Più info</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    );
  };

  const renderPoster = (item: any, type: MediaType, index: number) => {
    const poster = item?.stream_icon || item?.cover;
    const title = item?.name || item?.title || 'Senza titolo';
    const itemId = String(item?.stream_id || item?.series_id || item?.id || '');
    const isFavorite = favorites.some((favorite) => String(favorite.streamId) === itemId);
    return (
      <TouchableOpacity
        key={`${type}_${item?.stream_id || item?.series_id || index}`}
        style={[styles.posterCard, { width: isCompactWidth(width) ? 116 : 142 }]}
        activeOpacity={0.82}
        onPress={() => onPressItem(item, type)}
      >
        <View style={styles.posterFrame}>
          {poster ? (
            <Image source={{ uri: poster }} style={styles.poster} resizeMode="cover" />
          ) : (
            <View style={styles.posterFallback}>
              <Ionicons name={type === 'series' ? 'albums-outline' : 'film-outline'} size={30} color={colors.textMuted} />
            </View>
          )}
          {item?.rating || item?.rating_5based ? (
            <View style={styles.rating}>
              <Ionicons name="star" size={10} color={colors.accentAmber} />
              <Text style={styles.ratingText}>{String(item.rating || item.rating_5based).slice(0, 3)}</Text>
            </View>
          ) : null}
          <TouchableOpacity
            style={styles.favoriteButton}
            accessibilityRole="button"
            accessibilityLabel={isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
            onPress={(event) => {
              // @ts-ignore - React Native Web exposes stopPropagation on the event.
              event?.stopPropagation?.();
              onToggleFavorite({ ...item, type });
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name={isFavorite ? 'star' : 'star-outline'} size={16} color={isFavorite ? colors.accentAmber : colors.textPrimary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.posterTitle} numberOfLines={2}>{title}</Text>
        {!!(item?.year || item?.releaseDate) && (
          <Text style={styles.posterYear}>{String(item.year || item.releaseDate).slice(0, 4)}</Text>
        )}
      </TouchableOpacity>
    );
  };

  const renderSection = (title: string, icon: keyof typeof Ionicons.glyphMap, items: any[], type: MediaType, destination: 'vod' | 'series') => {
    if (!items?.length) return null;
    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <Ionicons name={icon} size={19} color={colors.primary} />
            <Text style={[styles.sectionTitle, { fontSize: sectionTitleSize }]}>{title}</Text>
          </View>
          <TouchableOpacity onPress={() => onNavigate(destination)} style={styles.seeAll}>
            <Text style={styles.seeAllText}>Vedi tutti</Text>
            <Ionicons name="chevron-forward" size={15} color={colors.primary} />
          </TouchableOpacity>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posterList}>
          {items.slice(0, 18).map((item, index) => renderPoster(item, type, index))}
        </ScrollView>
      </View>
    );
  };

  const renderNewContentSection = () => {
    const sortedItems = [...newContent]
      .sort((a, b) => b.detectedAt - a.detectedAt)
      .slice(0, 18);

    if (sortedItems.length === 0) return null;

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <View style={styles.sectionTitleWrap}>
            <Ionicons name="sparkles" size={19} color={colors.primary} />
            <Text style={[styles.sectionTitle, { fontSize: sectionTitleSize }]}>Novità</Text>
          </View>
          <Text style={styles.newContentSubtitle}>Ultimi 30 giorni</Text>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posterList}>
          {sortedItems.map((entry, index) => {
            const catalog = entry.type === 'vod' ? vod : series;
            const item = catalog.find(candidate =>
              matchesNewContentItem(entry, candidate)
            );

            if (!item) return null;

            const itemId = String(item.stream_id || item.series_id || item.id || '');
            const isFavorite = favorites.some(
              favorite => String(favorite.streamId) === itemId
            );
            const poster = item.stream_icon || item.cover || entry.poster;
            const detectedDate = new Date(entry.detectedAt).toLocaleDateString('it-IT', {
              day: '2-digit',
              month: '2-digit'
            });

            return (
              <TouchableOpacity
                key={`new_${entry.type}_${entry.id}`}
                style={[styles.posterCard, { width: isCompactWidth(width) ? 116 : 142 }]}
                activeOpacity={0.82}
                onPress={() => onPressItem(item, entry.type)}
              >
                <View style={styles.posterFrame}>
                  {poster ? (
                    <Image source={{ uri: poster }} style={styles.poster} resizeMode="cover" />
                  ) : (
                    <View style={styles.posterFallback}>
                      <Ionicons
                        name={entry.type === 'series' ? 'albums-outline' : 'film-outline'}
                        size={30}
                        color={colors.textMuted}
                      />
                    </View>
                  )}

                  <View style={styles.newBadge}>
                    <Text style={styles.newBadgeText}>NUOVO</Text>
                  </View>

                  {item.rating || item.rating_5based ? (
                    <View style={styles.rating}>
                      <Ionicons name="star" size={10} color={colors.accentAmber} />
                      <Text style={styles.ratingText}>
                        {String(item.rating || item.rating_5based).slice(0, 3)}
                      </Text>
                    </View>
                  ) : null}

                  <TouchableOpacity
                    style={styles.favoriteButton}
                    accessibilityRole="button"
                    accessibilityLabel={isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}
                    onPress={(event) => {
                      // @ts-ignore - React Native Web exposes stopPropagation on the event.
                      event?.stopPropagation?.();
                      onToggleFavorite({ ...item, type: entry.type });
                    }}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons
                      name={isFavorite ? 'star' : 'star-outline'}
                      size={16}
                      color={isFavorite ? colors.accentAmber : colors.textPrimary}
                    />
                  </TouchableOpacity>
                </View>

                <Text style={styles.posterTitle} numberOfLines={2}>
                  {entry.title}
                </Text>
                <Text style={styles.newDate}>
                  Aggiunto il {detectedDate}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {hero ? (
        renderHero()
      ) : (
        <View style={styles.welcomeRow}>
          <View>
            <Text style={styles.eyebrow}>LA TUA LIBRERIA</Text>
            <Text style={styles.pageTitle}>Home</Text>
          </View>
        </View>
      )}

      {history.length > 0 && onPressHistoryItem && onRemoveHistoryItem && (
        <ContinueWatchingRow
          history={history.slice(0, 12)}
          onPressItem={onPressHistoryItem}
          onRemoveItem={onRemoveHistoryItem}
        />
      )}

      {renderNewContentSection()}

      {renderSection('Film', 'film-outline', vod, 'vod', 'vod')}
      {renderSection('Serie TV', 'albums-outline', series, 'series', 'series')}

      {!loading && vod.length === 0 && series.length === 0 && history.length === 0 && (
        <View style={styles.empty}>
          <Ionicons name="library-outline" size={38} color={colors.textMuted} />
          <Text style={styles.emptyTitle}>La tua Home è pronta</Text>
          <Text style={styles.emptyText}>Quando il catalogo sarà disponibile, troverai qui film, serie e contenuti da riprendere.</Text>
          <TouchableOpacity style={styles.emptyButton} onPress={() => onNavigate('live')}>
            <Text style={styles.emptyButtonText}>Vai alla TV in diretta</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingBottom: 36 },
  welcomeRow: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 14 },
  eyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 2, fontFamily: fontStack },
  pageTitle: { color: colors.textPrimary, fontSize: 28, fontWeight: '800', marginTop: 3, fontFamily: fontStack },
  hero: { width: '100%', position: 'relative', overflow: 'hidden', backgroundColor: colors.backgroundSecondary },
  heroContent: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingBottom: 28, gap: 8 },
  heroKicker: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', letterSpacing: 2, fontFamily: fontStack },
  heroTitle: { color: colors.textPrimary, fontWeight: '800', letterSpacing: -0.5, fontFamily: fontStack },
  heroMeta: { color: colors.textSecondary, fontSize: 13, fontFamily: fontStack },
  heroPlot: { color: colors.textSecondary, fontSize: 15, lineHeight: 21, maxWidth: 520, fontFamily: fontStack },
  heroActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, flexWrap: 'wrap' },
  heroPrimaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, backgroundColor: colors.primary, borderRadius: radii.pill, paddingHorizontal: 20 },
  heroPrimaryText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700', fontFamily: fontStack },
  heroSecondaryButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, backgroundColor: colors.glassButton, borderWidth: 1, borderColor: colors.borderHighlight, borderRadius: radii.pill, paddingHorizontal: 20 },
  heroSecondaryText: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', fontFamily: fontStack },
  section: { marginBottom: 28 },
  sectionHeader: { paddingHorizontal: 18, marginBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  sectionTitle: { color: colors.textPrimary, fontWeight: '700', fontFamily: fontStack },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  seeAllText: { color: colors.primary, fontSize: 12, fontWeight: '700', fontFamily: fontStack },
  posterList: { paddingHorizontal: 16, gap: 12 },
  posterCard: { marginRight: 1 },
  posterFrame: { aspectRatio: 2 / 3, borderRadius: radii.md, overflow: 'hidden', backgroundColor: colors.surface, position: 'relative', borderWidth: 1, borderColor: colors.border },
  poster: { width: '100%', height: '100%' },
  posterFallback: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  rating: { position: 'absolute', top: 7, right: 7, backgroundColor: 'rgba(0,0,0,0.8)', paddingHorizontal: 6, paddingVertical: 4, borderRadius: 5, flexDirection: 'row', alignItems: 'center', gap: 3 },
  ratingText: { color: colors.textPrimary, fontSize: 10, fontWeight: '700' },
  favoriteButton: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.72)', alignItems: 'center', justifyContent: 'center' },
  posterTitle: { color: colors.textPrimary, fontSize: 12, lineHeight: 17, fontWeight: '600', marginTop: 8, fontFamily: fontStack },
  posterYear: { color: colors.textMuted, fontSize: 10, marginTop: 2, fontFamily: fontStack },
  newBadge: { position: 'absolute', top: 7, left: 7, backgroundColor: colors.primary, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 5 },
  newBadgeText: { color: colors.onPrimary, fontSize: 9, fontWeight: '900', letterSpacing: 0.5 },
  newDate: { color: colors.textMuted, fontSize: 10, marginTop: 3, fontFamily: fontStack },
  newContentSubtitle: { color: colors.textMuted, fontSize: 11, fontWeight: '600', fontFamily: fontStack },
  empty: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, paddingVertical: 48 },
  emptyTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 12, fontFamily: fontStack },
  emptyText: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19, marginTop: 7, maxWidth: 360, fontFamily: fontStack },
  emptyButton: { marginTop: 18, backgroundColor: colors.primary, borderRadius: radii.pill, paddingHorizontal: 16, paddingVertical: 11 },
  emptyButtonText: { color: colors.onPrimary, fontSize: 12, fontWeight: '800', fontFamily: fontStack }
});
