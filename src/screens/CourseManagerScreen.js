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
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Video } from 'expo-av';
import { db } from '../config/firebase';
import { doc, updateDoc, deleteDoc } from 'firebase/firestore';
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
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [selectedLocalVideoUri, setSelectedLocalVideoUri] = useState(null);

  const [isSavingModule, setIsSavingModule] = useState(false);

  const saveModulesToFirestore = async (updatedModules) => {
    setIsSavingModule(true);
    try {
      const courseRef = doc(db, 'courses', course.id);
      await updateDoc(courseRef, {
        modules: updatedModules
      });
      setModules(updatedModules);
      
      // Reset and close
      setNewTitle('');
      setNewDuration('');
      setNewVideoUrl('');
      setNewPdfUrl('');
      setModalVisible(false);
      Alert.alert('Success', 'Module added to the cloud database successfully!');
    } catch (err) {
      console.error('Failed to save modules:', err);
      Alert.alert('Save Failed', err.message);
    } finally {
      setIsSavingModule(false);
    }
  };

  const handleAddModule = () => {
    if (!newTitle.trim() || !newDuration.trim() || !newVideoUrl) {
      Alert.alert('Error', 'Please fill in Title, Duration, and attach a video.');
      return;
    }

    const newModule = {
      id: Date.now().toString(),
      title: newTitle.trim(),
      duration: newDuration.trim(),
      videoUrl: newVideoUrl,
      pdfUrl: newPdfUrl,
      completed: false
    };

    const updatedModules = [...modules, newModule];
    saveModulesToFirestore(updatedModules);
  };

  const uploadToBunny = async (fileUri, fileName, mimeType) => {
    const storageZone = process.env.EXPO_PUBLIC_BUNNY_STORAGE_ZONE;
    const accessKey = process.env.EXPO_PUBLIC_BUNNY_STORAGE_PASSWORD;
    const pullZone = process.env.EXPO_PUBLIC_BUNNY_PULL_ZONE_URL;

    if (!storageZone || !accessKey || !pullZone) {
      throw new Error('Bunny.net credentials are not configured in .env');
    }

    const uniqueFileName = `${Date.now()}_${fileName.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    const uploadUrl = `https://storage.bunnycdn.com/${storageZone}/${uniqueFileName}`;
    
    const response = await FileSystem.uploadAsync(uploadUrl, fileUri, {
      httpMethod: 'PUT',
      headers: {
        AccessKey: accessKey,
        'Content-Type': mimeType || 'application/octet-stream',
      },
    });

    if (response.status === 201 || response.status === 200) {
      return `${pullZone}/${uniqueFileName}`;
    } else {
      throw new Error(`Upload failed with status ${response.status}`);
    }
  };

  const handleVideoUpload = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'video/*' });
      if (result.canceled) return;
      
      setIsUploadingVideo(true);
      const asset = result.assets[0];
      
      // Mount local video to get duration
      setSelectedLocalVideoUri(asset.uri);

      const uploadedUrl = await uploadToBunny(asset.uri, asset.name, asset.mimeType);
      
      setNewVideoUrl(uploadedUrl);
      Alert.alert('Success', 'Video uploaded to Bunny.net successfully!');
    } catch (err) {
      console.error(err);
      Alert.alert('Upload Failed', err.message);
    } finally {
      setIsUploadingVideo(false);
    }
  };

  const handlePdfUpload = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: 'application/pdf' });
      if (result.canceled) return;
      
      setIsUploadingPdf(true);
      const asset = result.assets[0];
      const uploadedUrl = await uploadToBunny(asset.uri, asset.name, asset.mimeType);
      
      setNewPdfUrl(uploadedUrl);
      Alert.alert('Success', 'PDF uploaded to Bunny.net successfully!');
    } catch (err) {
      console.error(err);
      Alert.alert('Upload Failed', err.message);
    } finally {
      setIsUploadingPdf(false);
    }
  };

  const handleDeleteCourse = () => {
    Alert.alert('Delete Course', 'Are you sure you want to delete this entire course? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await deleteDoc(doc(db, 'courses', course.id));
          Alert.alert('Deleted', 'Course has been deleted.');
          navigation.goBack();
        } catch (err) {
          Alert.alert('Error', err.message);
        }
      }}
    ]);
  };

  const handleDeleteModule = (moduleId) => {
    Alert.alert('Delete Module', 'Are you sure you want to remove this video module?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => {
        const updatedModules = modules.filter(m => m.id !== moduleId);
        saveModulesToFirestore(updatedModules);
      }}
    ]);
  };

  const renderModule = ({ item, index }) => (
    <View style={styles.moduleCard}>
      <View style={styles.moduleHeader}>
        <Text style={styles.moduleTitle}>Part {index + 1}: {item.title}</Text>
        <Text style={styles.moduleDuration}>⏱ {item.duration}</Text>
      </View>
      <View style={styles.moduleDetails}>
        <View>
          <Text style={styles.detailText}>🎥 Video Uploaded</Text>
          {item.pdfUrl ? (
            <Text style={styles.detailText}>📄 PDF Attached</Text>
          ) : (
            <Text style={styles.detailTextMissing}>No PDF attached</Text>
          )}
        </View>
        <TouchableOpacity onPress={() => handleDeleteModule(item.id)} style={{ padding: 8 }}>
          <Text style={{ fontSize: 18 }}>🗑️</Text>
        </TouchableOpacity>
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
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.courseTitle}>{course.title}</Text>
            <Text style={styles.courseSubtitle}>Manage Videos & PDFs</Text>
          </View>
          <TouchableOpacity onPress={handleDeleteCourse} style={styles.deleteCourseBtn}>
            <Text style={styles.deleteCourseText}>Delete Course</Text>
          </TouchableOpacity>
        </View>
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
                  style={[styles.input, { flex: 1 }]}
                  placeholder="Duration (e.g. 5m)"
                  placeholderTextColor={colors.textMuted}
                  value={newDuration}
                  onChangeText={setNewDuration}
                />
              </View>

              {/* Video Attachment Section */}
              <View style={styles.pdfSection}>
                <Text style={styles.pdfLabel}>Course Video (Required)</Text>
                {newVideoUrl ? (
                  <Text style={styles.pdfSuccess}>🎥 Video Uploaded (Bunny.net)</Text>
                ) : (
                  <TouchableOpacity 
                    style={styles.attachButton}
                    onPress={handleVideoUpload}
                    disabled={isUploadingVideo}
                  >
                    <Text style={styles.attachButtonText}>
                      {isUploadingVideo ? 'Uploading to Bunny.net...' : '🎥 Upload Video'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

            {/* PDF Attachment Section */}
            <View style={styles.pdfSection}>
              <Text style={styles.pdfLabel}>Study Notes (Optional)</Text>
              {newPdfUrl ? (
                <Text style={styles.pdfSuccess}>📄 PDF Attached</Text>
              ) : (
                <TouchableOpacity 
                  style={styles.attachButton}
                  onPress={handlePdfUpload}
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
                disabled={isSavingModule}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.saveButton, isSavingModule && { opacity: 0.7 }]}
                onPress={handleAddModule}
                disabled={isSavingModule}
              >
                <Text style={styles.saveText}>{isSavingModule ? 'Saving...' : 'Save Module'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Hidden Video element for metadata extraction */}
      {selectedLocalVideoUri && (
        <Video
          source={{ uri: selectedLocalVideoUri }}
          style={{ width: 0, height: 0, opacity: 0 }}
          shouldPlay={false}
          onPlaybackStatusUpdate={(status) => {
            if (status.isLoaded && status.durationMillis) {
              const totalSeconds = Math.floor(status.durationMillis / 1000);
              const m = Math.floor(totalSeconds / 60);
              const s = totalSeconds % 60;
              setNewDuration(s > 0 ? `${m}m ${s}s` : `${m}m`);
              setSelectedLocalVideoUri(null); // Unmount after extracting
            }
          }}
        />
      )}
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
  deleteCourseBtn: {
    backgroundColor: '#FFE6E6',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  deleteCourseText: {
    color: colors.coral,
    fontWeight: 'bold',
    fontSize: 12,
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
