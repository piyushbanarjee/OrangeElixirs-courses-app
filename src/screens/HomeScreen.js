import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  Image,
} from 'react-native';
import { auth } from '../config/firebase';
import { colors } from '../theme/colors';

export default function HomeScreen({ navigation }) {
  const currentUser = auth.currentUser;
  
  // Extract first name dynamically for a simple, friendly greeting (perfect for 12-14 y/o)
  const userName = currentUser?.displayName ? currentUser.displayName.split(' ')[0] : 'Student';
  const userPhoto = currentUser?.photoURL || null;

  return (
    <SafeAreaView style={styles.container}>

      {/* Top Bar */}
      <View style={styles.topBar}>
        {userPhoto ? (
          <Image source={{ uri: userPhoto }} style={styles.avatarImage} />
        ) : (
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {userName[0]?.toUpperCase()}
            </Text>
          </View>
        )}
        <Text style={styles.brandName}>Orange Elixers</Text>
        <TouchableOpacity>
          <Text style={styles.bell}>🔔</Text>
        </TouchableOpacity>
      </View>

      {/* Greeting */}
      <View style={styles.greetingContainer}>
        <Text style={styles.greeting}>Good morning, {userName} 👋</Text>
        <Text style={styles.subGreeting}>Let's learn something exciting today!</Text>
      </View>

      {/* Forum Card */}
      <TouchableOpacity
        style={styles.forumCard}
        onPress={() => navigation.navigate('Forum')}
        activeOpacity={0.9}
      >
        <View style={styles.freeBadge}>
          <Text style={styles.freeBadgeText}>Free Community</Text>
        </View>
        <Text style={styles.forumIcon}>💬</Text>
        <Text style={styles.cardTitle}>Educational Forum</Text>
        <Text style={styles.cardSubtitle}>
          Ask finance questions, join discussion rooms, and learn with friends. No subscription required!
        </Text>
      </TouchableOpacity>

      {/* Courses Card */}
      <TouchableOpacity
        style={styles.coursesCard}
        onPress={() => navigation.navigate('Courses')}
        activeOpacity={0.9}
      >
        <View style={styles.premiumBadge}>
          <Text style={styles.premiumBadgeText}>Premium Access</Text>
        </View>
        <Text style={styles.lockIcon}>🔒</Text>
        <Text style={styles.coursesCardTitle}>22-Day Money Masterclass</Text>
        <Text style={styles.coursesCardSubtitle}>
          Become a finance wizard! Simple daily lessons on savings, investing, and stocks. Only ₹2,000.
        </Text>
      </TouchableOpacity>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 16,
  },
  brandName: {
    fontSize: 24,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  bell: {
    fontSize: 20,
  },
  greetingContainer: {
    paddingHorizontal: 20,
    marginVertical: 20,
  },
  greeting: {
    fontSize: 26,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  subGreeting: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 4,
  },
  forumCard: {
    backgroundColor: colors.white,
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  freeBadge: {
    backgroundColor: colors.peach,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
    marginBottom: 12,
  },
  freeBadgeText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  forumIcon: {
    fontSize: 28,
    alignSelf: 'flex-end',
    marginTop: -30,
  },
  cardTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 8,
  },
  cardSubtitle: {
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
  },
  coursesCard: {
    backgroundColor: colors.primary,
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  premiumBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
    marginBottom: 12,
  },
  premiumBadgeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  lockIcon: {
    fontSize: 28,
    alignSelf: 'flex-end',
    marginTop: -30,
  },
  coursesCardTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.white,
    marginBottom: 8,
  },
  coursesCardSubtitle: {
    fontSize: 14,
    color: 'rgba(255, 255, 255, 0.85)',
    lineHeight: 20,
  },
});