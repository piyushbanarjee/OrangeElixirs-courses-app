import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { lockSession } from '../security/session';
import { colors } from '../theme/colors';

export default function SplashScreen({ navigation }) {
  useEffect(() => {
    lockSession();
    navigation.replace('Main');
  }, [navigation]);

  return <View style={styles.container} />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
