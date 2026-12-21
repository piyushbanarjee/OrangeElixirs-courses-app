import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess } from '../domain/learning.mjs';
import { fetchPass, purchasePass, restorePass } from '../services/purchases';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';
import { studio, studioStyles } from '../components/StudioScreen';

const pendingKey = (uid, courseId) => `pending_purchase:${uid}:${courseId}`;

export default function CourseDetailsScreen({ route, navigation }) {
  const courseId = route?.params?.courseId || 'orange-elixirs-course';
  const { course, loading, error, clockOffset, reload } = useCourse(courseId);
  const [busy, setBusy] = useState(false), [pendingVerification, setPendingVerification] = useState(false), [actionError, setActionError] = useState(''), [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const access = remainingAccess(course?.access, now + clockOffset);
  const [completed, setCompleted] = useState([]);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid || !courseId) return;
    AsyncStorage.getItem(pendingKey(uid, courseId)).then(value => {
      if (value === '1') setPendingVerification(true);
    }).catch(() => {});
  }, [courseId]);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (uid && access.state === 'active' && pendingVerification) {
      setPendingVerification(false);
      setNotice('');
      AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
    }
  }, [access.state, pendingVerification, courseId]);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!course || !uid) return;
    return onSnapshot(doc(db, 'users', uid, 'user_progress', courseId),
      snapshot => setCompleted(snapshot.data()?.completedModuleIds || []),
      () => setCompleted([]));
  }, [course?.id, courseId]);
  const [product, setProduct] = useState(null), [notice, setNotice] = useState('');
  useEffect(() => {
    let active = true;
    if (course && access.state !== 'active') {
      fetchPass().then(result => { if (active) setProduct(result); })
        .catch(() => { if (active) setActionError('Could not load the store price.'); });
    }
    return () => { active = false; };
  }, [course?.id, access.state]);
  const verifyPending = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setBusy(true); setActionError('');
    try {
      const { course: latest } = await studentApi('/courses/' + encodeURIComponent(courseId));
      if (latest.access.state === 'active') {
        setPendingVerification(false);
        setNotice('');
        await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
      } else {
        setNotice('Access is still being verified. Check again shortly before trying to pay again.');
      }
      reload();
    } catch (e) {
      setActionError(e.message || 'Could not refresh access.');
    } finally { setBusy(false); }
  };
  const checkout = async (action, isPurchase = false) => {
    if (busy || (isPurchase && pendingVerification)) return;
    const uid = auth.currentUser?.uid;
    setBusy(true); setActionError(''); setNotice('');
    try {
      const path = '/courses/' + encodeURIComponent(courseId);
      if (isPurchase) {
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') { reload(); return; }
      }
      await action();
      if (isPurchase && uid) {
        setPendingVerification(true);
        await AsyncStorage.setItem(pendingKey(uid, courseId), '1').catch(() => {});
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') {
          setPendingVerification(false);
          if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
          reload();
          return;
        }
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1500));
      }
      setNotice('Access is still being verified. Refresh access before trying to pay again.');
      reload();
    } catch (e) {
      if (!e.userCancelled) setActionError(e.message || 'The store could not complete this request.');
    } finally { setBusy(false); }
  };
  const validity = course?.accessDays ?? 30;
  const chapters = course?.modules.filter(chapter => chapter.hasPdf) || [];
  const readCount = chapters.filter(chapter => completed.includes(chapter.id)).length;
  const nextChapter = chapters.find(chapter => !completed.includes(chapter.id));
  const openChapter = chapter => navigation.navigate('PdfViewer', {
    courseId, moduleId: chapter.id, title: chapter.title, completed: completed.includes(chapter.id),
  });
  return <SafeAreaView style={styles.container} edges={route?.params?.courseId ? ['top', 'bottom', 'left', 'right'] : ['top', 'left', 'right']}>
    {route?.params?.courseId && <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()}><Text style={styles.backText}>← Back</Text></TouchableOpacity>}
    {loading ? <ActivityIndicator color={colors.primary}/> : error ? <TouchableOpacity style={styles.content} onPress={reload}><Text style={styles.error}>{error}</Text><Text style={styles.backText}>Tap to retry</Text></TouchableOpacity> : course && <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={studioStyles.heading}>{course.title}</Text>
        <Text style={styles.description}>{course.description}</Text>
        <Text style={styles.chapterCount}>{chapters.length} PDF {chapters.length === 1 ? 'chapter' : 'chapters'}</Text>
        {access.state === 'active' && <View style={styles.accessPill}>
          <Ionicons name="time-outline" size={16} color={colors.brandPrimary}/>
          <Text style={styles.accessPillText}>{access.label}{course.access?.expiresAt
            ? ' · Ends ' + new Date(course.access.expiresAt).toLocaleDateString() : ''}</Text>
        </View>}
      </View>
      {access.state !== 'active' && <View style={styles.card}>
        <Text style={styles.access}>{access.state === 'active' ? access.label : validity + '-day course pass'}</Text>
        {access.state === 'active' && course.access.expiresAt && <Text style={styles.muted}>Access ends {new Date(course.access.expiresAt).toLocaleString()}</Text>}
        {access.state !== 'active' && <>
          <Text style={styles.description}>One payment gives you {validity} days of reading access.</Text>
          {product && course.status === 'published' ? <>
            <TouchableOpacity disabled={busy || pendingVerification} style={[styles.button, (busy || pendingVerification) && { opacity: 0.6 }]} onPress={() => checkout(() => purchasePass(product), true)}>
              <Text style={styles.buttonText}>{busy || pendingVerification ? 'Checking with the store…' : 'Buy ' + validity + ' days · ' + product.priceString}</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} style={styles.back} onPress={() => checkout(restorePass)}><Text style={styles.backText}>Restore purchases</Text></TouchableOpacity>
          </> : <Text style={styles.muted}>Checkout is currently unavailable.</Text>}
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}
          <TouchableOpacity disabled={busy} onPress={pendingVerification ? verifyPending : reload}><Text style={styles.backText}>Refresh access</Text></TouchableOpacity>
        </>}
        {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
      </View>}
      {access.state === 'active' && chapters.length > 0 && <View style={[studioStyles.card, styles.progress]}>
        <Text style={studioStyles.label}>{readCount} of {chapters.length} chapters read</Text>
        <View accessibilityRole="progressbar" accessibilityLabel="Chapters read"
          accessibilityValue={{ min: 0, max: chapters.length, now: readCount }} style={styles.track}>
          <View style={[styles.fill, { width: (100 * readCount / chapters.length) + '%' }]}/>
        </View>
        {nextChapter && <TouchableOpacity accessibilityRole="button" style={styles.startButton}
          onPress={() => openChapter(nextChapter)}>
          <Text style={styles.startButtonText}>{readCount ? 'Continue reading' : 'Start reading'}</Text>
          <Ionicons name="arrow-forward" size={18} color={colors.bgCard}/>
        </TouchableOpacity>}
      </View>}
      <View style={styles.chapterHeading}>
        <Text style={styles.sectionTitle}>Chapters</Text>
      </View>
      {!chapters.length && <Text style={styles.muted}>Chapters will appear here when published.</Text>}
      {chapters.map((chapter, index) => <TouchableOpacity accessibilityRole="button"
        disabled={access.state !== 'active'} style={styles.lesson} key={chapter.id}
        onPress={() => openChapter(chapter)}>
        <View style={styles.numberBadge}><Text style={styles.number}>{index + 1}</Text></View>
        <Text style={[styles.lessonTitle, { flex: 1 }]}>{chapter.title}</Text>
        {access.state === 'active' && completed.includes(chapter.id)
          ? <Ionicons name="checkmark-circle" size={20} color={colors.brandPrimary}/>
          : <Ionicons name="chevron-forward" size={20} color={colors.textMuted}/>}
      </TouchableOpacity>)}
    </ScrollView>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  hero: { backgroundColor: colors.bgTinted, borderRadius: 24, padding: 22, gap: 8 },
  chapterCount: { color: colors.brandPrimary, fontSize: 14, fontWeight: '600' },
  accessPill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7,
    backgroundColor: 'rgba(255,255,255,0.75)', borderWidth: 1, borderColor: colors.borderSubtle,
    borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, marginTop: 4 },
  accessPillText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  progress: { marginTop: 12, backgroundColor: colors.bgCard, borderRadius: 18,
    borderWidth: 1, borderColor: colors.borderSubtle, shadowColor: colors.shadowColor,
    shadowOpacity: colors.shadowOpacity, shadowRadius: colors.shadowRadius,
    shadowOffset: colors.shadowOffset, elevation: colors.elevation },
  track: { height: 8, backgroundColor: '#EFE6DD', borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: colors.brandPrimary },
  startButton: { height: 50, borderRadius: 14, backgroundColor: colors.brandPrimary,
    paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  startButtonText: { color: colors.bgCard, fontWeight: '700', fontSize: 16 },
  chapterHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  container: { flex: 1, backgroundColor: colors.bgPrimary }, back: { padding: 20 }, backText: { color: colors.brandPrimary, fontSize: 16 }, content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, paddingBottom: 50 }, category: { color: colors.brandPrimary, fontSize: 11, fontWeight: '700', marginBottom: 10 }, description: { color: colors.textSecondary, lineHeight: 22, fontSize: 14, marginBottom: 8 }, card: { backgroundColor: colors.bgCard, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.borderSubtle, marginTop: 12 }, price: { fontSize: 24, fontWeight: 'bold', color: colors.brandPrimary, marginBottom: 10 }, access: { color: colors.brandPrimary, fontSize: 15, fontWeight: '600', marginBottom: 8 }, muted: { color: colors.textMuted, fontSize: 12, lineHeight: 20 }, button: { backgroundColor: colors.brandPrimary, borderRadius: 14, padding: 15, alignItems: 'center', marginTop: 18 }, buttonText: { color: colors.bgCard, fontWeight: 'bold' }, notice: { color: colors.textPrimary, lineHeight: 22, marginVertical: 12 }, error: { color: colors.coral, lineHeight: 22, marginVertical: 12 }, sectionTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '700', marginTop: 20, marginBottom: 12 }, lesson: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.bgCard, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.borderSubtle, marginBottom: 10 }, numberBadge: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }, number: { color: colors.brandPrimary, fontWeight: '700' }, lessonTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: 0 },
});
