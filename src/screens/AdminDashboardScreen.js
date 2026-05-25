import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  Alert,
  Switch
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, addDoc } from 'firebase/auth'; // We'll import db from config
import { db } from '../config/firebase';
import { colors } from '../theme/colors';

export default function AdminDashboardScreen({ navigation }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('FOUNDATION');
  const [description, setDescription] = useState('');
  const [isPremium, setIsPremium] = useState(true);
  const [loading, setLoading] = useState(false);

  const handlePublish = async () => {
    if (!title || !description) {
      Alert.alert('Error', 'Please fill in the title and description.');
      return;
    }

    setLoading(true);
    const newCourse = {
      id: Date.now().toString(),
      title,
      category,
      description,
      isPremium,
      createdAt: new Date().toISOString(),
      modules: [] // Modules will be added in step 2
    };

    try {
      // 1. Save to local storage for instant offline access
      const existing = await AsyncStorage.getItem('admin_courses');
      const courses = existing ? JSON.parse(existing) : [];
      courses.unshift(newCourse);
      await AsyncStorage.setItem('admin_courses', JSON.stringify(courses));

      // 2. Attempt to save to Firestore
      try {
        await addDoc(collection(db, 'courses'), newCourse);
      } catch (err) {
        console.log('Firestore not ready, saved locally:', err.message);
      }

      Alert.alert('Step 1 Complete', 'Course created! Now let\'s add your video modules.', [
        { text: 'Continue', onPress: () => navigation.replace('CourseManager', { course: newCourse }) }
      ]);
    } catch (err) {
      Alert.alert('Error', 'Could not save course.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Admin Portal</Text>
        <View style={{ width: 50 }} />
      </View>

      <ScrollView style={styles.formContainer} showsVerticalScrollIndicator={false}>
        <Text style={styles.subtitle}>Step 1: Create Course</Text>
        <Text style={styles.helperText}>
          Set up the main course details. You will add the videos and PDFs in the next step.
        </Text>

        <Text style={styles.label}>Course Title</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Master the Stock Market"
          placeholderTextColor={colors.textMuted}
          value={title}
          onChangeText={setTitle}
        />

        <Text style={styles.label}>Category</Text>
        <TextInput
          style={styles.input}
          placeholder="FOUNDATION, STOCKS, INVESTING, RISK"
          placeholderTextColor={colors.textMuted}
          value={category}
          onChangeText={setCategory}
        />

        <Text style={styles.label}>Description</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="What will the students learn?"
          placeholderTextColor={colors.textMuted}
          multiline
          numberOfLines={4}
          value={description}
          onChangeText={setDescription}
        />

        <View style={styles.switchContainer}>
          <Text style={styles.label}>Require Premium Subscription?</Text>
          <Switch
            value={isPremium}
            onValueChange={setIsPremium}
            trackColor={{ false: '#ccc', true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>

        <TouchableOpacity 
          style={styles.publishButton}
          onPress={handlePublish}
          disabled={loading}
        >
          <Text style={styles.publishButtonText}>
            {loading ? 'Saving...' : 'Save & Continue to Videos'}
          </Text>
        </TouchableOpacity>
        
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  backText: {
    color: colors.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  formContainer: {
    padding: 20,
  },
  subtitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 8,
  },
  helperText: {
    fontSize: 14,
    color: colors.textMuted,
    marginBottom: 24,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textDark,
    marginBottom: 8,
  },
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: colors.textDark,
    marginBottom: 20,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
  },
  switchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 30,
  },
  publishButton: {
    backgroundColor: colors.primary,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  publishButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
});
