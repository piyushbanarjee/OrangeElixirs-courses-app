import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../config/firebase';
import { isBanned } from '../domain/forumModeration';
import { formatUserDisplay, userTagForUid } from '../domain/userDisplay';
import { studentApi, studentApiRequest } from '../services/studentApi';
import ForumThreadModal from '../components/ForumThreadModal';
import ReportModal from '../components/ReportModal';
import { colors } from '../theme/colors';
import { studioStyles } from '../components/StudioScreen';

const POST_PAGE_SIZE = 20;
const COMMENT_PAGE_SIZE = 30;

const formatRelativeTime = (createdAt, fallback) => {
  if (!createdAt) return fallback || 'Just now';
  try {
    const parsedDate = new Date(createdAt);
    if (isNaN(parsedDate.getTime())) return fallback || 'Just now';
    const diffMs = Date.now() - parsedDate.getTime();
    if (diffMs < 0) return 'Just now';
    const diffSecs = Math.floor(diffMs / 1000);
    const diffMins = Math.floor(diffSecs / 60);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);
    if (diffSecs < 60) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return parsedDate.toLocaleDateString();
  } catch {
    return fallback || 'Just now';
  }
};

export default function ForumScreen({ route, navigation }) {
  const [posts, setPosts] = useState([]);
  const [extraPosts, setExtraPosts] = useState([]);
  const [searchResults, setSearchResults] = useState(null);
  const [lastPostDoc, setLastPostDoc] = useState(null);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [isBlocked, setIsBlocked] = useState(false);
  const [currentUser, setCurrentUser] = useState(auth.currentUser);
  const [likedPostIds, setLikedPostIds] = useState(new Set());

  const [commentModalVisible, setCommentModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [extraComments, setExtraComments] = useState([]);
  const [lastCommentDoc, setLastCommentDoc] = useState(null);
  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [loadingComments, setLoadingComments] = useState(false);
  const [loadingMoreComments, setLoadingMoreComments] = useState(false);
  const [likedCommentIds, setLikedCommentIds] = useState(new Set());
  const [newCommentText, setNewCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null);
  // 🚫 DANGER: DO NOT MODIFY OR REVERT THIS KEYBOARD PADDING LOGIC! 🚫
  // This has been manually fixed 3 times. React Native's built-in <KeyboardAvoidingView>
  // is fundamentally broken on Android for transparent Modals and gets permanently stuck.
  // We MUST use explicit state-driven `keyboardHeight` and attach it to the outer <View> padding.
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [reportingItem, setReportingItem] = useState(null);
  const [reportingType, setReportingType] = useState('post');
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const hasPagedPostsRef = useRef(false);
  const hasPagedCommentsRef = useRef(false);
  const checkedPostLikesRef = useRef(new Set());
  const checkedCommentLikesRef = useRef(new Set());

  useEffect(() => {
    const showSub = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', e => setKeyboardHeight(e.endCoordinates.height));
    const hideSub = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardHeight(0));
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => onAuthStateChanged(auth, user => {
    setCurrentUser(user);
    checkedPostLikesRef.current = new Set();
    checkedCommentLikesRef.current = new Set();
    setLikedPostIds(new Set());
    setLikedCommentIds(new Set());
  }), []);

  const allPosts = React.useMemo(() => {
    const merged = new Map();
    for (const p of posts) merged.set(p.id, p);
    for (const p of extraPosts) if (!merged.has(p.id)) merged.set(p.id, p);
    return [...merged.values()];
  }, [posts, extraPosts]);

  useEffect(() => {
    const targetId = route?.params?.postId;
    if (!targetId) return;
    const found = allPosts.find(p => p.id === targetId);
    if (found) {
      setSelectedPost(found);
      setCommentModalVisible(true);
      navigation.setParams({ postId: null });
      return;
    }
    if (!currentUser) return;
    getDoc(doc(db, 'forum_posts', targetId)).then(snap => {
      if (snap.exists() && snap.data().deleted !== true) {
        setSelectedPost({ id: snap.id, ...snap.data() });
        setCommentModalVisible(true);
      }
      navigation.setParams({ postId: null });
    }).catch(() => {});
  }, [route?.params?.postId, allPosts, currentUser, navigation]);

  const activePost = allPosts.find(p => p.id === selectedPost?.id) || selectedPost;

  const [blocked, setBlocked] = useState(new Set());
  useEffect(() => {
    setBlocked(new Set());
    if (!currentUser?.uid) return;
    return onSnapshot(collection(db, 'users', currentUser.uid, 'blocked_users'), snapshot =>
      setBlocked(new Set(snapshot.docs.map(entry => entry.id))));
  }, [currentUser?.uid]);

  const blockAuthor = item => {
    if (!currentUser || !item.authorUid || item.authorUid === currentUser.uid || item.official) return;
    Alert.alert('Block this user?', 'Their posts and replies will be hidden from your forum.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', onPress: async () => {
        try {
          await setDoc(doc(db, 'users', currentUser.uid, 'blocked_users', item.authorUid), {
            blocked: true,
            username: (item.username || 'Student').slice(0, 160),
            tag: item.authorTag || userTagForUid(item.authorUid),
          });
        } catch {
          Alert.alert('Could not block this user', 'Please try again.');
        }
      } },
    ]);
  };

  useEffect(() => {
    const q = search.trim();
    if (q.length < 3 || !currentUser) {
      setSearchResults(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      studentApi('/forum/posts?q=' + encodeURIComponent(q))
        .then(res => { if (active) setSearchResults(res.items || []); })
        .catch(() => {});
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [search, currentUser]);

  const q = search.trim().toLowerCase();
  const basePosts = searchResults !== null ? searchResults : allPosts;
  const filteredPosts = basePosts.filter(post =>
    post.deleted !== true &&
    !blocked.has(post.authorUid) &&
    ((post.title || '').toLowerCase().includes(q) || (post.username || '').toLowerCase().includes(q))
  );

  useEffect(() => {
    if (!currentUser?.uid || !filteredPosts.length) return;
    const pending = filteredPosts
      .map(p => p.id)
      .filter(id => !checkedPostLikesRef.current.has(id));
    if (!pending.length) return;
    pending.forEach(id => checkedPostLikesRef.current.add(id));
    let active = true;
    Promise.all(pending.map(async id => {
      const snap = await getDoc(doc(db, 'forum_posts', id, 'likes', currentUser.uid)).catch(() => null);
      return snap?.exists() ? id : null;
    })).then(hits => {
      if (!active) return;
      const valid = hits.filter(Boolean);
      if (valid.length) {
        setLikedPostIds(prev => {
          const next = new Set(prev);
          valid.forEach(id => next.add(id));
          return next;
        });
      }
    });
    return () => { active = false; };
  }, [currentUser?.uid, filteredPosts]);

  useEffect(() => {
    if (!currentUser?.uid) return;
    return onSnapshot(doc(db, 'users', currentUser.uid),
      docSnap => {
        if (!docSnap.exists()) { setIsBlocked(false); return; }
        const data = docSnap.data();
        setIsBlocked(Boolean((data.blockedUntil && data.blockedUntil > Date.now()) || data.isBlockedIndefinitely));
      },
      error => console.error('Error fetching user status in forum:', error));
  }, [currentUser?.uid]);

  useEffect(() => {
    const shouldHide = commentModalVisible || reportModalVisible;
    navigation.setOptions({
      tabBarStyle: shouldHide ? { display: 'none' } : { backgroundColor: colors.white, borderTopColor: colors.peach },
    });
  }, [commentModalVisible, reportModalVisible, navigation]);

  useEffect(() => {
    if (!currentUser) { setLoading(false); setRefreshing(false); return; }
    hasPagedPostsRef.current = false;
    const postsQuery = query(collection(db, 'forum_posts'), orderBy('createdAt', 'desc'), limit(POST_PAGE_SIZE + 1));
    return onSnapshot(postsQuery,
      querySnapshot => {
        const docs = querySnapshot.docs.slice(0, POST_PAGE_SIZE);
        setPosts(docs.map(d => ({ id: d.id, ...d.data() })));
        if (!hasPagedPostsRef.current) {
          setLastPostDoc(docs.at(-1) || null);
          setHasMorePosts(querySnapshot.docs.length > POST_PAGE_SIZE);
        }
        setLoading(false);
        setRefreshing(false);
      },
      error => {
        console.error('Firestore posts fetch error:', error);
        setLoading(false);
        setRefreshing(false);
        Alert.alert('Database Connection Failed', error.message);
      });
  }, [currentUser, reloadTick]);

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    setExtraPosts([]);
    hasPagedPostsRef.current = false;
    setReloadTick(t => t + 1);
  }, []);

  const loadMorePosts = async () => {
    if (!lastPostDoc || loadingMorePosts) return;
    setLoadingMorePosts(true);
    hasPagedPostsRef.current = true;
    try {
      const nextQuery = query(collection(db, 'forum_posts'), orderBy('createdAt', 'desc'), startAfter(lastPostDoc), limit(POST_PAGE_SIZE + 1));
      const snap = await getDocs(nextQuery);
      const docs = snap.docs.slice(0, POST_PAGE_SIZE);
      setExtraPosts(old => {
        const byId = new Map(old.map(p => [p.id, p]));
        for (const d of docs) byId.set(d.id, { id: d.id, ...d.data() });
        return [...byId.values()];
      });
      setLastPostDoc(docs.at(-1) || null);
      setHasMorePosts(snap.docs.length > POST_PAGE_SIZE);
    } catch (error) {
      Alert.alert('Could not load more discussions', error.message);
    } finally {
      setLoadingMorePosts(false);
    }
  };

  useEffect(() => {
    if (!selectedPost) {
      setComments([]);
      setExtraComments([]);
      setLastCommentDoc(null);
      setHasMoreComments(false);
      hasPagedCommentsRef.current = false;
      return;
    }
    setLoadingComments(true);
    hasPagedCommentsRef.current = false;
    setExtraComments([]);
    const commentsQuery = query(
      collection(db, 'forum_posts', selectedPost.id, 'comments'),
      orderBy('createdAt', 'asc'),
      limit(COMMENT_PAGE_SIZE + 1),
    );
    return onSnapshot(commentsQuery,
      querySnapshot => {
        const docs = querySnapshot.docs.slice(0, COMMENT_PAGE_SIZE);
        setComments(docs.map(d => ({ id: d.id, ...d.data() })));
        if (!hasPagedCommentsRef.current) {
          setLastCommentDoc(docs.at(-1) || null);
          setHasMoreComments(querySnapshot.docs.length > COMMENT_PAGE_SIZE);
        }
        setLoadingComments(false);
      },
      error => {
        console.error('Comments fetch error:', error);
        setLoadingComments(false);
        Alert.alert('Comments Loading Failed', error.message);
      });
  }, [selectedPost?.id]);

  const loadMoreComments = async () => {
    if (!selectedPost || !lastCommentDoc || loadingMoreComments) return;
    setLoadingMoreComments(true);
    hasPagedCommentsRef.current = true;
    try {
      const nextQuery = query(
        collection(db, 'forum_posts', selectedPost.id, 'comments'),
        orderBy('createdAt', 'asc'),
        startAfter(lastCommentDoc),
        limit(COMMENT_PAGE_SIZE + 1),
      );
      const snap = await getDocs(nextQuery);
      const docs = snap.docs.slice(0, COMMENT_PAGE_SIZE);
      setExtraComments(old => {
        const byId = new Map(old.map(c => [c.id, c]));
        for (const d of docs) byId.set(d.id, { id: d.id, ...d.data() });
        return [...byId.values()];
      });
      setLastCommentDoc(docs.at(-1) || null);
      setHasMoreComments(snap.docs.length > COMMENT_PAGE_SIZE);
    } catch (error) {
      Alert.alert('Could not load more replies', error.message);
    } finally {
      setLoadingMoreComments(false);
    }
  };

  const allComments = React.useMemo(() => {
    const merged = new Map();
    for (const c of comments) merged.set(c.id, c);
    for (const c of extraComments) merged.set(c.id, c);
    return [...merged.values()];
  }, [comments, extraComments]);

  const formatAuthor = formatUserDisplay;

  useEffect(() => {
    if (!currentUser?.uid || !selectedPost?.id || !allComments.length) return;
    const pending = allComments
      .map(c => c.id)
      .filter(id => !checkedCommentLikesRef.current.has(`${selectedPost.id}:${id}`));
    if (!pending.length) return;
    pending.forEach(id => checkedCommentLikesRef.current.add(`${selectedPost.id}:${id}`));
    let active = true;
    Promise.all(pending.map(async id => {
      const snap = await getDoc(doc(db, 'forum_posts', selectedPost.id, 'comments', id, 'likes', currentUser.uid)).catch(() => null);
      return snap?.exists() ? id : null;
    })).then(hits => {
      if (!active) return;
      const valid = hits.filter(Boolean);
      if (valid.length) {
        setLikedCommentIds(prev => {
          const next = new Set(prev);
          valid.forEach(id => next.add(id));
          return next;
        });
      }
    });
    return () => { active = false; };
  }, [currentUser?.uid, selectedPost?.id, allComments]);

  const getThreadedComments = () => {
    const map = {};
    const roots = [];
    allComments.forEach(c => { map[c.id] = { ...c, children: [] }; });
    allComments.forEach(c => {
      if (c.parentId && map[c.parentId]) map[c.parentId].children.push(map[c.id]);
      else roots.push(map[c.id]);
    });
    const flattened = [];
    const flatten = (nodes, depth = 0) => {
      nodes.forEach(node => {
        if (!blocked.has(node.authorUid)) flattened.push({ ...node, depth });
        if (node.children?.length) flatten(node.children, depth + 1);
      });
    };
    flatten(roots);
    return flattened;
  };

  const handleDeleteClick = item => {
    Alert.alert('Delete Post', 'Are you sure you want to remove this discussion?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await studentApiRequest('/forum/posts/' + encodeURIComponent(item.id), 'DELETE');
        } catch (err) {
          Alert.alert('Delete Failed', err.message);
        }
      } },
    ]);
  };

  const handleReport = (type, item) => {
    setReportingType(type);
    setReportingItem(item);
    setReportReason('');
    setReportModalVisible(true);
  };

  const submitReport = async () => {
    const trimmedReason = reportReason.trim();
    if (!trimmedReason) {
      Alert.alert('Reason Required', 'Please explain why you are reporting this content.');
      return;
    }
    setSubmittingReport(true);
    try {
      await studentApi('/reports', {
        type: reportingType,
        targetId: reportingItem.id,
        postId: reportingType === 'post' ? reportingItem.id : (selectedPost?.id || ''),
        reason: trimmedReason,
      });
      setReportModalVisible(false);
      Alert.alert('Reported', 'Thank you for keeping our community safe. Moderators will review this.');
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleDeleteComment = comment => {
    Alert.alert('Delete Reply', 'Are you sure you want to delete this reply?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await studentApiRequest(`/forum/posts/${encodeURIComponent(activePost.id)}/comments/${encodeURIComponent(comment.id)}`, 'DELETE');
          setExtraComments(old => old.map(c => (c.id === comment.id ? { ...c, deleted: true, text: '[deleted]' } : c)));
        } catch (err) {
          Alert.alert('Delete Failed', err.message);
        }
      } },
    ]);
  };

  const handleLikePost = async post => {
    if (!currentUser) { Alert.alert('Authentication Required', 'Please log in to like posts.'); return; }
    try {
      const result = await studentApi(`/forum/posts/${encodeURIComponent(post.id)}/like`, {});
      setLikedPostIds(prev => {
        const next = new Set(prev);
        if (result.liked) next.add(post.id); else next.delete(post.id);
        return next;
      });
    } catch (err) {
      Alert.alert('Action Failed', err.message);
    }
  };

  const handleLikeComment = async comment => {
    if (!currentUser || !activePost) { Alert.alert('Authentication Required', 'Please log in to like replies.'); return; }
    try {
      const result = await studentApi(`/forum/posts/${encodeURIComponent(activePost.id)}/comments/${encodeURIComponent(comment.id)}/like`, {});
      setLikedCommentIds(prev => {
        const next = new Set(prev);
        if (result.liked) next.add(comment.id); else next.delete(comment.id);
        return next;
      });
      setExtraComments(old => old.map(c => (c.id === comment.id ? { ...c, likes: result.likes } : c)));
    } catch (err) {
      Alert.alert('Action Failed', err.message);
    }
  };

  const handleAddComment = async () => {
    if (isBlocked) { Alert.alert('Blocked', 'You are currently blocked from participating in the forum.'); return; }
    const text = newCommentText.trim();
    if (!text) return;
    if (isBanned(text)) {
      Alert.alert('Community Guidelines', 'Please keep your response respectful and appropriate.');
      return;
    }
    setSubmittingComment(true);
    try {
      const created = await studentApi(`/forum/posts/${encodeURIComponent(activePost.id)}/comments`, {
        text,
        ...(replyingTo ? { parentId: replyingTo.id } : {}),
      });
      if (created?.id) {
        setExtraComments(old => [
          ...old,
          {
            id: created.id,
            authorUid: currentUser.uid,
            authorTag: userTagForUid(currentUser.uid),
            username: currentUser.displayName || 'Active Student',
            photoURL: currentUser.photoURL || null,
            text,
            likes: 0,
            deleted: false,
            createdAt: new Date().toISOString(),
            ...(replyingTo ? {
              parentId: replyingTo.id,
              replyToUsername: replyingTo.username,
              ...(replyingTo.tag ? { replyToTag: replyingTo.tag } : {}),
            } : {}),
          },
        ]);
      }
      setNewCommentText('');
      setReplyingTo(null);
    } catch (err) {
      Alert.alert('Comment Post Failed', err.message);
    } finally {
      setSubmittingComment(false);
    }
  };

  const renderPost = ({ item }) => {
    const emailLower = currentUser?.email?.toLowerCase();
    const isOwner = !item.official && (
      item.authorUid === currentUser?.uid ||
      (!item.authorUid && emailLower && item.authorEmail?.toLowerCase() === emailLower)
    );
    const likedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
    const hasLiked = likedPostIds.has(item.id) || Boolean(emailLower && likedBy.includes(emailLower));

    const openThread = () => { setSelectedPost(item); setCommentModalVisible(true); };
    const postOptions = () => {
      const actions = [];
      if (item.authorUid && item.authorUid !== currentUser?.uid && !item.official) {
        actions.push({ text: 'Block user', onPress: () => blockAuthor(item) });
      }
      actions.push({ text: 'Report', onPress: () => handleReport('post', item) });
      if (isOwner) {
        actions.push({ text: 'Edit', onPress: () => navigation.navigate('ForumComposer', { post: item }) });
        actions.push({ text: 'Delete', style: 'destructive', onPress: () => handleDeleteClick(item) });
      }
      actions.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert('Post Options', undefined, actions);
    };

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
                  <Text style={styles.username}>{formatAuthor(item)}</Text>
                  {item.official === true && <Text accessibilityLabel="Official Orange Elixirs" style={{ color: '#1685D1' }}>✓</Text>}
                </View>
                <Text style={styles.time}>{formatRelativeTime(item.createdAt, item.time)}</Text>
              </View>
            </View>
            <TouchableOpacity style={styles.optionsButton} accessibilityRole="button" accessibilityLabel="Post options"
              onPress={event => { event?.stopPropagation?.(); postOptions(); }}>
              <Ionicons name="ellipsis-horizontal" size={21} color={colors.textMuted}/>
            </TouchableOpacity>
          </View>
          <TouchableOpacity activeOpacity={0.7} accessibilityRole="button" onPress={openThread}>
            <Text accessibilityRole="header" style={styles.postTitle}>{item.title}</Text>
            <Text numberOfLines={2} style={styles.postPreview}>{item.preview}</Text>
          </TouchableOpacity>
          <View style={styles.postFooter}>
            <TouchableOpacity style={styles.actionButton} onPress={openThread} accessibilityRole="button" accessibilityLabel={`Open replies (${item.comments || 0})`}>
              <Ionicons name="chatbubble-outline" size={16} color={colors.textMuted}/>
              <Text style={styles.footerItem}>{item.comments || 0}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionButton, hasLiked && { backgroundColor: '#FFE6E6' }]}
              onPress={() => handleLikePost(item)}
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
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={studioStyles.heading}>Community forum</Text>
      </View>
      <View style={styles.searchContainer}>
        <Ionicons name="search" size={18} color={colors.textMuted}/>
        <TextInput
          style={styles.searchInput}
          accessibilityLabel="Search discussions or members"
          returnKeyType="search"
          placeholder="Search discussions or members"
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary}/>
          <Text style={styles.loadingText}>Syncing Cloud Discussions...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredPosts}
          keyExtractor={item => item.id}
          renderItem={renderPost}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          onRefresh={handleRefresh}
          refreshing={refreshing}
          ListEmptyComponent={<Text style={styles.noPostsText}>No discussions yet. Start the conversation!</Text>}
          ListFooterComponent={
            searchResults === null && hasMorePosts ? (
              <TouchableOpacity accessibilityRole="button" style={styles.loadMoreBtn}
                disabled={loadingMorePosts} onPress={loadMorePosts}>
                <Text style={styles.loadMoreText}>{loadingMorePosts ? 'Loading discussions…' : 'Load older discussions'}</Text>
              </TouchableOpacity>
            ) : null
          }
        />
      )}

      <TouchableOpacity
        style={styles.fab}
        accessibilityRole="button"
        accessibilityLabel="New post"
        onPress={() => {
          if (isBlocked) Alert.alert('Forum access is restricted', 'You can browse discussions while posting is restricted.');
          else navigation.navigate('ForumComposer');
        }}
        activeOpacity={0.8}
      >
        <Ionicons name="add" size={21} color={colors.bgCard}/>
        <Text style={styles.fabLabel}>New post</Text>
      </TouchableOpacity>

      <ForumThreadModal
        visible={commentModalVisible}
        activePost={activePost}
        comments={getThreadedComments()}
        hasMoreComments={hasMoreComments}
        loadingComments={loadingComments}
        loadingMoreComments={loadingMoreComments}
        onLoadMoreComments={loadMoreComments}
        newCommentText={newCommentText}
        onChangeCommentText={setNewCommentText}
        submittingComment={submittingComment}
        replyingTo={replyingTo}
        onCancelReply={() => setReplyingTo(null)}
        onStartReply={comment => setReplyingTo({
          id: comment.id,
          username: comment.official ? 'Orange Elixirs' : (comment.username || 'Student'),
          tag: comment.official ? null : (comment.authorTag || (comment.authorUid ? userTagForUid(comment.authorUid) : null)),
          label: formatAuthor(comment),
        })}
        onAddComment={handleAddComment}
        onLikeComment={handleLikeComment}
        onDeleteComment={handleDeleteComment}
        onBlockAuthor={blockAuthor}
        onReportReply={item => handleReport('reply', item)}
        currentUser={currentUser}
        likedCommentIds={likedCommentIds}
        formatAuthor={formatAuthor}
        keyboardHeight={keyboardHeight}
        formatRelativeTime={formatRelativeTime}
        onClose={() => { setCommentModalVisible(false); setSelectedPost(null); setReplyingTo(null); }}
      />

      <ReportModal
        visible={reportModalVisible}
        reportingType={reportingType}
        reportReason={reportReason}
        onChangeReason={setReportReason}
        submittingReport={submittingReport}
        onSubmit={submitReport}
        onClose={() => setReportModalVisible(false)}
        keyboardHeight={keyboardHeight}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  header: { paddingHorizontal: 20, paddingVertical: 16 },
  searchContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bgCard, marginHorizontal: 20, marginBottom: 16, borderRadius: 14, height: 46, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.borderSubtle },
  searchInput: { flex: 1, minHeight: 44, paddingVertical: 10, fontSize: 16, color: colors.textDark },
  list: { paddingHorizontal: 20, paddingBottom: 100 },
  card: { backgroundColor: colors.bgCard, borderRadius: 18, marginBottom: 16, overflow: 'hidden', borderWidth: 1, borderColor: colors.borderSubtle, shadowColor: colors.shadowColor, shadowOpacity: colors.shadowOpacity, shadowRadius: colors.shadowRadius, shadowOffset: colors.shadowOffset, elevation: colors.elevation },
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
  fab: { position: 'absolute', bottom: 16, right: 24, minHeight: 48, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 12, backgroundColor: colors.brandPrimary, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', shadowColor: colors.shadowColor, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.12, shadowRadius: 8, elevation: 6 },
  fabLabel: { color: colors.bgCard, fontWeight: '700', fontSize: 15 },
  loadingContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: colors.textMuted, fontSize: 14 },
  noPostsText: { color: colors.textMuted, textAlign: 'center', marginTop: 40, fontSize: 16 },
  loadMoreBtn: { alignSelf: 'center', minHeight: 44, paddingHorizontal: 16, justifyContent: 'center', marginTop: 4 },
  loadMoreText: { color: colors.primary, fontWeight: '600', fontSize: 14 },
});
