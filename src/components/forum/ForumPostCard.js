import React from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

function ForumPostCard({
  item,
  authorLabel,
  timeLabel,
  hasLiked,
  onOpenThread,
  onOpenOptions,
  onLikePost,
}) {
  return (
    <View style={styles.card}>
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <View style={styles.userInfo}>
            {item.photoURL ? (
              <Image source={{ uri: item.photoURL }} style={styles.avatarImage}/>
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.username ? item.username[0]?.toUpperCase() : 'S'}</Text>
              </View>
            )}
            <View>
              <View style={styles.usernameRow}>
                <Text style={styles.username}>{authorLabel}</Text>
                {item.official === true && (
                  <Text accessibilityLabel="Official Orange Elixirs" style={{ color: '#1685D1' }}>✓</Text>
                )}
              </View>
              <Text style={styles.time}>{timeLabel}</Text>
            </View>
          </View>
          <TouchableOpacity
            style={styles.optionsButton}
            accessibilityRole="button"
            accessibilityLabel="Post options"
            onPress={event => {
              event?.stopPropagation?.();
              onOpenOptions(item);
            }}
          >
            <Ionicons name="ellipsis-horizontal" size={21} color={colors.textMuted}/>
          </TouchableOpacity>
        </View>
        <TouchableOpacity activeOpacity={0.7} accessibilityRole="button" onPress={() => onOpenThread(item)}>
          <Text accessibilityRole="header" style={styles.postTitle}>{item.title}</Text>
          <Text numberOfLines={2} style={styles.postPreview}>{item.preview}</Text>
        </TouchableOpacity>
        <View style={styles.postFooter}>
          <TouchableOpacity
            style={styles.actionButton}
            onPress={() => onOpenThread(item)}
            accessibilityRole="button"
            accessibilityLabel={`Open replies (${item.comments || 0})`}
          >
            <Ionicons name="chatbubble-outline" size={16} color={colors.textMuted}/>
            <Text style={styles.footerItem}>{item.comments || 0}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionButton, hasLiked && { backgroundColor: '#FFE6E6' }]}
            onPress={() => onLikePost(item)}
            accessibilityRole="button"
            accessibilityLabel={`Like post (${item.likes || 0})`}
            accessibilityState={{ selected: Boolean(hasLiked) }}
          >
            <Ionicons name={hasLiked ? 'heart' : 'heart-outline'} size={16} color={hasLiked ? colors.coral : colors.textMuted}/>
            <Text style={[styles.footerItem, hasLiked && { color: colors.coral, fontWeight: 'bold' }]}>{item.likes || 0}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export default React.memo(ForumPostCard);

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.bgCard,
    borderRadius: 18,
    marginBottom: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    shadowColor: colors.shadowColor,
    shadowOpacity: colors.shadowOpacity,
    shadowRadius: colors.shadowRadius,
    shadowOffset: colors.shadowOffset,
    elevation: colors.elevation,
  },
  cardContent: { flex: 1, padding: 16 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  userInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.peach, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 36, height: 36, borderRadius: 18 },
  avatarText: { color: colors.primary, fontWeight: 'bold', fontSize: 14 },
  username: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  usernameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { fontSize: 11, color: colors.textMuted },
  optionsButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  postTitle: { fontSize: 16, fontWeight: 'bold', color: colors.textDark, marginBottom: 6 },
  postPreview: { fontSize: 14, color: colors.textSecondary, lineHeight: 20, marginBottom: 12 },
  postFooter: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.borderSubtle, paddingTop: 10, marginTop: 4 },
  actionButton: { minHeight: 44, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 8, backgroundColor: colors.bgTinted, flexDirection: 'row', alignItems: 'center', gap: 6 },
  footerItem: { fontSize: 13, color: colors.textMuted },
});
