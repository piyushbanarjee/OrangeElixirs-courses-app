import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Modal, AppState, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess } from '../domain/learning.mjs';
import { fetchOfferings, fetchPass, purchasePackage, purchasePass, restorePurchases, syncEntitlementsSilently, syncPurchasesWithServer } from '../services/purchases';
import { studentApi } from '../services/studentApi';
import { triggerSelectionHaptic, triggerSuccessHaptic } from '../utils/haptics';
import CourseHeader from '../components/course/CourseHeader';
import ProgressBar from '../components/course/ProgressBar';
import ChapterRow from '../components/course/ChapterRow';
import { colors } from '../theme/colors';

const pendingKey = (uid, courseId) => `pending_purchase:${uid}:${courseId}`;
const PENDING_TIMEOUT_MS = 15 * 60000;
const PRIVACY_POLICY_URL = process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL || 'https://orangeelixirs.com/privacy';
const MANAGE_SUBSCRIPTION_URL = Platform.select({
  ios: 'https://apps.apple.com/account/subscriptions',
  android: 'https://play.google.com/store/account/subscriptions',
  default: 'https://play.google.com/store/account/subscriptions',
});

export default function CourseDetailsScreen({ route, navigation }) {
  const courseId = route?.params?.courseId || 'orange-elixirs-course';
  const initialModuleId = route?.params?.initialModuleId || null;
  const insets = useSafeAreaInsets();
  const { course, loading, error, clockOffset, reload } = useCourse(courseId);
  const [busy, setBusy] = useState(false);
  const [pendingVerification, setPendingVerification] = useState(false);
  const [pendingTimedOut, setPendingTimedOut] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(Date.now());
  const [paywallChapter, setPaywallChapter] = useState(null);
  const [offerPkg, setOfferPkg] = useState(null);
  const [product, setProduct] = useState(null);
  const [completed, setCompleted] = useState([]);
  const [chapterPages, setChapterPages] = useState({});
  const [resumeModuleId, setResumeModuleId] = useState(null);

  const access = remainingAccess(course?.access, now + clockOffset);

  useEffect(() => {
    if (access.state !== 'active') return undefined;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [access.state]);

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

  useEffect(() => {
    if (!pendingVerification || access.state === 'active') return undefined;
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      syncEntitlementsSilently(courseId).catch(() => {});
      syncPurchasesWithServer(courseId)
        .then(synced => {
          if (synced?.active) { reload(); return; }
          return studentApi('/courses/' + encodeURIComponent(courseId))
            .then(({ course: latest }) => {
              if (latest?.access?.state === 'active') reload();
            });
        })
        .catch(() => {});
    });
    return () => sub.remove();
  }, [pendingVerification, access.state, courseId, reload]);

  const clearPendingVerification = async () => {
    const uid = auth.currentUser?.uid;
    setPendingVerification(false);
    setPendingTimedOut(false);
    setNotice('');
    if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
  };

  const hasCourse = Boolean(course);

  useFocusEffect(
    useCallback(() => {
      const uid = auth.currentUser?.uid;
      if (!hasCourse || !uid) return undefined;
      let alive = true;
      getDoc(doc(db, 'users', uid, 'user_progress', courseId))
        .then(snapshot => { if (alive) setCompleted(snapshot.data()?.completedModuleIds || []); })
        .catch(() => { if (alive) setCompleted([]); });
      return () => { alive = false; };
    }, [hasCourse, courseId]),
  );

  useFocusEffect(
    useCallback(() => {
      const uid = auth.currentUser?.uid;
      const modules = course?.modules || [];
      if (!uid || !modules.length) return undefined;
      let alive = true;
      AsyncStorage.getItem(`pdf_last:${uid}:${courseId}`)
        .then(raw => {
          if (!alive) return;
          const parsed = raw ? JSON.parse(raw) : null;
          setResumeModuleId(parsed?.moduleId || null);
        })
        .catch(() => {});
      Promise.all(modules.map(async ch => {
        const [pageRaw, totalRaw] = await Promise.all([
          AsyncStorage.getItem(`pdf_page:${uid}:${ch.id}`).catch(() => null),
          AsyncStorage.getItem(`pdf_total:${uid}:${ch.id}`).catch(() => null),
        ]);
        return [ch.id, {
          page: pageRaw ? Number.parseInt(pageRaw, 10) : null,
          total: totalRaw ? Number.parseInt(totalRaw, 10) : null,
        }];
      })).then(entries => {
        if (alive) setChapterPages(Object.fromEntries(entries));
      });
      return () => { alive = false; };
    }, [course?.modules, courseId]),
  );

  useEffect(() => {
    let active = true;
    if (hasCourse && access.state !== 'active') {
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
  }, [hasCourse, access.state]);

  const openChapter = useCallback(chapter => navigation.navigate('PdfViewer', {
    courseId,
    moduleId: chapter.id,
    title: chapter.title,
    completed: completed.includes(chapter.id),
    isFree: Boolean(chapter.isFree),
    freePdfUrl: chapter.freePdfUrl || null,
    mediaVersion: chapter.mediaVersion || null,
  }), [navigation, courseId, completed]);

  const verifyPending = async (targetChapter = null) => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setBusy(true);
    setActionError('');
    try {
      await syncPurchasesWithServer(courseId).catch(() => null);
      const { course: latest } = await studentApi('/courses/' + encodeURIComponent(courseId));
      if (latest.access.state === 'active') {
        setPendingVerification(false);
        setPendingTimedOut(false);
        setNotice('');
        await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
        triggerSuccessHaptic();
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
    } finally {
      setBusy(false);
    }
  };

  const checkout = async (action, isPurchase = false, targetChapter = null) => {
    if (busy || (isPurchase && pendingVerification)) return;
    const uid = auth.currentUser?.uid;
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const path = '/courses/' + encodeURIComponent(courseId);
      if (isPurchase) {
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') {
          setPaywallChapter(null);
          triggerSuccessHaptic();
          reload();
          if (targetChapter) openChapter(targetChapter);
          return;
        }
      }
      const storeResult = await action();
      if (storeResult?.cancelled) {
        setNotice(storeResult.message || 'Purchase cancelled.');
        return;
      }
      if (isPurchase && uid) {
        setPendingVerification(true);
        setPendingTimedOut(false);
        await AsyncStorage.setItem(pendingKey(uid, courseId), JSON.stringify({ startedAt: Date.now() })).catch(() => {});
      }
      if (storeResult?.pending) {
        setNotice(storeResult.message || 'Payment is pending confirmation. Your access will unlock once confirmed.');
        reload();
        return;
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        if (attempt === 1) await syncPurchasesWithServer(courseId).catch(() => null);
        const { course: latest } = await studentApi(path);
        if (latest.access.state === 'active') {
          setPendingVerification(false);
          setPendingTimedOut(false);
          if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
          triggerSuccessHaptic();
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
      if (e?.userCancelled || e?.purchaseKind === 'cancelled') {
        setNotice('Purchase cancelled.');
      } else if (e?.purchaseKind === 'in_progress' || e?.purchaseKind === 'network') {
        setNotice(e.message);
      } else {
        setActionError(e.message || 'The store could not complete this request.');
      }
    } finally {
      setBusy(false);
    }
  };

  const runPurchase = (targetChapter = null) => {
    if (!auth.currentUser) {
      navigation.navigate('AgeGate');
      return;
    }
    if (offerPkg) return checkout(() => purchasePackage(offerPkg), true, targetChapter);
    if (product) return checkout(() => purchasePass(product), true, targetChapter);
    setActionError('Course checkout is unavailable right now.');
  };

  const runRestore = async (targetChapter = null) => {
    if (busy) return;
    const uid = auth.currentUser?.uid;
    if (!uid) {
      navigation.navigate('SignUp', { intent: 'returning' });
      return;
    }
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const result = await restorePurchases(courseId);
      const latest = result?.course || (await studentApi('/courses/' + encodeURIComponent(courseId))).course;
      if (latest?.access?.state === 'active') {
        setPendingVerification(false);
        setPendingTimedOut(false);
        if (uid) await AsyncStorage.removeItem(pendingKey(uid, courseId)).catch(() => {});
        triggerSuccessHaptic();
        setPaywallChapter(null);
        reload();
        if (targetChapter) openChapter(targetChapter);
        else setNotice('Purchases restored.');
        return;
      }
      setNotice('No active store purchases were found for this account.');
      reload();
    } catch (e) {
      if (e?.userCancelled || e?.purchaseKind === 'cancelled') {
        setNotice('Restore cancelled.');
      } else {
        setActionError(e?.message || 'Could not restore purchases.');
      }
    } finally {
      setBusy(false);
    }
  };

  const validity = course?.accessDays ?? 30;
  const chapters = React.useMemo(
    () => [...(course?.modules || [])].filter(chapter => chapter.hasPdf).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [course?.modules],
  );
  const isUnlocked = useCallback(
    chapter => Boolean(chapter.isFree) || (chapter.locked === false) || access.state === 'active',
    [access.state],
  );
  const unlockedChapters = chapters.filter(isUnlocked);
  const readCount = chapters.filter(chapter => completed.includes(chapter.id)).length;
  const nextChapter = unlockedChapters.find(chapter => !completed.includes(chapter.id)) || chapters[0];
  const priceLabel = offerPkg?.product?.priceString || product?.priceString || course?.priceText || '';
  const priceSuffix = priceLabel ? (priceLabel.includes('/') ? priceLabel : `${priceLabel}/month`) : 'Monthly';
  const canCheckout = Boolean((!auth.currentUser) || ((offerPkg || product) && course?.status === 'published'));
  const openTerms = () => {
    setPaywallChapter(null);
    navigation.navigate('Legal');
  };
  const openPrivacy = () => {
    Linking.openURL(PRIVACY_POLICY_URL).catch(() => openTerms());
  };
  const openManageSubscription = () => {
    Linking.openURL(MANAGE_SUBSCRIPTION_URL).catch(() => {});
  };

  const handleChapterPress = useCallback(chapter => {
    if (isUnlocked(chapter)) {
      openChapter(chapter);
    } else if (!auth.currentUser) {
      triggerSelectionHaptic();
      navigation.navigate('AgeGate');
    } else {
      triggerSelectionHaptic();
      setActionError('');
      setNotice('');
      setPaywallChapter(chapter);
    }
  }, [isUnlocked, openChapter, navigation]);

  useEffect(() => {
    if (!initialModuleId || !course || !chapters.length) return;
    const target = chapters.find(ch => ch.id === initialModuleId);
    navigation.setParams?.({ initialModuleId: null });
    if (target) handleChapterPress(target);
  }, [initialModuleId, course, chapters, navigation, handleChapterPress]);

  return (
    <SafeAreaView style={styles.container} edges={route?.params?.courseId ? ['top', 'bottom', 'left', 'right'] : ['top', 'left', 'right']}>
      {route?.params?.courseId && (
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
      )}
      {loading && !course ? (
        <ActivityIndicator color={colors.primary}/>
      ) : error && !course ? (
        <TouchableOpacity style={styles.content} onPress={reload}>
          <Text style={styles.error}>{error}</Text>
          <Text style={styles.backText}>Tap to retry</Text>
        </TouchableOpacity>
      ) : course && (
        <ScrollView contentContainerStyle={styles.content}>
          <CourseHeader
            course={course}
            chapterCount={chapters.length}
            freeCount={chapters.filter(c => c.isFree).length}
            access={access}
          />

          {access.state !== 'active' && (
            <View style={styles.card}>
              <Text style={styles.access}>Monthly subscription · {priceSuffix}</Text>
              <Text style={styles.description}>
                Subscribe for {priceLabel ? `${priceLabel}/month` : 'monthly access'} to unlock every paid chapter. Auto-renews monthly unless cancelled at least 24 hours before renewal. Manage or cancel anytime in Google Play or App Store settings.
              </Text>
              {canCheckout ? (
                <>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy || (pendingVerification && !pendingTimedOut)}
                    style={[styles.button, (busy || (pendingVerification && !pendingTimedOut)) && { opacity: 0.6 }]}
                    onPress={() => (pendingTimedOut ? clearPendingVerification().then(() => runPurchase()) : runPurchase())}
                  >
                    <Text style={styles.buttonText}>
                      {busy
                        ? 'Checking with the store…'
                        : pendingVerification && !pendingTimedOut
                          ? 'Checking with the store…'
                          : `Subscribe · ${priceSuffix}`}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.restoreRow}>
                    <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.inlineLink} onPress={() => runRestore()}>
                      <Text style={styles.backText}>Restore purchases</Text>
                    </TouchableOpacity>
                    <Text style={styles.legalDot}>·</Text>
                    <TouchableOpacity accessibilityRole="link" style={styles.inlineLink} onPress={openManageSubscription}>
                      <Text style={styles.backText}>Manage subscription</Text>
                    </TouchableOpacity>
                  </View>
                </>
              ) : (
                <Text style={styles.muted}>Checkout is currently unavailable.</Text>
              )}
              {notice ? <Text style={styles.notice}>{notice}</Text> : null}
              <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => (pendingVerification ? verifyPending() : reload())}>
                <Text style={styles.backText}>Refresh access</Text>
              </TouchableOpacity>
              {pendingTimedOut && (
                <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={clearPendingVerification}>
                  <Text style={styles.backText}>Reset pending purchase</Text>
                </TouchableOpacity>
              )}
              <View style={styles.legalLinksRow}>
                <TouchableOpacity accessibilityRole="link" onPress={openTerms} style={styles.legalLinkButton}>
                  <Text style={styles.legalLinkText}>Terms of Use</Text>
                </TouchableOpacity>
                <Text style={styles.legalDot}>·</Text>
                <TouchableOpacity accessibilityRole="link" onPress={openPrivacy} style={styles.legalLinkButton}>
                  <Text style={styles.legalLinkText}>Privacy Policy</Text>
                </TouchableOpacity>
              </View>
              {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
            </View>
          )}

          <ProgressBar
            readCount={readCount}
            totalCount={chapters.length}
            nextChapter={nextChapter}
            nextUnlocked={nextChapter ? isUnlocked(nextChapter) : false}
            onStartNext={handleChapterPress}
          />

          <View style={styles.chapterHeading}>
            <Text style={styles.sectionTitle}>Chapters</Text>
          </View>
          {!chapters.length && <Text style={styles.muted}>Chapters will appear here when published.</Text>}
          {chapters.map((chapter, index) => (
            <ChapterRow
              key={chapter.id}
              chapter={chapter}
              index={index}
              unlocked={isUnlocked(chapter)}
              completed={completed.includes(chapter.id)}
              pageInfo={chapterPages[chapter.id]}
              isResume={resumeModuleId === chapter.id}
              onPress={handleChapterPress}
            />
          ))}
        </ScrollView>
      )}

      <Modal animationType="slide" transparent={true} visible={Boolean(paywallChapter)} onRequestClose={() => !busy && setPaywallChapter(null)}>
        <View style={styles.paywallOverlay}>
          <View style={[styles.paywallSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            <View style={styles.paywallHeader}>
              <View style={styles.lockBadge}><Ionicons name="lock-closed" size={20} color={colors.brandPrimary}/></View>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Close unlock sheet"
                style={styles.closeBtn}
                disabled={busy}
                onPress={() => setPaywallChapter(null)}
              >
                <Ionicons name="close" size={22} color={colors.textMuted}/>
              </TouchableOpacity>
            </View>
            <Text accessibilityRole="header" style={styles.paywallTitle}>Unlock “{paywallChapter?.title}”</Text>
            <Text style={styles.description}>
              Get full access to every paid chapter in {course?.title || 'this course'} for {priceLabel ? `${priceLabel}/month` : 'a monthly subscription'}.
            </Text>
            <Text style={styles.muted}>
              Payment is charged to your store account at confirmation. Auto-renews monthly unless cancelled at least 24 hours before the current period ends. Manage or cancel anytime in Google Play or App Store settings.
            </Text>
            {!!notice && <Text style={styles.notice}>{notice}</Text>}
            {!!actionError && <Text style={styles.error}>{actionError}</Text>}
            {canCheckout ? (
              <>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy || (pendingVerification && !pendingTimedOut)}
                  style={[styles.button, (busy || (pendingVerification && !pendingTimedOut)) && { opacity: 0.6 }]}
                  onPress={() => (pendingTimedOut ? clearPendingVerification().then(() => runPurchase(paywallChapter)) : runPurchase(paywallChapter))}
                >
                  {busy ? (
                    <ActivityIndicator color={colors.bgCard}/>
                  ) : (
                    <Text style={styles.buttonText}>
                      {pendingVerification && !pendingTimedOut ? 'Checking with the store…' : `Subscribe · ${priceSuffix}`}
                    </Text>
                  )}
                </TouchableOpacity>
                <View style={styles.restoreRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    disabled={busy}
                    style={styles.inlineLink}
                    onPress={() => runRestore(paywallChapter)}
                  >
                    <Text style={styles.backText}>Restore purchases</Text>
                  </TouchableOpacity>
                  <Text style={styles.legalDot}>·</Text>
                  <TouchableOpacity accessibilityRole="link" style={styles.inlineLink} onPress={openManageSubscription}>
                    <Text style={styles.backText}>Manage subscription</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <Text style={styles.muted}>Store checkout is not configured in this build yet.</Text>
            )}
            <View style={styles.legalLinksRow}>
              <TouchableOpacity accessibilityRole="link" onPress={openTerms} style={styles.legalLinkButton}>
                <Text style={styles.legalLinkText}>Terms of Use</Text>
              </TouchableOpacity>
              <Text style={styles.legalDot}>·</Text>
              <TouchableOpacity accessibilityRole="link" onPress={openPrivacy} style={styles.legalLinkButton}>
                <Text style={styles.legalLinkText}>Privacy Policy</Text>
              </TouchableOpacity>
            </View>
            {pendingVerification && (
              <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.restoreButton} onPress={() => verifyPending(paywallChapter)}>
                <Text style={styles.backText}>Refresh access</Text>
              </TouchableOpacity>
            )}
            {pendingTimedOut && (
              <TouchableOpacity accessibilityRole="button" disabled={busy} style={styles.restoreButton} onPress={clearPendingVerification}>
                <Text style={styles.backText}>Reset pending purchase</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  chapterHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  back: { paddingVertical: 14, paddingHorizontal: 20, minHeight: 44, justifyContent: 'center' },
  backText: { color: colors.brandPrimary, fontSize: 16, fontWeight: '600' },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', padding: 20, paddingBottom: 50 },
  description: { color: colors.textSecondary, lineHeight: 22, fontSize: 14, marginBottom: 8 },
  card: { backgroundColor: colors.bgCard, padding: 20, borderRadius: 18, borderWidth: 1, borderColor: colors.borderSubtle, marginTop: 12 },
  access: { color: colors.brandPrimary, fontSize: 15, fontWeight: '600', marginBottom: 8 },
  muted: { color: colors.textMuted, fontSize: 12, lineHeight: 20 },
  button: { backgroundColor: colors.brandPrimary, borderRadius: 14, minHeight: 50, padding: 15, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  buttonText: { color: colors.bgCard, fontWeight: 'bold', fontSize: 15 },
  notice: { color: colors.textPrimary, lineHeight: 22, marginVertical: 10 },
  error: { color: colors.coral, lineHeight: 22, marginVertical: 10 },
  sectionTitle: { color: colors.textPrimary, fontSize: 22, fontWeight: '700', marginTop: 20, marginBottom: 12 },
  paywallOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  paywallSheet: { backgroundColor: colors.bgCard, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 8 },
  paywallHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  lockBadge: { width: 40, height: 40, borderRadius: 12, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  paywallTitle: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  restoreButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  restoreRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 10, marginTop: 6 },
  inlineLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  legalLinksRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 6 },
  legalLinkButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  legalLinkText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
  legalDot: { color: colors.textMuted, fontSize: 13 },
});
