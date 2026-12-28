import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { auth } from '../config/firebase';
import { useContentBundle } from '../hooks/useContentBundle';
import { getSupportUnreadCount } from '../services/supportApi';
import { colors } from '../theme/colors';

export default function NotificationsScreen({ navigation }) {
  const { bundle, loading, markAnnouncementsRead, refresh } = useContentBundle();
  const [supportUnread, setSupportUnread] = useState(0);

  useFocusEffect(
    useCallback(() => {
      refresh();
      markAnnouncementsRead();
      if (auth.currentUser) {
        getSupportUnreadCount()
          .then(res => setSupportUnread(Number.isInteger(res?.unreadCount) ? res.unreadCount : 0))
          .catch(() => {});
      } else {
        setSupportUnread(0);
      }
    }, [markAnnouncementsRead, refresh]),
  );

  const announcements = [...(bundle.announcements || [])].sort((a, b) =>
    (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''),
  );

  return (
    <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>Updates</Text>
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.supportBanner}
        onPress={() => navigation.navigate('Support')}
      >
        <Ionicons name="help-buoy-outline" size={20} color={colors.brandPrimary}/>
        <View style={{ flex: 1 }}>
          <Text style={styles.announcementTitle}>Help & my requests</Text>
          <Text style={styles.supportSub}>
            {supportUnread > 0
              ? `${supportUnread} unread reply from support`
              : 'Submit a request or check existing tickets'}
          </Text>
        </View>
        {supportUnread > 0 && (
          <View style={styles.unreadPill}>
            <Text style={styles.unreadPillText}>{supportUnread}</Text>
          </View>
        )}
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/>
      </TouchableOpacity>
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
  supportBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginTop: 6, marginBottom: 4, padding: 14, borderRadius: 14, backgroundColor: '#fff', borderWidth: 1, borderColor: '#EAD0BF' },
  supportSub: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  unreadPill: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.brandPrimary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  unreadPillText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});
