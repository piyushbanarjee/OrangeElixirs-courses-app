import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ScreenCapture from 'expo-screen-capture';
import Pdf from 'react-native-pdf';
import { auth } from '../config/firebase';
import { resolveCacheUid } from '../domain/pdfCacheLogic.mjs';
import { useLessonMedia } from '../hooks/useLessonMedia';
import { removeCachedChapterPdf } from '../services/pdfCache';
import { studentApi } from '../services/studentApi';
import { triggerSuccessHaptic } from '../utils/haptics';
import { colors } from '../theme/colors';
import { studio } from '../components/StudioScreen';

export default function PdfViewerScreen({ route, navigation }) {
  const { courseId, moduleId, completed, isFree, freePdfUrl, mediaVersion } = route.params || {};
  const focused = useIsFocused();
  const captureKey = useId();
  const activation = useRef(0);
  const ios = Platform.OS === 'ios';
  const [protectedScreen, setProtectedScreen] = useState(false);
  const [protectionError, setProtectionError] = useState('');
  const [viewerError, setViewerError] = useState('');
  const [accessError, setAccessError] = useState('');
  const [readStatus, setReadStatus] = useState(completed ? 'Marked as read' : '');
  const [position, setPosition] = useState(null);
  const [initialPage, setInitialPage] = useState(null);
  const [appState, setAppState] = useState(() => AppState.currentState || 'active');
  const guestHints = useMemo(() => ({ isFree, freePdfUrl, mediaVersion }), [isFree, freePdfUrl, mediaVersion]);
  const { media, error, retry } = useLessonMedia(courseId, moduleId, 'pdf', focused, guestHints);
  const source = useMemo(() => ({ uri: media?.pdfUrl, cache: false }), [media?.pdfUrl]);
  const uid = auth.currentUser?.uid || '';
  const storageUid = resolveCacheUid(uid);
  const watermarkText = auth.currentUser?.email || uid;
  const pageKey = moduleId ? `pdf_page:${storageUid}:${moduleId}` : null;

  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setAppState(state));
    return () => sub.remove();
  }, []);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation?.canGoBack?.()) {
          navigation.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  useEffect(() => {
    let active = true;
    if (!pageKey) { setInitialPage(1); return; }
    setInitialPage(null);
    AsyncStorage.getItem(pageKey)
      .then(val => {
        const parsed = Number.parseInt(val || '', 10);
        if (active) setInitialPage(Number.isInteger(parsed) && parsed > 0 ? parsed : 1);
      })
      .catch(() => { if (active) setInitialPage(1); });
    return () => { active = false; };
  }, [pageKey]);

  useEffect(() => {
    if (!focused) return;
    let active = true;
    const key = captureKey + ++activation.current;
    const tasks = [ScreenCapture.preventScreenCaptureAsync(key)];
    if (ios) tasks.push(ScreenCapture.enableAppSwitcherProtectionAsync(0.8));
    const protection = Promise.all(tasks);
    protection.then(() => {
      if (active) setProtectedScreen(true);
    }).catch(() => {
      if (active) setProtectionError('Screenshot protection could not start. Reopen this chapter to try again.');
    });
    return () => {
      active = false;
      setProtectedScreen(false);
      setProtectionError('');
      protection
        .then(() => Promise.all([
          ScreenCapture.allowScreenCaptureAsync(key),
          ios ? ScreenCapture.disableAppSwitcherProtectionAsync() : Promise.resolve(),
        ]))
        .catch(() => {});
    };
  }, [ios, focused, captureKey]);

  useEffect(() => {
    if (!focused || !courseId || !media?.pdfUrl || !uid || media?.isFree) return undefined;
    let active = true;
    let timer;
    let lastState = AppState.currentState || 'active';

    const verifyChapterAccess = async () => {
      try {
        const result = await studentApi('/courses/' + encodeURIComponent(courseId));
        const chapter = result?.course?.modules?.find(m => m.id === moduleId);
        if (active && (!chapter || chapter.locked)) {
          if (uid) removeCachedChapterPdf(uid, courseId, moduleId).catch(() => {});
          setAccessError('Your course access has expired.');
        }
      } catch (e) {
        if (active && (e.status === 401 || e.status === 403)) {
          if (uid) removeCachedChapterPdf(uid, courseId, moduleId).catch(() => {});
          setAccessError(e.message || 'Your course access has expired.');
        }
      }
    };

    const scheduleExpiryTimer = () => {
      if (media?.isFree || !media?.accessExpiresAt) return;
      const expiresAtMs = Date.parse(media.accessExpiresAt);
      if (!Number.isFinite(expiresAtMs)) return;
      const remainingMs = expiresAtMs - Date.now();
      if (remainingMs <= 0) {
        verifyChapterAccess();
        return;
      }
      const MAX_DELAY_MS = 2147483647;
      const delayMs = Math.min(remainingMs + 1000, MAX_DELAY_MS);
      timer = setTimeout(() => {
        if (!active) return;
        if (Date.now() >= expiresAtMs) verifyChapterAccess();
        else scheduleExpiryTimer();
      }, delayMs);
    };

    scheduleExpiryTimer();
    const sub = AppState.addEventListener('change', nextState => {
      const wasBackground = lastState !== 'active';
      lastState = nextState;
      if (wasBackground && nextState === 'active') {
        verifyChapterAccess();
      }
    });

    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, [focused, courseId, moduleId, uid, media?.pdfUrl, media?.isFree, media?.accessExpiresAt]);

  if (!focused) return null;

  const message = protectionError || accessError || error || viewerError;
  if (message) {
    return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.center}>
      <Text style={styles.message}>{message}</Text>
      {!protectionError && !accessError && <TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={() => { setPosition(null); setViewerError(''); setAccessError(''); retry(); }}>
        <Text style={styles.retry}>Retry chapter</Text>
      </TouchableOpacity>}
    </SafeAreaView>;
  }
  if (!source.uri || !protectedScreen || initialPage === null) {
    return <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.center}><ActivityIndicator color={colors.primary}/><Text style={styles.message}>Opening chapter…</Text></SafeAreaView>;
  }
  const markRead = async () => {
    if (!uid) {
      navigation.navigate('AgeGate');
      return;
    }
    setReadStatus('Saving…');
    try {
      await studentApi('/courses/' + encodeURIComponent(courseId) + '/progress', { moduleId });
      triggerSuccessHaptic();
      setReadStatus('Marked as read');
    } catch {
      setReadStatus('Could not save. Try again.');
    }
  };
  const handlePdfError = err => {
    const detail = typeof err === 'string' ? err : err?.message;
    const safeDetail = typeof detail === 'string'
      ? detail.replace(/https?:\/\/\S+/g, 'PDF link').slice(0, 120)
      : '';
    setViewerError(safeDetail
      ? 'Could not open this chapter. ' + safeDetail
      : 'Could not open this chapter. Check your connection and try again.');
  };
  return <View style={styles.reader}>
    <View style={styles.documentWrap}>
      <Pdf source={source} page={initialPage} style={styles.document} trustAllCerts={false} maxScale={5}
        onLoadComplete={total => {
          setPosition(old => old || { page: initialPage, total });
          if (moduleId && total > 0) {
            AsyncStorage.setItem(`pdf_total:${storageUid}:${moduleId}`, String(total)).catch(() => {});
            AsyncStorage.setItem(`pdf_last:${storageUid}:${courseId}`, JSON.stringify({ moduleId, page: initialPage, total, updatedAt: Date.now() })).catch(() => {});
          }
        }}
        onPageChanged={(page, total) => {
          setPosition({ page, total });
          if (pageKey && page > 0) {
            AsyncStorage.setItem(pageKey, String(page)).catch(() => {});
            if (moduleId) {
              AsyncStorage.setItem(`pdf_last:${storageUid}:${courseId}`, JSON.stringify({ moduleId, page, total, updatedAt: Date.now() })).catch(() => {});
            }
          }
        }}
        onError={handlePdfError}/>
      {!!watermarkText && <View pointerEvents="none" style={styles.watermarkLayer}>
        <Text numberOfLines={1} style={styles.watermarkText}>{watermarkText}</Text>
      </View>}
    </View>
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
      {media?.isOfflineCopy && (
        <View style={styles.offlineBanner}>
          <Text style={styles.offlineLabel}>
            {media.offlineFallback ? 'Offline copy available · Viewing saved PDF' : 'Offline copy available'}
          </Text>
          {media.offlineFallback && (
            <TouchableOpacity accessibilityRole="button" onPress={retry} style={styles.offlineRetry}>
              <Text style={styles.retry}>Sync now</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
      <View style={styles.controls}>
        <Text style={styles.page}>{position ? `Page ${position.page} of ${position.total}` : 'Loading pages…'}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={!uid ? 'Sign in to track progress' : (readStatus || 'Mark as read')} style={styles.readButton} onPress={markRead}
          disabled={!position || (Boolean(uid) && (readStatus === 'Saving…' || readStatus === 'Marked as read'))}>
          <Text style={styles.retry}>{!uid ? 'Subscribe' : (readStatus || 'Mark as read')}</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.notice}>Licensed for personal study only. Screenshots and redistribution are disabled where supported.</Text>
    </SafeAreaView>
    {appState !== 'active' && <View pointerEvents="auto" style={styles.privacyCover}/>}
  </View>;
}

const styles = StyleSheet.create({
  reader: { flex: 1, backgroundColor: colors.background },
  privacyCover: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, zIndex: 999 },
  documentWrap: { flex: 1 },
  document: { flex: 1, backgroundColor: '#EEE5DE' },
  watermarkLayer: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', opacity: 0.08 },
  watermarkText: { color: colors.textDark, fontSize: 16, fontWeight: '700', transform: [{ rotate: '-24deg' }] },
  footer: { backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderColor: studio.line },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  page: { color: studio.muted, fontSize: 13, paddingVertical: 8 },
  readButton: { justifyContent: 'center', minHeight: 46, paddingHorizontal: 10, paddingVertical: 8 },
  notice: { color: studio.muted, fontSize: 12, paddingHorizontal: 16, paddingBottom: 8 },
  center: { flex: 1, backgroundColor: colors.background, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 16 },
  message: { color: colors.textDark, textAlign: 'center' },
  retryButton: { minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: studio.line, backgroundColor: '#fff' },
  retry: { color: studio.orange, fontWeight: '600' },
  offlineBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  offlineLabel: { color: '#366929', fontSize: 12, fontWeight: '600', flex: 1 },
  offlineRetry: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 8 },
});
