import React, { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { StudioScreen, StudioBrand, StudioButton, studioStyles, studio } from '../components/StudioScreen';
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
  const freeChapters = chapters.filter(m => m.isFree);
  const progress = completedProgress(chapters, completedIds);
  const resumeChapter = (lastRead?.moduleId && chapters.find(c => c.id === lastRead.moduleId)) || chapters[0] || null;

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
  const contactCopy = bundle.content?.contact || {};
  const renewalDate = course?.access?.expiresAt ? new Date(course.access.expiresAt).toLocaleDateString() : '';

  return (
    <StudioScreen tab>
      <StudioBrand/>

      {active ? (
        <>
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
              onPress={() => resumeChapter
                ? navigation.navigate('PdfViewer', {
                    courseId: 'orange-elixirs-course',
                    moduleId: resumeChapter.id,
                    title: resumeChapter.title,
                    completed: completedIds.includes(resumeChapter.id),
                  })
                : navigation.navigate('Course')}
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
            title="Help"
            secondary
            onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => navigation.navigate('Settings'))}
          />
        </>
      ) : isPending ? (
        <View style={styles.heroCard}>
          <Text style={styles.kicker}>Payment pending</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            Confirming your subscription
          </Text>
          <Text style={studioStyles.body}>
            The store is still processing your payment. Access will unlock automatically once confirmed.
          </Text>
          <StudioButton title="Check status" onPress={reload} />
          <StudioButton title="Restore purchases" secondary onPress={() => navigation.navigate('Course')} />
        </View>
      ) : isLapsed ? (
        <View style={styles.heroCard}>
          <Text style={styles.kicker}>Subscription ended</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>
            Renew your access
          </Text>
          <Text style={studioStyles.body}>
            {priceString ? `${priceString}/month · ` : 'Monthly subscription · '}
            Renew to unlock all chapters and continue reading.
          </Text>
          <StudioButton title="Renew" onPress={() => navigation.navigate('Course')} />
          <StudioButton title="Restore purchases" secondary onPress={() => navigation.navigate('Course')} />
        </View>
      ) : (
        <>
          <View style={styles.heroCard}>
            <Text style={styles.kicker}>{homeCopy.title || 'Orange Elixirs'}</Text>
            <Text accessibilityRole="header" style={studioStyles.heading}>
              {course?.title || homeCopy.title}
            </Text>
            <Text style={studioStyles.body}>{homeCopy.body || course?.description}</Text>
          </View>

          {aboutCopy.body ? (
            <View style={studioStyles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="bulb-outline" size={19} color={colors.brandPrimary}/>
                <Text accessibilityRole="header" style={styles.cardTitle}>{aboutCopy.title || "What you'll learn"}</Text>
              </View>
              <Text style={studioStyles.body}>{aboutCopy.body}</Text>
            </View>
          ) : null}

          {freeChapters.length > 0 && (
            <View style={studioStyles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="book-outline" size={19} color={colors.brandPrimary}/>
                <Text accessibilityRole="header" style={styles.cardTitle}>Free chapters</Text>
              </View>
              {freeChapters.map(ch => (
                <TouchableOpacity
                  key={ch.id}
                  accessibilityRole="button"
                  style={styles.freeRow}
                  onPress={() => navigation.navigate('PdfViewer', {
                    courseId: 'orange-elixirs-course',
                    moduleId: ch.id,
                    title: ch.title,
                    completed: completedIds.includes(ch.id),
                  })}
                >
                  <Text style={styles.freeRowText}>{ch.title}</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textSecondary}/>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {contactCopy.body ? (
            <View style={studioStyles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="person-outline" size={19} color={colors.brandPrimary}/>
                <Text accessibilityRole="header" style={styles.cardTitle}>{contactCopy.title || 'Educator'}</Text>
              </View>
              <Text style={studioStyles.body}>{contactCopy.body}</Text>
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

          <View style={styles.subscribeCard}>
            {error ? (
              <>
                <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>
                <StudioButton title="Refresh course" onPress={reload} secondary/>
              </>
            ) : (
              <>
                <Text style={styles.termsText}>
                  {priceString ? `${priceString}/month · ` : 'Monthly subscription · '}
                  Auto-renews unless cancelled at least 24 hours before renewal. Manage anytime in store settings.
                </Text>
                <StudioButton
                  title={loading && !course ? 'Loading…' : `Subscribe${priceString ? ` · ${priceString}/mo` : ''}`}
                  disabled={loading && !course}
                  onPress={() => navigation.navigate('AgeGate')}
                />
                <StudioButton
                  title="Restore"
                  secondary
                  onPress={() => navigation.navigate('SignUp', { intent: 'returning' })}
                />
                <TouchableOpacity
                  accessibilityRole="button"
                  style={styles.returningLink}
                  onPress={() => navigation.navigate('SignUp', { intent: 'returning' })}
                >
                  <Text style={styles.returningText}>Already subscribed? Sign in</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </>
      )}
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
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
  subscribeCard: { backgroundColor: colors.bgCard, borderColor: '#EAD0BF', borderWidth: 1, borderRadius: 18, padding: 18, gap: 12 },
  kicker: { color: '#A63A0B', fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  termsText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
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
  freeRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: studio.line,
  },
  freeRowText: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.textPrimary },
  returningLink: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  returningText: { color: colors.brandPrimary, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
});
