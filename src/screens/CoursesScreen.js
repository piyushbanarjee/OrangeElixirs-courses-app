import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  SafeAreaView,
} from 'react-native';
import { colors } from '../theme/colors';

const DUMMY_COURSES = [
  {
    id: '1',
    title: 'Morning Clarity Breathwork',
    category: 'FOUNDATION',
    duration: '15m',
    progress: 60,
    isPremium: false,
  },
  {
    id: '2',
    title: 'Understanding Candlestick Patterns',
    category: 'TECHNICAL',
    duration: '45m',
    progress: 0,
    isPremium: true,
  },
  {
    id: '3',
    title: 'Risk Management Masterclass',
    category: 'ADVANCED',
    duration: '60m',
    progress: 0,
    isPremium: true,
  },
  {
    id: '4',
    title: 'Reading Market Trends',
    category: 'INTERMEDIATE',
    duration: '30m',
    progress: 0,
    isPremium: true,
  },
];

export default function CoursesScreen({ navigation }) {
  const isSubscribed = false; // will come from Firebase later

  const renderCourse = ({ item }) => {
    const locked = item.isPremium && !isSubscribed;

    return (
<TouchableOpacity
  style={styles.card}
  disabled={locked}
  onPress={() => !locked && navigation.navigate('CoursePlayer')}
>
        {/* Card Thumbnail */}
        <View style={styles.thumbnail}>
          <Text style={styles.category}>{item.category}</Text>
          {locked && (
            <View style={styles.lockOverlay}>
              <Text style={styles.lockIcon}>🔒</Text>
              <TouchableOpacity style={styles.subscribeButton}>
                <Text style={styles.subscribeText}>Subscribe to Unlock</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Card Info */}
        {!locked && (
          <View style={styles.cardInfo}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.duration}>⏱ {item.duration}</Text>
            </View>
            {item.progress > 0 && (
              <View style={styles.progressContainer}>
                <Text style={styles.progressLabel}>
                  Progress <Text style={styles.progressPercent}>{item.progress}%</Text>
                </Text>
                <View style={styles.progressBar}>
                  <View style={[styles.progressFill, { width: `${item.progress}%` }]} />
                </View>
              </View>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>The First Light Journey</Text>
        <Text style={styles.headerSubtitle}>
          Awaken your mind and body with our guided elixirs.
        </Text>
        {!isSubscribed && (
          <View style={styles.lockedBanner}>
            <Text style={styles.lockedBannerText}>🔒 PREMIUM ACCESS LOCKED</Text>
          </View>
        )}
      </View>

      {/* Course List */}
      <FlatList
        data={DUMMY_COURSES}
        keyExtractor={item => item.id}
        renderItem={renderCourse}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: colors.textDark,
    textAlign: 'center',
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 12,
  },
  lockedBanner: {
    backgroundColor: colors.peach,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  lockedBannerText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: 20,
    paddingBottom: 100,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  thumbnail: {
    height: 120,
    backgroundColor: colors.primary,
    justifyContent: 'flex-end',
    padding: 12,
  },
  category: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.2)',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  lockOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,220,200,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  lockIcon: {
    fontSize: 24,
  },
  subscribeButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 20,
  },
  subscribeText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  cardInfo: {
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    flex: 1,
    marginRight: 8,
  },
  duration: {
    fontSize: 12,
    color: colors.textMuted,
  },
  progressContainer: {
    marginTop: 4,
  },
  progressLabel: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 4,
  },
  progressPercent: {
    color: colors.primary,
    fontWeight: '600',
  },
  progressBar: {
    height: 6,
    backgroundColor: colors.peach,
    borderRadius: 3,
  },
  progressFill: {
    height: 6,
    backgroundColor: colors.primary,
    borderRadius: 3,
  },
});