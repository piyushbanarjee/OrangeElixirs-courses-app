import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { auth } from '../config/firebase';
import { StudioScreen, studioStyles } from '../components/StudioScreen';
import { colors } from '../theme/colors';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess } from '../domain/learning.mjs';

export default function ProfileScreen({ navigation }) {
  const user = auth.currentUser;
  const { course, clockOffset } = useCourse('orange-elixirs-course');
  const access = remainingAccess(course?.access, Date.now() + clockOffset);
  return <StudioScreen tab>
    <Text accessibilityRole="header" style={studioStyles.heading}>Profile</Text>
    <View style={styles.userCard}>
      {user?.photoURL
        ? <Image source={{ uri: user.photoURL }} style={styles.avatar} accessible={false}/>
        : <View style={styles.avatarPlaceholder}><Text style={styles.avatarInitial}>{(user?.displayName || 'S')[0].toUpperCase()}</Text></View>}
      <View style={styles.userDetails}>
        <Text numberOfLines={2} style={styles.name}>{user?.displayName || 'Student'}</Text>
        <Text selectable numberOfLines={2} style={styles.email}>{user?.email}</Text>
      </View>
    </View>
    <View style={styles.accessCard}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>Course access</Text>
      <Text style={styles.accessLabel}>{access.label}</Text>
      <TouchableOpacity accessibilityRole="button" style={styles.primaryButton}
        onPress={() => navigation.navigate('Courses')}>
        <Ionicons name="book-outline" size={18} color={colors.bgCard}/>
        <Text style={styles.primaryLabel}>Open course</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" style={styles.secondaryButton}
        onPress={() => navigation.navigate('PurchaseHistory')}>
        <Ionicons name="receipt-outline" size={18} color={colors.textSecondary}/>
        <Text style={styles.secondaryLabel}>Purchase history</Text>
      </TouchableOpacity>
    </View>
    <TouchableOpacity accessibilityRole="button" style={styles.settingsRow}
      onPress={() => navigation.navigate('Settings')}>
      <View style={styles.settingsLabel}>
        <Ionicons name="settings-outline" size={19} color={colors.textSecondary}/>
        <Text style={styles.settingsText}>Settings</Text>
      </View>
      <Ionicons name="chevron-forward" size={19} color={colors.textMuted}/>
    </TouchableOpacity>
  </StudioScreen>;
}

const card = {
  backgroundColor: colors.bgCard,
  borderRadius: 18,
  borderWidth: 1,
  borderColor: colors.borderSubtle,
  shadowColor: colors.shadowColor,
  shadowOpacity: colors.shadowOpacity,
  shadowRadius: colors.shadowRadius,
  shadowOffset: colors.shadowOffset,
  elevation: colors.elevation,
};

const styles = StyleSheet.create({
  userCard: { ...card, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 56, height: 56, borderRadius: 28 },
  avatarPlaceholder: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { color: colors.brandPrimary, fontSize: 21, fontWeight: '700' },
  userDetails: { flex: 1, gap: 4 },
  name: { color: colors.textPrimary, fontFamily: 'serif', fontSize: 20, fontWeight: '600' },
  email: { color: colors.textSecondary, fontSize: 13 },
  accessCard: { ...card, padding: 18, gap: 12 },
  sectionTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  accessLabel: { alignSelf: 'flex-start', color: colors.textPrimary, backgroundColor: colors.brandSoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, fontSize: 14, fontWeight: '600' },
  primaryButton: { height: 48, borderRadius: 12, backgroundColor: colors.brandPrimary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryLabel: { color: colors.bgCard, fontSize: 15, fontWeight: '700' },
  secondaryButton: { height: 48, borderRadius: 12, backgroundColor: colors.bgCard, borderWidth: 1, borderColor: colors.borderSubtle, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondaryLabel: { color: colors.textPrimary, fontSize: 15, fontWeight: '600' },
  settingsRow: { height: 52, paddingHorizontal: 16, backgroundColor: colors.bgCard, borderRadius: 14, borderWidth: 1, borderColor: colors.borderSubtle, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  settingsLabel: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  settingsText: { color: colors.textPrimary, fontWeight: '600', fontSize: 15 },
});
