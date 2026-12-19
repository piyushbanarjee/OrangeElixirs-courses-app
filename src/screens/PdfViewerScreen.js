import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ScreenCapture from 'expo-screen-capture';
import Pdf from 'react-native-pdf';
import { File, Paths } from 'expo-file-system';
import { randomUUID } from 'expo-crypto';
import { useLessonMedia } from '../hooks/useLessonMedia';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';
import { studio } from '../components/StudioScreen';

export default function PdfViewerScreen({ route }) {
  const { courseId, moduleId, completed } = route.params || {};
  const focused = useIsFocused();
  const captureKey = useId();
  const activation = useRef(0);
  const android = Platform.OS === 'android';
  const [protectedScreen, setProtectedScreen] = useState(false);
  const [protectionError, setProtectionError] = useState('');
  const [viewerError, setViewerError] = useState('');
  const [downloadError, setDownloadError] = useState('');
  const [localUri, setLocalUri] = useState(null);
  const [readStatus, setReadStatus] = useState(completed ? 'Marked as read' : '');
  const [position, setPosition] = useState(null);
  const { media, error, retry } = useLessonMedia(courseId, moduleId, 'pdf', focused);
  const pdfUrl = media?.pdfUrl;
  const source = useMemo(() => ({ uri: localUri, cache: false }), [localUri]);

  useEffect(() => {
    setLocalUri(null);
    setDownloadError('');
    if (!focused || !pdfUrl || (android && !protectedScreen)) return;

    let active = true;
    const destination = new File(Paths.cache, `chapter-${randomUUID()}.pdf`);
    const removeFile = () => {
      try { if (destination.exists) destination.delete(); } catch { /* Cache may already be gone. */ }
    };
    const download = async () => {
      try {
        await File.downloadFileAsync(pdfUrl, destination);
        if (!active) { removeFile(); return; }
        if (destination.size < 5) throw new Error('Invalid PDF');
        const handle = destination.open();
        try {
          const header = handle.readBytes(5);
          if (![37, 80, 68, 70, 45].every((byte, index) => header[index] === byte)) {
            throw new Error('Invalid PDF');
          }
        } finally { handle.close(); }
        setLocalUri(destination.uri);
      } catch (downloadFailure) {
        removeFile();
        if (!active) return;
        const status = String(downloadFailure?.message || '').match(/\b(401|403|404|5\d\d)\b/)?.[1];
        setDownloadError(status
          ? `Could not download this chapter (HTTP ${status}). Please retry.`
          : 'Could not download this chapter. Check your connection and retry.');
      }
    };
    download();
    return () => { active = false; removeFile(); };
  }, [focused, pdfUrl, android, protectedScreen]);

  useEffect(() => {
    if (!android || !focused) return;
    let active = true;
    const key = captureKey + ++activation.current;
    const protection = ScreenCapture.preventScreenCaptureAsync(key);
    protection.then(() => {
      if (active) setProtectedScreen(true);
    }).catch(() => {
      if (active) setProtectionError('Screenshot protection could not start. Reopen this chapter to try again.');
    });
    return () => {
      active = false;
      setProtectedScreen(false);
      setProtectionError('');
      protection.then(() => ScreenCapture.allowScreenCaptureAsync(key)).catch(() => {});
    };
  }, [android, focused, captureKey]);

  if (!focused) return null;

  const message = protectionError || error || downloadError || viewerError;
  if (message) {
    return <View style={styles.center}>
      <Text style={styles.message}>{message}</Text>
      {!protectionError && <TouchableOpacity onPress={() => { setPosition(null); setViewerError(''); setDownloadError(''); retry(); }}>
        <Text style={styles.retry}>Retry chapter</Text>
      </TouchableOpacity>}
    </View>;
  }
  if (!source.uri || (android && !protectedScreen)) {
    return <View style={styles.center}><ActivityIndicator color={colors.primary}/><Text style={styles.message}>Opening chapter…</Text></View>;
  }
  const markRead = async () => {
    setReadStatus('Saving…');
    try {
      await studentApi('/courses/' + encodeURIComponent(courseId) + '/progress', { moduleId });
      setReadStatus('Marked as read');
    } catch {
      setReadStatus('Could not save. Try again.');
    }
  };
  const handlePdfError = error => {
    const detail = typeof error === 'string' ? error : error?.message;
    const safeDetail = typeof detail === 'string'
      ? detail.replace(/https?:\/\/\S+/g, 'PDF link').slice(0, 120)
      : '';
    setViewerError(safeDetail
      ? 'Could not open this chapter. ' + safeDetail
      : 'Could not open this chapter. Check your connection and try again.');
  };
  return <View style={styles.reader}>
    <Pdf source={source} style={styles.document} trustAllCerts={false} maxScale={5}
      onLoadComplete={total => setPosition({ page: 1, total })}
      onPageChanged={(page, total) => setPosition({ page, total })}
      onError={handlePdfError}/>
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.footer}>
      <View style={styles.controls}>
        <Text style={styles.page}>{position ? `Page ${position.page} of ${position.total}` : 'Loading pages…'}</Text>
        <TouchableOpacity accessibilityRole="button" style={styles.readButton} onPress={markRead}
          disabled={!position || readStatus === 'Saving…' || readStatus === 'Marked as read'}>
          <Text style={styles.retry}>{readStatus || 'Mark as read'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  </View>;
}

const styles = StyleSheet.create({
  reader: { flex: 1, backgroundColor: colors.background },
  document: { flex: 1, backgroundColor: '#EEE5DE' },
  footer: { backgroundColor: colors.background, borderTopWidth: StyleSheet.hairlineWidth, borderColor: studio.line },
  controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  page: { color: studio.muted, fontSize: 13, paddingVertical: 8 },
  readButton: { justifyContent: 'center', minHeight: 46, paddingHorizontal: 10, paddingVertical: 8 },
  center: { flex: 1, backgroundColor: colors.background, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 16 },
  message: { color: colors.textDark, textAlign: 'center' },
  retry: { color: studio.orange, fontWeight: '600' },
});
