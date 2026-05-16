import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
} from 'react-native';
import { colors } from '../theme/colors';

export default function HomeScreen({ navigation }) {
  const userName = 'Alex';

  return (
    <SafeAreaView style={styles.container}>

      {/* Top Bar */}
      <View style={styles.topBar}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>A</Text>
        </View>
        <Text style={styles.brandName}>Orange Elixers</Text>
        <TouchableOpacity>
          <Text style={styles.bell}>🔔</Text>
        </TouchableOpacity>
      </View>

      {/* Greeting */}
      <View style={styles.greetingContainer}>
        <Text style={styles.greeting}>Good morning, {userName}</Text>
        <Text style={styles.subGreeting}>Find your stillness today.</Text>
      </View>

      {/* Forum Card */}
      <TouchableOpacity
        style={styles.forumCard}
        onPress={() => navigation.navigate('Forum')}
      >
        <View style={styles.freeBadge}>
          <Text style={styles.freeBadgeText}>Free</Text>
        </View>
        <Text style={styles.forumIcon}>💬</Text>
        <Text style={styles.cardTitle}>Community Forum</Text>
        <Text style={styles.cardSubtitle}>
          Connect with others, share your journey, and find daily inspiration.
        </Text>
      </TouchableOpacity>

      {/* Courses Card */}
      <TouchableOpacity
        style={styles.coursesCard}
        onPress={() => navigation.navigate('Courses')}
      >
        <View style={styles.premiumBadge}>
          <Text style={styles.premiumBadgeText}>Premium</Text>
        </View>
        <Text style={styles.lockIcon}>🔒</Text>
        <Text style={styles.coursesCardTitle}>Master Courses</Text>
        <Text style={styles.coursesCardSubtitle}>
          Unlock deep-dive sessions into stocks, trading, and market analysis.
        </Text>
      </TouchableOpacity>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex:1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'run',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical:12,
  },
  avatar: {
    width:40,
    height:40,
    borderRadius:20,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 16,
  },
  brandName: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  subGreeting: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop:4,
  },
  forumCard: {
    backgroundColor: colors.white,
    margineHorizontal: 20,
    borderRadius:16,
    padding: 20, 
    marginBottom:16,
    shadowColor: colors.cardShadow,
    shadowOffset: {width: 0, height:4},
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elavation:3,
  },
  freeBadge:{
    backgroundColor: colors.peach,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical:8,
    borderRadius: 20,
    marginBottom: 12,
  },
  freeBadgeText: {
    color: colors.primary,
    fontSize:12,
    fontWeight: '600',
  },
  forumIcon:{
    fontSize: 28,
    alignSelf: 'flex-end',
    marginTop:-30,
  },
  cardTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textMuted,
    lineHeight: 20,
  },
  coursesCard: {
    backgroundColor: colors.primary,
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
  },
  premiumBadge:{
    backgroundColor: 'rgba(255,255,255,0.3)',
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 20,
    marginBottom: 12,
  },
  lockIcon:{
    fontSize: 28,
    alignSelf: 'flex-end',
    marginTop: -30,
  },
  coursesCardTitle:{
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.white,
    marginBottom: 8,
  },
  coursesCardSubtitle:{
    fontSize:14,
    color: 'rgba(255,255,255,0.8)',
    lineHeight: 20,
  },
});