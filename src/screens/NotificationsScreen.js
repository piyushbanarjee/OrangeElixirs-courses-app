import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { useContentBundle } from '../hooks/useContentBundle';
import { resolveNotificationTarget } from '../domain/deepLinks.mjs';
import { colors } from '../theme/colors';

export default function NotificationsScreen({ navigation }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { bundle, markAnnouncementsRead, refresh } = useContentBundle();

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) { setLoading(false); return undefined; }
    return onSnapshot(
      query(collection(db, 'users', user.uid, 'notifications'), orderBy('createdAt', 'desc'), limit(100)),
      snapshot => {
        setItems(snapshot.docs.map(item => ({ ...item.data(), id: item.id, _kind: 'notification' })));
        setLoading(false);
        setError('');
      },
      () => {
        setError('Could not load updates. Please try again later.');
        setLoading(false);
      },
    );
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      const ids = (bundle.announcements || []).map(a => a.id).filter(Boolean);
      if (ids.length) markAnnouncementsRead(ids);
    }, [bundle.announcements, markAnnouncementsRead, refresh]),
  );

  const openNotification = async item => {
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid, 'notifications', item.id), { read: true });
      const target = resolveNotificationTarget(item);
      if (target) navigation.navigate(target.name, target.params);
    } catch {
      setError('Could not open this update. Please try again.');
    }
  };

  const feed = [
    ...(bundle.announcements || []).map(a => ({ ...a, _kind: 'announcement' })),
    ...items,
  ].sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || ''));

  return (
    <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.container}>
      <Text accessibilityRole="header" style={styles.heading}>Updates</Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading && !feed.length ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary}/>
      ) : (
        <FlatList
          data={feed}
          keyExtractor={item => `${item._kind}:${item.id}`}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>Announcements and account updates will appear here.</Text>}
          renderItem={({ item }) => item._kind === 'announcement' ? (
            <View style={styles.announcementCard}>
              <View style={styles.row}>
                <Ionicons name="megaphone-outline" size={18} color={colors.brandPrimary}/>
                <Text style={styles.announcementTitle}>{item.title}</Text>
              </View>
              <Text style={styles.message}>{item.body}</Text>
              <Text style={styles.date}>
                {item.publishedAt ? new Date(item.publishedAt).toLocaleDateString() : ''}
                {item.legalType ? ` · ${item.legalType.toUpperCase()} v${item.legalVersion}` : ' · Announcement'}
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => openNotification(item)}
              style={[styles.card, !item.read && styles.unread]}
            >
              <Text style={[styles.message, !item.read && styles.bold]}>{item.message}</Text>
              <Text style={styles.date}>
                {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}{!item.read ? ' · Unread' : ''}
              </Text>
            </TouchableOpacity>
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
  card: { minHeight: 56, padding: 16, borderRadius: 14, backgroundColor: colors.white, marginBottom: 12, borderWidth: 1, borderColor: colors.borderSubtle },
  announcementCard: { padding: 16, borderRadius: 14, backgroundColor: colors.bgTinted, marginBottom: 12, borderWidth: 1, borderColor: '#EAD0BF', gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  announcementTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.textPrimary },
  unread: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  message: { fontSize: 14, color: colors.textPrimary, lineHeight: 21 },
  bold: { fontWeight: '700' },
  date: { fontSize: 12, color: colors.textSecondary, marginTop: 6 },
  empty: { color: colors.textSecondary, textAlign: 'center', lineHeight: 22, marginTop: 24 },
  error: { color: colors.coral, paddingHorizontal: 20, marginTop: 8 },
});
