import React, { useCallback, useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { StudioScreen, StudioBrand, StudioButton, studioStyles, studio } from '../components/StudioScreen';
import ChapterRow from '../components/course/ChapterRow';
import { useCourse } from '../hooks/useCourse';
import { useContentBundle } from '../hooks/useContentBundle';
import { remainingAccess, completedProgress } from '../domain/learning.mjs';
import { fetchOfferings } from '../services/purchases';
import { colors } from '../theme/colors';

const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL || 'support@orangeelixirs.com';

export default function HomeScreen({ navigation, route }) {
  const { course, loading, error, reload, clockOffset } = useCourse('orange-elixirs-course');
  const { bundle } = useContentBundle();
  const [lastRead, setLastRead] = useState(null);
  const [completedIds, setCompletedIds] = useState([]);
  const [priceString, setPriceString] = useState('');

  const uid = auth.currentUser?.uid || '';
  const access = remainingAccess(course?.access, Date.now() + clockOffset);
  const active = Boolean(uid) && access.state === 'active';
  const paramEntitlement = route?.params?.entitlement || '';
  const isLapsed = Boolean(uid) && (access.state === 'expired' || access.state === 'revoked' || paramEntitlement === 'lapsed');
  const isPending = Boolean(uid) && !active && !isLapsed && paramEntitlement === 'pending';
  const latestAnnouncement = bundle.announcements?.[0] || null;
  const chapters = (course?.modules || []).filter(m => m.hasPdf).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const firstFreeChapter = chapters.find(m => m.isFree) || null;
  const progress = completedProgress(chapters, completedIds);
  const resumeChapter = (lastRead?.moduleId && chapters.find(c => c.id === lastRead.moduleId)) || chapters[0] || null;
  const displayPrice = priceString || course?.priceText || '';

  useFocusEffect(
    useCallback(() => {
      const storageKey = uid ? `pdf_last:${uid}:orange-elixirs-course` : 'pdf_last:guest:orange-elixirs-course';
      let alive = true;
      AsyncStorage.getItem(storageKey)
        .then(raw => { if (alive) setLastRead(raw ? JSON.parse(raw) : null); })
        .catch(() => { if (alive) setLastRead(null); });
      if (uid) {
        getDoc(doc(db, 'users', uid, 'user_progress', 'orange-elixirs-course'))
          .then(snap => { if (alive) setCompletedIds(snap.data()?.completedModuleIds || []); })
          .catch(() => { if (alive) setCompletedIds([]); });
      }
      return () => { alive = false; };
    }, [uid]),
  );

  useEffect(() => {
    if (active) return undefined;
    let alive = true;
    fetchOfferings()
      .then(res => { if (alive) setPriceString(res?.primaryPackage?.product?.priceString || ''); })
      .catch(() => {});
    return () => { alive = false; };
  }, [active]);

  const homeCopy = bundle.content?.home || {};
  const aboutCopy = bundle.content?.about || {};
  const faqCopy = bundle.content?.faq || {};
  const educatorCopy = bundle.content?.educator?.body ? bundle.content.educator : (bundle.content?.contact || {});
  const bannerCopy = bundle.content?.banner || {};
  const contactCopy = bundle.content?.contact || {};
  const renewalDate = course?.access?.expiresAt ? new Date(course.access.expiresAt).toLocaleDateString() : '';

  const openChapter = chapter => {
    if (!chapter) return;
    const unlocked = Boolean(chapter.isFree) || chapter.locked === false || active;
    if (unlocked) {
      navigation.navigate('PdfViewer', {
        courseId: 'orange-elixirs-course',
        moduleId: chapter.id,
        title: chapter.title,
        completed: completedIds.includes(chapter.id),
        isFree: Boolean(chapter.isFree),
        freePdfUrl: chapter.freePdfUrl || null,
        mediaVersion: chapter.mediaVersion || null,
      });
      return;
    }
    if (!uid) {
      navigation.navigate('AgeGate');
      return;
    }
    navigation.navigate('Course');
  };

  if (active) {
    return (
      <StudioScreen tab>
        <StudioBrand/>
        <View style={styles.statusChip}>
          <Ionicons name="checkmark-circle" size={16} color="#24501A"/>
          <Text style={styles.statusChipText}>
            {renewalDate
              ? (course?.access?.autoRenewing === true ? `Subscribed · Renews ${renewalDate}` : `Active · Ends ${renewalDate}`)
              : 'Active subscription'}
          </Text>
        </View>

        <View style={styles.heroCard}>
          <Text style={styles.kicker}>Continue reading</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            {resumeChapter?.title || course?.title || homeCopy.title}
          </Text>
          <Text style={studioStyles.body}>
            {lastRead?.page && lastRead?.total
              ? `Page ${lastRead.page} of ${lastRead.total} · ${progress.percent}% complete`
              : `${progress.completed} of ${progress.total} chapters read (${progress.percent}%)`}
          </Text>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${progress.percent}%` }]}/>
          </View>
          <StudioButton
            title={resumeChapter ? 'Continue chapter' : 'Open course'}
            onPress={() => resumeChapter ? openChapter(resumeChapter) : navigation.navigate('Course')}
          />
        </View>

        {latestAnnouncement && (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.banner}
            onPress={() => navigation.navigate('Updates')}
          >
            <Ionicons name="megaphone-outline" size={20} color={colors.brandPrimary}/>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.bannerTitle} numberOfLines={1}>{latestAnnouncement.title}</Text>
              <Text style={styles.bannerBody} numberOfLines={2}>{latestAnnouncement.body}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/>
          </TouchableOpacity>
        )}

        {faqCopy.body ? (
          <View style={studioStyles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="help-circle-outline" size={19} color={colors.brandPrimary}/>
              <Text accessibilityRole="header" style={styles.cardTitle}>{faqCopy.title || 'FAQ'}</Text>
            </View>
            <Text style={studioStyles.body}>{faqCopy.body}</Text>
          </View>
        ) : null}

        <StudioButton
          title="Help & support"
          secondary
          onPress={() => navigation.navigate('Support')}
        />
      </StudioScreen>
    );
  }

  if (isPending) {
    return (
      <StudioScreen tab>
        <StudioBrand/>
        <View style={styles.heroCard}>
          <Text style={styles.kicker}>Payment pending</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            Confirming your subscription
          </Text>
          <Text style={studioStyles.body}>
            The store is still processing your payment. Access will unlock automatically once confirmed.
          </Text>
          <StudioButton title="Check status" onPress={reload} />
        </View>
      </StudioScreen>
    );
  }

  if (isLapsed) {
    return (
      <StudioScreen tab>
        <StudioBrand/>
        <View style={styles.heroCard}>
          <Text style={styles.kicker}>Subscription ended</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            Renew your access
          </Text>
          <Text style={studioStyles.body}>
            {displayPrice ? `${displayPrice}/month · ` : 'Monthly subscription · '}
            Renew to unlock all chapters and continue reading.
          </Text>
          <StudioButton title="Renew" onPress={() => navigation.navigate('Course')} />
        </View>
      </StudioScreen>
    );
  }

  return (
    <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={styles.guestScroll}>
        <StudioBrand/>

        {bannerCopy.body ? (
          <View style={styles.banner}>
            <Ionicons name="sparkles-outline" size={18} color={colors.brandPrimary}/>
            <View style={{ flex: 1 }}>
              {bannerCopy.title ? <Text style={styles.bannerTitle}>{bannerCopy.title}</Text> : null}
              <Text style={styles.bannerBody}>{bannerCopy.body}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.heroCard}>
          <Text style={styles.kicker}>{homeCopy.title || 'Orange Elixirs'}</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            {course?.title || homeCopy.title}
          </Text>
          <Text style={studioStyles.body}>{homeCopy.body || course?.description}</Text>
          {firstFreeChapter && (
            <StudioButton
              title="Start reading free"
              onPress={() => openChapter(firstFreeChapter)}
            />
          )}
        </View>

        {error && !course ? (
          <View style={studioStyles.card}>
            <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>
            <StudioButton title="Refresh course" onPress={reload} secondary/>
          </View>
        ) : null}

        {chapters.length > 0 && (
          <View style={styles.section}>
            <View style={styles.cardHeader}>
              <Ionicons name="book-outline" size={19} color={colors.brandPrimary}/>
              <Text accessibilityRole="header" style={styles.cardTitle}>Chapters</Text>
            </View>
            {chapters.map((chapter, index) => (
              <ChapterRow
                key={chapter.id}
                chapter={chapter}
                index={index}
                unlocked={Boolean(chapter.isFree) || chapter.locked === false}
                completed={completedIds.includes(chapter.id)}
                pageInfo={chapter.pages ? { total: chapter.pages } : undefined}
                isResume={lastRead?.moduleId === chapter.id}
                onPress={openChapter}
              />
            ))}
          </View>
        )}

        {aboutCopy.body ? (
          <View style={studioStyles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="bulb-outline" size={19} color={colors.brandPrimary}/>
              <Text accessibilityRole="header" style={styles.cardTitle}>{aboutCopy.title || "What you'll learn"}</Text>
            </View>
            <Text style={studioStyles.body}>{aboutCopy.body}</Text>
          </View>
        ) : null}

        {educatorCopy.body ? (
          <View style={studioStyles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="person-outline" size={19} color={colors.brandPrimary}/>
              <Text accessibilityRole="header" style={styles.cardTitle}>{educatorCopy.title || 'Educator'}</Text>
            </View>
            <Text style={studioStyles.body}>{educatorCopy.body}</Text>
            {contactCopy.body && contactCopy.body !== educatorCopy.body ? (
              <Text style={studioStyles.body}>{contactCopy.body}</Text>
            ) : null}
          </View>
        ) : null}

        {faqCopy.body ? (
          <View style={studioStyles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="help-circle-outline" size={19} color={colors.brandPrimary}/>
              <Text accessibilityRole="header" style={styles.cardTitle}>{faqCopy.title || 'FAQ'}</Text>
            </View>
            <Text style={studioStyles.body}>{faqCopy.body}</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.stickyBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.stickyPrice}>
            {displayPrice ? (displayPrice.includes('/') ? displayPrice : `${displayPrice}/month`) : 'Monthly subscription'}
          </Text>
          {!uid ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => navigation.navigate('SignUp', { intent: 'returning' })}
            >
              <Text style={styles.returningText}>Already subscribed? Sign in</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.stickyHint} numberOfLines={1}>Cancel anytime in store settings</Text>
          )}
        </View>
        <TouchableOpacity
          accessibilityRole="button"
          disabled={loading && !course}
          style={[styles.stickyButton, (loading && !course) && { opacity: 0.6 }]}
          onPress={() => navigation.navigate(uid ? 'Course' : 'AgeGate')}
        >
          <Text style={styles.stickyButtonText}>
            {loading && !course ? 'Loading…' : 'Subscribe'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: studio.canvas },
  guestScroll: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 24,
    gap: 20,
  },
  section: { gap: 10 },
  statusChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#E8F4E3',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  statusChipText: { color: '#24501A', fontSize: 13, fontWeight: '700' },
  heroCard: { backgroundColor: studio.light, borderColor: '#EAD0BF', borderWidth: 1, borderRadius: 24, padding: 22, gap: 12 },
  kicker: { color: '#A63A0B', fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  progressTrack: { height: 8, backgroundColor: '#EADFD7', borderRadius: 999, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: colors.brandPrimary, borderRadius: 999 },
  banner: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.bgCard,
    borderWidth: 1,
    borderColor: '#EAD0BF',
    borderRadius: 16,
    padding: 14,
  },
  bannerTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  bannerBody: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  returningText: { color: colors.brandPrimary, fontSize: 12, fontWeight: '600', textDecorationLine: 'underline' },
  stickyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: colors.bgCard,
    borderTopWidth: 1,
    borderColor: '#EAD0BF',
  },
  stickyPrice: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  stickyHint: { color: colors.textSecondary, fontSize: 12 },
  stickyButton: {
    backgroundColor: studio.orange,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stickyButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
