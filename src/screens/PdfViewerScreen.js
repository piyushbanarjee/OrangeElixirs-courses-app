import React, { useEffect, useState } from 'react';
import { StyleSheet, View, ActivityIndicator, Text, Platform, TouchableOpacity } from 'react-native';
import { WebView } from 'react-native-webview';
import * as ScreenOrientation from 'expo-screen-orientation';
import { useLessonMedia } from '../hooks/useLessonMedia';
import { colors } from '../theme/colors';

export default function PdfViewerScreen({ route }) {
  const { courseId, moduleId } = route.params || {};
  const { media, loading, error, retry } = useLessonMedia(courseId, moduleId, 'pdf');
  const [viewerError, setViewerError] = useState('');
  useEffect(() => {
    ScreenOrientation.unlockAsync();
    return () => { ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP); };
  }, []);
  const pdfUrl = media?.pdfUrl;
  const webViewUrl = pdfUrl && (Platform.OS === 'android' ? `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(pdfUrl)}` : pdfUrl);
  if (loading) return <View style={styles.center}><ActivityIndicator size="large" color={colors.primary}/><Text style={styles.message}>Loading study notes…</Text></View>;
  if (error || viewerError || !webViewUrl) return <View style={styles.center}><Text style={styles.message}>{error || viewerError || 'These notes are unavailable.'}</Text><TouchableOpacity onPress={() => { setViewerError(''); retry(); }}><Text style={styles.retry}>Retry notes</Text></TouchableOpacity></View>;
  return <View style={styles.container}><WebView source={{ uri: webViewUrl }} style={styles.container}
    onError={() => setViewerError('Could not load the notes. Please check your connection.')}
    onHttpError={() => setViewerError('The notes viewer is unavailable. Please try again.')}
    startInLoadingState renderLoading={() => <View style={styles.loader}><ActivityIndicator size="large" color={colors.primary}/><Text style={styles.message}>Opening study notes…</Text></View>}/></View>;
}
const styles = StyleSheet.create({ container: { flex: 1, backgroundColor: colors.background }, center: { flex: 1, backgroundColor: colors.background, padding: 24, alignItems: 'center', justifyContent: 'center', gap: 18 }, message: { color: colors.textDark, textAlign: 'center', lineHeight: 22, marginTop: 12 }, retry: { color: colors.primary, fontWeight: '600' }, loader: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' } });
