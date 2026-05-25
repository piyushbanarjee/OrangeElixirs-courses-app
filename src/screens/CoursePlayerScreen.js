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

export default function CoursePlayerScreen({ route, navigation }) {
  const { course } = route.params || {};

  // Construct dynamic kid-friendly lectures list based on the chosen category
  const getModulesByCategory = (category) => {
    switch (category) {
      case 'STOCKS':
        return [
          { id: '1', title: '💼 What is a Business?', duration: '5m', completed: true },
          { id: '2', title: '📈 What is a Stock Share?', duration: '7m', completed: false },
          { id: '3', title: '🏛️ How Stock Markets Work', duration: '8m', completed: false },
          { id: '4', title: '📊 Why Stock Prices Change', duration: '10m', completed: false },
        ];
      case 'INVESTING':
        return [
          { id: '1', title: '🌱 What is Interest?', duration: '8m', completed: false },
          { id: '2', title: '💰 Simple vs. Compound Growth', duration: '10m', completed: false },
          { id: '3', title: '✨ The Eighth Wonder of the World', duration: '12m', completed: false },
          { id: '4', title: '⏳ Starting Early is the Secret', duration: '10m', completed: false },
        ];
      case 'RISK':
        return [
          { id: '1', title: '🛡️ Spotting Internet Scams', duration: '6m', completed: true },
          { id: '2', title: '🔑 Protecting Passwords & PINs', duration: '6m', completed: false },
          { id: '3', title: '🌊 What is Financial Risk?', duration: '7m', completed: false },
          { id: '4', title: '🧠 Making Smart Money Decisions', duration: '6m', completed: false },
        ];
      case 'FOUNDATION':
      default:
        return [
          { id: '1', title: '💵 What is Money?', duration: '3m', completed: true },
          { id: '2', title: '🐷 Why do we save cash?', duration: '4m', completed: true },
          { id: '3', title: '🏦 How Banks Keep Money Safe', duration: '4m', completed: false },
          { id: '4', title: '📝 Your First Allowance Budget', duration: '4m', completed: false },
        ];
    }
  };

  const activeCourse = {
    title: course?.title || '💸 Money Basics 101',
    description: course?.description || 'Learn where money comes from, how banks keep it safe, and the smart way to budget your allowance!',
    vimeoId: course?.vimeoId || null,
    modules: course?.modules && course.modules.length > 0 ? course.modules : getModulesByCategory(course?.category || 'FOUNDATION'),
  };

  const [activeModule, setActiveModule] = useState(activeCourse.modules[0]);

  const completedCount = activeCourse.modules.filter(m => m.completed).length;
  const progress = Math.round((completedCount / activeCourse.modules.length) * 100);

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
          {activeModule?.vimeoId ? (
            <View style={styles.vimeoPlaceholder}>
              <Text style={styles.playIcon}>▶</Text>
              <Text style={styles.vimeoText}>Vimeo Stream Ready</Text>
              <Text style={styles.vimeoId}>ID: {activeModule.vimeoId}</Text>
            </View>
          ) : (
            <>
              <Text style={styles.playIcon}>▶</Text>
              <Text style={styles.videoTitle}>{activeModule.title}</Text>
            </>
          )}
        </View>

        {/* Course Info */}
        <View style={styles.courseInfo}>
          <Text style={styles.courseTitle}>{activeCourse.title}</Text>
          <Text style={styles.courseDescription}>{activeCourse.description}</Text>

          {activeModule?.pdfUrl && (
            <TouchableOpacity style={styles.pdfButton} onPress={() => Alert.alert('Downloading PDF...', 'The study notes are opening.')}>
              <Text style={styles.pdfButtonText}>📄 Open Study Notes (PDF)</Text>
            </TouchableOpacity>
          )}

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
          {activeCourse.modules.map((module, index) => (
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

import { Alert } from 'react-native';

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
  vimeoPlaceholder: {
    alignItems: 'center',
    gap: 8,
  },
  vimeoText: {
    color: '#00ADEF', // Vimeo Blue
    fontWeight: 'bold',
    fontSize: 16,
  },
  vimeoId: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 12,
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
  pdfButton: {
    backgroundColor: '#E8F4FF',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#B0D4FF',
    marginBottom: 16,
    alignItems: 'center',
  },
  pdfButtonText: {
    color: '#0056b3',
    fontWeight: 'bold',
    fontSize: 14,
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