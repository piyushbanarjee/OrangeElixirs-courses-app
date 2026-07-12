import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Alert,
  Image,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth, db } from '../config/firebase';
import { signOut } from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { colors } from '../theme/colors';

export default function ProfileScreen({ navigation }) {
  const currentUser = auth.currentUser;
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [userRole, setUserRole] = useState('user'); // 'user', 'admin', 'owner'

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const getStatus = async () => {
        try {
          if (!currentUser) return;

          // Check global premium status
          if (currentUser.email) {
            const premiumDoc = await getDoc(doc(db, 'premium_users', currentUser.email.toLowerCase()));
            if (premiumDoc.exists() && premiumDoc.data().active) {
              if (isActive) setIsSubscribed(true);
            } else {
              if (isActive) setIsSubscribed(false);
            }
          }

          // Check role from users collection
          const userDoc = await getDoc(doc(db, 'users', currentUser.uid));
          if (userDoc.exists()) {
            const data = userDoc.data();
            if (isActive) {
              if (data.role) {
                setUserRole(data.role);
              } else if (data.isAdmin) {
                setUserRole('admin'); // Fallback for old databases
              } else {
                setUserRole('user');
              }
            }
          } else {
             if (isActive) setUserRole('user');
          }
        } catch (error) {
          console.log('Profile status read error (graceful fallback):', error.message);
          if (isActive) {
            setIsSubscribed(false);
            setUserRole('user');
          }
        }
      };
      getStatus();
      return () => {
        isActive = false;
      };
    }, [currentUser])
  );

  const toggleAdminMode = async () => {
    // Hidden feature: if you long press your avatar and you are just a user, we upgrade you to admin for testing.
    // In a real app this would be removed. But for now we just change 'user' <-> 'admin'. 'owner' can't be toggled here.
    if (!currentUser || userRole === 'owner') return; 
    try {
      const newRole = userRole === 'admin' ? 'user' : 'admin';
      await setDoc(doc(db, 'users', currentUser.uid), {
        role: newRole,
        isAdmin: newRole === 'admin' // for backwards compatibility
      }, { merge: true });
      setUserRole(newRole);
      Alert.alert('Developer Mode', `Admin features are now ${newRole === 'admin' ? 'ENABLED' : 'DISABLED'} on the cloud.`);
    } catch (err) {
      console.error('Error toggling admin mode:', err);
      Alert.alert('Admin Change Failed', err.message);
    }
  };

  const user = {
    name: currentUser?.displayName || 'Active Student',
    email: currentUser?.email || 'student@orangeelixers.com',
    photoURL: currentUser?.photoURL || null,
    plan: isSubscribed ? 'Premium Subscriber' : 'Free Plan',
    renewDate: isSubscribed ? 'June 15, 2026' : null,
  };

  const handleLogout = () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            try {
              // Configure Google Sign-In first to avoid "apiClient is null" crash
              GoogleSignin.configure({
                webClientId: '587786481180-2aig3h9eet68s188e7t9pl30r18t2sqa.apps.googleusercontent.com',
              });
              try {
                await GoogleSignin.signOut();
              } catch (gsError) {
                console.log('Google SignOut error:', gsError);
              }
              await signOut(auth);
              navigation.replace('SignUp');
            } catch (error) {
              console.error('Logout error:', error);
              navigation.replace('SignUp');
            }
          },
        },
      ]
    );
  };

  const settings = [
    { label: 'Change PIN', icon: '🔑', onPress: () => navigation.navigate('PinSetup') },
    { label: 'Notifications', icon: '🔔', onPress: () => {} },
  ];

  if (userRole === 'owner') {
    settings.push({ label: 'Owner Portal', icon: '⚙️', onPress: () => navigation.navigate('AdminDashboard') });
  } else if (userRole === 'admin') {
    settings.push({ label: 'Admin Portal', icon: '⚙️', onPress: () => navigation.navigate('AdminDashboard') });
  }

  return (
    <SafeAreaView style={styles.container}>

      {/* Avatar */}
      <View style={styles.avatarContainer}>
        <TouchableOpacity activeOpacity={0.9} onLongPress={toggleAdminMode}>
          {user.photoURL ? (
            <Image source={{ uri: user.photoURL }} style={styles.avatarImage} />
          ) : (
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {user.name[0]?.toUpperCase()}
              </Text>
            </View>
          )}
        </TouchableOpacity>
        <Text style={styles.name}>{user.name}</Text>
        <View style={[styles.planBadge, user.plan === 'Free Plan' ? { backgroundColor: '#888888' } : { backgroundColor: colors.primary }]}>
          <Text style={styles.planBadgeText}>{user.plan}</Text>
        </View>
      </View>

      {/* Subscription Card */}
      <View style={styles.subscriptionCard}>
        <Text style={styles.subscriptionLabel}>CURRENT PLAN</Text>
        <Text style={styles.subscriptionPlan}>{user.plan}</Text>
        {user.renewDate && (
          <Text style={styles.renewDate}>Renews {user.renewDate}</Text>
        )}
        <TouchableOpacity 
          style={[styles.manageButton, user.plan === 'Free Plan' && { backgroundColor: colors.primary }]}
          onPress={() => {
            if (user.plan === 'Free Plan') {
              navigation.navigate('Courses');
            } else {
              Alert.alert('Orange Elixers Academy', 'Your active ₹2,000 course package provides unlimited lectures, discussions, and educational material. Enjoy learning!');
            }
          }}
        >
          <Text style={styles.manageButtonText}>
            {user.plan === 'Free Plan' ? 'Upgrade to Premium' : 'Manage Subscription'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Settings */}
      <View style={styles.settingsContainer}>
        <Text style={styles.settingsLabel}>ACCOUNT SETTINGS</Text>
        {settings.map((item, index) => (
          <TouchableOpacity
            key={index}
            style={styles.settingsRow}
            onPress={item.onPress}
          >
            <Text style={styles.settingsIcon}>{item.icon}</Text>
            <Text style={styles.settingsText}>{item.label}</Text>
            <Text style={styles.chevron}>›</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Logout */}
      <TouchableOpacity style={styles.logoutRow} onPress={handleLogout}>
        <Text style={styles.logoutText}>Logout</Text>
        <Text style={styles.logoutIcon}>→</Text>
      </TouchableOpacity>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  avatarContainer: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  avatarImage: {
    width: 90,
    height: 90,
    borderRadius: 45,
    marginBottom: 12,
  },
  avatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  avatarText: {
    fontSize: 36,
    color: colors.white,
    fontWeight: 'bold',
  },
  name: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 8,
  },
  planBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: 20,
  },
  planBadgeText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  subscriptionCard: {
    backgroundColor: colors.peach,
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    marginBottom: 24,
  },
  subscriptionLabel: {
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700',
    marginBottom: 4,
  },
  subscriptionPlan: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 4,
  },
  renewDate: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: 12,
  },
  manageButton: {
    backgroundColor: colors.primary,
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 20,
    marginTop: 8,
  },
  manageButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
  settingsContainer: {
    marginHorizontal: 20,
    marginBottom: 8,
  },
  settingsLabel: {
    fontSize: 11,
    color: colors.textMuted,
    fontWeight: '700',
    marginBottom: 12,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
  },
  settingsIcon: {
    fontSize: 18,
    marginRight: 12,
  },
  settingsText: {
    flex: 1,
    fontSize: 15,
    color: colors.textDark,
  },
  chevron: {
    fontSize: 20,
    color: colors.textMuted,
  },
  logoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 20,
    padding: 16,
    borderRadius: 12,
  },
  logoutText: {
    flex: 1,
    fontSize: 15,
    color: colors.coral,
    fontWeight: '600',
  },
  logoutIcon: {
    fontSize: 18,
    color: colors.coral,
  },
});