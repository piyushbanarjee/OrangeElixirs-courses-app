import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { StudioScreen, StudioBrand, StudioButton, studioStyles, studio } from '../components/StudioScreen';
import { useCourse } from '../hooks/useCourse';
import { remainingAccess } from '../domain/learning.mjs';

export default function HomeScreen({ navigation }) {
  const { course, loading, error, reload, clockOffset } = useCourse('orange-elixirs-course');
  const access = remainingAccess(course?.access, Date.now() + clockOffset);
  const active = access.state === 'active';
  return <StudioScreen tab>
    <StudioBrand/>
    <View style={styles.course}>
      <Text style={styles.kicker}>The course</Text>
      <Text accessibilityRole="header" style={studioStyles.heading}>{course?.title || 'Orange Elixirs course'}</Text>
      {active && <Text style={studioStyles.body}>{access.label}</Text>}
      {course?.description && <Text numberOfLines={3} style={studioStyles.body}>{course.description}</Text>}
      {error ? <>
        <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>
        <StudioButton title="Refresh course" onPress={reload} secondary/>
      </> :
        <StudioButton title={loading && !course ? 'Loading course…' : active ? 'Continue reading' : 'Explore the course'}
          disabled={loading && !course} onPress={() => navigation.navigate('Courses')}/>}
    </View>
    <View style={studioStyles.card}>
      <Text accessibilityRole="header" style={[studioStyles.label, { fontSize: 21 }]}>Community</Text>
      <Text style={studioStyles.body}>Ask a question or join a discussion.</Text>
      <StudioButton title="Open forum" secondary onPress={() => navigation.navigate('Forum')}/>
    </View>
    <StudioButton title="Notifications" secondary onPress={() => navigation.navigate('Notifications')}/>
  </StudioScreen>;
}

const styles = StyleSheet.create({
  course: { backgroundColor: studio.light, borderColor: '#EAD0BF', borderWidth: 1, borderRadius: 24, padding: 24, gap: 14 },
  kicker: { color: studio.orange, fontSize: 14, fontWeight: '600' },
});
