import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Modal } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess } from '../domain/learning.mjs';
import { fetchOfferings, fetchPass, purchasePackage, purchasePass, restorePurchases } from '../services/purchases';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';
import { studio, studioStyles } from '../components/StudioScreen';

const pendingKey = (uid, courseId) => `pending_purchase:${uid}:${courseId}`;
const PENDING_TIMEOUT_MS = 15 * 60000;

export default function CourseDetailsScreen({ route, navigation }) {
  const courseId = route?.params?.courseId || 'orange-elixirs-course';
  const insets = useSafeAreaInsets();
  const { course, loading, error, clockOffset, reload } = useCourse(courseId);
  const [busy, setBusy] = useState(false), [pendingVerification, setPendingVerification] = useState(false), [pendingTimedOut, setPendingTimedOut] = useState(false);
  const [actionError, setActionError] = useState(''), [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now());
  const [paywallChapter, setPaywallChapter] = useState(null);
  const [offerPkg, setOfferPkg] = useState(null), [product, setProduct] = useState(null);

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const access = remainingAccess(course?.access, now + clockOffset);
  const [completed, setCompleted] = useState([]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid || !courseId) return;
    AsyncStorage.getItem(pendingKey(uid, courseId)).then(value => {
      if (!value) return;
      try {
        const parsed = value === '1' ? { startedAt: Date.now() } : JSON.parse(value);
        const elapsed = Date.now() - (parsed?.startedAt || 0);
        setPendingVerification(true);
        setPendingTimedOut(elapsed >= PENDING_TIMEOUT_MS);
      } catch {
        setPendingVerification(true);
        setPendingTimedOut(true);
      }
    }).catch(() => {});
  }, [courseId]);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (uid && access.state === 'active' && pendingVerification) {
      setPendingVerification(false);
      setPendingTimedOut(false);
      setNotice('');
      AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
    }
  }, [access.state, pendingVerification, courseId]);

  const clearPendingVerification = async () => {
    const uid = auth.currentUser?.uid;
    setPendingVerification(false);
    setPendingTimedOut(false);
    setNotice('');
    if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
  };

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!course || !uid) return;
    return onSnapshot(doc(db, 'users', uid, 'user_progress', courseId),
      snapshot => setCompleted(snapshot.data()?.completedModuleIds || []),
      () => setCompleted([]));
  }, [course?.id, courseId]);

  useEffect(() => {
    let active = true;
    if (course && access.state !== 'active') {
      Promise.all([
        fetchOfferings().catch(() => ({ primaryPackage: null })),
        fetchPass().catch(() => null),
      ]).then(([offerings, directProduct]) => {
        if (!active) return;
        setOfferPkg(offerings?.primaryPackage || null);
        setProduct(directProduct || offerings?.primaryPackage?.product || null);
      }).catch(() => {
        if (active) setActionError('Could not load the store price.');
      });
    }
    return () => { active = false; };
  }, [course?.id, access.state]);

  const openChapter = chapter => navigation.navigate('PdfViewer', {
    courseId, moduleId: chapter.id, title: chapter.title, completed: completed.includes(chapter.id),
  });

  const verifyPending = async (targetChapter = null) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setBusy(true); setActionError('');
    try {
      const { course: latest } = await studentApi('/courses/' + encodeURIComponent(courseId));
      if (latest.access.state === 'active') {
        setPendingVerification(false);
        setPendingTimedOut(false);
        setNotice('');
        await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
        setPaywallChapter(null);
        reload();
        if (targetChapter) openChapter(targetChapter);
        return;
      }
      setPendingTimedOut(true);
      setNotice(`Verification timed out. Try Restore purchases or contact support with reference ${courseId}:${uid.slice(0, 8)}.`);
      reload();
    } catch (e) {
      setActionError(e.message || 'Could not refresh access.');
    } finally { setBusy(false); }
  };

  const checkout = async (action, isPurchase = false, targetChapter = null) => {
    if (busy || (isPurchase && pendingVerification)) return;
    const uid = auth.currentUser?.uid;
    setBusy(true); setActionError(''); setNotice('');
    try {
      const path = '/courses/' + encodeURIComponent(courseId);
      if (isPurchase) {
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') {
          setPaywallChapter(null);
          reload();
          if (targetChapter) openChapter(targetChapter);
          return;
        }
      }
      await action();
      if (isPurchase && uid) {
        setPendingVerification(true);
        setPendingTimedOut(false);
        await AsyncStorage.setItem(pendingKey(uid, courseId), JSON.stringify({ startedAt: Date.now() })).catch(() => {});
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') {
          setPendingVerification(false);
          setPendingTimedOut(false);
          if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
          setPaywallChapter(null);
          reload();
          if (targetChapter) openChapter(targetChapter);
          return;
        }
        if (attempt < 3) await new Promise(resolve => setTimeout(resolve, 1500));
      }
      setNotice('Access is still being verified. Refresh access before trying to pay again.');
      reload();
    } catch (e) {
      if (e?.userCancelled) {
        setNotice('Purchase cancelled.');
      } else {
        setActionError(e.message || 'The store could not complete this request.');
      }
    } finally { setBusy(false); }
  };

  const runPurchase = (targetChapter = null) => {
    if (offerPkg) return checkout(() => purchasePackage(offerPkg), true, targetChapter);
    if (product) return checkout(() => purchasePass(product), true, targetChapter);
    setActionError('Course checkout is unavailable right now.');
  };

  const runRestore = (targetChapter = null) =>
    checkout(async () => {
      const result = await restorePurchases();
      if (!result.active) {
        setNotice('No active store purchases were found for this account.');
      }
    }, false, targetChapter);

  const validity = course?.accessDays ?? 30;
  const chapters = [...(course?.modules || [])]
    .filter(chapter => chapter.hasPdf)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const isUnlocked = chapter => Boolean(chapter.isFree) || (chapter.locked === false) || access.state === 'active';
  const unlockedChapters = chapters.filter(isUnlocked);
  const readCount = chapters.filter(chapter => completed.includes(chapter.id)).length;
  const nextChapter = unlockedChapters.find(chapter => !completed.includes(chapter.id)) || chapters[0];
  const priceLabel = offerPkg?.product?.priceString || product?.priceString || '';
  const canCheckout = Boolean((offerPkg || product) && course?.status === 'published');

  const handleChapterPress = chapter => {
    if (isUnlocked(chapter)) {
      openChapter(chapter);
    } else {
      setActionError('');
      setNotice('');
      setPaywallChapter(chapter);
    }
  };

  return <SafeAreaView style={styles.container} edges={route?.params?.courseId ? ['top', 'bottom', 'left', 'right'] : ['top', 'left', 'right']}>
    {route?.params?.courseId && <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()}><Text style={styles.backText}>← Back</Text></TouchableOpacity>}
    {loading && !course ? <ActivityIndicator color={colors.primary}/> : error && !course ? <TouchableOpacity style={styles.content} onPress={reload}><Text style={styles.error}>{error}</Text><Text style={styles.backText}>Tap to retry</Text></TouchableOpacity> : course && <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Text accessibilityRole="header" style={studioStyles.heading}>{course.title}</Text>
        <Text style={styles.description}>{course.description}</Text>
        <Text style={styles.chapterCount}>
          {chapters.length} PDF {chapters.length === 1 ? 'chapter' : 'chapters'} · {chapters.filter(c => c.isFree).length} free
        </Text>
        {access.state === 'active' && <View style={styles.accessPill}>
          <Ionicons name="time-outline" size={16} color={colors.brandPrimary}/>
          <Text style={styles.accessPillText}>{access.label}{course.access?.expiresAt
            ? ' · Ends ' + new Date(course.access.expiresAt).toLocaleDateString() : ''}</Text>
        </View>}
      </View>
      {access.state !== 'active' && <View style={styles.card}>
        <Text style={styles.access}>{validity}-day course pass</Text>
        <Text style={styles.description}>One payment gives you {validity} days of reading access to every paid chapter.</Text>
        {canCheckout ? <>
          <TouchableOpacity accessibilityRole="button" disabled={busy || (pendingVerification && !pendingTimedOut)}
            style={[styles.button, (busy || (pendingVerification && !pendingTimedOut)) && { opacity: 0.6 }]}
            onPress={() => (pendingTimedOut ? clearPendingVerification().then(() => runPurchase()) : runPurchase())}>
            <Text style={styles.buttonText}>{busy ? 'Checking with the store…' : pendingVerification && !pendingTimedOut ? 'Checking with the store…' : `Buy ${validity} days · ${priceLabel}`}</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.back} onPress={() => runRestore()}>
            <Text style={styles.backText}>Restore purchases</Text>
          </TouchableOpacity>
        </> : <Text style={styles.muted}>Checkout is currently unavailable.</Text>}
        {notice ? <Text style={styles.notice}>{notice}</Text> : null}
        <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => (pendingVerification ? verifyPending() : reload())}>
          <Text style={styles.backText}>Refresh access</Text>
        </TouchableOpacity>
        {pendingTimedOut && <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={clearPendingVerification}>
          <Text style={styles.backText}>Reset pending purchase</Text>
        </TouchableOpacity>}
        {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
      </View>}
      {chapters.length > 0 && <View style={[studioStyles.card, styles.progress]}>
        <Text style={studioStyles.label}>{readCount} of {chapters.length} chapters read</Text>
        <View accessibilityRole="progressbar" accessibilityLabel="Chapters read"
          accessibilityValue={{ min: 0, max: chapters.length, now: readCount }} style={styles.track}>
          <View style={[styles.fill, { width: (100 * readCount / chapters.length) + '%' }]}/>
        </View>
        {nextChapter && <TouchableOpacity accessibilityRole="button" style={styles.startButton}
          onPress={() => handleChapterPress(nextChapter)}>
          <Text style={styles.startButtonText}>
            {isUnlocked(nextChapter) ? (readCount ? 'Continue reading' : 'Start reading') : 'Unlock full course'}
          </Text>
          <Ionicons name={isUnlocked(nextChapter) ? 'arrow-forward' : 'lock-closed'} size={18} color={colors.bgCard}/>
        </TouchableOpacity>}
      </View>}
      <View style={styles.chapterHeading}>
        <Text style={styles.sectionTitle}>Chapters</Text>
      </View>
      {!chapters.length && <Text style={styles.muted}>Chapters will appear here when published.</Text>}
      {chapters.map((chapter, index) => {
        const unlocked = isUnlocked(chapter);
        return <TouchableOpacity accessibilityRole="button"
          accessibilityLabel={`${chapter.title}, ${chapter.isFree ? 'Free' : unlocked ? 'Unlocked' : 'Locked'}`}
          style={[styles.lesson, !unlocked && styles.lessonLocked]} key={chapter.id}
          onPress={() => handleChapterPress(chapter)}>
          <View style={styles.numberBadge}><Text style={styles.number}>{index + 1}</Text></View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.lessonTitle}>{chapter.title}</Text>
            <View style={styles.badgeRow}>
              <View style={[styles.pill, chapter.isFree ? styles.freePill : unlocked ? styles.unlockedPill : styles.lockedPill]}>
                <Text style={[styles.pillText, chapter.isFree ? styles.freeText : unlocked ? styles.unlockedText : styles.lockedText]}>
                  {chapter.isFree ? 'Free' : unlocked ? 'Unlocked' : 'Paid'}
                </Text>
              </View>
            </View>
          </View>
          {unlocked ? (
            completed.includes(chapter.id)
              ? <Ionicons name="checkmark-circle" size={20} color={colors.brandPrimary}/>
              : <Ionicons name="chevron-forward" size={20} color={colors.textMuted}/>
          ) : (
            <Ionicons name="lock-closed" size={18} color={colors.textMuted}/>
          )}
        </TouchableOpacity>;
      })}
    </ScrollView>}

    <Modal animationType="slide" transparent={true} visible={Boolean(paywallChapter)} onRequestClose={() => !busy && setPaywallChapter(null)}>
      <View style={styles.paywallOverlay}>
        <View style={[styles.paywallSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.paywallHeader}>
            <View style={styles.lockBadge}><Ionicons name="lock-closed" size={20} color={colors.brandPrimary}/></View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close unlock sheet" style={styles.closeBtn}
              disabled={busy} onPress={() => setPaywallChapter(null)}>
              <Ionicons name="close" size={22} color={colors.textMuted}/>
            </TouchableOpacity>
          </View>
          <Text accessibilityRole="header" style={styles.paywallTitle}>Unlock “{paywallChapter?.title}”</Text>
          <Text style={styles.description}>
            Get {validity} days of full access to every paid chapter in {course?.title || 'this course'}.
          </Text>
          {!!notice && <Text style={styles.notice}>{notice}</Text>}
          {!!actionError && <Text style={styles.error}>{actionError}</Text>}
          {canCheckout ? <>
            <TouchableOpacity accessibilityRole="button" disabled={busy || (pendingVerification && !pendingTimedOut)}
              style={[styles.button, (busy || (pendingVerification && !pendingTimedOut)) && { opacity: 0.6 }]}
              onPress={() => (pendingTimedOut ? clearPendingVerification().then(() => runPurchase(paywallChapter)) : runPurchase(paywallChapter))}>
              {busy ? <ActivityIndicator color={colors.bgCard}/> :
                <Text style={styles.buttonText}>{pendingVerification && !pendingTimedOut ? 'Checking with the store…' : `Unlock Course · ${priceLabel}`}</Text>}
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.restoreButton}
              onPress={() => runRestore(paywallChapter)}>
              <Text style={styles.backText}>Restore purchases</Text>
            </TouchableOpacity>
          </> : <Text style={styles.muted}>Store checkout is not configured in this build yet.</Text>}
          {pendingVerification && <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.restoreButton}
            onPress={() => verifyPending(paywallChapter)}>
            <Text style={styles.backText}>Refresh access</Text>
          </TouchableOpacity>}
          {pendingTimedOut && <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.restoreButton}
            onPress={clearPendingVerification}>
            <Text style={styles.backText}>Reset pending purchase</Text>
          </TouchableOpacity>}
        </View>
      </View>
    </Modal>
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
  container: { flex: 1, backgroundColor: colors.bgPrimary }, back: { paddingVertical: 14, minHeight: 44, justifyContent: 'center' }, backText: { color: colors.brandPrimary, fontSize: 16, fontWeight: '600' }, content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, paddingBottom: 50 }, category: { color: colors.brandPrimary, fontSize: 11, fontWeight: '700', marginBottom: 10 }, description: { color: colors.textSecondary, lineHeight: 22, fontSize: 14, marginBottom: 8 }, card: { backgroundColor: colors.bgCard, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.borderSubtle, marginTop: 12 }, price: { fontSize: 24, fontWeight: 'bold', color: colors.brandPrimary, marginBottom: 10 }, access: { color: colors.brandPrimary, fontSize: 15, fontWeight: '600', marginBottom: 8 }, muted: { color: colors.textMuted, fontSize: 12, lineHeight: 20 }, button: { backgroundColor: colors.brandPrimary, borderRadius: 14, minHeight: 50, padding: 15, alignItems: 'center', justifyContent: 'center', marginTop: 14 }, buttonText: { color: colors.bgCard, fontWeight: 'bold', fontSize: 15 }, notice: { color: colors.textPrimary, lineHeight: 22, marginVertical: 10 }, error: { color: colors.coral, lineHeight: 22, marginVertical: 10 }, sectionTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '700', marginTop: 20, marginBottom: 12 },
  lesson: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.bgCard, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.borderSubtle, marginBottom: 10 },
  lessonLocked: { opacity: 0.88 },
  numberBadge: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }, number: { color: colors.brandPrimary, fontWeight: '700' }, lessonTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: 0 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  freePill: { backgroundColor: '#E8F4E3' },
  unlockedPill: { backgroundColor: colors.brandSoft },
  lockedPill: { backgroundColor: '#F2EFEA' },
  pillText: { fontSize: 11, fontWeight: '700' },
  freeText: { color: '#366929' },
  unlockedText: { color: colors.brandPrimary },
  lockedText: { color: colors.textMuted },
  paywallOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  paywallSheet: { backgroundColor: colors.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 8 },
  paywallHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  lockBadge: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  paywallTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  restoreButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
});
