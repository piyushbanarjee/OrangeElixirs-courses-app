import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  Alert,
  Switch,
  Animated,
  Dimensions,
  FlatList,
  Modal,
  ActivityIndicator,
  PanResponder
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { doc, setDoc, collection, addDoc, getDoc, getDocs, query, where, deleteDoc, updateDoc } from 'firebase/firestore'; 
import { auth, db } from '../config/firebase';
import { colors } from '../theme/colors';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

const { width } = Dimensions.get('window');
const DRAWER_WIDTH = width * 0.75;

export default function AdminDashboardScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  // Navigation Tabs: 'dashboard' | 'courses' | 'reports' | 'permissions'
  const [activeTab, setActiveTab] = useState('dashboard');
  const [userRole, setUserRole] = useState('admin');
  const [loading, setLoading] = useState(false);

  // Stats State
  const [totalUsers, setTotalUsers] = useState(0);
  const [premiumUsers, setPremiumUsers] = useState(0);
  const [statsLoading, setStatsLoading] = useState(false);

  // Courses CRUD State
  const [courses, setCourses] = useState([]);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [editingCourse, setEditingCourse] = useState(null); // for editing course meta
  const [courseModalVisible, setCourseModalVisible] = useState(false);
  
  // Course Form Fields
  const [courseTitle, setCourseTitle] = useState('');
  const [courseCategory, setCourseCategory] = useState('FOUNDATION');
  const [courseDesc, setCourseDesc] = useState('');
  const [courseIsPremium, setCourseIsPremium] = useState(true);

  // First Module Fields (Required for new courses)
  const [firstModuleTitle, setFirstModuleTitle] = useState('');
  const [firstModuleDuration, setFirstModuleDuration] = useState('');
  const [firstModuleVideoUrl, setFirstModuleVideoUrl] = useState('');
  const [firstModulePdfUrl, setFirstModulePdfUrl] = useState('');

  // Selected Course for Module Management
  const [selectedCourse, setSelectedCourse] = useState(null);
  const [moduleModalVisible, setModuleModalVisible] = useState(false);
  const [editingModule, setEditingModule] = useState(null); // module object if editing
  
  // Module Form Fields
  const [moduleTitle, setModuleTitle] = useState('');
  const [moduleDuration, setModuleDuration] = useState('');
  const [moduleVideoUrl, setModuleVideoUrl] = useState('');
  const [modulePdfUrl, setModulePdfUrl] = useState('');
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);

  // Permissions State
  const [premiumEmail, setPremiumEmail] = useState('');
  const [grantLoading, setGrantLoading] = useState(false);
  const [adminEmail, setAdminEmail] = useState('');
  const [grantAdminLoading, setGrantAdminLoading] = useState(false);
  const [adminsList, setAdminsList] = useState([]);

  // Reports State
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [selectedReport, setSelectedReport] = useState(null);
  const [reportActionModalVisible, setReportActionModalVisible] = useState(false);
  const [adminReason, setAdminReason] = useState('');
  const [pastReports, setPastReports] = useState([]);
  const [loadingPastReports, setLoadingPastReports] = useState(false);

  // Custom Drawer State & Animations
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const drawerSlideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;

  // Drawer Pan Responder for swiping from left edge
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: (evt, gestureState) => {
        // Only set pan responder if touch starts near left edge or drawer is open
        return gestureState.dx > 10 || isDrawerOpen;
      },
      onMoveShouldSetPanResponder: (evt, gestureState) => {
        return Math.abs(gestureState.dx) > 10;
      },
      onPanResponderMove: (evt, gestureState) => {
        if (gestureState.dx > 0 && !isDrawerOpen) {
          // Sliding drawer open
          const toValue = Math.min(-DRAWER_WIDTH + gestureState.dx, 0);
          drawerSlideAnim.setValue(toValue);
        } else if (gestureState.dx < 0 && isDrawerOpen) {
          // Sliding drawer closed
          const toValue = Math.max(gestureState.dx, -DRAWER_WIDTH);
          drawerSlideAnim.setValue(toValue);
        }
      },
      onPanResponderRelease: (evt, gestureState) => {
        if (!isDrawerOpen) {
          if (gestureState.dx > DRAWER_WIDTH / 3) {
            openDrawer();
          } else {
            closeDrawer();
          }
        } else {
          if (gestureState.dx < -DRAWER_WIDTH / 3) {
            closeDrawer();
          } else {
            openDrawer();
          }
        }
      }
    })
  ).current;

  useEffect(() => {
    fetchRole();
    fetchStats();
    fetchCourses();
    fetchReports();
  }, []);

  const fetchRole = async () => {
    const user = auth.currentUser;
    if (user) {
      const userDoc = await getDoc(doc(db, 'users', user.uid));
      if (userDoc.exists()) {
        setUserRole(userDoc.data().role || (userDoc.data().isAdmin ? 'admin' : 'user'));
      }
    }
  };

  const fetchStats = async () => {
    setStatsLoading(true);
    try {
      const usersSnap = await getDocs(collection(db, 'users'));
      setTotalUsers(usersSnap.size);
      
      const admins = [];
      usersSnap.forEach((doc) => {
        const data = doc.data();
        // Compile users with administrative role, excluding owner accounts
        if (data.role === 'admin' || (data.isAdmin && data.role !== 'owner')) {
          admins.push({ id: doc.id, ...data });
        }
      });
      setAdminsList(admins);
      
      const premiumSnap = await getDocs(collection(db, 'premium_users'));
      const activePremium = premiumSnap.docs.filter(d => d.data().active).length;
      setPremiumUsers(activePremium);
    } catch (e) {
      console.log('Error fetching stats', e);
    } finally {
      setStatsLoading(false);
    }
  };

  const fetchCourses = async () => {
    setCoursesLoading(true);
    try {
      const q = query(collection(db, 'courses'));
      const snapshot = await getDocs(q);
      const list = [];
      snapshot.forEach(d => list.push({ id: d.id, ...d.data() }));
      setCourses(list);
    } catch (e) {
      console.log('Error fetching courses', e);
    } finally {
      setCoursesLoading(false);
    }
  };

  const fetchReports = async () => {
    setReportsLoading(true);
    try {
      const q = query(collection(db, 'reports'));
      const snapshot = await getDocs(q);
      const repList = [];
      
      for (const docSnap of snapshot.docs) {
        const data = docSnap.data();
        let reportedUsername = data.reportedUsername || '';
        let reportedUserEmail = data.reportedUserEmail || '';
        let content = data.content || '';
        let postId = data.postId || '';

        // Resolve missing fields for older reports
        if (!reportedUserEmail || !content) {
          try {
            if (data.type === 'post') {
              const postDoc = await getDoc(doc(db, 'forum_posts', data.targetId));
              if (postDoc.exists()) {
                const postData = postDoc.data();
                reportedUsername = postData.username || '';
                reportedUserEmail = postData.authorEmail || '';
                content = `${postData.title}: ${postData.preview}`;
                postId = postDoc.id;
              }
            } else {
              // It is a comment/reply. Since we don't have the parent postId for very old comments,
              // we can try fetching if postId exists in the document.
              if (data.postId) {
                const commentDoc = await getDoc(doc(db, 'forum_posts', data.postId, 'comments', data.targetId));
                if (commentDoc.exists()) {
                  const commentData = commentDoc.data();
                  reportedUsername = commentData.username || '';
                  reportedUserEmail = commentData.authorEmail || '';
                  content = commentData.text || commentData.content || '';
                }
              }
            }
          } catch (err) {
            console.log('Error resolving report details:', err);
          }
        }

        repList.push({
          id: docSnap.id,
          ...data,
          reportedUsername: reportedUsername || 'Unknown User',
          reportedUserEmail: reportedUserEmail || 'No email',
          content: content || '(Content deleted or unavailable)',
          postId: postId
        });
      }
      setReports(repList);
    } catch (e) {
      console.log('Error fetching reports', e);
    } finally {
      setReportsLoading(false);
    }
  };

  const openDrawer = () => {
    setIsDrawerOpen(true);
    Animated.timing(drawerSlideAnim, {
      toValue: 0,
      duration: 250,
      useNativeDriver: true
    }).start();
  };

  const closeDrawer = () => {
    setIsDrawerOpen(false);
    Animated.timing(drawerSlideAnim, {
      toValue: -DRAWER_WIDTH,
      duration: 220,
      useNativeDriver: true
    }).start();
  };

  const selectTab = (tab) => {
    setActiveTab(tab);
    closeDrawer();
  };

  // Bunny Upload Handler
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

  // Bunny Deletion Handler
  const deleteFromBunny = async (fileUrl) => {
    if (!fileUrl) return;
    const storageZone = process.env.EXPO_PUBLIC_BUNNY_STORAGE_ZONE;
    const accessKey = process.env.EXPO_PUBLIC_BUNNY_STORAGE_PASSWORD;

    if (!storageZone || !accessKey) {
      console.log('Bunny credentials not configured for deletion');
      return;
    }

    try {
      const urlParts = fileUrl.split('/');
      const fileName = urlParts[urlParts.length - 1];
      if (!fileName) return;

      const deleteUrl = `https://storage.bunnycdn.com/${storageZone}/${fileName}`;
      await fetch(deleteUrl, {
        method: 'DELETE',
        headers: {
          AccessKey: accessKey,
        },
      });
      console.log(`Deleted ${fileName} from Bunny.net`);
    } catch (err) {
      console.error('Failed to delete file from Bunny.net:', err);
    }
  };

  const handleFileUpload = async (type) => {
    try {
      const fileType = type === 'video' ? 'video/*' : 'application/pdf';
      const result = await DocumentPicker.getDocumentAsync({ type: fileType });
      if (result.canceled) return;

      if (type === 'video') setIsUploadingVideo(true);
      else setIsUploadingPdf(true);

      const asset = result.assets[0];
      const uploadedUrl = await uploadToBunny(asset.uri, asset.name, asset.mimeType);

      if (type === 'video') {
        setModuleVideoUrl(uploadedUrl);
        Alert.alert('Success', 'Video uploaded to Bunny.net successfully!');
      } else {
        setModulePdfUrl(uploadedUrl);
        Alert.alert('Success', 'PDF uploaded to Bunny.net successfully!');
      }
    } catch (err) {
      Alert.alert('Upload Failed', err.message);
    } finally {
      setIsUploadingVideo(false);
      setIsUploadingPdf(false);
    }
  };

  // Course Add / Edit Handlers
  const openAddCourse = () => {
    setEditingCourse(null);
    setCourseTitle('');
    setCourseCategory('FOUNDATION');
    setCourseDesc('');
    setCourseIsPremium(true);
    setModuleTitle('');
    setModuleDuration('');
    setModuleVideoUrl('');
    setModulePdfUrl('');
    setCourseModalVisible(true);
  };

  const openEditCourse = (courseObj) => {
    setEditingCourse(courseObj);
    setCourseTitle(courseObj.title);
    setCourseCategory(courseObj.category || 'FOUNDATION');
    setCourseDesc(courseObj.description);
    setCourseIsPremium(courseObj.isPremium);
    setCourseModalVisible(true);
  };

  const handleSaveCourse = async () => {
    if (!courseTitle.trim() || !courseDesc.trim()) {
      Alert.alert('Error', 'Please fill in title and description.');
      return;
    }
    setLoading(true);
    try {
      const payload = {
        title: courseTitle.trim(),
        category: courseCategory.trim(),
        description: courseDesc.trim(),
        isPremium: courseIsPremium,
        updatedAt: new Date().toISOString()
      };

      if (editingCourse) {
        // Update Course Meta
        await updateDoc(doc(db, 'courses', editingCourse.id), payload);
        Alert.alert('Success', 'Course updated successfully!');
      } else {
        // Create new course - requires first module/part
        if (!moduleTitle.trim() || !moduleDuration.trim() || !moduleVideoUrl.trim()) {
          Alert.alert('Error', 'A new course must have at least one video module. Please fill in the Part 1 fields.');
          setLoading(false);
          return;
        }
        payload.createdAt = new Date().toISOString();
        payload.modules = [{
          id: Date.now().toString(),
          title: moduleTitle.trim(),
          duration: moduleDuration.trim(),
          videoUrl: moduleVideoUrl.trim(),
          pdfUrl: modulePdfUrl.trim(),
          completed: false
        }];
        await addDoc(collection(db, 'courses'), payload);
        Alert.alert('Success', 'Course and Part 1 created successfully!');
      }
      setCourseModalVisible(false);
      fetchCourses();
    } catch (err) {
      Alert.alert('Save Failed', err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteCourse = (courseId) => {
    Alert.alert('Delete Course', 'Are you sure? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          const courseDoc = await getDoc(doc(db, 'courses', courseId));
          if (courseDoc.exists()) {
            const data = courseDoc.data();
            if (data.modules && data.modules.length > 0) {
              for (const mod of data.modules) {
                if (mod.videoUrl) await deleteFromBunny(mod.videoUrl);
                if (mod.pdfUrl) await deleteFromBunny(mod.pdfUrl);
              }
            }
          }
          await deleteDoc(doc(db, 'courses', courseId));
          Alert.alert('Deleted', 'Course deleted successfully.');
          fetchCourses();
        } catch (e) {
          Alert.alert('Error', e.message);
        }
      }}
    ]);
  };

  // Module (Part) CRUD
  const openModuleList = (courseObj) => {
    setSelectedCourse(courseObj);
  };

  const openAddModule = () => {
    setEditingModule(null);
    setModuleTitle('');
    setModuleDuration('');
    setModuleVideoUrl('');
    setModulePdfUrl('');
    setModuleModalVisible(true);
  };

  const openEditModule = (mod) => {
    setEditingModule(mod);
    setModuleTitle(mod.title);
    setModuleDuration(mod.duration);
    setModuleVideoUrl(mod.videoUrl || '');
    setModulePdfUrl(mod.pdfUrl || '');
    setModuleModalVisible(true);
  };

  const handleSaveModule = async () => {
    if (!moduleTitle.trim() || !moduleDuration.trim() || !moduleVideoUrl.trim()) {
      Alert.alert('Error', 'Please fill in Title, Duration, and Video URL.');
      return;
    }
    
    setLoading(true);
    try {
      let updatedModules = [...(selectedCourse.modules || [])];
      
      const newModule = {
        id: editingModule ? editingModule.id : Date.now().toString(),
        title: moduleTitle.trim(),
        duration: moduleDuration.trim(),
        videoUrl: moduleVideoUrl.trim(),
        pdfUrl: modulePdfUrl.trim(),
        completed: false
      };

      if (editingModule) {
        if (editingModule.videoUrl && editingModule.videoUrl !== moduleVideoUrl.trim()) {
          await deleteFromBunny(editingModule.videoUrl);
        }
        if (editingModule.pdfUrl && editingModule.pdfUrl !== modulePdfUrl.trim()) {
          await deleteFromBunny(editingModule.pdfUrl);
        }
        updatedModules = updatedModules.map(m => m.id === editingModule.id ? newModule : m);
      } else {
        updatedModules.push(newModule);
      }

      await updateDoc(doc(db, 'courses', selectedCourse.id), {
        modules: updatedModules
      });

      setSelectedCourse({ ...selectedCourse, modules: updatedModules });
      setModuleModalVisible(false);
      fetchCourses();
      Alert.alert('Success', 'Module saved successfully.');
    } catch (e) {
      Alert.alert('Error saving module', e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteModule = (moduleId) => {
    Alert.alert('Delete Module', 'Are you sure you want to remove this module?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          const modToDelete = selectedCourse.modules.find(m => m.id === moduleId);
          if (modToDelete) {
            if (modToDelete.videoUrl) await deleteFromBunny(modToDelete.videoUrl);
            if (modToDelete.pdfUrl) await deleteFromBunny(modToDelete.pdfUrl);
          }
          const updatedModules = selectedCourse.modules.filter(m => m.id !== moduleId);
          await updateDoc(doc(db, 'courses', selectedCourse.id), {
            modules: updatedModules
          });
          setSelectedCourse({ ...selectedCourse, modules: updatedModules });
          fetchCourses();
          Alert.alert('Deleted', 'Module removed.');
        } catch (e) {
          Alert.alert('Error', e.message);
        }
      }}
    ]);
  };

  // Premium & Admin Grants
  const handleGrantPremium = async () => {
    if (!premiumEmail.trim() || !premiumEmail.includes('@')) {
      Alert.alert('Error', 'Please enter a valid email address.');
      return;
    }
    setGrantLoading(true);
    try {
      const emailLower = premiumEmail.toLowerCase().trim();
      await setDoc(doc(db, 'premium_users', emailLower), {
        email: emailLower,
        active: true,
        updatedAt: new Date().toISOString()
      }, { merge: true });
      Alert.alert('Success', `Premium access granted to ${emailLower}`);
      setPremiumEmail('');
      fetchStats();
    } catch (err) {
      Alert.alert('Grant Premium Failed', err.message);
    } finally {
      setGrantLoading(false);
    }
  };

  const handleGrantAdmin = async () => {
    if (!adminEmail.trim() || !adminEmail.includes('@')) {
      Alert.alert('Error', 'Please enter a valid email address.');
      return;
    }
    setGrantAdminLoading(true);
    try {
      const emailLower = adminEmail.toLowerCase().trim();
      const q = query(collection(db, 'users'), where('email', '==', emailLower));
      const querySnapshot = await getDocs(q);
      
      if (querySnapshot.empty) {
        Alert.alert('Not Found', 'No user found with that email address.');
        return;
      }

      let uid = null;
      querySnapshot.forEach((d) => { uid = d.id; });
      
      if (uid) {
        await updateDoc(doc(db, 'users', uid), {
          role: 'admin',
          isAdmin: true
        });
        Alert.alert('Success', `Admin access granted to ${emailLower}`);
        setAdminEmail('');
        fetchStats(); // Refresh the admins list
      }
    } catch (err) {
      Alert.alert('Grant Admin Failed', err.message);
    } finally {
      setGrantAdminLoading(false);
    }
  };

  const handleRemoveAdmin = async (adminId, email) => {
    Alert.alert(
      'Remove Admin Access',
      `Are you sure you want to remove admin privileges from ${email}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              await updateDoc(doc(db, 'users', adminId), {
                role: 'user',
                isAdmin: false
              });
              Alert.alert('Success', `Admin privileges removed from ${email}`);
              fetchStats(); // Refresh list immediately
            } catch (err) {
              Alert.alert('Error', err.message);
            }
          }
        }
      ]
    );
  };

  // Reports Page Management
  const openReportActions = async (report) => {
    setSelectedReport(report);
    setReportActionModalVisible(true);
    setAdminReason('');
    
    // Fetch past reports for this user
    if (report.reportedUserEmail) {
      setLoadingPastReports(true);
      try {
        const q = query(collection(db, 'reports'), where('reportedUserEmail', '==', report.reportedUserEmail));
        const snapshot = await getDocs(q);
        const list = [];
        snapshot.forEach(d => {
          if (d.id !== report.id) {
            list.push({ id: d.id, ...d.data() });
          }
        });
        setPastReports(list);
      } catch (e) {
        console.log('Error fetching past reports', e);
      } finally {
        setLoadingPastReports(false);
      }
    } else {
      setPastReports([]);
    }
  };

  const handleOpenInForum = () => {
    if (selectedReport && selectedReport.postId) {
      setReportActionModalVisible(false);
      navigation.navigate('Main', {
        screen: 'Forum',
        params: { postId: selectedReport.postId }
      });
    } else {
      Alert.alert('Unavailable', 'This report does not point to a valid forum post ID.');
    }
  };

  const handleDismissReport = async (reportId) => {
    try {
      await deleteDoc(doc(db, 'reports', reportId));
      setReports(reports.filter(r => r.id !== reportId));
      setReportActionModalVisible(false);
      Alert.alert('Report Dismissed');
    } catch (e) {
      Alert.alert('Error', e.message);
    }
  };

  const handleDeleteContent = async () => {
    if (!selectedReport) return;
    Alert.alert('Delete Content', 'Are you sure you want to delete this content from the forum?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          if (selectedReport.type === 'post') {
            await deleteDoc(doc(db, 'forum_posts', selectedReport.targetId));
          } else {
            // Reply deletion
            await updateDoc(doc(db, 'forum_posts', selectedReport.postId, 'comments', selectedReport.targetId), {
              text: '[deleted by admin]',
              content: '[deleted by admin]',
              authorEmail: '',
              username: 'Deleted'
            });
          }
          Alert.alert('Deleted', 'Content removed/marked deleted.');
          handleDismissReport(selectedReport.id);
        } catch (e) {
          Alert.alert('Error', e.message);
        }
      }}
    ]);
  };

  const handleAdminAction = async (actionType, durationDays = null) => {
    if (!selectedReport || !selectedReport.reportedUserEmail) {
      Alert.alert('Error', 'Report details or user email is missing.');
      return;
    }

    if (!adminReason.trim()) {
      Alert.alert('Reason Required', 'Please fill in the admin action reason.');
      return;
    }

    setLoading(true);
    try {
      const emailLower = selectedReport.reportedUserEmail.toLowerCase().trim();
      const q = query(collection(db, 'users'), where('email', '==', emailLower));
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) {
        Alert.alert('Not Found', 'No user record found for ' + emailLower);
        setLoading(false);
        return;
      }

      let uid = null;
      querySnapshot.forEach(d => { uid = d.id; });

      if (uid) {
        let message = '';
        if (actionType === 'warning') {
          message = `Warning: ${adminReason}`;
          // Send warning notification
          await addDoc(collection(db, 'users', uid, 'notifications'), {
            message: message,
            createdAt: new Date().toISOString()
          });
          Alert.alert('Warning Sent', `A formal warning has been issued to ${emailLower}.`);
        } else if (actionType === 'ban') {
          let blockedUntil = null;
          let indefinitely = true;
          if (durationDays) {
            blockedUntil = Date.now() + durationDays * 24 * 60 * 60 * 1000;
            indefinitely = false;
            message = `Your account is temporarily suspended until ${new Date(blockedUntil).toLocaleDateString()} for: ${adminReason}`;
          } else {
            message = `Your account has been indefinitely suspended for: ${adminReason}`;
          }

          // Apply block status to user profile
          await updateDoc(doc(db, 'users', uid), {
            blockedUntil,
            isBlockedIndefinitely: indefinitely
          });

          // Send ban notice
          await addDoc(collection(db, 'users', uid, 'notifications'), {
            message: message,
            createdAt: new Date().toISOString()
          });

          Alert.alert('Suspended', `User ${emailLower} has been suspended.`);
        }

        // Auto dismiss current report once action is taken
        await handleDismissReport(selectedReport.id);
      }
    } catch (e) {
      Alert.alert('Error', e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} {...panResponder.panHandlers}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={openDrawer} style={styles.menuBtn}>
          <Ionicons name="menu" size={26} color={colors.primary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>
          {activeTab === 'dashboard' && (userRole === 'owner' ? 'Owner Portal' : 'Admin Portal')}
          {activeTab === 'courses' && 'Course Library'}
          {activeTab === 'reports' && 'Moderation & Reports'}
          {activeTab === 'permissions' && 'User Access'}
        </Text>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="close" size={26} color={colors.textDark} />
        </TouchableOpacity>
      </View>

      {/* Main Body depending on Active Tab */}
      <ScrollView style={styles.scrollArea} showsVerticalScrollIndicator={false}>
        
        {/* Tab 0: Dashboard */}
        {activeTab === 'dashboard' && !selectedCourse && (
          <View style={styles.content}>
            <View style={styles.statRow}>
              <View style={[styles.statCard, { backgroundColor: '#EBF4FF' }]}>
                <Ionicons name="people" size={28} color="#2B6CB0" />
                <Text style={styles.statVal}>{totalUsers}</Text>
                <Text style={styles.statLbl}>Registered Users</Text>
              </View>
              <View style={[styles.statCard, { backgroundColor: '#F0FDF4' }]}>
                <Ionicons name="ribbon" size={28} color="#15803D" />
                <Text style={styles.statVal}>{premiumUsers}</Text>
                <Text style={styles.statLbl}>Premium Users</Text>
              </View>
            </View>

            <View style={styles.sectionHeader}>
              <Text style={styles.subtitle}>Courses Library</Text>
              <TouchableOpacity style={styles.miniBtn} onPress={openAddCourse}>
                <Text style={styles.miniBtnText}>+ Add Course</Text>
              </TouchableOpacity>
            </View>

            {coursesLoading ? (
              <ActivityIndicator color={colors.primary} size="large" />
            ) : courses.length === 0 ? (
              <Text style={styles.emptyText}>No courses found.</Text>
            ) : (
              courses.map(item => (
                <View key={item.id} style={styles.courseCard}>
                  <View style={styles.cardHeaderInfo}>
                    <Text style={styles.courseTitleText}>{item.title}</Text>
                    <View style={[styles.badge, item.isPremium ? styles.premiumBadge : styles.freeBadge]}>
                      <Text style={styles.badgeText}>{item.isPremium ? 'Premium' : 'Free'}</Text>
                    </View>
                  </View>
                  <Text style={styles.courseDescText} numberOfLines={2}>{item.description}</Text>
                  
                  <View style={styles.courseActions}>
                    <TouchableOpacity style={styles.actionBtnSec} onPress={() => openModuleList(item)}>
                      <Ionicons name="folder-open-outline" size={16} color={colors.primary} />
                      <Text style={styles.actionBtnTextSec}>Parts ({item.modules?.length || 0})</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.actionBtnSec} onPress={() => openEditCourse(item)}>
                      <Ionicons name="create-outline" size={16} color="#4A5568" />
                      <Text style={[styles.actionBtnTextSec, { color: '#4A5568' }]}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.actionBtnSec} onPress={() => handleDeleteCourse(item.id)}>
                      <Ionicons name="trash-outline" size={16} color={colors.coral} />
                      <Text style={[styles.actionBtnTextSec, { color: colors.coral }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Selected Course's Modules (Parts) Detail Panel */}
        {selectedCourse && (
          <View style={styles.content}>
            <View style={styles.courseDetailsHeader}>
              <TouchableOpacity onPress={() => setSelectedCourse(null)} style={styles.backLink}>
                <Ionicons name="chevron-back" size={18} color={colors.primary} />
                <Text style={styles.backLinkText}>Back to Library</Text>
              </TouchableOpacity>
              <Text style={styles.selectedCourseTitle}>{selectedCourse.title}</Text>
              <TouchableOpacity style={styles.addPartBtn} onPress={openAddModule}>
                <Text style={styles.addPartBtnText}>+ Add Video Part</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.sectionSubtitle}>Video Lectures & Documents</Text>

            {(!selectedCourse.modules || selectedCourse.modules.length === 0) ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>No videos or files added to this course yet.</Text>
              </View>
            ) : (
              selectedCourse.modules.map((mod, index) => (
                <View key={mod.id || index} style={styles.moduleItemCard}>
                  <View style={styles.moduleMeta}>
                    <Text style={styles.moduleNumberText}>Part {index + 1}</Text>
                    <Text style={styles.moduleTitleText}>{mod.title}</Text>
                    <Text style={styles.moduleDurationText}>⏱ {mod.duration}</Text>
                  </View>
                  
                  <View style={styles.urlDisplayRow}>
                    <Text style={styles.urlLabel}>Video URL:</Text>
                    <Text style={styles.urlValue} numberOfLines={1}>{mod.videoUrl || 'None'}</Text>
                  </View>
                  <View style={styles.urlDisplayRow}>
                    <Text style={styles.urlLabel}>PDF Notes:</Text>
                    <Text style={styles.urlValue} numberOfLines={1}>{mod.pdfUrl || 'None'}</Text>
                  </View>

                  <View style={styles.moduleActionsRow}>
                    <TouchableOpacity style={styles.moduleActionBtn} onPress={() => openEditModule(mod)}>
                      <Ionicons name="pencil" size={14} color="#4A5568" />
                      <Text style={styles.moduleActionBtnText}>Edit Part</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[styles.moduleActionBtn, { borderColor: '#FEE2E2' }]} onPress={() => handleDeleteModule(mod.id)}>
                      <Ionicons name="trash" size={14} color={colors.coral} />
                      <Text style={[styles.moduleActionBtnText, { color: colors.coral }]}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* Tab 1: Course meta list directly (shortcut/CRUD page) */}
        {activeTab === 'courses' && !selectedCourse && (
          <View style={styles.content}>
            <View style={styles.sectionHeader}>
              <Text style={styles.subtitle}>All Courses ({courses.length})</Text>
              <TouchableOpacity style={styles.miniBtn} onPress={openAddCourse}>
                <Text style={styles.miniBtnText}>+ Add New</Text>
              </TouchableOpacity>
            </View>

            {courses.map(item => (
              <View key={item.id} style={styles.courseListItem}>
                <View style={styles.courseItemInfo}>
                  <Text style={styles.courseItemTitle}>{item.title}</Text>
                  <Text style={styles.courseItemMeta}>{item.category} • {item.modules?.length || 0} Modules</Text>
                </View>
                <View style={styles.courseItemActions}>
                  <TouchableOpacity onPress={() => openModuleList(item)} style={styles.itemActionBtn}>
                    <Ionicons name="folder-open" size={20} color={colors.primary} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => openEditCourse(item)} style={styles.itemActionBtn}>
                    <Ionicons name="create" size={20} color="#4A5568" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => handleDeleteCourse(item.id)} style={styles.itemActionBtn}>
                    <Ionicons name="trash" size={20} color={colors.coral} />
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Tab 2: Reports & Content Moderation */}
        {activeTab === 'reports' && (
          <View style={styles.content}>
            <Text style={styles.subtitle}>Reported Content</Text>
            <Text style={styles.helperText}>Review complaints and flag violations here.</Text>

            {reportsLoading ? (
              <ActivityIndicator color={colors.primary} size="large" />
            ) : reports.length === 0 ? (
              <Text style={styles.emptyText}>Awesome! No active reports.</Text>
            ) : (
              reports.map(report => (
                <TouchableOpacity key={report.id} style={styles.reportCard} onPress={() => openReportActions(report)}>
                  <View style={styles.reportHeader}>
                    <View style={styles.reportBadgeType}>
                      <Text style={styles.reportBadgeTypeText}>{report.type.toUpperCase()}</Text>
                    </View>
                    <Text style={styles.reportTime}>
                      {report.createdAt ? new Date(report.createdAt).toLocaleDateString() : 'Just now'}
                    </Text>
                  </View>

                  <Text style={styles.reportAuthor}>Reported User: <Text style={styles.boldText}>{report.reportedUsername || report.reportedUserEmail || 'Unknown'}</Text></Text>
                  <Text style={styles.reportContentText} numberOfLines={2}>"{report.content || 'Content not cached'}"</Text>
                  
                  <View style={styles.reportCardActions}>
                    <Text style={styles.tapToViewText}>Tap to Moderate</Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.primary} />
                  </View>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* Tab 3: User Permissions */}
        {activeTab === 'permissions' && (
          <View style={styles.content}>
            <Text style={styles.subtitle}>Grant Premium Account</Text>
            <Text style={styles.helperText}>Add email addresses to bypass the subscription paywall.</Text>
            
            <TextInput
              style={styles.input}
              placeholder="student@example.com"
              placeholderTextColor={colors.textMuted}
              keyboardType="email-address"
              autoCapitalize="none"
              value={premiumEmail}
              onChangeText={setPremiumEmail}
            />

            <TouchableOpacity 
              style={styles.btnPrimary}
              onPress={handleGrantPremium}
              disabled={grantLoading}
            >
              <Text style={styles.btnText}>
                {grantLoading ? 'Granting...' : 'Grant Premium Status'}
              </Text>
            </TouchableOpacity>

            <View style={styles.divider} />

            {userRole === 'owner' && (
              <>
                <Text style={styles.subtitle}>Grant Admin Privileges</Text>
                <Text style={styles.helperText}>Give full database access to another account.</Text>

                <TextInput
                  style={styles.input}
                  placeholder="admin@orangeelixers.com"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={adminEmail}
                  onChangeText={setAdminEmail}
                />

                <TouchableOpacity 
                  style={[styles.btnPrimary, { backgroundColor: '#4A90E2', marginBottom: 20 }]}
                  onPress={handleGrantAdmin}
                  disabled={grantAdminLoading}
                >
                  <Text style={styles.btnText}>
                    {grantAdminLoading ? 'Granting...' : 'Elevate to Admin'}
                  </Text>
                </TouchableOpacity>

                <Text style={[styles.subtitle, { marginTop: 20 }]}>Current Administrators ({adminsList.length})</Text>
                <Text style={[styles.helperText, { marginBottom: 12 }]}>View and manage administrative accounts.</Text>
                {adminsList.length === 0 ? (
                  <Text style={[styles.helperText, { fontStyle: 'italic' }]}>No administrators found in the database.</Text>
                ) : (
                  adminsList.map(admin => (
                    <View key={admin.id} style={styles.adminCard}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.adminNameText}>{admin.displayName || 'Active Admin'}</Text>
                        <Text style={styles.adminEmailText}>{admin.email}</Text>
                      </View>
                      <TouchableOpacity 
                        style={styles.removeAdminBtn} 
                        onPress={() => handleRemoveAdmin(admin.id, admin.email)}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.coral} />
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </>
            )}
          </View>
        )}

        <View style={{ height: 100 + insets.bottom }} />
      </ScrollView>

      {/* Side Swipe Drawer Overlay */}
      {isDrawerOpen && (
        <TouchableOpacity style={styles.drawerBackdrop} activeOpacity={1} onPress={closeDrawer}>
          <Animated.View 
            style={[styles.drawer, { transform: [{ translateX: drawerSlideAnim }] }]}
            onStartShouldSetResponder={() => true} // stop event bubbling
          >
            <View style={styles.drawerHeader}>
              <View style={styles.drawerBrand}>
                <Ionicons name="shield-checkmark" size={24} color={colors.white} />
                <Text style={styles.drawerBrandText}>{userRole === 'owner' ? 'Orange Elixers Owner' : 'Orange Elixers Admin'}</Text>
              </View>
              <Text style={styles.drawerRoleText}>Role: {userRole.toUpperCase()}</Text>
            </View>

            <View style={styles.drawerMenu}>
              <TouchableOpacity 
                style={[styles.drawerItem, activeTab === 'dashboard' && styles.drawerItemActive]} 
                onPress={() => selectTab('dashboard')}
              >
                <Ionicons name="pie-chart" size={20} color={activeTab === 'dashboard' ? colors.primary : colors.textDark} />
                <Text style={[styles.drawerItemText, activeTab === 'dashboard' && styles.drawerItemTextActive]}>Stats Dashboard</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.drawerItem, activeTab === 'courses' && styles.drawerItemActive]} 
                onPress={() => selectTab('courses')}
              >
                <Ionicons name="book" size={20} color={activeTab === 'courses' ? colors.primary : colors.textDark} />
                <Text style={[styles.drawerItemText, activeTab === 'courses' && styles.drawerItemTextActive]}>Course Modules</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.drawerItem, activeTab === 'reports' && styles.drawerItemActive]} 
                onPress={() => selectTab('reports')}
              >
                <Ionicons name="warning" size={20} color={activeTab === 'reports' ? colors.primary : colors.textDark} />
                <Text style={[styles.drawerItemText, activeTab === 'reports' && styles.drawerItemTextActive]}>Moderation Queue</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.drawerItem, activeTab === 'permissions' && styles.drawerItemActive]} 
                onPress={() => selectTab('permissions')}
              >
                <Ionicons name="key" size={20} color={activeTab === 'permissions' ? colors.primary : colors.textDark} />
                <Text style={[styles.drawerItemText, activeTab === 'permissions' && styles.drawerItemTextActive]}>Access Controls</Text>
              </TouchableOpacity>

              <View style={styles.drawerDivider} />

              <TouchableOpacity style={styles.drawerItem} onPress={() => { closeDrawer(); navigation.goBack(); }}>
                <Ionicons name="exit" size={20} color={colors.coral} />
                <Text style={[styles.drawerItemText, { color: colors.coral }]}>Exit {userRole === 'owner' ? 'Owner' : 'Admin'} Mode</Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </TouchableOpacity>
      )}

      {/* Bottom Navigation Bar */}
      <View style={[styles.bottomTab, { height: 60 + insets.bottom, paddingBottom: insets.bottom || 4 }]}>
        <TouchableOpacity 
          style={styles.tabBtn} 
          onPress={() => { setSelectedCourse(null); setActiveTab('dashboard'); }}
        >
          <Ionicons name="pie-chart" size={20} color={activeTab === 'dashboard' ? colors.primary : colors.textMuted} />
          <Text style={[styles.tabBtnText, activeTab === 'dashboard' && styles.tabBtnTextActive]}>Stats</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.tabBtn} 
          onPress={() => { setSelectedCourse(null); setActiveTab('courses'); }}
        >
          <Ionicons name="book" size={20} color={activeTab === 'courses' ? colors.primary : colors.textMuted} />
          <Text style={[styles.tabBtnText, activeTab === 'courses' && styles.tabBtnTextActive]}>Courses</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.tabBtn} 
          onPress={() => { setSelectedCourse(null); setActiveTab('reports'); }}
        >
          <Ionicons name="warning" size={20} color={activeTab === 'reports' ? colors.primary : colors.textMuted} />
          <Text style={[styles.tabBtnText, activeTab === 'reports' && styles.tabBtnTextActive]}>Reports</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={styles.tabBtn} 
          onPress={() => { setSelectedCourse(null); setActiveTab('permissions'); }}
        >
          <Ionicons name="key" size={20} color={activeTab === 'permissions' ? colors.primary : colors.textMuted} />
          <Text style={[styles.tabBtnText, activeTab === 'permissions' && styles.tabBtnTextActive]}>Access</Text>
        </TouchableOpacity>
      </View>

      {/* Course Edit/Create Modal */}
      <Modal
        visible={courseModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setCourseModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalOverlayScroll} showsVerticalScrollIndicator={false}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>{editingCourse ? 'Update Course Info' : 'Create Course'}</Text>
              
              <Text style={styles.label}>Course Title</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Master the Stock Market"
                placeholderTextColor={colors.textMuted}
                value={courseTitle}
                onChangeText={setCourseTitle}
              />

              <Text style={styles.label}>Category</Text>
              <TextInput
                style={styles.input}
                placeholder="FOUNDATION, STOCKS, INVESTING, RISK"
                placeholderTextColor={colors.textMuted}
                value={courseCategory}
                onChangeText={setCourseCategory}
              />

              <Text style={styles.label}>Description</Text>
              <TextInput
                style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
                placeholder="What will the students learn?"
                placeholderTextColor={colors.textMuted}
                multiline
                numberOfLines={3}
                value={courseDesc}
                onChangeText={setCourseDesc}
              />

              <View style={styles.switchContainer}>
                <Text style={styles.label}>Requires Premium Access?</Text>
                <Switch
                  value={courseIsPremium}
                  onValueChange={setCourseIsPremium}
                  trackColor={{ false: '#ccc', true: colors.primary }}
                  thumbColor={colors.white}
                />
              </View>

              {!editingCourse && (
                <View style={{ borderTopWidth: 1, borderTopColor: '#ECECEC', paddingTop: 16, marginTop: 8 }}>
                  <Text style={[styles.sectionSubtitle, { marginTop: 0 }]}>First Video Part (Required)</Text>
                  
                  <Text style={styles.label}>Part 1 Title</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. What is Money?"
                    placeholderTextColor={colors.textMuted}
                    value={moduleTitle}
                    onChangeText={setModuleTitle}
                  />

                  <Text style={styles.label}>Part 1 Duration</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="e.g. 5m"
                    placeholderTextColor={colors.textMuted}
                    value={moduleDuration}
                    onChangeText={setModuleDuration}
                  />

                  <Text style={styles.label}>Upload Video</Text>
                  {moduleVideoUrl ? (
                    <View style={{ marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>✓ Video Uploaded</Text>
                    </View>
                  ) : (
                    <Text style={{ color: '#DC2626', fontWeight: '500', fontSize: 13, marginBottom: 12 }}>No video attached</Text>
                  )}
                  <TouchableOpacity 
                    style={styles.pickerBtn} 
                    onPress={() => handleFileUpload('video')}
                    disabled={isUploadingVideo}
                  >
                    <Ionicons name="videocam" size={18} color={colors.primary} />
                    <Text style={styles.pickerBtnText}>
                      {isUploadingVideo ? 'Uploading video...' : 'Upload Video to Bunny.net'}
                    </Text>
                  </TouchableOpacity>

                  <Text style={styles.label}>Upload PDF Notes (Optional)</Text>
                  {modulePdfUrl ? (
                    <View style={{ marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>✓ PDF Attached</Text>
                      <TouchableOpacity onPress={() => setModulePdfUrl('')} style={{ padding: 2 }}>
                        <Ionicons name="trash-outline" size={16} color={colors.coral} />
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Text style={{ color: '#6B7280', fontWeight: '500', fontSize: 13, marginBottom: 12 }}>No PDF attached</Text>
                  )}
                  <TouchableOpacity 
                    style={styles.pickerBtn} 
                    onPress={() => handleFileUpload('pdf')}
                    disabled={isUploadingPdf}
                  >
                    <Ionicons name="document-text" size={18} color={colors.primary} />
                    <Text style={styles.pickerBtnText}>
                      {isUploadingPdf ? 'Uploading PDF...' : 'Upload PDF to Bunny.net'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.modalActions}>
                <TouchableOpacity style={styles.btnSec} onPress={() => setCourseModalVisible(false)}>
                  <Text style={styles.btnSecText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnPrim} onPress={handleSaveCourse}>
                  <Text style={styles.btnPrimText}>Save Course</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Module Edit/Create Modal */}
      <Modal
        visible={moduleModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setModuleModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalOverlayScroll}>
            <View style={styles.modalContent}>
              <Text style={styles.modalTitle}>{editingModule ? 'Update Video Part' : 'Add Video Module'}</Text>
              
              <Text style={styles.label}>Module Title</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. What is simple interest?"
                placeholderTextColor={colors.textMuted}
                value={moduleTitle}
                onChangeText={setModuleTitle}
              />

              <Text style={styles.label}>Duration</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. 5m 30s"
                placeholderTextColor={colors.textMuted}
                value={moduleDuration}
                onChangeText={setModuleDuration}
              />

              {/* Video Picker */}
              <Text style={styles.label}>Course Video (Required)</Text>
              {moduleVideoUrl ? (
                <View style={{ marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>✓ Video Uploaded</Text>
                </View>
              ) : (
                <Text style={{ color: '#DC2626', fontWeight: '500', fontSize: 13, marginBottom: 12 }}>No video attached</Text>
              )}
              <TouchableOpacity 
                style={styles.pickerBtn} 
                onPress={() => handleFileUpload('video')}
                disabled={isUploadingVideo}
              >
                <Ionicons name="videocam" size={18} color={colors.primary} />
                <Text style={styles.pickerBtnText}>
                  {isUploadingVideo ? 'Uploading video...' : 'Upload Video to Bunny.net'}
                </Text>
              </TouchableOpacity>

              {/* PDF Picker */}
              <Text style={styles.label}>Study Notes PDF (Optional)</Text>
              {modulePdfUrl ? (
                <View style={{ marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: '#16A34A', fontWeight: '600', fontSize: 13 }}>✓ PDF Attached</Text>
                  <TouchableOpacity onPress={() => setModulePdfUrl('')} style={{ padding: 2 }}>
                    <Ionicons name="trash-outline" size={16} color={colors.coral} />
                  </TouchableOpacity>
                </View>
              ) : (
                <Text style={{ color: '#6B7280', fontWeight: '500', fontSize: 13, marginBottom: 12 }}>No PDF attached</Text>
              )}
              <TouchableOpacity 
                style={styles.pickerBtn} 
                onPress={() => handleFileUpload('pdf')}
                disabled={isUploadingPdf}
              >
                <Ionicons name="document-text" size={18} color={colors.primary} />
                <Text style={styles.pickerBtnText}>
                  {isUploadingPdf ? 'Uploading PDF...' : 'Upload PDF to Bunny.net'}
                </Text>
              </TouchableOpacity>

              <View style={[styles.modalActions, { marginTop: 20 }]}>
                <TouchableOpacity style={styles.btnSec} onPress={() => setModuleModalVisible(false)}>
                  <Text style={styles.btnSecText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnPrim} onPress={handleSaveModule}>
                  <Text style={styles.btnPrimText}>Save Part</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Moderation Details Modal (Banning, warnings, notification message, past reports) */}
      <Modal
        visible={reportActionModalVisible}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setReportActionModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalOverlayScroll}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Moderate Report</Text>
                <TouchableOpacity onPress={() => setReportActionModalVisible(false)}>
                  <Ionicons name="close" size={24} color={colors.textDark} />
                </TouchableOpacity>
              </View>

              {selectedReport && (
                <View>
                  <Text style={styles.reportLabel}>Reported User:</Text>
                  <Text style={styles.reportValue}>{selectedReport.reportedUsername} ({selectedReport.reportedUserEmail})</Text>

                  <Text style={styles.reportLabel}>Reported Content:</Text>
                  <View style={styles.contentQuoteBox}>
                    <Text style={styles.contentQuoteText}>"{selectedReport.content}"</Text>
                  </View>

                  <View style={styles.actionButtonsRow}>
                    <TouchableOpacity style={styles.forumActionBtn} onPress={handleOpenInForum}>
                      <Ionicons name="chatbubbles" size={16} color={colors.white} />
                      <Text style={styles.forumActionBtnText}>Open in Forum</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={styles.deleteContentBtn} onPress={handleDeleteContent}>
                      <Ionicons name="trash" size={16} color={colors.white} />
                      <Text style={styles.deleteContentBtnText}>Delete Content</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.divider} />

                  <Text style={styles.sectionSubtitle}>Select Action & Issue Notification</Text>
                  <Text style={styles.helperText}>Enter reason to notify the user. This reason is required for Warnings or Bans.</Text>

                  <TextInput
                    style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
                    placeholder="Enter warning/suspension reason for user notification..."
                    placeholderTextColor={colors.textMuted}
                    multiline
                    value={adminReason}
                    onChangeText={setAdminReason}
                  />

                  <View style={styles.adminActionOptions}>
                    <TouchableOpacity 
                      style={[styles.actionBtnSmall, { backgroundColor: '#F59E0B' }]} 
                      onPress={() => handleAdminAction('warning')}
                    >
                      <Text style={styles.actionBtnSmallText}>Send Warning Notice</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      style={[styles.actionBtnSmall, { backgroundColor: '#EF4444' }]} 
                      onPress={() => handleAdminAction('ban', 1)}
                    >
                      <Text style={styles.actionBtnSmallText}>Suspend 24 Hours</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      style={[styles.actionBtnSmall, { backgroundColor: '#DC2626' }]} 
                      onPress={() => handleAdminAction('ban', 7)}
                    >
                      <Text style={styles.actionBtnSmallText}>Suspend 7 Days</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      style={[styles.actionBtnSmall, { backgroundColor: '#7F1D1D' }]} 
                      onPress={() => handleAdminAction('ban', null)}
                    >
                      <Text style={styles.actionBtnSmallText}>Suspend Indefinitely</Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity style={styles.dismissBigBtn} onPress={() => handleDismissReport(selectedReport.id)}>
                    <Text style={styles.dismissBigBtnText}>Dismiss Report (No Action)</Text>
                  </TouchableOpacity>

                  <View style={styles.divider} />

                  <Text style={styles.sectionSubtitle}>User's Past Reports</Text>
                  {loadingPastReports ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : pastReports.length === 0 ? (
                    <Text style={styles.noPastReportsText}>This user has no other reports on file.</Text>
                  ) : (
                    pastReports.map((pastRep, i) => (
                      <View key={pastRep.id || i} style={styles.pastReportItem}>
                        <Text style={styles.pastReportMeta}>Type: {pastRep.type.toUpperCase()} | Date: {pastRep.createdAt ? new Date(pastRep.createdAt).toLocaleDateString() : 'N/A'}</Text>
                        <Text style={styles.pastReportContent} numberOfLines={2}>"{pastRep.content}"</Text>
                      </View>
                    ))
                  )}
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0'
  },
  menuBtn: {
    padding: 4
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark
  },
  scrollArea: {
    flex: 1
  },
  content: {
    padding: 20
  },
  statRow: {
    flexDirection: 'row',
    gap: 16,
    marginBottom: 24
  },
  statCard: {
    flex: 1,
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)'
  },
  statVal: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.textDark,
    marginTop: 8
  },
  statLbl: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
    textAlign: 'center'
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16
  },
  subtitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textDark
  },
  sectionSubtitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    marginTop: 10,
    marginBottom: 12
  },
  miniBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20
  },
  miniBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600'
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 20
  },
  courseCard: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#F0F0F0',
    shadowColor: '#000',
    shadowOpacity: 0.02,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 2
  },
  cardHeaderInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start'
  },
  courseTitleText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    flex: 1,
    marginRight: 8
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12
  },
  premiumBadge: {
    backgroundColor: '#FFE6E6'
  },
  freeBadge: {
    backgroundColor: '#E6FFFA'
  },
  badgeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: colors.primary
  },
  courseDescText: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 8,
    lineHeight: 18
  },
  courseActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#F7F7F7',
    marginTop: 12,
    paddingTop: 12
  },
  actionBtnSec: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  actionBtnTextSec: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary
  },
  // Module detail styles
  courseDetailsHeader: {
    marginBottom: 16
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  backLinkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '600'
  },
  selectedCourseTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: colors.textDark
  },
  addPartBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12
  },
  addPartBtnText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 14
  },
  moduleItemCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#EFEFEF'
  },
  moduleMeta: {
    marginBottom: 10
  },
  moduleNumberText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: colors.primary,
    textTransform: 'uppercase'
  },
  moduleTitleText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    marginTop: 2
  },
  moduleDurationText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2
  },
  urlDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4
  },
  urlLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textDark,
    width: 70
  },
  urlValue: {
    fontSize: 12,
    color: colors.textMuted,
    flex: 1
  },
  moduleActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 16,
    borderTopWidth: 1,
    borderTopColor: '#F3F4F6',
    marginTop: 12,
    paddingTop: 10
  },
  moduleActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 6
  },
  moduleActionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#4B5563'
  },
  // Course meta list item
  courseListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.white,
    padding: 16,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EFEFEF'
  },
  courseItemInfo: {
    flex: 1,
    marginRight: 10
  },
  courseItemTitle: {
    fontSize: 15,
    fontWeight: 'bold',
    color: colors.textDark
  },
  courseItemMeta: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2
  },
  courseItemActions: {
    flexDirection: 'row',
    gap: 12
  },
  itemActionBtn: {
    padding: 6
  },
  // Moderation / Reports styles
  helperText: {
    fontSize: 13,
    color: colors.textMuted,
    marginBottom: 16
  },
  reportCard: {
    backgroundColor: colors.white,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#FEE2E2'
  },
  reportHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  reportBadgeType: {
    backgroundColor: '#FFEFEB',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6
  },
  reportBadgeTypeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: colors.coral
  },
  reportTime: {
    fontSize: 11,
    color: colors.textMuted
  },
  reportAuthor: {
    fontSize: 13,
    color: colors.textDark,
    marginBottom: 6
  },
  reportContentText: {
    fontSize: 14,
    color: '#4A5568',
    backgroundColor: '#FAFAFA',
    padding: 10,
    borderRadius: 8,
    marginBottom: 8,
    fontStyle: 'italic'
  },
  reportReasonText: {
    fontSize: 12,
    color: colors.coral,
    fontWeight: '600'
  },
  reportCardActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginTop: 10,
    gap: 4
  },
  tapToViewText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: colors.primary
  },
  // Bottom Tab Bar
  bottomTab: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 60,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: '#ECECEC',
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingBottom: 4
  },
  tabBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1
  },
  tabBtnText: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2
  },
  tabBtnTextActive: {
    color: colors.primary,
    fontWeight: 'bold'
  },
  // Permissions Form
  input: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    fontSize: 15,
    color: colors.textDark,
    marginBottom: 16
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textDark,
    marginBottom: 6
  },
  btnPrimary: {
    backgroundColor: colors.primary,
    padding: 14,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 10
  },
  btnText: {
    color: colors.white,
    fontSize: 15,
    fontWeight: 'bold'
  },
  divider: {
    height: 1,
    backgroundColor: '#ECECEC',
    marginVertical: 24
  },
  // Custom Drawer styles
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    zIndex: 9999
  },
  drawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: DRAWER_WIDTH,
    backgroundColor: colors.white,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 10,
    padding: 20,
    paddingTop: 40
  },
  drawerHeader: {
    marginBottom: 30,
    backgroundColor: colors.primary,
    marginHorizontal: -20,
    marginTop: -40,
    padding: 20,
    paddingTop: 40
  },
  drawerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  drawerBrandText: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.white
  },
  drawerRoleText: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.8)',
    marginTop: 6
  },
  drawerMenu: {
    flex: 1
  },
  drawerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 8
  },
  drawerItemActive: {
    backgroundColor: '#FFF2EE'
  },
  drawerItemText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textDark
  },
  drawerItemTextActive: {
    color: colors.primary,
    fontWeight: 'bold'
  },
  drawerDivider: {
    height: 1,
    backgroundColor: '#ECECEC',
    marginVertical: 16
  },
  // Modal Overlay General
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20
  },
  modalOverlayScroll: {
    flexGrow: 1,
    justifyContent: 'center'
  },
  modalContent: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 24,
    width: width - 40,
    maxWidth: 400,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 16
  },
  switchContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 12
  },
  btnSec: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#ECECEC'
  },
  btnSecText: {
    color: colors.textMuted,
    fontWeight: '600'
  },
  btnPrim: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8
  },
  btnPrimText: {
    color: colors.white,
    fontWeight: 'bold'
  },
  pickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: 10,
    borderRadius: 8,
    marginBottom: 16,
    justifyContent: 'center'
  },
  pickerBtnText: {
    color: colors.primary,
    fontWeight: 'bold',
    fontSize: 12
  },
  // Moderation specific modal items
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#ECECEC',
    paddingBottom: 10
  },
  reportLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: 10
  },
  reportValue: {
    fontSize: 15,
    color: colors.textDark,
    marginBottom: 8
  },
  contentQuoteBox: {
    backgroundColor: '#FAFAFA',
    borderLeftWidth: 4,
    borderLeftColor: colors.coral,
    padding: 12,
    borderRadius: 8,
    marginVertical: 8
  },
  contentQuoteText: {
    fontSize: 14,
    fontStyle: 'italic',
    color: '#4B5563',
    lineHeight: 20
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: 12,
    marginVertical: 12
  },
  forumActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    flex: 1,
    justifyContent: 'center'
  },
  forumActionBtnText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 13
  },
  deleteContentBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.coral,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 6,
    flex: 1,
    justifyContent: 'center'
  },
  deleteContentBtnText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 13
  },
  adminActionOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
    marginBottom: 16
  },
  actionBtnSmall: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
    alignItems: 'center',
    flexGrow: 1
  },
  actionBtnSmallText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: 'bold'
  },
  dismissBigBtn: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    padding: 10,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 8
  },
  dismissBigBtnText: {
    color: '#4B5563',
    fontWeight: 'bold',
    fontSize: 13
  },
  noPastReportsText: {
    color: colors.textMuted,
    fontSize: 12,
    fontStyle: 'italic',
    marginTop: 4
  },
  pastReportItem: {
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 8,
    padding: 10,
    marginTop: 8
  },
  pastReportMeta: {
    fontSize: 10,
    fontWeight: 'bold',
    color: colors.textMuted
  },
  pastReportContent: {
    fontSize: 12,
    color: '#374151',
    marginTop: 4,
    fontStyle: 'italic'
  },
  boldText: {
    fontWeight: 'bold',
    color: colors.textDark
  },
  adminCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#EEEEEE',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    marginTop: 8,
  },
  adminNameText: {
    fontSize: 14,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  adminEmailText: {
    fontSize: 12,
    color: colors.textMuted,
    marginTop: 2,
  },
  removeAdminBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: '#FFF2F2',
    justifyContent: 'center',
    alignItems: 'center',
  }
});
