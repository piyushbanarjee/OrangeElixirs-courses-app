import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { colors } from './src/theme/colors';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <SafeAreaProvider>
          <View style={styles.fallback}>
            <Text accessibilityRole="header" style={styles.title}>Something went wrong</Text>
            <Text style={styles.copy}>The app ran into an unexpected error. Restart to continue.</Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.button}
              onPress={() => {
                this.setState({ hasError: false });
                this.props.onRestart?.();
              }}
            >
              <Text style={styles.buttonText}>Restart</Text>
            </TouchableOpacity>
          </View>
        </SafeAreaProvider>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [restartKey, setRestartKey] = React.useState(0);
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" translucent backgroundColor="transparent"/>
      <ErrorBoundary onRestart={() => setRestartKey(k => k + 1)}>
        <AppNavigator key={restartKey}/>
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  fallback: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.textDark,
  },
  copy: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  button: {
    marginTop: 8,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
    minHeight: 46,
    justifyContent: 'center',
  },
  buttonText: {
    color: '#fff',
    fontWeight: '700',
    fontSize: 15,
  },
});
