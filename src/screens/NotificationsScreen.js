import React, { useCallback } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useContentBundle } from '../hooks/useContentBundle';
import { colors } from '../theme/colors';

export default function NotificationsScreen() {
  const { bundle, loading, markAnnouncementsRead, refresh } = useContentBundle();

  useFocusEffect(
    useCallback(() => {
      refresh();
      markAnnouncementsRead();
    }, [markAnnouncementsRead, refresh]),
  );

  const announcements = [...(bundle.announcements || [])].sort((a, b) =>
    (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''),
  );

  return (
    <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>Updates</Text>
      {loading && !announcements.length ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary}/>
      ) : (
        <FlatList
          data={announcements}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>Announcements will appear here.</Text>}
          renderItem={({ item }) => (
            <View style={styles.announcementCard}>
              <View style={styles.row}>
                <Ionicons name="megaphone-outline" size={18} color={colors.brandPrimary}/>
                <Text style={styles.announcementTitle}>{item.title}</Text>
              </View>
              <Text style={styles.message}>{item.body}</Text>
              <Text style={styles.date}>
                {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : ''}
                {item.legalType ? ` · ${item.legalType.toUpperCase()} v${item.legalVersion}` : ''}
              </Text>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  heading: { fontSize: 28, fontFamily: 'serif', fontWeight: '700', color: colors.textPrimary, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  list: { padding: 20, paddingTop: 10 },
  announcementCard: { padding: 16, borderRadius: 14, backgroundColor: colors.bgTinted, marginBottom: 12, borderWidth: 1, borderColor: '#EAD0BF', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  announcementTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  message: { fontSize: 14, color: colors.textPrimary, lineHeight: 21 },
  date: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
  empty: { color: colors.textSecondary, textAlign: 'center', lineHeight: 22, marginTop: 24 },
});
