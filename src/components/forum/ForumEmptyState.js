import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors } from '../../theme/colors';

export default function ForumEmptyState() {
  return <Text style={styles.noPostsText}>No discussions yet. Start the conversation!</Text>;
}

const styles = StyleSheet.create({
  noPostsText: { color: colors.textMuted, textAlign: 'center', marginTop: 40, fontSize: 16 },
});
