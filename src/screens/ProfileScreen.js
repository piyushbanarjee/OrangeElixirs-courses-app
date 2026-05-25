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
import { auth } from '../config/firebase';
import { signOut } from 'firebase/auth';
import { colors } from '../theme/colors';

export default function ProfileScreen({ navigation }) {
  const currentUser = auth.currentUser;
  const [isSubscribed, setIsSubscribed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const getStatus = async () => {
        try {
          const status = await AsyncStorage.getItem('user_subscribed');
          if (isActive) {
            setIsSubscribed(status === 'true');
          }
        } catch (error) {
          console.error('Profile subscription read error:', error);
        }
      };
      getStatus();
      return () => {
        isActive = false;
      };
    }, [])
  );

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
    { label: 'Admin Portal', icon: '⚙️', onPress: () => navigation.navigate('AdminDashboard') },
  ];

  return (
    <SafeAreaView style={styles.container}>

      {/* Avatar */}
      <View style={styles.avatarContainer}>
        {user.photoURL ? (
          <Image source={{ uri: user.photoURL }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {user.name[0]?.toUpperCase()}
            </Text>
          </View>
        )}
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