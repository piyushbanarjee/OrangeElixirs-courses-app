import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Alert,
  Image,
} from 'react-native';
import { auth } from '../config/firebase';
import { signOut } from 'firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { colors } from '../theme/colors';
import { configureGoogleSignIn } from '../config/google';
import { lockSession } from '../security/session';

export default function ProfileScreen({ navigation }) {
  const currentUser = auth.currentUser;

  const user = {
    name: currentUser?.displayName || 'Active Student',
    email: currentUser?.email || 'student@orangeelixers.com',
    photoURL: currentUser?.photoURL || null,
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
            lockSession();
            try {
              try {
                configureGoogleSignIn();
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
    { label: 'Change PIN', icon: '🔑', onPress: () => navigation.navigate('PinLogin', { changePin: true }) },
    { label: 'Notifications', icon: '🔔', onPress: () => navigation.navigate('Notifications') },
    { label: 'My purchases', icon: '🧾', onPress: () => navigation.navigate('PurchaseHistory') },
  ];

  return (
    <SafeAreaView style={styles.container}>

      {/* Avatar */}
      <View style={styles.avatarContainer}>
        <TouchableOpacity activeOpacity={0.9}>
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
