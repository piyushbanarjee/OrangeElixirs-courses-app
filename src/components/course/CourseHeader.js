import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { studioStyles } from '../StudioScreen';
import { colors } from '../../theme/colors';

export default function CourseHeader({ course, chapterCount, freeCount, access }) {
  return (
    <View style={styles.hero}>
      <Text accessibilityRole="header" style={studioStyles.heading}>{course.title}</Text>
      <Text style={styles.description}>{course.description}</Text>
      <Text style={styles.chapterCount}>
        {chapterCount} PDF {chapterCount === 1 ? 'chapter' : 'chapters'} · {freeCount} free
      </Text>
      {access.state === 'active' && (
        <View style={styles.accessPill}>
          <Ionicons name="time-outline" size={16} color={colors.brandPrimary}/>
          <Text style={styles.accessPillText}>
            {course.access?.expiresAt
              ? (course.access?.billingIssue
                ? `Billing issue · Ends on ${new Date(course.access.expiresAt).toLocaleDateString()}`
                : course.access?.autoRenewing === true
                  ? `${access.label} · Renews on ${new Date(course.access.expiresAt).toLocaleDateString()}`
                  : `${access.label} · Ends on ${new Date(course.access.expiresAt).toLocaleDateString()}`)
              : access.label}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.bgTinted, borderRadius: 24, padding: 22, gap: 8 },
  description: { color: colors.textSecondary, lineHeight: 22, fontSize: 14, marginBottom: 8 },
  chapterCount: { color: colors.brandPrimary, fontSize: 14, fontWeight: '600' },
  accessPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
    marginTop: 4,
  },
  accessPillText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
});
