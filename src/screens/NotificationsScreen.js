import React, { useEffect, useState } from 'react';
import { Text, FlatList, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { collection, doc, limit, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { resolveNotificationTarget } from '../domain/deepLinks.mjs';
import { colors } from '../theme/colors';

export default function NotificationsScreen({ navigation }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) { setLoading(false); return undefined; }
    return onSnapshot(
      query(collection(db, 'users', user.uid, 'notifications'), orderBy('createdAt', 'desc'), limit(100)),
      snapshot => {
        setItems(snapshot.docs.map(item => ({ ...item.data(), id: item.id })));
        setLoading(false);
        setError('');
      },
      () => {
        setError('Could not load notifications. Please try again later.');
        setLoading(false);
      },
    );
  }, []);

  const open = async item => {
    try {
      await updateDoc(doc(db, 'users', auth.currentUser.uid, 'notifications', item.id), { read: true });
      const target = resolveNotificationTarget(item);
      if (target) navigation.navigate(target.name, target.params);
    } catch (_) {
      setError('Could not open this notification. Please try again.');
    }
  };

  return (
    <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.container}>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} color={colors.primary}/>
      ) : (
        <FlatList
          data={items}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={<Text style={styles.empty}>Replies and community updates will appear here.</Text>}
          renderItem={({ item }) => (
            <TouchableOpacity onPress={() => open(item)} style={[styles.card, !item.read && styles.unread]}>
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
  list: { padding: 20 },
  card: { padding: 18, borderRadius: 12, backgroundColor: colors.white, marginBottom: 12 },
  unread: { borderLeftWidth: 3, borderLeftColor: colors.primary },
  message: { fontSize: 14, color: colors.textDark, lineHeight: 21 },
  bold: { fontWeight: '600' },
  date: { fontSize: 11, color: colors.textMuted, marginTop: 9 },
  empty: { color: colors.textMuted, textAlign: 'center', lineHeight: 22 },
  error: { color: colors.coral, paddingHorizontal: 20, marginTop: 12 },
});
