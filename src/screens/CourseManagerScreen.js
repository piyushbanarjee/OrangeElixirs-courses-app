import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  FlatList,
  Modal,
  TextInput,
  Alert
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors } from '../theme/colors';

export default function CourseManagerScreen({ route, navigation }) {
  const { course } = route.params;
  const [modules, setModules] = useState(course.modules || []);
  const [modalVisible, setModalVisible] = useState(false);
  
  // New Module Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDuration, setNewDuration] = useState('');
  const [newVimeoId, setNewVimeoId] = useState('');
  const [newPdfUrl, setNewPdfUrl] = useState('');
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);

  const saveModulesToStorage = async (updatedModules) => {
    try {
      const existing = await AsyncStorage.getItem('admin_courses');
      if (existing) {
        const courses = JSON.parse(existing);
        const updatedCourses = courses.map(c => {
          if (c.id === course.id) {
            return { ...c, modules: updatedModules };
          }
          return c;
        });
        await AsyncStorage.setItem('admin_courses', JSON.stringify(updatedCourses));
      }
    } catch (err) {
      console.error('Failed to save modules:', err);
    }
  };

  const handleAddModule = () => {
    if (!newTitle || !newDuration || !newVimeoId) {
      Alert.alert('Error', 'Please fill in Title, Duration, and Vimeo ID.');
      return;
    }

    const newModule = {
      id: Date.now().toString(),
      title: newTitle,
      duration: newDuration,
      vimeoId: newVimeoId,
      pdfUrl: newPdfUrl,
      completed: false
    };

    const updatedModules = [...modules, newModule];
    setModules(updatedModules);
    saveModulesToStorage(updatedModules);

    // Reset and close
    setNewTitle('');
    setNewDuration('');
    setNewVimeoId('');
    setNewPdfUrl('');
    setModalVisible(false);
  };

  const simulatePdfUpload = () => {
    setIsUploadingPdf(true);
    // Simulate picking a file and uploading to Firebase Storage
    setTimeout(() => {
      setNewPdfUrl('https://firebasestorage.googleapis.com/.../dummy-notes.pdf');
      setIsUploadingPdf(false);
      Alert.alert('Success', 'PDF attached successfully!');
    }, 1500);
  };

  const renderModule = ({ item, index }) => (
    <View style={styles.moduleCard}>
      <View style={styles.moduleHeader}>
        <Text style={styles.moduleTitle}>Part {index + 1}: {item.title}</Text>
        <Text style={styles.moduleDuration}>⏱ {item.duration}</Text>
      </View>
      <View style={styles.moduleDetails}>
        <Text style={styles.detailText}>🎥 Vimeo: {item.vimeoId}</Text>
        {item.pdfUrl ? (
          <Text style={styles.detailText}>📄 PDF Attached</Text>
        ) : (
          <Text style={styles.detailTextMissing}>No PDF attached</Text>
        )}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>Done</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Course Manager</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.courseInfo}>
        <Text style={styles.courseTitle}>{course.title}</Text>
        <Text style={styles.courseSubtitle}>Manage Videos & PDFs</Text>
      </View>

      <FlatList
        data={modules}
        keyExtractor={item => item.id}
        renderItem={renderModule}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyStateText}>No modules yet. Add your first video!</Text>
          </View>
        }
      />

      <TouchableOpacity 
        style={styles.addButton}
        onPress={() => setModalVisible(true)}
      >
        <Text style={styles.addButtonText}>+ Add Video Module</Text>
      </TouchableOpacity>

      {/* Add Module Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>New Video Module</Text>

            <TextInput
              style={styles.input}
              placeholder="Module Title (e.g. What is a Stock?)"
              placeholderTextColor={colors.textMuted}
              value={newTitle}
              onChangeText={setNewTitle}
            />

            <View style={styles.row}>
              <TextInput
                style={[styles.input, { flex: 1, marginRight: 10 }]}
                placeholder="Duration (e.g. 5m)"
                placeholderTextColor={colors.textMuted}
                value={newDuration}
                onChangeText={setNewDuration}
              />
              <TextInput
                style={[styles.input, { flex: 2 }]}
                placeholder="Vimeo ID (e.g. 123456789)"
                placeholderTextColor={colors.textMuted}
                value={newVimeoId}
                onChangeText={setNewVimeoId}
              />
            </View>

            {/* PDF Attachment Section */}
            <View style={styles.pdfSection}>
              <Text style={styles.pdfLabel}>Study Notes (Optional)</Text>
              {newPdfUrl ? (
                <Text style={styles.pdfSuccess}>📄 PDF Attached</Text>
              ) : (
                <TouchableOpacity 
                  style={styles.attachButton}
                  onPress={simulatePdfUpload}
                  disabled={isUploadingPdf}
                >
                  <Text style={styles.attachButtonText}>
                    {isUploadingPdf ? 'Uploading...' : '📎 Attach PDF'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity 
                style={styles.cancelButton}
                onPress={() => setModalVisible(false)}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.saveButton}
                onPress={handleAddModule}
              >
                <Text style={styles.saveText}>Save Module</Text>
              </TouchableOpacity>
            </View>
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
    fontWeight: 'bold',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  courseInfo: {
    padding: 20,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  courseTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  courseSubtitle: {
    fontSize: 14,
    color: colors.textMuted,
    marginTop: 4,
  },
  list: {
    padding: 20,
    paddingBottom: 100,
  },
  moduleCard: {
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E8E8E8',
  },
  moduleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  moduleTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    flex: 1,
  },
  moduleDuration: {
    fontSize: 12,
    color: colors.textMuted,
  },
  moduleDetails: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  detailText: {
    fontSize: 12,
    color: colors.textDark,
  },
  detailTextMissing: {
    fontSize: 12,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  emptyState: {
    padding: 40,
    alignItems: 'center',
  },
  emptyStateText: {
    color: colors.textMuted,
    fontSize: 16,
  },
  addButton: {
    position: 'absolute',
    bottom: 30,
    left: 20,
    right: 20,
    backgroundColor: colors.primary,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  addButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 20,
  },
  input: {
    backgroundColor: '#F8F8F8',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    color: colors.textDark,
    marginBottom: 16,
  },
  row: {
    flexDirection: 'row',
  },
  pdfSection: {
    backgroundColor: '#F0F8FF',
    padding: 16,
    borderRadius: 8,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#B0D4FF',
  },
  pdfLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: '#0056b3',
    marginBottom: 8,
  },
  attachButton: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#0056b3',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  attachButtonText: {
    color: '#0056b3',
    fontWeight: 'bold',
  },
  pdfSuccess: {
    color: '#1E7E34',
    fontWeight: 'bold',
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12,
  },
  cancelButton: {
    padding: 12,
  },
  cancelText: {
    color: colors.textMuted,
    fontSize: 16,
    fontWeight: '600',
  },
  saveButton: {
    backgroundColor: colors.primary,
    padding: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
  },
  saveText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
});
