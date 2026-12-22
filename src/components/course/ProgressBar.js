import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { studioStyles } from '../StudioScreen';
import { colors } from '../../theme/colors';

export default function ProgressBar({ readCount, totalCount, nextChapter, nextUnlocked, onStartNext }) {
  if (!totalCount) return null;
  return (
    <View style={[studioStyles.card, styles.progress]}>
      <Text style={studioStyles.label}>{readCount} of {totalCount} chapters read</Text>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Chapters read"
        accessibilityValue={{ min: 0, max: totalCount, now: readCount }}
        style={styles.track}
      >
        <View style={[styles.fill, { width: (100 * readCount / totalCount) + '%' }]}/>
      </View>
      {nextChapter && (
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.startButton}
          onPress={() => onStartNext(nextChapter)}
        >
          <Text style={styles.startButtonText}>
            {nextUnlocked ? (readCount ? 'Continue reading' : 'Start reading') : 'Unlock full course'}
          </Text>
          <Ionicons name={nextUnlocked ? 'arrow-forward' : 'lock-closed'} size={18} color={colors.bgCard}/>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  progress: {
    marginTop: 12,
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: colors.shadowColor,
    shadowOpacity: colors.shadowOpacity,
    shadowRadius: colors.shadowRadius,
    shadowOffset: colors.shadowOffset,
    elevation: colors.elevation,
  },
  track: { height: 8, backgroundColor: '#EFE6DD', borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999, backgroundColor: colors.brandPrimary },
  startButton: {
    height: 50,
    borderRadius: 14,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  startButtonText: { color: colors.bgCard, fontWeight: '700', fontSize: 16 },
});
