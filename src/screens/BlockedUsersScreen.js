import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { collection, deleteDoc, doc, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { disambiguateUsers } from '../domain/userDisplay';
import { StudioScreen, studioStyles, studio } from '../components/StudioScreen';
import { colors } from '../theme/colors';

export default function BlockedUsersScreen() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const uid = auth.currentUser?.uid;

  useEffect(() => {
    if (!uid) { setLoading(false); return; }
    return onSnapshot(collection(db, 'users', uid, 'blocked_users'),
      snap => {
        setItems(snap.docs.map(d => ({ id: d.id, ...d.data() })));
        setLoading(false);
      },
      () => setLoading(false));
  }, [uid]);

  const unblock = item => {
    if (!uid) return;
    Alert.alert('Unblock user?', 'Their posts and replies will become visible in your forum again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unblock', onPress: async () => {
        try {
          await deleteDoc(doc(db, 'users', uid, 'blocked_users', item.id));
        } catch {
          Alert.alert('Could not unblock user', 'Please try again.');
        }
      } },
    ]);
  };

  const formatBlocked = disambiguateUsers(
    items.map(item => ({ username: item.username || 'Blocked user', authorUid: item.id })),
  );

  return <StudioScreen header>
    <Text accessibilityRole="header" style={studioStyles.heading}>Blocked users</Text>
    <Text style={studioStyles.body}>Blocked members are hidden from your community forum.</Text>
    {loading ? <ActivityIndicator color={colors.primary}/> :
      items.length === 0 ? <View style={studioStyles.card}>
        <Text style={studioStyles.body}>You have not blocked anyone.</Text>
      </View> :
      items.map(item => {
        const display = formatBlocked({ username: item.username || 'Blocked user', authorUid: item.id });
        return <View key={item.id} style={styles.row}>
          <Text style={styles.name}>{display}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Unblock ${display}`}
            style={styles.unblockBtn} onPress={() => unblock(item)}>
            <Text style={styles.unblockText}>Unblock</Text>
          </TouchableOpacity>
        </View>;
      })}
  </StudioScreen>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 14, borderWidth: 1, borderColor: studio.line, backgroundColor: '#fff', gap: 12 },
  name: { flex: 1, fontSize: 15, fontWeight: '600', color: studio.ink },
  unblockBtn: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: studio.line },
  unblockText: { color: studio.orange, fontWeight: '600', fontSize: 14 },
});
