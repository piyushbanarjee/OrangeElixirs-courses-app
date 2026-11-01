import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { collection, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { studentApi } from '../services/studentApi';
import { completedProgress, remainingAccess, formatPrice } from '../domain/learning.mjs';
import { colors } from '../theme/colors';

export default function CoursesScreen({ navigation }) {
  const [courses, setCourses] = useState([]), [progress, setProgress] = useState({}), [tab, setTab] = useState('catalog');
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [next, setNext] = useState(null), [clockOffset, setClockOffset] = useState(0);
  const [version, setVersion] = useState(0), [tick, setTick] = useState(Date.now());
  const busy = useRef(false), generation = useRef(0), alive = useRef(false);
  const load = async (append = false, current = generation.current) => {
    if (busy.current) return; busy.current = true; setLoading(true); setError('');
    try {
      const result = await studentApi(`/${tab === 'catalog' ? 'catalog' : 'my-courses'}${append && next ? `?cursor=${encodeURIComponent(next)}` : ''}`);
      if (!alive.current || current !== generation.current) return;
      setCourses(old => append ? [...new Map([...old, ...result.items].map(c => [c.id, c])).values()] : result.items);
      setNext(result.next); setClockOffset(Date.parse(result.serverNow) - Date.now());
    } catch (e) { if (alive.current && current === generation.current) setError(e.message); }
    finally { if (alive.current && current === generation.current) { busy.current = false; setLoading(false); } }
  };
  useFocusEffect(useCallback(() => {
    alive.current = true; const current = ++generation.current; busy.current = false; setCourses([]); setNext(null); load(false, current);
    const uid = auth.currentUser?.uid;
    const stop = uid ? onSnapshot(collection(db, 'users', uid, 'user_progress'), snapshot => {
      if (current !== generation.current) return;
      setProgress(Object.fromEntries(snapshot.docs.map(d => [d.id, d.data().completedModuleIds || []])));
    }, () => { if (current === generation.current) setError('Could not refresh learning progress. Pull down to retry.'); }) : () => {};
    const timer = setInterval(() => setTick(Date.now()), 60000);
    return () => { alive.current = false; generation.current++; stop(); clearInterval(timer); };
  }, [tab, version]));
  return <SafeAreaView style={styles.container}>
    <View style={styles.header}><Text style={styles.headerTitle}>Orange Elixirs Academy</Text><Text style={styles.headerSubtitle}>Simple daily lectures to become a personal finance master!</Text></View>
    <View style={styles.tabs}>{[['catalog', 'All courses'], ['learning', 'My learning']].map(([key, label]) => <TouchableOpacity key={key} style={[styles.tab, tab === key && styles.selectedTab]} onPress={() => setTab(key)}><Text style={[styles.tabText, tab === key && styles.selectedText]}>{label}</Text></TouchableOpacity>)}</View>
    {error ? <TouchableOpacity onPress={() => setVersion(v => v + 1)} style={styles.error}><Text style={styles.errorText}>{error} Tap to retry.</Text></TouchableOpacity> : null}
    <FlatList data={courses} keyExtractor={item => item.id} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}
      refreshing={loading && courses.length > 0} onRefresh={() => setVersion(v => v + 1)}
      ListEmptyComponent={loading ? <ActivityIndicator color={colors.primary} style={{ marginTop: 30 }}/> : <Text style={styles.empty}>{error ? 'Your courses could not be loaded.' : tab === 'catalog' ? 'New courses will appear here soon.' : 'Your enrolled courses will appear here.'}</Text>}
      ListFooterComponent={next ? <TouchableOpacity style={styles.loadMore} disabled={loading} onPress={() => load(true)}><Text style={styles.selectedText}>{loading ? 'Loading…' : 'Load more courses'}</Text></TouchableOpacity> : null}
      renderItem={({ item }) => {
        const completion = completedProgress(item.modules, progress[item.id] || []);
        const access = remainingAccess(item.access, tick + clockOffset);
        return <TouchableOpacity style={styles.card} onPress={() => navigation.navigate('CourseDetails', { courseId: item.id })} activeOpacity={0.9}>
          <View style={styles.thumbnail}><Text style={styles.category}>{item.category}</Text></View>
          <View style={styles.cardInfo}><View style={styles.cardHeader}><Text style={styles.cardTitle}>{item.title}</Text><Text style={styles.duration}>⏱ {item.duration}</Text></View><Text style={styles.description}>{item.description}</Text>
            <View style={styles.accessRow}><Text style={styles.price}>{formatPrice(item.pricePaise, item.currency)}</Text><Text style={[styles.accessText, access.state === 'active' && styles.selectedText]}>{access.state === 'not_enrolled' ? item.accessDays ? `${item.accessDays} days of access` : 'Enrollment opens soon' : access.label}</Text></View>
            {(item.access?.state !== 'not_enrolled' || completion.completed > 0) && <View style={styles.progressContainer}><Text style={styles.progressLabel}>{completion.completed} of {completion.total} lessons completed <Text style={styles.progressPercent}>{completion.percent}%</Text></Text><View style={styles.progressBar}><View style={[styles.progressFill, { width: `${completion.percent}%` }]}/></View></View>}
          </View>
        </TouchableOpacity>;
      }}/>
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background }, header: { paddingHorizontal: 20, paddingVertical: 16, alignItems: 'center' },
  headerTitle: { fontSize: 24, fontWeight: 'bold', color: colors.textDark, textAlign: 'center' }, headerSubtitle: { fontSize: 13, color: colors.textMuted, textAlign: 'center', marginTop: 6, marginBottom: 12 },
  list: { paddingHorizontal: 20, paddingBottom: 100, flexGrow: 1 }, card: { backgroundColor: colors.white, borderRadius: 16, marginBottom: 16, overflow: 'hidden', shadowColor: colors.cardShadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 6, elevation: 2 },
  thumbnail: { height: 100, backgroundColor: colors.primary, justifyContent: 'flex-end', padding: 12 }, category: { color: 'rgba(255,255,255,0.9)', fontSize: 10, fontWeight: '700', backgroundColor: 'rgba(0,0,0,0.2)', alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 },
  cardInfo: { padding: 16 }, cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }, cardTitle: { fontSize: 16, fontWeight: 'bold', color: colors.textDark, flex: 1, marginRight: 8 }, duration: { fontSize: 12, color: colors.textMuted }, description: { fontSize: 13, color: colors.textMuted, lineHeight: 18, marginBottom: 10 },
  progressContainer: { marginTop: 12 }, progressLabel: { fontSize: 12, color: colors.textMuted, marginBottom: 6 }, progressPercent: { color: colors.primary, fontWeight: '600' }, progressBar: { height: 6, backgroundColor: colors.peach, borderRadius: 3 }, progressFill: { height: 6, backgroundColor: colors.primary, borderRadius: 3 },
  tabs: { flexDirection: 'row', marginHorizontal: 20, gap: 10, marginBottom: 18 }, tab: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 8, backgroundColor: colors.white }, selectedTab: { backgroundColor: colors.peach }, tabText: { color: colors.textMuted, fontWeight: '600' }, selectedText: { color: colors.primary, fontWeight: '600' },
  accessRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', marginTop: 4 }, price: { color: colors.primary, fontWeight: 'bold', fontSize: 15 }, accessText: { color: colors.textMuted, fontSize: 12 },
  empty: { color: colors.textMuted, textAlign: 'center', marginTop: 40, lineHeight: 22 }, error: { padding: 14, marginHorizontal: 20, marginBottom: 14, backgroundColor: '#FFF0EA', borderRadius: 8 }, errorText: { color: colors.coral, lineHeight: 20 }, loadMore: { padding: 20, alignItems: 'center' },
});
