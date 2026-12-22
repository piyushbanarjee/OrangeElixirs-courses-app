import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, BackHandler, FlatList, Image, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatUserDisplay } from '../domain/userDisplay';
import { colors } from '../theme/colors';

export default function ForumThreadModal({
  visible,
  activePost,
  comments,
  hasMoreComments,
  loadingComments,
  loadingMoreComments,
  onLoadMoreComments,
  newCommentText,
  onChangeCommentText,
  submittingComment,
  replyingTo,
  onCancelReply,
  onStartReply,
  onAddComment,
  onLikeComment,
  onDeleteComment,
  onBlockAuthor,
  onReportReply,
  currentUser,
  likedCommentIds,
  formatAuthor = formatUserDisplay,
  keyboardHeight,
  formatRelativeTime,
  onClose,
}) {
  const insets = useSafeAreaInsets();
  const commentInputRef = useRef(null);

  useEffect(() => {
    if (!visible) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, onClose]);

  const handleReplyPress = comment => {
    onStartReply(comment);
    commentInputRef.current?.focus();
  };

  return (
    <Modal animationType="slide" transparent={true} visible={visible} onRequestClose={onClose}>
      <View style={[styles.overlay, { paddingBottom: keyboardHeight }]}>
        <View style={styles.content}>
          <View style={styles.dragHandle}/>
          <View style={styles.header}>
            <Text style={styles.title}>Discussion Thread</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close thread" style={styles.iconButton} onPress={onClose}>
              <Text style={styles.closeIcon}>✕</Text>
            </TouchableOpacity>
          </View>

          {activePost && (
            <FlatList
              ListHeaderComponent={
                <View style={styles.headerPost}>
                  <View style={styles.userInfo}>
                    {activePost.photoURL ? (
                      <Image source={{ uri: activePost.photoURL }} style={styles.avatarImage}/>
                    ) : (
                      <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                          {activePost.username ? activePost.username[0]?.toUpperCase() : 'S'}
                        </Text>
                      </View>
                    )}
                    <View>
                      <View style={styles.usernameRow}>
                        <Text style={styles.username}>{formatAuthor(activePost)}</Text>
                        {activePost.official === true && <Text style={{ color: '#1685D1' }}>✓</Text>}
                      </View>
                      <Text style={styles.time}>{formatRelativeTime(activePost.createdAt, activePost.time)}</Text>
                    </View>
                  </View>
                  <Text style={[styles.postTitle, { marginTop: 12 }]}>{activePost.title}</Text>
                  <Text style={styles.postPreview}>{activePost.preview}</Text>
                  <View style={styles.divider}/>
                  <Text style={styles.commentsHeading}>Replies ({activePost.comments ?? comments.length})</Text>
                </View>
              }
              data={comments}
              keyExtractor={item => item.id}
              renderItem={({ item }) => {
                const hasDepth = item.depth > 0;
                const likedByList = Array.isArray(item.likedBy) ? item.likedBy : [];
                const emailLower = currentUser?.email?.toLowerCase();
                const hasLiked = likedCommentIds.has(item.id) || Boolean(emailLower && likedByList.includes(emailLower));
                const likeCount = Number.isFinite(item.likes) ? item.likes : likedByList.length;
                const canDelete = !item.deleted && !item.official && (
                  item.authorUid === currentUser?.uid ||
                  (!item.authorUid && emailLower && item.authorEmail?.toLowerCase() === emailLower)
                );

                return (
                  <View style={[
                    styles.commentCard,
                    hasDepth && {
                      marginLeft: Math.min(item.depth * 18, 54),
                      borderLeftWidth: 2,
                      borderLeftColor: colors.borderSubtle,
                      paddingLeft: 12,
                    },
                  ]}>
                    <View style={styles.commentUserInfo}>
                      {item.photoURL ? (
                        <Image source={{ uri: item.photoURL }} style={styles.commentAvatar}/>
                      ) : (
                        <View style={styles.commentAvatarPlaceholder}>
                          <Text style={styles.commentAvatarText}>
                            {item.username ? item.username[0]?.toUpperCase() : 'S'}
                          </Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <View style={styles.commentMetaRow}>
                          <Text style={styles.commentUsername}>{formatAuthor(item)}</Text>
                          {item.official === true && <Text style={{ color: '#1685D1' }}>✓</Text>}
                          {item.replyToUsername && (
                            <Text style={styles.replyLabel}>
                              reply to <Text style={{ fontWeight: 'bold' }}>@{(() => {
                                const parent = item.parentId ? comments.find(c => c.id === item.parentId) : null;
                                if (parent) return formatAuthor(parent);
                                return item.replyToTag ? `${item.replyToUsername} #${item.replyToTag}` : item.replyToUsername;
                              })()}</Text>
                            </Text>
                          )}
                          <Text style={styles.commentTime}>• {formatRelativeTime(item.createdAt, 'Just now')}</Text>
                        </View>
                        <Text style={styles.commentText}>{item.text || item.content}</Text>

                        {!item.deleted && <View style={styles.commentActions}>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Reply to comment"
                            onPress={() => handleReplyPress(item)} style={styles.touchAction}>
                            <Text style={styles.replyActionText}>Reply</Text>
                          </TouchableOpacity>
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Like reply"
                            accessibilityState={{ selected: hasLiked }}
                            onPress={() => onLikeComment(item)} style={styles.touchAction}>
                            <Text style={[styles.replyActionText, { color: hasLiked ? colors.coral : colors.textMuted, fontWeight: hasLiked ? 'bold' : '600' }]}>
                              ♥ {likeCount}
                            </Text>
                          </TouchableOpacity>
                          {canDelete && (
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Delete reply"
                              onPress={() => onDeleteComment(item)} style={styles.touchAction}>
                              <Text style={[styles.replyActionText, { color: colors.coral }]}>Delete</Text>
                            </TouchableOpacity>
                          )}
                          {item.authorUid && item.authorUid !== currentUser?.uid && !item.official && (
                            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Block user"
                              style={styles.touchAction} onPress={() => onBlockAuthor(item)}>
                              <Text style={[styles.replyActionText, { color: colors.textMuted }]}>Block user</Text>
                            </TouchableOpacity>
                          )}
                          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Report reply"
                            onPress={() => onReportReply(item)} style={styles.touchAction}>
                            <Text style={[styles.replyActionText, { color: '#888' }]}>🚩 Report</Text>
                          </TouchableOpacity>
                        </View>}
                      </View>
                    </View>
                  </View>
                );
              }}
              ListEmptyComponent={
                loadingComments ? (
                  <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }}/>
                ) : (
                  <Text style={styles.noCommentsText}>No responses yet. Be the first to reply!</Text>
                )
              }
              ListFooterComponent={
                hasMoreComments ? (
                  <TouchableOpacity accessibilityRole="button" style={styles.loadMoreBtn}
                    disabled={loadingMoreComments} onPress={onLoadMoreComments}>
                    <Text style={styles.loadMoreText}>{loadingMoreComments ? 'Loading replies…' : 'Load more replies'}</Text>
                  </TouchableOpacity>
                ) : null
              }
              contentContainerStyle={{ paddingBottom: 20 }}
              showsVerticalScrollIndicator={false}
            />
          )}

          {replyingTo && (
            <View style={styles.replyingBanner}>
              <Text style={styles.replyingText}>
                Replying to <Text style={{ fontWeight: 'bold' }}>@{replyingTo.label || formatAuthor(replyingTo)}</Text>
              </Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel reply" style={styles.touchAction} onPress={onCancelReply}>
                <Text style={styles.cancelReplyText}>✕ Cancel</Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={[styles.inputContainer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <TextInput
              ref={commentInputRef}
              style={styles.input}
              accessibilityLabel="Write a response"
              placeholder={replyingTo ? `Reply to @${replyingTo.label || formatAuthor(replyingTo)}...` : 'Write a response...'}
              placeholderTextColor={colors.textMuted}
              value={newCommentText}
              onChangeText={onChangeCommentText}
              editable={!submittingComment}
            />
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Send reply"
              style={[styles.sendButton, submittingComment && { opacity: 0.7 }]}
              onPress={onAddComment}
              disabled={submittingComment}
            >
              {submittingComment ? (
                <ActivityIndicator color={colors.white} size="small"/>
              ) : (
                <Text style={styles.sendButtonText}>Send</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  content: { flex: 1, backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 20, maxHeight: '92%' },
  dragHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#D6CCC2', alignSelf: 'center', marginTop: 10, marginBottom: 6 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: 'bold', color: colors.textDark },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  closeIcon: { fontSize: 20, color: colors.textMuted },
  headerPost: { paddingVertical: 16 },
  userInfo: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.peach, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: 36, height: 36, borderRadius: 18 },
  avatarText: { color: colors.primary, fontWeight: 'bold', fontSize: 14 },
  usernameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  username: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  time: { fontSize: 11, color: colors.textMuted },
  postTitle: { fontSize: 16, fontWeight: 'bold', color: colors.textDark, marginBottom: 6 },
  postPreview: { fontSize: 14, color: colors.textSecondary, lineHeight: 20, marginBottom: 12 },
  divider: { height: 1, backgroundColor: '#F0F0F0', marginVertical: 16 },
  commentsHeading: { fontSize: 18, fontWeight: 'bold', color: colors.textDark, marginBottom: 12 },
  noCommentsText: { color: colors.textMuted, textAlign: 'center', marginVertical: 32, fontSize: 14 },
  commentCard: { paddingVertical: 10, marginVertical: 4 },
  commentUserInfo: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  commentAvatar: { width: 28, height: 28, borderRadius: 14 },
  commentAvatarPlaceholder: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.peach, alignItems: 'center', justifyContent: 'center' },
  commentAvatarText: { color: colors.primary, fontSize: 12, fontWeight: 'bold' },
  commentMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  commentUsername: { fontSize: 13, fontWeight: 'bold', color: colors.textDark },
  replyLabel: { fontSize: 11, color: colors.textMuted },
  commentTime: { fontSize: 11, color: colors.textMuted },
  commentText: { fontSize: 14, color: '#444', lineHeight: 18, marginTop: 2 },
  commentActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 4 },
  touchAction: { minHeight: 44, paddingHorizontal: 8, justifyContent: 'center' },
  replyActionText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  loadMoreBtn: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  loadMoreText: { color: colors.primary, fontWeight: '600', fontSize: 14 },
  replyingBanner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#FFF2E6', borderWidth: 1, borderColor: '#FFD9B3', paddingHorizontal: 10, borderRadius: 10, marginBottom: 8 },
  replyingText: { color: colors.primary, fontSize: 13 },
  cancelReplyText: { color: colors.coral, fontSize: 13, fontWeight: 'bold' },
  inputContainer: { flexDirection: 'row', paddingVertical: 12, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: '#F0F0F0', alignItems: 'center', gap: 10 },
  input: { flex: 1, backgroundColor: '#F5F5F5', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: colors.textDark, maxHeight: 100 },
  sendButton: { backgroundColor: colors.primary, borderRadius: 20, paddingHorizontal: 18, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  sendButtonText: { color: colors.white, fontWeight: 'bold', fontSize: 14 },
});
