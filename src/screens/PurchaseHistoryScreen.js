import React, { useCallback, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { studentApi } from '../services/studentApi';
import { formatPrice } from '../domain/learning.mjs';
import { colors } from '../theme/colors';

export default function PurchaseHistoryScreen({ navigation }) {
  const [items, setItems] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [next, setNext] = useState(null);
  const active = useRef(0), busy = useRef(false), nextRef = useRef(null);
  nextRef.current = next;
  const load = useCallback(async (append = false, generation = active.current) => {
    if (busy.current) return; busy.current = true; setLoading(true); setError('');
    try {
      const cursor = append ? nextRef.current : null;
      const result = await studentApi(`/purchases${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (generation !== active.current) return;
      setItems(old => (append ? [...old, ...result.items] : result.items).sort((a, b) => (b.purchasedAt || '').localeCompare(a.purchasedAt || ''))); setNext(result.next);
    } catch (e) { if (generation === active.current) setError(e.message); }
    finally { if (generation === active.current) { busy.current = false; setLoading(false); } }
  }, []);
  useFocusEffect(useCallback(() => { const generation = ++active.current; busy.current = false; load(false, generation); return () => { active.current++; }; }, [load]));
  const refresh = () => { const generation = ++active.current; busy.current = false; load(false, generation); };
  return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.container}>
    <Text style={styles.subtitle}>Your subscription billing cycles and access dates.</Text>
    {error ? <TouchableOpacity onPress={refresh} style={styles.error}><Text style={styles.errorText}>{error} Tap to retry.</Text></TouchableOpacity> : null}
    <FlatList data={items} keyExtractor={item => item.id} contentContainerStyle={styles.list} refreshing={loading && items.length > 0} onRefresh={refresh}
      ListEmptyComponent={loading ? <ActivityIndicator color={colors.primary}/> : <Text style={styles.empty}>No subscription charges yet. Your course access will appear here.</Text>}
      ListFooterComponent={next ? <TouchableOpacity disabled={loading} style={styles.more} onPress={() => load(true)}><Text style={styles.moreText}>{loading ? 'Loading…' : 'Load more'}</Text></TouchableOpacity> : null}
      renderItem={({ item }) => {
        const expMs = item.expiresAt ? Date.parse(item.expiresAt) : NaN;
        const futureExpiry = Number.isFinite(expMs) && expMs > Date.now();
        const statusLabel = item.source === 'free'
          ? 'Free enrollment'
          : item.status === 'refunded'
            ? 'Refunded'
            : item.status === 'revoked'
              ? 'Revoked'
              : item.status === 'expired'
                ? 'Expired'
                : item.status === 'transferred'
                  ? 'Transferred'
                  : item.status === 'completed'
                    ? (item.autoRenewing === false ? 'Cancelled (active until period end)' : 'Monthly subscription')
                    : 'Processing';
        const periodLabel = futureExpiry
          ? (item.autoRenewing === true ? 'Renews on ' : 'Ends on ')
          : 'Period ended ';
        return (
          <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('CourseDetails', { courseId: item.courseId })}>
            <View style={styles.row}><Text style={styles.title}>{item.courseTitle}</Text><Text style={styles.price}>{formatPrice(item.pricePaise, item.currency)}</Text></View>
            <Text style={styles.meta}>{statusLabel}</Text>
            <Text style={styles.meta}>{item.purchasedAt ? new Date(item.purchasedAt).toLocaleDateString() : 'Date unavailable'}</Text>
            <Text style={styles.meta}>{periodLabel}{item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : '—'}</Text>
            {item.orderId && <Text selectable style={styles.reference}>Order reference: {item.orderId}</Text>}
          </TouchableOpacity>
        );
      }}/>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: colors.background }, moreText: { color: colors.primary, fontSize: 15 }, subtitle: { paddingHorizontal: 20, color: colors.textMuted, marginTop: 12, marginBottom: 16, lineHeight: 20 }, list: { padding: 20, paddingBottom: 50 }, card: { backgroundColor: colors.white, padding: 18, borderRadius: 12, marginBottom: 14 }, row: { flexDirection: 'row', gap: 15, justifyContent: 'space-between', marginBottom: 10 }, title: { flex: 1, fontWeight: 'bold', color: colors.textDark, fontSize: 15 }, price: { color: colors.primary, fontWeight: 'bold', fontSize: 15 }, meta: { color: colors.textMuted, fontSize: 12, lineHeight: 21 }, reference: { color: colors.textMuted, fontSize: 12, marginTop: 10 }, empty: { color: colors.textMuted, textAlign: 'center', lineHeight: 22 }, more: { padding: 20, alignItems: 'center' }, error: { margin: 20, padding: 14, borderRadius: 8, backgroundColor: '#FFF0EA' }, errorText: { color: colors.coral, lineHeight: 20 } });
