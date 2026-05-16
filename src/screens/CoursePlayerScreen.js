import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import { colors } from '../theme/colors';

const DUMMY_COURSE = {
  title: 'Candlestick Patterns Masterclass',
  category: 'TECHNICAL',
  duration: '45m',
  description: 'Master the art of reading candlestick patterns to predict market movements with confidence. This course covers all major patterns used by professional traders.',
  modules: [
    { id: '1', title: 'Introduction to Candlesticks', duration: '5m', completed: true },
    { id: '2', title: 'Bullish Patterns', duration: '10m', completed: true },
    { id: '3', title: 'Bearish Patterns', duration: '10m', completed: false },
    { id: '4', title: 'Reversal Patterns', duration: '10m', completed: false },
    { id: '5', title: 'Putting It All Together', duration: '10m', completed: false },
  ],
};

export default function CoursePlayerScreen({ navigation }) {
  const [activeModule, setActiveModule] = useState(DUMMY_COURSE.modules[0]);

  const completedCount = DUMMY_COURSE.modules.filter(m => m.completed).length;
  const progress = Math.round((completedCount / DUMMY_COURSE.modules.length) * 100);

  return (
    <SafeAreaView style={styles.container}>

      {/* Back Button */}
      <TouchableOpacity
        style={styles.backButton}
        onPress={() => navigation.goBack()}
      >
        <Text style={styles.backText}>← Back</Text>
      </TouchableOpacity>

      <ScrollView showsVerticalScrollIndicator={false}>

        {/* Video Player Placeholder */}
        <View style={styles.videoPlayer}>
          <Text style={styles.playIcon}>▶</Text>
          <Text style={styles.videoTitle}>{activeModule.title}</Text>
        </View>

        {/* Course Info */}
        <View style={styles.courseInfo}>
          <Text style={styles.courseTitle}>{DUMMY_COURSE.title}</Text>
          <Text style={styles.courseDescription}>{DUMMY_COURSE.description}</Text>

          {/* Progress */}
          <View style={styles.progressContainer}>
            <Text style={styles.progressLabel}>
              Progress <Text style={styles.progressPercent}>{progress}%</Text>
            </Text>
            <View style={styles.progressBar}>
              <View style={[styles.progressFill, { width: `${progress}%` }]} />
            </View>
          </View>
        </View>

        {/* Module List */}
        <View style={styles.moduleList}>
          <Text style={styles.moduleListTitle}>Course Modules</Text>
          {DUMMY_COURSE.modules.map((module, index) => (
            <TouchableOpacity
              key={module.id}
              style={[
                styles.moduleRow,
                activeModule.id === module.id && styles.moduleRowActive,
              ]}
              onPress={() => setActiveModule(module)}
            >
              <View style={[
                styles.moduleNumber,
                module.completed && styles.moduleNumberCompleted,
              ]}>
                <Text style={styles.moduleNumberText}>
                  {module.completed ? '✓' : index + 1}
                </Text>
              </View>
              <View style={styles.moduleInfo}>
                <Text style={[
                  styles.moduleTitle,
                  activeModule.id === module.id && styles.moduleTitleActive,
                ]}>
                  {module.title}
                </Text>
                <Text style={styles.moduleDuration}>{module.duration}</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  backButton: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  backText: {
    fontSize: 16,
    color: colors.primary,
    fontWeight: '600',
  },
  videoPlayer: {
    height: 220,
    backgroundColor: colors.textDark,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  playIcon: {
    fontSize: 48,
    color: colors.white,
  },
  videoTitle: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.7)',
  },
  courseInfo: {
    padding: 20,
  },
  courseTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 8,
  },
  courseDescription: {
    fontSize: 14,
    color: colors.textMuted,
    lineHeight: 20,
    marginBottom: 16,
  },
  progressContainer: {
    marginTop: 4,
  },
  progressLabel: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: 6,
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
  moduleList: {
    padding: 20,
  },
  moduleListTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 16,
  },
  moduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    marginBottom: 8,
    gap: 12,
  },
  moduleRowActive: {
    borderWidth: 1.5,
    borderColor: colors.primary,
  },
  moduleNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moduleNumberCompleted: {
    backgroundColor: colors.primary,
  },
  moduleNumberText: {
    fontSize: 13,
    fontWeight: 'bold',
    color: colors.white,
  },
  moduleInfo: {
    flex: 1,
  },
  moduleTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textDark,
  },
  moduleTitleActive: {
    color: colors.primary,
  },
  moduleDuration: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
});