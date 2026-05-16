import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Alert,
} from 'react-native';
import { colors } from '../theme/colors';

export default function ProfileScreen({ navigation }) {
  const user = {
    name: 'Alex Sharma',
    email: 'alex@gmail.com',
    plan: 'Free Plan',
    renewDate: null,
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
          onPress: () => navigation.replace('SignUp'),
        },
      ]
    );
  };

  const settings = [
    { label: 'Change PIN', icon: '🔑', onPress: () => navigation.navigate('PinSetup') },
    { label: 'Notifications', icon: '🔔', onPress: () => {} },
  ];

  return (
    <SafeAreaView style={styles.container}>

      {/* Avatar */}
      <View style={styles.avatarContainer}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {user.name[0]}
          </Text>
        </View>
        <Text style={styles.name}>{user.name}</Text>
        <View style={styles.planBadge}>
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
        <TouchableOpacity style={styles.manageButton}>
          <Text style={styles.manageButtonText}>
            {user.plan === 'Free Plan' ? 'Upgrade to Premium' : 'Manage'}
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