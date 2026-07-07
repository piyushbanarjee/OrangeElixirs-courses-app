import React, { useState } from 'react';
import { StyleSheet, View, ActivityIndicator, Text, Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import { colors } from '../theme/colors';

import * as ScreenOrientation from 'expo-screen-orientation';

export default function PdfViewerScreen({ route, navigation }) {
  const { pdfUrl } = route.params;
  const [loading, setLoading] = useState(true);

  React.useEffect(() => {
    // Unlock orientation to allow auto-rotate (all orientations)
    ScreenOrientation.unlockAsync();

    return () => {
      // Lock back to portrait when leaving the screen
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    };
  }, []);

  // For Android, we use Google Docs Viewer. iOS handles PDFs natively in WebView.
  const webViewUrl = Platform.OS === 'android' 
    ? `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(pdfUrl)}`
    : pdfUrl;

  return (
    <View style={styles.container}>
      
      {pdfUrl ? (
        <View style={styles.webViewContainer}>
          <WebView
            source={{ uri: webViewUrl }}
            style={styles.webview}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={() => setLoading(false)}
            onError={(e) => console.log('WebView error: ', e.nativeEvent)}
            startInLoadingState={true}
            renderLoading={() => (
              <View style={styles.loaderContainer}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.loaderText}>Loading Study Notes...</Text>
              </View>
            )}
          />
        </View>
      ) : (
        <View style={styles.loaderContainer}>
          <Text style={styles.loaderText}>Invalid PDF URL</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  webViewContainer: {
    flex: 1,
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  loaderContainer: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    zIndex: 5,
  },
  loaderText: {
    marginTop: 10,
    color: colors.primary,
    fontWeight: '600',
  }
});
