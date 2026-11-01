import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  Dimensions,
  useWindowDimensions,
  Alert,
  Modal,
  StatusBar
} from 'react-native';
import { Video, ResizeMode, Audio, InterruptionModeIOS, InterruptionModeAndroid } from 'expo-av';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as NavigationBar from 'expo-navigation-bar';
import { auth, db } from '../config/firebase';
import { doc, onSnapshot } from 'firebase/firestore';
import { useIsFocused } from '@react-navigation/native';
import { useCourse } from '../hooks/useCourse';
import { useLessonMedia } from '../hooks/useLessonMedia';
import { studentApi } from '../services/studentApi';
import { completedProgress, remainingAccess } from '../domain/learning.mjs';
import { colors } from '../theme/colors';

const { width } = Dimensions.get('window');

export default function CoursePlayerScreen({ route, navigation }) {
  const courseId = route.params?.courseId;
  const { course, loading: loadingCourse, error: courseError, clockOffset, reload } = useCourse(courseId);
  const focused = useIsFocused();
  const [now, setNow] = useState(Date.now());
  const access = remainingAccess(course?.access, now + clockOffset);

  const activeCourse = {
    title: course?.title || 'Course Details',
    description: course?.description || '',
    modules: course?.modules || [],
  };

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [activeModule, setActiveModule] = useState(activeCourse.modules[0] || null);
  const [completedModules, setCompletedModules] = useState([]);
  const [loadingProgress, setLoadingProgress] = useState(true);
  const [progressError, setProgressError] = useState('');
  const [playbackError, setPlaybackError] = useState('');
  const attemptedCompletion = useRef(new Set());
  const playbackMemory = useRef({});
  const currentSource = useRef(null);
  const resumeTarget = useRef(null);
  const { media, loading: loadingMedia, error: mediaError, retry: retryMedia } = useLessonMedia(courseId, activeModule?.id, 'video', focused && !loadingCourse && access.state === 'active' && Boolean(activeModule?.hasVideo));
  const resume = playbackMemory.current[activeModule?.id] || { position: 0, shouldPlay: false };
  if (!media?.videoUrl) currentSource.current = null;
  else if (currentSource.current !== media.videoUrl) {
    currentSource.current = media.videoUrl;
    resumeTarget.current = { ...resume, moduleId: activeModule.id, url: media.videoUrl };
  }
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    if (course) setActiveModule(previous => course.modules.find(m => m.id === previous?.id) || course.modules[0] || null);
  }, [course]);

  // Video Player States
  const videoRef = useRef(null);
  const [status, setStatus] = useState({});
  const [showControls, setShowControls] = useState(true);
  
  // YouTube-style states
  const [playbackRate, setPlaybackRate] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [isHolding2x, setIsHolding2x] = useState(false);
  const [skipText, setSkipText] = useState(null); // e.g., '+10s' or '-10s'
  const [isFullscreen, setIsFullscreen] = useState(false);
  useEffect(() => {
    if (!focused || access.state !== 'active') {
      videoRef.current?.pauseAsync().catch(() => {});
      setIsFullscreen(false);
      if (focused) ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      StatusBar.setHidden(false);
      NavigationBar.setVisibilityAsync('visible').catch(() => {});
    }
  }, [focused, access.state]);

  let controlsTimeout = useRef(null);
  let skipTextTimeout = useRef(null);
  
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    setLoadingProgress(true);
    if (!uid || !courseId) { setLoadingProgress(false); return; }
    return onSnapshot(doc(db, 'users', uid, 'user_progress', courseId), snapshot => {
      setCompletedModules(snapshot.data()?.completedModuleIds || []); setLoadingProgress(false);
    }, () => { setProgressError('Could not load progress. Please reopen the course.'); setLoadingProgress(false); });
  }, [courseId]);

  const progress = completedProgress(activeCourse.modules, completedModules).percent;
  const recordCompletion = async (moduleId) => {
    if (loadingProgress || attemptedCompletion.current.has(moduleId) || completedModules.includes(moduleId)) return;
    attemptedCompletion.current.add(moduleId); setProgressError('');
    try {
      await studentApi(`/courses/${courseId}/progress`, { moduleId });
      setCompletedModules(previous => [...new Set([...previous, moduleId])]);
    } catch (e) { setProgressError(e.message); }
  };

  // Auto-hide controls
  useEffect(() => {
    if (showControls && !showSpeedMenu) {
      if (controlsTimeout.current) clearTimeout(controlsTimeout.current);
      controlsTimeout.current = setTimeout(() => setShowControls(false), 3500);
    }
    return () => {
      if (controlsTimeout.current) clearTimeout(controlsTimeout.current);
    };
  }, [showControls, status.isPlaying, showSpeedMenu]);

  // Reset orientation and UI bars when unmounting
  useEffect(() => {
    const configureAudio = async () => {
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
          shouldDuckAndroid: false, // Don't duck, interrupt/stop other audio
          playThroughEarpieceAndroid: false,
          interruptionModeIOS: InterruptionModeIOS.DoNotMix, // Do not mix with other audio sources
          interruptionModeAndroid: InterruptionModeAndroid.DoNotMix, // Do not mix with other audio sources
        });
      } catch (err) {
        console.error("Audio mode setup error:", err);
      }
    };
    configureAudio();

    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
      StatusBar.setHidden(false);
      NavigationBar.setVisibilityAsync("visible");
    };
  }, []);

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
  const handleTap = (direction) => {
    const now = Date.now();
    if (now - lastTapTime < 300) {
      // Double tap detected
      handleDoubleTap(direction);
    } else {
      // Single tap: toggle controls
      setShowControls(!showControls);
    }
    lastTapTime = now;
  };

  const handleDoubleTap = async (direction) => {
    if (!videoRef.current || !status.positionMillis) return;
    let newPos = status.positionMillis + (direction === 'forward' ? 10000 : -10000);
    newPos = Math.max(0, Math.min(newPos, status.durationMillis || 0));
    await videoRef.current.setPositionAsync(newPos);
    
    // Show visual feedback
    setSkipText(direction === 'forward' ? '⏩ +10s' : '⏪ -10s');
    if (skipTextTimeout.current) clearTimeout(skipTextTimeout.current);
    skipTextTimeout.current = setTimeout(() => setSkipText(null), 1000);
    
    setShowControls(true);
  };

  const handleLongPressIn = async () => {
    if (!videoRef.current) return;
    setIsHolding2x(true);
    await videoRef.current.setRateAsync(2.0, true);
  };

  const handleLongPressOut = async () => {
    if (isHolding2x && videoRef.current) {
      setIsHolding2x(false);
      await videoRef.current.setRateAsync(playbackRate, true);
    }
  };

  const handleMute = async () => {
    if (!videoRef.current) return;
    const newMuted = !isMuted;
    setIsMuted(newMuted);
    await videoRef.current.setIsMutedAsync(newMuted);
  };

  const handleFullscreen = async () => {
    const newIsFullscreen = !isFullscreen;
    setIsFullscreen(newIsFullscreen);
    
    if (newIsFullscreen) {
      StatusBar.setHidden(true);
      await NavigationBar.setVisibilityAsync("hidden");
      await NavigationBar.setBehaviorAsync("overlay-swipe");
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
    } else {
      StatusBar.setHidden(false);
      await NavigationBar.setVisibilityAsync("visible");
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    }
  };

  const changeSpeed = async (rate) => {
    if (!videoRef.current) return;
    setPlaybackRate(rate);
    await videoRef.current.setRateAsync(rate, true);
    setShowSpeedMenu(false);
  };

  const formatTime = (millis) => {
    if (!millis) return "0:00";
    const totalSeconds = Math.floor(millis / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const handleDownloadPdf = () => {
    if (!activeModule?.hasPdf) return;
    navigation.navigate('PdfViewer', { 
      courseId, moduleId: activeModule.id,
      title: activeModule.title + ' Notes' 
    });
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
            const barWidth = windowWidth - 140; // Adjusted for new icons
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

  if (loadingCourse || courseError || access.state !== 'active') {
    return <SafeAreaView style={styles.container}><TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}><Text style={styles.backText}>← Back</Text></TouchableOpacity><View style={styles.accessPanel}><Text style={styles.accessMessage}>{loadingCourse ? 'Loading your course…' : courseError || access.label}</Text>{!loadingCourse && <TouchableOpacity onPress={reload}><Text style={styles.backText}>Refresh access</Text></TouchableOpacity>}</View></SafeAreaView>;
  }
  if (!activeModule) {
    return (
      <SafeAreaView style={styles.container}>
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
        <View style={styles.videoPlaceholder}>
          <Text style={styles.videoTitle}>No modules added yet</Text>
          <Text style={styles.videoSubtitle}>Check back later for lessons!</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      {!isFullscreen && (
        <TouchableOpacity style={styles.backButton} onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>← Back</Text>
        </TouchableOpacity>
      )}

      <ScrollView showsVerticalScrollIndicator={false} scrollEnabled={!isFullscreen}>
        {/* Custom Video Player */}
        <View style={[
          isFullscreen ? styles.videoContainerFullscreen : styles.videoContainer,
          isFullscreen && { width: windowWidth, height: windowHeight }
        ]}>
          {activeModule.hasVideo && media?.videoUrl ? (
            <View style={styles.videoTouchable}>
              <Video
                ref={videoRef}
                style={styles.video}
                source={{ uri: media.videoUrl }}
                shouldPlay={focused && resume.shouldPlay}
                onLoad={(loaded) => {
                  const target = resumeTarget.current;
                  if (target?.url === media.videoUrl && target.moduleId === activeModule.id) {
                    if (target.position > 0) videoRef.current?.setPositionAsync(Math.min(target.position, loaded.durationMillis || target.position));
                    resumeTarget.current = null;
                  }
                }}
                onError={() => setPlaybackError('Could not play this lesson. Check your connection and retry.')}
                resizeMode={ResizeMode.CONTAIN}
                onPlaybackStatusUpdate={(s) => {
                  setStatus(s);
                  if (s.isLoaded) playbackMemory.current[activeModule.id] = { position: s.positionMillis, shouldPlay: s.shouldPlay };
                  // Auto mark complete at 90%
                  if (s.isLoaded && s.durationMillis) {
                    const percent = s.positionMillis / s.durationMillis;
                    if (percent >= 0.9) recordCompletion(activeModule.id);
                  }
                }}
              />
              
              {/* Always present Tap Zones for Skip and Speed */}
              <View style={styles.tapZones}>
                <TouchableOpacity 
                  style={styles.tapZone} 
                  onPress={() => handleTap('backward')} 
                  onLongPress={handleLongPressIn}
                  onPressOut={handleLongPressOut}
                  activeOpacity={1} 
                />
                <TouchableOpacity 
                  style={styles.tapZone} 
                  onPress={() => handleTap('forward')} 
                  onLongPress={handleLongPressIn}
                  onPressOut={handleLongPressOut}
                  activeOpacity={1} 
                />
              </View>

              {/* Overlay Controls */}
              {showControls && (
                <View style={styles.controlsOverlay} pointerEvents="box-none">
                  {/* Dark Background Overlay */}
                  <View style={styles.overlayBackground} pointerEvents="none" />
                  
                  {/* Top Bar (Speed & Mute) */}
                  <View style={styles.topControls} pointerEvents="box-none">
                    <TouchableOpacity onPress={handleMute} style={styles.iconButton}>
                      <Text style={styles.iconText}>{isMuted ? '🔇' : '🔊'}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => setShowSpeedMenu(true)} style={styles.speedButton}>
                      <Text style={styles.speedText}>{playbackRate}x</Text>
                    </TouchableOpacity>
                  </View>
                  
                  {/* Center Controls (Play/Pause & Feedback) */}
                  <View style={styles.centerControls} pointerEvents="box-none">
                    {skipText ? (
                      <View style={styles.feedbackBadge}>
                        <Text style={styles.feedbackText}>{skipText}</Text>
                      </View>
                    ) : isHolding2x ? (
                      <View style={styles.feedbackBadge}>
                        <Text style={styles.feedbackText}>⏩ 2X Speed</Text>
                      </View>
                    ) : (
                      <TouchableOpacity onPress={handlePlayPause} style={styles.playPauseBtn}>
                        <Text style={[styles.playPauseText, status.isPlaying ? styles.pauseText : null]}>
                          {status.isPlaying ? '❚❚' : '▶'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {/* Bottom Controls (Progress & Fullscreen) */}
                  <View style={styles.bottomControls} pointerEvents="box-none">
                    {renderProgressBar()}
                    <TouchableOpacity onPress={handleFullscreen} style={styles.iconButton}>
                      <Text style={styles.iconText}>⛶</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          ) : (
            <View style={styles.videoPlaceholder}>
              <Text style={styles.playIcon}>▶</Text>
              <Text style={styles.videoTitle}>{activeModule.title}</Text>
              <Text style={styles.videoSubtitle}>{loadingMedia ? 'Loading your lesson…' : mediaError || (activeModule.hasVideo ? 'Preparing video…' : 'Open the study notes below.')}</Text>
              {mediaError && <TouchableOpacity onPress={retryMedia}><Text style={styles.backText}>Retry lesson</Text></TouchableOpacity>}
            </View>
          )}
        </View>

        {/* Speed Menu Modal */}
        <Modal
          visible={showSpeedMenu}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowSpeedMenu(false)}
        >
          <TouchableOpacity style={styles.modalOverlay} onPress={() => setShowSpeedMenu(false)}>
            <View style={styles.speedMenu}>
              <Text style={styles.speedMenuTitle}>Playback Speed</Text>
              {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map((rate) => (
                <TouchableOpacity 
                  key={rate} 
                  style={styles.speedOption}
                  onPress={() => changeSpeed(rate)}
                >
                  <Text style={[styles.speedOptionText, playbackRate === rate && styles.speedOptionActive]}>
                    {rate}x {playbackRate === rate && '✓'}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Course Info */}
        <View style={styles.courseInfo}>
          <Text style={styles.courseTitle}>{activeCourse.title}</Text>
          <Text style={styles.courseDescription}>{activeCourse.description}</Text>

          {activeModule?.hasPdf && (
            <TouchableOpacity style={styles.pdfButton} onPress={handleDownloadPdf}>
              <Text style={styles.pdfButtonText}>📄 Open Study Notes (PDF)</Text>
            </TouchableOpacity>
          )}
          {!activeModule.hasVideo && activeModule.hasPdf && !completedModules.includes(activeModule.id) && <TouchableOpacity style={styles.pdfButton} onPress={() => recordCompletion(activeModule.id)}><Text style={styles.pdfButtonText}>Mark lesson complete</Text></TouchableOpacity>}
          <Text style={{ color: colors.primary, marginBottom: 12 }}>{access.label}</Text>
          {playbackError ? <TouchableOpacity onPress={() => { setPlaybackError(''); retryMedia(); }}><Text style={{ color: colors.coral, marginBottom: 12 }}>{playbackError} Tap to retry.</Text></TouchableOpacity> : null}
          {progressError ? <TouchableOpacity onPress={() => { attemptedCompletion.current.delete(activeModule.id); recordCompletion(activeModule.id); }}><Text style={{ color: colors.coral, marginBottom: 12 }}>{progressError} Tap to retry saving.</Text></TouchableOpacity> : null}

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
              <View style={[styles.moduleNumber, completedModules.includes(module.id) && styles.moduleNumberCompleted]}>
                <Text style={styles.moduleNumberText}>
                  {completedModules.includes(module.id) ? '✓' : index + 1}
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
  accessPanel: { flex: 1, padding: 24, justifyContent: 'center', alignItems: 'center', gap: 18 },
  accessMessage: { fontSize: 16, color: colors.textDark, textAlign: 'center', lineHeight: 24 },
  backButton: { paddingHorizontal: 20, paddingVertical: 12 },
  backText: { fontSize: 16, color: colors.primary, fontWeight: '600' },
  
  // Custom Player Styles
  videoContainer: { width: '100%', height: 220, backgroundColor: '#000', zIndex: 1 },
  videoContainerFullscreen: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
    zIndex: 9999,
    elevation: 9999,
  },
  videoTouchable: { flex: 1 },
  video: { width: '100%', height: '100%' },
  controlsOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'space-between'
  },
  overlayBackground: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  topControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 10,
    zIndex: 10,
  },
  tapZones: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row'
  },
  tapZone: { flex: 1 },
  centerControls: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 5,
  },
  playPauseBtn: {
    width: 60, height: 60, borderRadius: 30,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center', justifyContent: 'center'
  },
  playPauseText: { color: '#FFF', fontSize: 28, marginLeft: 4 },
  pauseText: { marginLeft: 0, fontSize: 24 },
  feedbackBadge: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  feedbackText: { color: '#FFF', fontSize: 14, fontWeight: 'bold' },
  bottomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10, paddingBottom: 15,
    zIndex: 10,
  },
  videoProgressContainer: {
    flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 10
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
  iconButton: {
    width: 36, height: 36,
    alignItems: 'center', justifyContent: 'center',
  },
  iconText: { fontSize: 20, color: '#FFF' },
  speedButton: {
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 12,
    alignItems: 'center', justifyContent: 'center'
  },
  speedText: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },

  // Modal Styles
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center', alignItems: 'center'
  },
  speedMenu: {
    backgroundColor: colors.white,
    borderRadius: 12, width: 200, padding: 16,
  },
  speedMenuTitle: {
    fontSize: 16, fontWeight: 'bold', color: colors.textDark,
    marginBottom: 12, textAlign: 'center'
  },
  speedOption: {
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#F0F0F0'
  },
  speedOptionText: { fontSize: 16, color: colors.textDark, textAlign: 'center' },
  speedOptionActive: { color: colors.primary, fontWeight: 'bold' },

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
