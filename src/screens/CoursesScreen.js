import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  SafeAreaView,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { auth, db } from '../config/firebase';
import { doc, getDoc, setDoc, collection, getDocs, query, orderBy } from 'firebase/firestore';
import { colors } from '../theme/colors';


export default function CoursesScreen({ navigation }) {
  const [courses, setCourses] = useState([]);
  const [userProgress, setUserProgress] = useState({});

  useEffect(() => {
    loadCourses();
  }, []);

  const loadCourses = async () => {
    try {
      const q = query(collection(db, 'courses'), orderBy('createdAt', 'desc'));
      const querySnapshot = await getDocs(q);
      const customCourses = [];
      querySnapshot.forEach((doc) => {
        customCourses.push({ id: doc.id, ...doc.data() });
      });
      
      setCourses(customCourses);

      // Fetch user progress for all courses
      const currentUser = auth.currentUser;
      if (currentUser) {
        const progressQ = query(collection(db, 'users', currentUser.uid, 'user_progress'));
        const progressSnap = await getDocs(progressQ);
        const progressMap = {};
        progressSnap.forEach((doc) => {
          progressMap[doc.id] = doc.data().completedModuleIds || [];
        });
        setUserProgress(progressMap);
      }
    } catch (err) {
      console.error('Error loading courses:', err);
      Alert.alert('Database Connection Failed', err.message);
    }
  };

  const renderCourse = ({ item }) => {
    // Calculate progress
    let calculatedProgress = item.progress || 0;
    if (item.modules && item.modules.length > 0) {
      const completedModuleIds = userProgress[item.id] || [];
      calculatedProgress = Math.round((completedModuleIds.length / item.modules.length) * 100);
    }

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => navigation.navigate('CoursePlayer', { course: item })}
        activeOpacity={0.9}
      >
        {/* Card Header & Locked State */}
        <View style={styles.thumbnail}>
          <Text style={styles.category}>{item.category}</Text>
        </View>

        {/* Card Info */}
        <View style={styles.cardInfo}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.duration}>⏱ {item.duration}</Text>
          </View>
          <Text style={styles.description}>{item.description}</Text>
          
          {calculatedProgress > 0 && (
            <View style={styles.progressContainer}>
              <Text style={styles.progressLabel}>
                Progress <Text style={styles.progressPercent}>{calculatedProgress}%</Text>
              </Text>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${calculatedProgress}%` }]} />
              </View>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Orange Elixers Academy</Text>
        <Text style={styles.headerSubtitle}>
          Simple daily lectures to become a personal finance master!
        </Text>
      </View>

      {/* Course List */}
      <FlatList
        data={courses}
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
    height: 100,
    backgroundColor: colors.primary,
    justifyContent: 'flex-end',
    padding: 12,
  },
  category: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 10,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.2)',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  cardInfo: {
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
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
  description: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 18,
    marginBottom: 10,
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