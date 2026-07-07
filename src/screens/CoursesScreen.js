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


const FINANCE_COURSES = [
  {
    id: '1',
    title: '💸 Money Basics 101',
    category: 'FOUNDATION',
    duration: '15m',
    progress: 80,
    isPremium: false,
    description: 'Learn where money comes from, how banks keep it safe, and the smart way to budget your allowance!',
  },
  {
    id: '2',
    title: '📈 How Businesses & Stocks Work',
    category: 'STOCKS',
    duration: '30m',
    progress: 0,
    isPremium: true,
    description: 'What actually happens when you buy a share of Apple or Disney? Understand company basics made super simple.',
  },
  {
    id: '3',
    title: '🌱 The Magic of Compound Interest',
    category: 'INVESTING',
    duration: '40m',
    progress: 0,
    isPremium: true,
    description: 'Einstein called it the eighth wonder of the world. Learn how to let your money grow by itself over time.',
  },
  {
    id: '4',
    title: '🛡️ Smart Money Choices & Safety',
    category: 'RISK',
    duration: '25m',
    progress: 0,
    isPremium: true,
    description: 'Learn how to spot internet tricks, protect your savings, and manage risks when choosing where to invest.',
  },
];

export default function CoursesScreen({ navigation }) {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [courses, setCourses] = useState(FINANCE_COURSES);
  const [userProgress, setUserProgress] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    checkSubscriptionStatus();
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
      
      // Combine custom admin courses with the default mock courses for a full catalog
      setCourses([...customCourses, ...FINANCE_COURSES]);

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

  const checkSubscriptionStatus = async () => {
    try {
      const currentUser = auth.currentUser;
      if (currentUser?.email) {
        const premiumDoc = await getDoc(doc(db, 'premium_users', currentUser.email.toLowerCase()));
        if (premiumDoc.exists() && premiumDoc.data().active) {
          setIsSubscribed(true);
        }
      }
    } catch (error) {
      console.error('Subscription read error:', error);
      Alert.alert('Subscription Check Failed', error.message);
    }
  };

  const handleSubscribe = async () => {
    setSubmitting(true);
    try {
      const currentUser = auth.currentUser;
      if (currentUser?.email) {
        await setDoc(doc(db, 'premium_users', currentUser.email.toLowerCase()), {
          email: currentUser.email,
          active: true,
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }

      setIsSubscribed(true);
      setModalVisible(false);
      Alert.alert(
        'Subscription Activated! 🎉',
        'Welcome to Orange Elixers Premium!\n\nYou now have full 22-day access to all Masterclasses, lectures, and your verified subscriber badge.'
      );
    } catch (error) {
      console.error('Subscription write error:', error);
      Alert.alert('Subscription Failed', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderCourse = ({ item }) => {
    const locked = item.isPremium && !isSubscribed;
    
    // Calculate progress
    let calculatedProgress = item.progress || 0;
    if (item.modules && item.modules.length > 0) {
      const completedModuleIds = userProgress[item.id] || [];
      calculatedProgress = Math.round((completedModuleIds.length / item.modules.length) * 100);
    }

    return (
      <TouchableOpacity
        style={styles.card}
        disabled={locked}
        onPress={() => !locked && navigation.navigate('CoursePlayer', { course: item })}
        activeOpacity={locked ? 1 : 0.9}
      >
        {/* Card Header & Locked State */}
        <View style={styles.thumbnail}>
          <Text style={styles.category}>{item.category}</Text>
          {locked && (
            <View style={styles.lockOverlay}>
              <Text style={styles.lockIcon}>🔒 PREMIUM ONLY</Text>
              <TouchableOpacity 
                style={styles.subscribeButton}
                onPress={() => setModalVisible(true)}
              >
                <Text style={styles.subscribeText}>Unlock Course</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Card Info */}
        <View style={styles.cardInfo}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.duration}>⏱ {item.duration}</Text>
          </View>
          <Text style={styles.description}>{item.description}</Text>
          
          {!locked && calculatedProgress > 0 && (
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
        
        {isSubscribed ? (
          <View style={styles.activeBanner}>
            <Text style={styles.activeBannerText}>⚡ PREMIUM ACCOUNT ACTIVATED</Text>
          </View>
        ) : (
          <TouchableOpacity 
            style={styles.lockedBanner}
            onPress={() => setModalVisible(true)}
          >
            <Text style={styles.lockedBannerText}>🔒 UPGRADE FOR FULL COURSE ACCESS</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Course List */}
      <FlatList
        data={courses}
        keyExtractor={item => item.id}
        renderItem={renderCourse}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      />

      {/* Subscription Paywall Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            
            {/* Close Button */}
            <TouchableOpacity 
              style={styles.closeButton} 
              onPress={() => setModalVisible(false)}
              disabled={submitting}
            >
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>

            {/* Banner Logo */}
            <View style={styles.modalHeaderAccent}>
              <Text style={styles.premiumIcon}>🍊</Text>
              <Text style={styles.premiumTitle}>Orange Elixers Premium</Text>
              <Text style={styles.premiumSubtitle}>22-Day Financial Literacy Journey</Text>
            </View>

            {/* Features */}
            <View style={styles.featuresList}>
              <View style={styles.featureRow}>
                <Text style={styles.checkIcon}>✅</Text>
                <Text style={styles.featureText}>Full access to all technical and advanced courses</Text>
              </View>
              <View style={styles.featureRow}>
                <Text style={styles.checkIcon}>✅</Text>
                <Text style={styles.featureText}>Verified Premium Subscriber Badge on your posts</Text>
              </View>
              <View style={styles.featureRow}>
                <Text style={styles.checkIcon}>✅</Text>
                <Text style={styles.featureText}>Simple 22-day learning structure perfect for teens</Text>
              </View>
            </View>

            {/* Price Box */}
            <View style={styles.priceBox}>
              <Text style={styles.pricePeriod}>22 DAYS ACCESS</Text>
              <Text style={styles.priceAmount}>₹2,000</Text>
              <Text style={styles.priceLabel}>All-inclusive, secure one-time payment</Text>
            </View>

            {/* Pay Button */}
            <TouchableOpacity 
              style={[styles.payButton, submitting && { opacity: 0.7 }]}
              onPress={handleSubscribe}
              disabled={submitting}
              activeOpacity={0.8}
            >
              {submitting ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text style={styles.payButtonText}>Pay ₹2,000 & Subscribe</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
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
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700',
  },
  activeBanner: {
    backgroundColor: '#E2FBE9',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  activeBannerText: {
    fontSize: 11,
    color: '#1E7E34',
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
  lockOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255, 235, 220, 0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  lockIcon: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  subscribeButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
  },
  subscribeText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: 'bold',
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
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
  },
  closeButton: {
    alignSelf: 'flex-end',
    padding: 4,
  },
  closeText: {
    fontSize: 20,
    color: colors.textMuted,
  },
  modalHeaderAccent: {
    alignItems: 'center',
    marginBottom: 20,
  },
  premiumIcon: {
    fontSize: 48,
    marginBottom: 8,
  },
  premiumTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  premiumSubtitle: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 4,
  },
  featuresList: {
    marginBottom: 24,
    gap: 12,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  checkIcon: {
    fontSize: 16,
  },
  featureText: {
    fontSize: 14,
    color: colors.textDark,
    flex: 1,
  },
  priceBox: {
    backgroundColor: colors.background,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: colors.peach,
  },
  pricePeriod: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 4,
  },
  priceAmount: {
    fontSize: 32,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 4,
  },
  priceLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  payButton: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  payButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
});