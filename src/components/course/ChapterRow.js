import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

function ChapterRow({ chapter, index, unlocked, completed, pageInfo, isResume, onPress }) {
  const totalPages = pageInfo?.total || null;
  const lastPage = pageInfo?.page || null;
  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${chapter.title}, ${chapter.isFree ? 'Free' : unlocked ? 'Unlocked' : 'Locked'}${isResume ? ', Resume reading' : ''}${totalPages ? `, ${totalPages} pages` : ''}`}
      style={[styles.lesson, !unlocked && styles.lessonLocked, isResume && styles.lessonResume]}
      onPress={() => onPress(chapter)}
    >
      <View style={styles.numberBadge}><Text style={styles.number}>{index + 1}</Text></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.lessonTitle}>{chapter.title}</Text>
        <View style={styles.badgeRow}>
          <View style={[styles.pill, chapter.isFree ? styles.freePill : unlocked ? styles.unlockedPill : styles.lockedPill]}>
            <Text style={[styles.pillText, chapter.isFree ? styles.freeText : unlocked ? styles.unlockedText : styles.lockedText]}>
              {chapter.isFree ? 'Free' : unlocked ? 'Unlocked' : 'Paid'}
            </Text>
          </View>
          {isResume && (
            <View style={[styles.pill, styles.resumePill]}>
              <Text style={[styles.pillText, styles.resumeText]}>Resume</Text>
            </View>
          )}
          {totalPages ? (
            <Text style={styles.pageMeta}>
              {lastPage && lastPage > 1 ? `p. ${lastPage}/${totalPages}` : `${totalPages} pp.`}
            </Text>
          ) : null}
        </View>
      </View>
      {unlocked ? (
        completed
          ? <Ionicons name="checkmark-circle" size={20} color={colors.brandPrimary}/>
          : <Ionicons name="chevron-forward" size={20} color={colors.textMuted}/>
      ) : (
        <Ionicons name="lock-closed" size={18} color={colors.textMuted}/>
      )}
    </TouchableOpacity>
  );
}

export default React.memo(ChapterRow);

const styles = StyleSheet.create({
  lesson: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    minHeight: 60,
    backgroundColor: colors.bgCard,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    marginBottom: 10,
  },
  lessonLocked: { opacity: 0.9 },
  lessonResume: { borderColor: colors.brandPrimary, borderWidth: 1.5 },
  numberBadge: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' },
  number: { color: colors.brandPrimary, fontWeight: '700' },
  lessonTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '600', marginBottom: 0 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  freePill: { backgroundColor: '#E8F4E3' },
  unlockedPill: { backgroundColor: colors.brandSoft },
  lockedPill: { backgroundColor: '#ECE8E2' },
  resumePill: { backgroundColor: '#FCE6D9' },
  pillText: { fontSize: 11, fontWeight: '700' },
  freeText: { color: '#24501A' },
  unlockedText: { color: '#A63A0B' },
  lockedText: { color: '#4B463F' },
  resumeText: { color: '#A63A0B' },
  pageMeta: { fontSize: 12, color: colors.textSecondary, fontWeight: '500' },
});
