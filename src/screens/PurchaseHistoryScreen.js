import React, { useCallback, useRef, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { studentApi } from '../services/studentApi';
import { formatPrice } from '../domain/learning.mjs';
import { colors } from '../theme/colors';

export default function PurchaseHistoryScreen({ navigation }) {
  const [items, setItems] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState(''), [next, setNext] = useState(null), [version, setVersion] = useState(0);
  const active = useRef(0), busy = useRef(false);
  const load = async (append = false, generation = active.current) => {
    if (busy.current) return; busy.current = true; setLoading(true); setError('');
    try {
      const result = await studentApi(`/purchases${append && next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
      if (generation !== active.current) return;
      setItems(old => (append ? [...old, ...result.items] : result.items).sort((a, b) => (b.purchasedAt || '').localeCompare(a.purchasedAt || ''))); setNext(result.next);
    } catch (e) { if (generation === active.current) setError(e.message); }
    finally { if (generation === active.current) { busy.current = false; setLoading(false); } }
  };
  useFocusEffect(useCallback(() => { const generation = ++active.current; busy.current = false; load(false, generation); return () => { active.current++; }; }, [version]));
  return <SafeAreaView style={styles.container}><TouchableOpacity style={styles.back} onPress={() => navigation.goBack()}><Text style={styles.backText}>← Back</Text></TouchableOpacity><Text style={styles.heading}>My purchases</Text><Text style={styles.subtitle}>Your course purchases and original access terms.</Text>
    {error ? <TouchableOpacity onPress={() => setVersion(v => v + 1)} style={styles.error}><Text style={styles.errorText}>{error} Tap to retry.</Text></TouchableOpacity> : null}
    <FlatList data={items} keyExtractor={item => item.id} contentContainerStyle={styles.list} refreshing={loading && items.length > 0} onRefresh={() => setVersion(v => v + 1)}
      ListEmptyComponent={loading ? <ActivityIndicator color={colors.primary}/> : <Text style={styles.empty}>No purchases yet. Your course enrollments will appear here.</Text>}
      ListFooterComponent={next ? <TouchableOpacity disabled={loading} style={styles.more} onPress={() => load(true)}><Text style={styles.backText}>{loading ? 'Loading…' : 'Load more'}</Text></TouchableOpacity> : null}
      renderItem={({ item }) => <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('CourseDetails', { courseId: item.courseId })}><View style={styles.row}><Text style={styles.title}>{item.courseTitle}</Text><Text style={styles.price}>{formatPrice(item.pricePaise, item.currency)}</Text></View><Text style={styles.meta}>{item.source === 'free' ? 'Free enrollment' : item.status === 'refunded' ? 'Refunded' : item.status === 'revoked' ? 'Revoked' : item.status === 'completed' ? 'Purchased' : 'Processing'}</Text><Text style={styles.meta}>{item.purchasedAt ? new Date(item.purchasedAt).toLocaleDateString() : 'Date unavailable'}{item.accessDays ? ` · ${item.accessDays} days of access` : ''}</Text><Text style={styles.meta}>Original access ended/ends {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString() : '—'}</Text>{item.orderId && <Text selectable style={styles.reference}>Google Play order: {item.orderId}</Text>}</TouchableOpacity>}/>
  </SafeAreaView>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: colors.background }, back: { padding: 20 }, backText: { color: colors.primary, fontSize: 15 }, heading: { paddingHorizontal: 20, color: colors.textDark, fontSize: 26, fontWeight: 'bold' }, subtitle: { paddingHorizontal: 20, color: colors.textMuted, marginTop: 10, marginBottom: 20, lineHeight: 20 }, list: { padding: 20, paddingBottom: 50 }, card: { backgroundColor: colors.white, padding: 18, borderRadius: 12, marginBottom: 14 }, row: { flexDirection: 'row', gap: 15, justifyContent: 'space-between', marginBottom: 10 }, title: { flex: 1, fontWeight: 'bold', color: colors.textDark, fontSize: 15 }, price: { color: colors.primary, fontWeight: 'bold', fontSize: 15 }, meta: { color: colors.textMuted, fontSize: 12, lineHeight: 21 }, reference: { color: colors.textMuted, fontSize: 11, marginTop: 10 }, empty: { color: colors.textMuted, textAlign: 'center', lineHeight: 22 }, more: { padding: 20, alignItems: 'center' }, error: { margin: 20, padding: 14, borderRadius: 8, backgroundColor: '#FFF0EA' }, errorText: { color: colors.coral, lineHeight: 20 } });
