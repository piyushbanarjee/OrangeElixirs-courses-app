import React from 'react';
import { Image, ImageBackground, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';

export const studio = { canvas: colors.background, ink: '#211C18', muted: '#625951', line: '#E6E0D8', orange: '#A83B17', light: '#FBEDE3' };

export function StudioScreen({ children, tab = false, header = false, contentStyle, backgroundImage }) {
  return <SafeAreaView style={[styles.screen, backgroundImage && styles.imageScreen]} edges={header ? ['bottom', 'left', 'right'] : tab ? ['top', 'left', 'right'] : ['top', 'bottom', 'left', 'right']}>
    {backgroundImage && <ImageBackground source={backgroundImage} resizeMode="cover" style={StyleSheet.absoluteFill}/>}
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
      <View style={[styles.content, contentStyle]}>{children}</View>
    </ScrollView>
  </SafeAreaView>;
}

export function StudioBrand({ large = false }) {
  return <View style={styles.brand}>
    <Image source={require('../../assets/orange-elixirs-icon.png')} style={large ? styles.largeMark : styles.mark}
      accessible={false}/>
    <Text style={styles.brandName}>Orange Elixirs</Text>
  </View>;
}

export function StudioButton({ title, onPress, disabled, secondary }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
    onPress={onPress} disabled={disabled}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && styles.dimmed]}>
    <Text style={[styles.buttonLabel, secondary && styles.secondaryLabel]}>{title}</Text>
  </Pressable>;
}

export function StudioLink({ title, onPress, disabled }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
    style={{ alignSelf: 'center', minHeight: 44, padding: 10, justifyContent: 'center' }}>
    <Text style={{ color: studio.muted, textDecorationLine: 'underline', fontSize: 15 }}>{title}</Text>
  </Pressable>;
}

export const studioStyles = StyleSheet.create({
  heading: { fontSize: 34, fontFamily: Platform.OS === 'ios' ? 'Georgia' : 'serif', letterSpacing: -0.9, color: studio.ink },
  body: { fontSize: 16, lineHeight: 24, color: studio.muted },
  label: { fontSize: 15, fontWeight: '600', color: studio.ink },
  card: { padding: 20, borderRadius: 18, borderWidth: 1, borderColor: studio.line, backgroundColor: '#fff', gap: 12 },
  field: { color: studio.ink, fontSize: 16, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: studio.line, backgroundColor: '#fff' },
  error: { color: '#9C291D', fontSize: 15, lineHeight: 22 },
});

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: studio.canvas },
  imageScreen: { backgroundColor: 'transparent' },
  scroll: { flexGrow: 1 },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28, gap: 20, flexGrow: 1 },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  mark: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#fff' },
  largeMark: { width: 62, height: 62, borderRadius: 16, backgroundColor: '#fff' },
  brandName: { flexShrink: 1, fontSize: 18, fontWeight: '700', color: studio.ink },
  button: { backgroundColor: studio.orange, minHeight: 50, paddingHorizontal: 16, paddingVertical: 13, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  buttonLabel: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: studio.line },
  secondaryLabel: { color: studio.ink },
  dimmed: { opacity: 0.58 },
});
