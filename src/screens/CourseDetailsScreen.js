import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess, formatPrice } from '../domain/learning.mjs';
import { studentApi } from '../services/studentApi';
import { colors } from '../theme/colors';

export default function CourseDetailsScreen({ route, navigation }) {
  const courseId = route.params?.courseId;
  const { course, loading, error, clockOffset, reload } = useCourse(courseId);
  const [busy, setBusy] = useState(false), [actionError, setActionError] = useState(''), [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const access = remainingAccess(course?.access, now + clockOffset);
  const enroll = async () => { setBusy(true); setActionError(''); try { await studentApi(`/courses/${courseId}/enroll`, {}); reload(); } catch (e) { setActionError(e.message); } finally { setBusy(false); } };
  return <SafeAreaView style={styles.container}><TouchableOpacity style={styles.back} onPress={() => navigation.goBack()}><Text style={styles.backText}>← Back</Text></TouchableOpacity>
    {loading ? <ActivityIndicator color={colors.primary}/> : error ? <TouchableOpacity style={styles.content} onPress={reload}><Text style={styles.error}>{error}</Text><Text style={styles.backText}>Tap to retry</Text></TouchableOpacity> : course && <ScrollView contentContainerStyle={styles.content}>
      <Text style={styles.category}>{course.category}</Text><Text style={styles.title}>{course.title}</Text><Text style={styles.description}>{course.description}</Text>
      <View style={styles.card}><Text style={styles.price}>{formatPrice(course.pricePaise, course.currency)}</Text><Text style={styles.description}>{course.accessDays ? `${course.accessDays} days of access for new enrollments` : 'Enrollment details will be available soon.'}</Text>
        {course.access?.state !== 'not_enrolled' && <><Text style={styles.access}>{access.label}</Text>{course.access.expiresAt && <Text style={styles.muted}>Access ends {new Date(course.access.expiresAt).toLocaleString()}</Text>}</>}
        {access.state === 'active' ? <TouchableOpacity style={styles.button} onPress={() => navigation.navigate('CoursePlayer', { courseId })}><Text style={styles.buttonText}>Continue learning</Text></TouchableOpacity>
          : course.enrollmentOpen && course.pricePaise === 0 ? <TouchableOpacity disabled={busy} style={styles.button} onPress={enroll}><Text style={styles.buttonText}>{busy ? 'Enrolling…' : 'Start this free course'}</Text></TouchableOpacity>
          : <Text style={styles.notice}>{access.state === 'revoked' ? 'Your access has been withdrawn. Please contact support if this seems incorrect.' : !course.enrollmentOpen ? 'Enrollment is currently closed.' : 'Google Play purchases will be available soon. You have not been charged.'}</Text>}
        {course.pricePaise > 0 && access.state !== 'active' && <Text style={styles.muted}>The final price will be shown by Google Play before you confirm a purchase.</Text>}
        {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
      </View><Text style={styles.sectionTitle}>Course lessons</Text>{course.modules.length ? course.modules.map((module, index) => <View style={styles.lesson} key={module.id}><Text style={styles.number}>{index + 1}</Text><View style={{ flex: 1 }}><Text style={styles.lessonTitle}>{module.title}</Text><Text style={styles.muted}>{module.duration}{module.hasPdf ? ' · PDF notes' : ''}</Text></View></View>) : <Text style={styles.muted}>Lessons will be added soon.</Text>}
    </ScrollView>}
  </SafeAreaView>;
}
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background }, back: { padding: 20 }, backText: { color: colors.primary, fontSize: 16 }, content: { padding: 20, paddingBottom: 50 }, category: { color: colors.primary, fontSize: 11, fontWeight: '700', marginBottom: 10 }, title: { color: colors.textDark, fontSize: 25, fontWeight: 'bold', marginBottom: 12 }, description: { color: colors.textMuted, lineHeight: 22, fontSize: 14, marginBottom: 14 }, card: { backgroundColor: colors.white, padding: 20, borderRadius: 14, marginTop: 12 }, price: { fontSize: 24, fontWeight: 'bold', color: colors.primary, marginBottom: 10 }, access: { color: colors.primary, fontSize: 15, fontWeight: '600', marginBottom: 8 }, muted: { color: colors.textMuted, fontSize: 12, lineHeight: 20 }, button: { backgroundColor: colors.primary, borderRadius: 10, padding: 15, alignItems: 'center', marginTop: 18 }, buttonText: { color: colors.white, fontWeight: 'bold' }, notice: { color: colors.textDark, lineHeight: 22, marginVertical: 12 }, error: { color: colors.coral, lineHeight: 22, marginVertical: 12 }, sectionTitle: { color: colors.textDark, fontSize: 19, fontWeight: 'bold', marginTop: 28, marginBottom: 16 }, lesson: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.white, padding: 16, borderRadius: 10, marginBottom: 10 }, number: { color: colors.primary, fontWeight: 'bold', width: 24 }, lessonTitle: { color: colors.textDark, fontSize: 14, fontWeight: '600', marginBottom: 4 },
});
