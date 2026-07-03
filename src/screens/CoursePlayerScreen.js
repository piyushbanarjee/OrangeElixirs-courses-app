import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  Dimensions,
  Alert
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { colors } from '../theme/colors';

const { width } = Dimensions.get('window');

export default function CoursePlayerScreen({ route, navigation }) {
  const { course } = route.params || {};

  const getModulesByCategory = (category) => {
    switch (category) {
      case 'STOCKS':
        return [
          { id: '1', title: '💼 What is a Business?', duration: '5m', completed: true, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '2', title: '📈 What is a Stock Share?', duration: '7m', completed: false, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '3', title: '🏛️ How Stock Markets Work', duration: '8m', completed: false },
          { id: '4', title: '📊 Why Stock Prices Change', duration: '10m', completed: false },
        ];
      case 'INVESTING':
        return [
          { id: '1', title: '🌱 What is Interest?', duration: '8m', completed: false, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '2', title: '💰 Simple vs. Compound Growth', duration: '10m', completed: false },
        ];
      case 'RISK':
        return [
          { id: '1', title: '🛡️ Spotting Internet Scams', duration: '6m', completed: true, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '2', title: '🔑 Protecting Passwords & PINs', duration: '6m', completed: false },
        ];
      case 'FOUNDATION':
      default:
        return [
          { id: '1', title: '💵 What is Money?', duration: '3m', completed: true, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '2', title: '🐷 Why do we save cash?', duration: '4m', completed: true, videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4' },
          { id: '3', title: '🏦 How Banks Keep Money Safe', duration: '4m', completed: false },
          { id: '4', title: '📝 Your First Allowance Budget', duration: '4m', completed: false },
        ];
    }
  };

  const activeCourse = {
    title: course?.title || '💸 Money Basics 101',
    description: course?.description || 'Learn where money comes from, how banks keep it safe, and the smart way to budget your allowance!',
    modules: course?.modules && course.modules.length > 0 ? course.modules : getModulesByCategory(course?.category || 'FOUNDATION'),
  };

  const [activeModule, setActiveModule] = useState(activeCourse.modules[0]);

  // Video Player States
  const videoRef = useRef(null);
  const [status, setStatus] = useState({});
  const [showControls, setShowControls] = useState(true);
  let controlsTimeout = useRef(null);

  const completedCount = activeCourse.modules.filter(m => m.completed).length;
  const progress = Math.round((completedCount / activeCourse.modules.length) * 100);

  // Auto-hide controls
  useEffect(() => {
    if (showControls) {
      if (controlsTimeout.current) clearTimeout(controlsTimeout.current);
      controlsTimeout.current = setTimeout(() => setShowControls(false), 3000);
    }
    return () => {
      if (controlsTimeout.current) clearTimeout(controlsTimeout.current);
    };
  }, [showControls, status.isPlaying]);

  const handlePlayPause = async () => {
    if (!videoRef.current) return;
    if (status.isPlaying) {
      await videoRef.current.pauseAsync();
    } else {
      await videoRef.current.playAsync();
    }
    setShowControls(true);
  };

  const handleSeek = async (value) => {
    if (!videoRef.current || !status.durationMillis) return;
    const seekTo = (value / 100) * status.durationMillis;
    await videoRef.current.setPositionAsync(seekTo);
  };

  let lastTapTime = 0;
  const handleDoubleTap = async (direction) => {
    const now = Date.now();
    if (now - lastTapTime < 300) {
      // Double tap detected
      if (!videoRef.current || !status.positionMillis) return;
      let newPos = status.positionMillis + (direction === 'forward' ? 10000 : -10000);
      newPos = Math.max(0, Math.min(newPos, status.durationMillis || 0));
      await videoRef.current.setPositionAsync(newPos);
    }
    lastTapTime = now;
    setShowControls(true);
  };

  const formatTime = (millis) => {
    if (!millis) return "0:00";
    const totalSeconds = Math.floor(millis / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleDownloadPdf = async (pdfUrl) => {
    if (!pdfUrl) return;
    try {
      Alert.alert('Downloading...', 'Please wait while the PDF is downloaded.');
      const fileName = pdfUrl.substring(pdfUrl.lastIndexOf('/') + 1) || 'study_notes.pdf';
      const fileUri = `${FileSystem.documentDirectory}${fileName}`;
      
      const { uri } = await FileSystem.downloadAsync(pdfUrl, fileUri);
      
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri);
      } else {
        Alert.alert('Download Complete', `Saved to ${uri}`);
      }
    } catch (err) {
      console.error(err);
      Alert.alert('Download Failed', err.message);
    }
  };

  const renderProgressBar = () => {
    const progressPercent = status.durationMillis ? (status.positionMillis / status.durationMillis) * 100 : 0;
    return (
      <View style={styles.videoProgressContainer}>
        <Text style={styles.videoTimeText}>{formatTime(status.positionMillis)}</Text>
        <TouchableOpacity 
          style={styles.videoProgressBar} 
          activeOpacity={1}
          onPress={(e) => {
            const { locationX } = e.nativeEvent;
            // Rough approximation of width
            const barWidth = width - 100; 
            const seekPercent = Math.max(0, Math.min((locationX / barWidth) * 100, 100));
            handleSeek(seekPercent);
          }}
        >
          <View style={styles.videoProgressTrack}>
            <View style={[styles.videoProgressFill, { width: `${progressPercent}%` }]} />
          </View>
        </TouchableOpacity>
        <Text style={styles.videoTimeText}>{formatTime(status.durationMillis)}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
        <Text style={styles.backText}>← Back</Text>
      </TouchableOpacity>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Custom Video Player */}
        <View style={styles.videoContainer}>
          {activeModule.videoUrl ? (
            <TouchableOpacity 
              activeOpacity={1} 
              style={styles.videoTouchable}
              onPress={() => setShowControls(true)}
            >
              <Video
                ref={videoRef}
                style={styles.video}
                source={{ uri: activeModule.videoUrl }}
                resizeMode={ResizeMode.CONTAIN}
                onPlaybackStatusUpdate={setStatus}
              />
              
              {/* Overlay Controls */}
              {showControls && (
                <View style={styles.controlsOverlay}>
                  {/* Double Tap Zones */}
                  <View style={styles.tapZones}>
                    <TouchableOpacity style={styles.tapZone} onPress={() => handleDoubleTap('backward')} activeOpacity={1} />
                    <TouchableOpacity style={styles.tapZone} onPress={() => handleDoubleTap('forward')} activeOpacity={1} />
                  </View>
                  
                  {/* Play/Pause Button */}
                  <View style={styles.centerControls} pointerEvents="box-none">
                    <TouchableOpacity onPress={handlePlayPause} style={styles.playPauseBtn}>
                      <Text style={[styles.playPauseText, status.isPlaying ? styles.pauseText : null]}>{status.isPlaying ? '❚❚' : '▶'}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Seek Bar & Time */}
                  <View style={styles.bottomControls}>
                    {renderProgressBar()}
                  </View>
                </View>
              )}
            </TouchableOpacity>
          ) : (
            <View style={styles.videoPlaceholder}>
              <Text style={styles.playIcon}>▶</Text>
              <Text style={styles.videoTitle}>{activeModule.title}</Text>
              <Text style={styles.videoSubtitle}>(No video URL provided)</Text>
            </View>
          )}
        </View>

        {/* Course Info */}
        <View style={styles.courseInfo}>
          <Text style={styles.courseTitle}>{activeCourse.title}</Text>
          <Text style={styles.courseDescription}>{activeCourse.description}</Text>

          {activeModule?.pdfUrl && (
            <TouchableOpacity style={styles.pdfButton} onPress={() => handleDownloadPdf(activeModule.pdfUrl)}>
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
              style={[styles.moduleRow, activeModule.id === module.id && styles.moduleRowActive]}
              onPress={() => setActiveModule(module)}
            >
              <View style={[styles.moduleNumber, module.completed && styles.moduleNumberCompleted]}>
                <Text style={styles.moduleNumberText}>
                  {module.completed ? '✓' : index + 1}
                </Text>
              </View>
              <View style={styles.moduleInfo}>
                <Text style={[styles.moduleTitle, activeModule.id === module.id && styles.moduleTitleActive]}>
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
  container: { flex: 1, backgroundColor: colors.background },
  backButton: { paddingHorizontal: 20, paddingVertical: 12 },
  backText: { fontSize: 16, color: colors.primary, fontWeight: '600' },
  
  // Custom Player Styles
  videoContainer: { width: '100%', height: 220, backgroundColor: '#000' },
  videoTouchable: { flex: 1 },
  video: { width: '100%', height: '100%' },
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'space-between'
  },
  tapZones: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row'
  },
  tapZone: { flex: 1 },
  centerControls: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center'
  },
  playPauseBtn: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center', justifyContent: 'center'
  },
  playPauseText: { color: '#FFF', fontSize: 28, marginLeft: 4 },
  pauseText: { marginLeft: 0, fontSize: 24 },
  bottomControls: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    padding: 10, paddingBottom: 15
  },
  videoProgressContainer: {
    flexDirection: 'row', alignItems: 'center', gap: 10
  },
  videoTimeText: { color: '#FFF', fontSize: 12, width: 35, textAlign: 'center' },
  videoProgressBar: {
    flex: 1, height: 20, justifyContent: 'center',
    paddingVertical: 8 
  },
  videoProgressTrack: {
    height: 4, backgroundColor: 'rgba(255,255,255,0.3)', borderRadius: 2
  },
  videoProgressFill: {
    height: 4, backgroundColor: colors.primary, borderRadius: 2
  },

  videoPlaceholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  playIcon: { fontSize: 48, color: '#FFF' },
  videoTitle: { fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  videoSubtitle: { fontSize: 12, color: 'rgba(255,255,255,0.5)' },

  courseInfo: { padding: 20 },
  courseTitle: { fontSize: 22, fontWeight: 'bold', color: colors.textDark, marginBottom: 8 },
  courseDescription: { fontSize: 14, color: colors.textMuted, lineHeight: 20, marginBottom: 16 },
  pdfButton: { backgroundColor: '#E8F4FF', padding: 12, borderRadius: 8, borderWidth: 1, borderColor: '#B0D4FF', marginBottom: 16, alignItems: 'center' },
  pdfButtonText: { color: '#0056b3', fontWeight: 'bold', fontSize: 14 },
  progressContainer: { marginTop: 4 },
  progressLabel: { fontSize: 13, color: colors.textMuted, marginBottom: 6 },
  progressPercent: { color: colors.primary, fontWeight: '600' },
  progressBar: { height: 6, backgroundColor: colors.peach, borderRadius: 3 },
  progressFill: { height: 6, backgroundColor: colors.primary, borderRadius: 3 },
  moduleList: { padding: 20 },
  moduleListTitle: { fontSize: 18, fontWeight: 'bold', color: colors.textDark, marginBottom: 16 },
  moduleRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.white, borderRadius: 12, padding: 16, marginBottom: 8, gap: 12 },
  moduleRowActive: { borderWidth: 1.5, borderColor: colors.primary },
  moduleNumber: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.peach, alignItems: 'center', justifyContent: 'center' },
  moduleNumberCompleted: { backgroundColor: colors.primary },
  moduleNumberText: { fontSize: 13, fontWeight: 'bold', color: colors.white },
  moduleInfo: { flex: 1 },
  moduleTitle: { fontSize: 14, fontWeight: '600', color: colors.textDark },
  moduleTitleActive: { color: colors.primary },
  moduleDuration: { fontSize: 12, color: colors.textMuted, marginTop: 2 }
});