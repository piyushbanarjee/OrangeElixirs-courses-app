import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  Modal,
  Image,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Keyboard,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { 
  collection, 
  getDocs, 
  addDoc, 
  query, 
  where,
  orderBy, 
  doc, 
  updateDoc, 
  deleteDoc, 
  increment,
  onSnapshot,
  arrayUnion,
  arrayRemove
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../config/firebase';
import { colors } from '../theme/colors';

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
    
    if (diffSecs < 60) {
      return 'Just now';
    } else if (diffMins < 60) {
      return `${diffMins}m ago`;
    } else if (diffHours < 24) {
      return `${diffHours}h ago`;
    } else if (diffDays < 7) {
      return `${diffDays}d ago`;
    } else {
      return parsedDate.toLocaleDateString();
    }
  } catch (error) {
    return fallback || 'Just now';
  }
};

// Inappropriate or toxic words filter list
const BANNED_WORDS = ['bitch', 'fuck', 'sex','pimp', 'whore', 'bdsm','porn','pornography','piss','ass','shit', 'rape', 'chutiya','chod','chud','gaand','bhosdi','kutta','randi'];

export default function ForumScreen({ route, navigation }) {
  const [posts, setPosts] = useState([]);
  const [search, setSearch] = useState('');
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (route?.params?.postId && posts.length > 0) {
      const post = posts.find(p => p.id === route.params.postId);
      if (post) {
        setSelectedPost(post);
        setCommentModalVisible(true);
        // Clear params to avoid loop
        if (navigation) {
          navigation.setParams({ postId: null });
        }
      }
    }
  }, [route?.params?.postId, posts]);
  const [modalVisible, setModalVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [userRole, setUserRole] = useState('user');
  const [isBlocked, setIsBlocked] = useState(false);
  const [editingPostId, setEditingPostId] = useState(null);
  const [currentUser, setCurrentUser] = useState(auth.currentUser);
  const [submitting, setSubmitting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = () => {
    setRefreshing(true);
    setTimeout(() => {
      setRefreshing(false);
    }, 1000);
  };

  // Comments State
  const [commentModalVisible, setCommentModalVisible] = useState(false);
  const [selectedPost, setSelectedPost] = useState(null);
  const [comments, setComments] = useState([]);
  const [newCommentText, setNewCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [replyingTo, setReplyingTo] = useState(null); // { id, username }
  // 🚫 DANGER: DO NOT MODIFY OR REVERT THIS KEYBOARD PADDING LOGIC! 🚫
  // This has been manually fixed 3 times. React Native's built-in <KeyboardAvoidingView>
  // is fundamentally broken on Android for transparent Modals and gets permanently stuck.
  // We MUST use explicit state-driven `keyboardHeight` and attach it to the outer <View> padding.
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Report State
  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [reportingItem, setReportingItem] = useState(null);
  const [reportingType, setReportingType] = useState('post');
  const [reportReason, setReportReason] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const commentInputRef = useRef(null);

  useEffect(() => {
    const showSubscription = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSubscription = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );
    return () => {
      showSubscription.remove();
      hideSubscription.remove();
    };
  }, []);

  const authorName = currentUser?.displayName || 'Active Student';
  const authorPhoto = currentUser?.photoURL || null;

  // Real-time synchronization for active post details in modal
  const activePost = posts.find(p => p.id === selectedPost?.id) || selectedPost;

  const filteredPosts = posts.filter(post =>
    (post.title || '').toLowerCase().includes(search.toLowerCase()) ||
    (post.username || '').toLowerCase().includes(search.toLowerCase())
  );

  // Sync auth state dynamically
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  // Fetch subscription, admin status, and posts on load
  useEffect(() => {
    if (currentUser?.email) {
      // Listen to subscription status directly from Firestore
      const subUnsub = onSnapshot(doc(db, 'premium_users', currentUser.email.toLowerCase()), 
        (docSnap) => {
          if (docSnap.exists() && docSnap.data().active) {
            setIsSubscribed(true);
          } else {
            setIsSubscribed(false);
          }
        },
        (error) => {
          console.error('Error fetching subscription in forum:', error);
        }
      );

      // Listen to user's role and block status
      const userUnsub = onSnapshot(doc(db, 'users', currentUser.uid), 
        (docSnap) => {
          if (docSnap.exists()) {
            const data = docSnap.data();
            setUserRole(data.role || (data.isAdmin ? 'admin' : 'user'));
            
            if (data.blockedUntil && data.blockedUntil > Date.now()) {
              setIsBlocked(true);
            } else if (data.isBlockedIndefinitely) {
              setIsBlocked(true);
            } else {
              setIsBlocked(false);
            }
          } else {
            setUserRole('user');
            setIsBlocked(false);
          }
        },
        (error) => {
          console.error('Error fetching user status in forum:', error);
        }
      );

      return () => {
        subUnsub();
        userUnsub();
      };
    }
  }, [currentUser]);

  // Dynamically hide/show the parent tab navigator's bar when modals are active
  useEffect(() => {
    const shouldHide = commentModalVisible || reportModalVisible || modalVisible;
    navigation.setOptions({
      tabBarStyle: shouldHide
        ? { display: 'none' }
        : {
            backgroundColor: colors.white,
            borderTopColor: colors.peach,
          }
    });
  }, [commentModalVisible, reportModalVisible, modalVisible, navigation]);

  // Real-time Firestore posts listener
  useEffect(() => {
    if (!currentUser) {
      setLoading(false);
      return;
    }
    const q = query(collection(db, 'forum_posts'), orderBy('createdAt', 'desc'));
    const unsubscribe = onSnapshot(q, 
      (querySnapshot) => {
        const postsList = [];
        querySnapshot.forEach((doc) => {
          postsList.push({ id: doc.id, ...doc.data() });
        });
        setPosts(postsList);
        setLoading(false);
      },
      (error) => {
        console.error('Firestore posts fetch error:', error);
        setLoading(false);
        Alert.alert('Database Connection Failed', error.message);
      }
    );

    return unsubscribe;
  }, [userRole, currentUser]);

  // Comments Listener
  useEffect(() => {
    if (!selectedPost) return;

    setLoadingComments(true);
    const commentsQuery = query(
      collection(db, 'forum_posts', selectedPost.id, 'comments'),
      orderBy('createdAt', 'asc')
    );

    const unsubscribe = onSnapshot(commentsQuery, 
      (querySnapshot) => {
        const commentsList = [];
        querySnapshot.forEach((doc) => {
          commentsList.push({ id: doc.id, ...doc.data() });
        });
        setComments(commentsList);
        setLoadingComments(false);
      },
      (error) => {
        console.error('Comments fetch error:', error);
        setLoadingComments(false);
        Alert.alert('Comments Loading Failed', error.message);
      }
    );

    return unsubscribe;
  }, [selectedPost]);

  // Self-healing: sync the post document's comments counter field to match the subcollection replies count
  useEffect(() => {
    if (activePost && comments.length !== activePost.comments) {
      const postRef = doc(db, 'forum_posts', activePost.id);
      updateDoc(postRef, {
        comments: comments.length
      }).catch(err => {
        console.error("Auto-sync comments counter failed:", err);
      });
    }
  }, [comments, activePost]);

  // Tree helper to display threaded comments
  const getThreadedComments = () => {
    const map = {};
    const roots = [];
    
    comments.forEach(c => {
      map[c.id] = { ...c, children: [] };
    });
    
    comments.forEach(c => {
      if (c.parentId && map[c.parentId]) {
        map[c.parentId].children.push(map[c.id]);
      } else {
        roots.push(map[c.id]);
      }
    });

    const flattened = [];
    const flatten = (nodes, depth = 0) => {
      nodes.forEach(node => {
        flattened.push({ ...node, depth });
        if (node.children && node.children.length > 0) {
          flatten(node.children, depth + 1);
        }
      });
    };
    
    flatten(roots);
    return flattened;
  };

  const handleCreatePost = async () => {
    if (isBlocked) {
      Alert.alert('Blocked', 'You are currently blocked from participating in the forum.');
      return;
    }

    if (!newTitle.trim() || !newContent.trim()) {
      Alert.alert('Empty Fields', 'Please enter both a title and details for your question.');
      return;
    }

    // Safety Filter / Moderation check
    const fullTextToCheck = `${newTitle} ${newContent}`.toLowerCase();
    const hasInappropriateContent = BANNED_WORDS.some(word => 
      fullTextToCheck.includes(word)
    );

    if (hasInappropriateContent) {
      Alert.alert(
        'Community Safety Moderation',
        'Your question or description contains terms that violate our community safety guidelines. Please keep all educational posts positive and constructive.',
        [{ text: 'Edit Content' }]
      );
      return;
    }

    setSubmitting(true);

    try {
      if (editingPostId) {
        const postRef = doc(db, 'forum_posts', editingPostId);
        await updateDoc(postRef, {
          title: newTitle.trim(),
          preview: newContent.trim(),
          time: 'Just now (Edited)'
        });
      } else {
        await addDoc(collection(db, 'forum_posts'), {
          username: authorName,
          authorEmail: currentUser?.email || '',
          photoURL: authorPhoto,
          time: 'Just now',
          title: newTitle.trim(),
          preview: newContent.trim(),
          likes: 0,
          likedBy: [],
          comments: 0,
          isPremiumUser: isSubscribed,
          createdAt: new Date().toISOString(),
        });
      }
      
      setNewTitle('');
      setNewContent('');
      setEditingPostId(null);
      setModalVisible(false);
      Alert.alert(editingPostId ? 'Post Updated!' : 'Post Published!', 'Your educational discussion is now live on the cloud database.');
    } catch (error) {
      console.error('Firestore post error:', error);
      Alert.alert('Publishing Failed', error.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEditClick = (item) => {
    setNewTitle(item.title);
    setNewContent(item.preview);
    setEditingPostId(item.id);
    setModalVisible(true);
  };

  const handleDeleteClick = (item) => {
    Alert.alert('Delete Post', 'Are you sure you want to remove this discussion from the cloud?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            await deleteDoc(doc(db, 'forum_posts', item.id));
            if (userRole === 'admin' || userRole === 'owner') {
               // Send notification to OP if we can
               if (item.authorEmail && item.authorEmail.toLowerCase() !== currentUser?.email?.toLowerCase()) {
                  const q = query(collection(db, 'users'), where('email', '==', item.authorEmail.toLowerCase()));
                  const querySnapshot = await getDocs(q);
                  querySnapshot.forEach(async (userDoc) => {
                     await addDoc(collection(db, 'users', userDoc.id, 'notifications'), {
                        message: `Your forum post "${item.title}" was deleted by an admin.`,
                        createdAt: new Date().toISOString()
                     });
                  });
               }
            }
          } catch (err) {
            console.error('Firestore delete error:', err);
            Alert.alert('Delete Failed', err.message);
          }
      }}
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
      await addDoc(collection(db, 'reports'), {
        type: reportingType,
        targetId: reportingItem.id,
        postId: reportingType === 'post' ? reportingItem.id : (selectedPost?.id || ''),
        reportedUserEmail: reportingItem.authorEmail || '',
        reportedUsername: reportingItem.username || '',
        content: reportingType === 'post' ? `${reportingItem.title}: ${reportingItem.preview}` : (reportingItem.text || reportingItem.content || ''),
        reason: trimmedReason,
        reportedBy: currentUser?.email || 'anonymous',
        createdAt: new Date().toISOString()
      });
      setReportModalVisible(false);
      Alert.alert('Reported', 'Thank you for keeping our community safe. Admins will review this.');
    } catch (err) {
      console.error('Submit report error:', err);
      Alert.alert('Error', err.message);
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleDeleteComment = (comment) => {
    Alert.alert('Delete Reply', 'Are you sure you want to delete this reply?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
          try {
            const isAdminDeleting = (userRole === 'admin' || userRole === 'owner') && (!currentUser?.email || currentUser.email.toLowerCase() !== comment.authorEmail?.toLowerCase());
            const newText = isAdminDeleting ? '[deleted by admin]' : '[deleted]';
            
            await updateDoc(doc(db, 'forum_posts', activePost.id, 'comments', comment.id), {
               text: newText,
               content: newText,
               authorEmail: '',
               username: 'Deleted'
            });

            if (isAdminDeleting && comment.authorEmail) {
               const q = query(collection(db, 'users'), where('email', '==', comment.authorEmail.toLowerCase()));
               const querySnapshot = await getDocs(q);
               querySnapshot.forEach(async (userDoc) => {
                  await addDoc(collection(db, 'users', userDoc.id, 'notifications'), {
                     message: 'Your reply was deleted by an admin for violating community guidelines.',
                     createdAt: new Date().toISOString()
                  });
               });
            }
          } catch (err) {
            Alert.alert('Delete Failed', err.message);
          }
      }}
    ]);
  };

  const handleLikePost = async (post) => {
    if (!currentUser?.email) {
      Alert.alert('Authentication Required', 'Please log in to like posts.');
      return;
    }
    try {
      const postRef = doc(db, 'forum_posts', post.id);
      const emailLower = currentUser.email.toLowerCase();
      const likedBy = Array.isArray(post.likedBy) ? post.likedBy : [];
      const hasLiked = likedBy.includes(emailLower);

      if (hasLiked) {
        await updateDoc(postRef, {
          likedBy: arrayRemove(emailLower),
          likes: increment(-1)
        });
      } else {
        await updateDoc(postRef, {
          likedBy: arrayUnion(emailLower),
          likes: increment(1)
        });
      }
    } catch (err) {
      console.error('Like post error:', err);
      Alert.alert('Action Failed', err.message);
    }
  };

  const handleLikeComment = async (comment) => {
    if (!currentUser?.email || !activePost) {
      Alert.alert('Authentication Required', 'Please log in to like replies.');
      return;
    }
    try {
      const commentRef = doc(db, 'forum_posts', activePost.id, 'comments', comment.id);
      const emailLower = currentUser.email.toLowerCase();
      const likedBy = Array.isArray(comment.likedBy) ? comment.likedBy : [];
      const hasLiked = likedBy.includes(emailLower);

      if (hasLiked) {
        await updateDoc(commentRef, {
          likedBy: arrayRemove(emailLower)
        });
      } else {
        await updateDoc(commentRef, {
          likedBy: arrayUnion(emailLower)
        });
      }
    } catch (err) {
      console.error('Like comment error:', err);
      Alert.alert('Action Failed', err.message);
    }
  };

  const handleAddComment = async () => {
    if (isBlocked) {
      Alert.alert('Blocked', 'You are currently blocked from participating in the forum.');
      return;
    }
    if (!newCommentText.trim()) return;
    setSubmittingComment(true);

    try {
      const commentData = {
        text: newCommentText.trim(),
        username: authorName,
        authorEmail: currentUser?.email || '',
        photoURL: authorPhoto,
        createdAt: new Date().toISOString(),
        likedBy: []
      };

      if (replyingTo) {
        commentData.parentId = replyingTo.id;
        commentData.replyToUsername = replyingTo.username;
      }

      // 1. Add comment to subcollection
      await addDoc(collection(db, 'forum_posts', activePost.id, 'comments'), commentData);

      // 2. Increment comment count on post
      const postRef = doc(db, 'forum_posts', activePost.id);
      await updateDoc(postRef, {
        comments: increment(1)
      });

      setNewCommentText('');
      setReplyingTo(null);
    } catch (err) {
      console.error('Add comment error:', err);
      Alert.alert('Comment Post Failed', err.message);
    } finally {
      setSubmittingComment(false);
    }
  };

  const startReply = (comment) => {
    setReplyingTo({ id: comment.id, username: comment.username });
    if (commentInputRef.current) {
      commentInputRef.current.focus();
    }
  };

  const renderPost = ({ item }) => {
    const isOwner = currentUser?.email && item.authorEmail && item.authorEmail.toLowerCase() === currentUser.email.toLowerCase();
    const emailLower = currentUser?.email?.toLowerCase();
    const likedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
    const hasLiked = emailLower && likedBy.includes(emailLower);

    return (
      <TouchableOpacity 
        style={styles.card} 
        activeOpacity={0.95}
        onPress={() => {
          setSelectedPost(item);
          setCommentModalVisible(true);
        }}
      >
        <View style={styles.cardAccent} />
        <View style={styles.cardContent}>
          <View style={styles.cardHeader}>
            <View style={styles.userInfo}>
              {item.photoURL ? (
                <Image source={{ uri: item.photoURL }} style={styles.avatarImage} />
              ) : (
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {item.username ? item.username[0]?.toUpperCase() : 'S'}
                  </Text>
                </View>
              )}
              <View>
                <View style={styles.usernameRow}>
                  <Text style={styles.username}>{item.username}</Text>
                  {item.isPremiumUser && (
                    <View style={styles.premiumBadgeForum}>
                      <Text style={styles.premiumBadgeForumText}>⭐ Premium</Text>
                    </View>
                  )}
                  {(item.username !== 'Deleted' && (userRole === 'admin' || userRole === 'owner' || item.role === 'admin' || item.role === 'owner')) && (
                    <Text style={{ fontSize: 12 }}>🔵</Text>
                  )}
                </View>
                <Text style={styles.time}>{formatRelativeTime(item.createdAt, item.time)}</Text>
              </View>
            </View>
          </View>
          <Text style={styles.postTitle}>{item.title}</Text>
          <Text style={styles.postPreview}>{item.preview}</Text>
          <View style={styles.postFooter}>
            <TouchableOpacity 
              style={[styles.actionButton, hasLiked && { backgroundColor: '#FFE6E6' }]} 
              onPress={() => handleLikePost(item)}
            >
              <Text style={[styles.footerItem, hasLiked && { color: colors.coral, fontWeight: 'bold' }]}>
                ♥ {item.likes || 0}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.actionButton} 
              onPress={() => {
                setSelectedPost(item);
                setCommentModalVisible(true);
              }}
            >
              <Text style={styles.footerItem}>💬 {item.comments || 0}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.actionButton} onPress={() => handleReport('post', item)}>
               <Text style={styles.footerItem}>🚩</Text>
            </TouchableOpacity>

            <View style={{ flex: 1 }} />
            {(isOwner || userRole === 'admin' || userRole === 'owner') && (
              <View style={{ flexDirection: 'row', gap: 16 }}>
                {isOwner && (
                  <TouchableOpacity onPress={() => handleEditClick(item)}>
                    <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>Edit</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => handleDeleteClick(item)}>
                  <Text style={{ color: colors.coral, fontSize: 13, fontWeight: '600' }}>Delete</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Educational Forum</Text>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          style={styles.searchInput}
          placeholder="Search discussions or members..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* Posts */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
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
          ListEmptyComponent={
            <Text style={styles.noPostsText}>No discussions yet. Start the conversation!</Text>
          }
        />
      )}

      <TouchableOpacity 
        style={styles.fab} 
        onPress={() => {
          setEditingPostId(null);
          setNewTitle('');
          setNewContent('');
          setModalVisible(true);
        }}
        activeOpacity={0.8}
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>

      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <View
          style={[styles.modalOverlay, { paddingBottom: keyboardHeight }]}
        >
          <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>{editingPostId ? 'Edit Question' : 'Ask a Question'}</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)} disabled={submitting}>
                <Text style={styles.closeIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            {/* Authentic Identity Banner */}
            <View style={styles.identityBanner}>
              {authorPhoto ? (
                <Image source={{ uri: authorPhoto }} style={styles.bannerAvatar} />
              ) : (
                <View style={styles.bannerAvatarPlaceholder}>
                  <Text style={styles.bannerAvatarText}>{authorName[0]?.toUpperCase()}</Text>
                </View>
              )}
              <Text style={styles.identityText}>
                Posting authentically as <Text style={styles.boldText}>{authorName}</Text>
              </Text>
            </View>

            {/* Inputs */}
            <TextInput
              style={styles.titleInput}
              placeholder="Question Title (e.g. Help with stock analysis)"
              placeholderTextColor={colors.textMuted}
              value={newTitle}
              onChangeText={setNewTitle}
              maxLength={70}
              editable={!submitting}
            />

            <TextInput
              style={styles.contentInput}
              placeholder="Explain what you want to learn or discuss..."
              placeholderTextColor={colors.textMuted}
              value={newContent}
              onChangeText={setNewContent}
              multiline={true}
              numberOfLines={6}
              editable={!submitting}
            />

            {/* Publish Button */}
            <TouchableOpacity 
              style={[styles.publishButton, submitting && { opacity: 0.7 }]}
              onPress={handleCreatePost}
              disabled={submitting}
              activeOpacity={0.8}
            >
              {submitting ? (
                <ActivityIndicator color={colors.white} size="small" />
              ) : (
                <Text style={styles.publishButtonText}>{editingPostId ? 'Save Changes' : 'Publish Question'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        transparent={true}
        visible={commentModalVisible}
        onRequestClose={() => {
          setCommentModalVisible(false);
          setSelectedPost(null);
          setReplyingTo(null);
        }}
      >
        <View style={[styles.commentModalOverlay, { paddingBottom: keyboardHeight }]}>
          <View style={styles.commentModalContent}>
            {/* Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Discussion Thread</Text>
              <TouchableOpacity onPress={() => {
                setCommentModalVisible(false);
                setSelectedPost(null);
                setReplyingTo(null);
              }}>
                <Text style={styles.closeIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            {activePost && (
              <FlatList
                ListHeaderComponent={
                  <View style={styles.commentHeaderPost}>
                    <View style={styles.userInfo}>
                      {activePost.photoURL ? (
                        <Image source={{ uri: activePost.photoURL }} style={styles.avatarImage} />
                      ) : (
                        <View style={styles.avatar}>
                          <Text style={styles.avatarText}>
                            {activePost.username ? activePost.username[0]?.toUpperCase() : 'S'}
                          </Text>
                        </View>
                      )}
                      <View>
                        <View style={styles.usernameRow}>
                          <Text style={styles.username}>{activePost.username}</Text>
                          {activePost.isPremiumUser && (
                            <View style={styles.premiumBadgeForum}>
                              <Text style={styles.premiumBadgeForumText}>⭐ Premium</Text>
                            </View>
                          )}
                        </View>
                        <Text style={styles.time}>{formatRelativeTime(activePost.createdAt, activePost.time)}</Text>
                      </View>
                    </View>
                    <Text style={[styles.postTitle, { marginTop: 12 }]}>{activePost.title}</Text>
                    <Text style={styles.postPreview}>{activePost.preview}</Text>
                    <View style={styles.divider} />
                    <Text style={styles.commentsHeading}>Replies ({comments.length})</Text>
                  </View>
                }
                data={getThreadedComments()}
                keyExtractor={item => item.id}
                renderItem={({ item }) => {
                  const hasDepth = item.depth > 0;
                  const emailLower = currentUser?.email?.toLowerCase();
                  const commentLikedBy = Array.isArray(item.likedBy) ? item.likedBy : [];
                  const commentHasLiked = emailLower && commentLikedBy.includes(emailLower);

                  return (
                    <View style={[
                      styles.commentCard, 
                      hasDepth && { 
                        marginLeft: Math.min(item.depth * 18, 54),
                        borderLeftWidth: 1.5,
                        borderLeftColor: '#E0E0E0',
                        paddingLeft: 10 
                      }
                    ]}>
                      <View style={styles.commentUserInfo}>
                        {item.photoURL ? (
                          <Image source={{ uri: item.photoURL }} style={styles.commentAvatar} />
                        ) : (
                          <View style={styles.commentAvatarPlaceholder}>
                            <Text style={styles.commentAvatarText}>
                              {item.username ? item.username[0]?.toUpperCase() : 'S'}
                            </Text>
                          </View>
                        )}
                        <View style={{ flex: 1 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text style={styles.commentUsername}>{item.username}</Text>
                            {item.replyToUsername && (
                              <Text style={styles.replyLabel}>
                                reply to <Text style={{ fontWeight: 'bold' }}>@{item.replyToUsername}</Text>
                              </Text>
                            )}
                            <Text style={{ fontSize: 11, color: colors.textMuted }}>
                              • {formatRelativeTime(item.createdAt, 'Just now')}
                            </Text>
                          </View>
                          <Text style={styles.commentText}>{item.text || item.content}</Text>
                          
                          <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', marginTop: 4 }}>
                            {/* Inline Reply trigger */}
                            <TouchableOpacity 
                              onPress={() => startReply(item)}
                              style={styles.commentReplyButton}
                            >
                              <Text style={styles.commentReplyButtonText}>Reply</Text>
                            </TouchableOpacity>

                            {/* Comment Like trigger */}
                            <TouchableOpacity 
                              onPress={() => handleLikeComment(item)}
                              style={styles.commentReplyButton}
                            >
                              <Text style={[
                                styles.commentReplyButtonText, 
                                { 
                                  color: commentHasLiked ? colors.coral : colors.textMuted,
                                  fontWeight: commentHasLiked ? 'bold' : '600'
                                }
                              ]}>
                                ♥ {commentLikedBy.length}
                              </Text>
                            </TouchableOpacity>
                            {item.username !== 'Deleted' && (item.authorEmail?.toLowerCase() === currentUser?.email?.toLowerCase() || userRole === 'admin' || userRole === 'owner') && (
                               <TouchableOpacity onPress={() => handleDeleteComment(item)} style={styles.commentReplyButton}>
                                 <Text style={[styles.commentReplyButtonText, { color: colors.coral }]}>Delete</Text>
                               </TouchableOpacity>
                            )}
                            <TouchableOpacity onPress={() => handleReport('reply', item)} style={styles.commentReplyButton}>
                                <Text style={[styles.commentReplyButtonText, { color: '#888' }]}>🚩</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                }}
                ListEmptyComponent={
                  loadingComments ? (
                    <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }} />
                  ) : (
                    <Text style={styles.noCommentsText}>No responses yet. Be the first to reply!</Text>
                  )
                }
                contentContainerStyle={{ paddingBottom: 20 }}
                showsVerticalScrollIndicator={false}
              />
            )}

            {/* Replying indicator banner */}
            {replyingTo && (
              <View style={styles.replyingBanner}>
                <Text style={styles.replyingText}>
                  Replying to <Text style={{ fontWeight: 'bold' }}>@{replyingTo.username}</Text>
                </Text>
                <TouchableOpacity onPress={() => setReplyingTo(null)}>
                  <Text style={styles.cancelReplyText}>✕ Cancel</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Comment Input */}
            <View style={[
              styles.commentInputContainer,
              { paddingBottom: Math.max(insets.bottom, 16) }
            ]}>
              <TextInput
                ref={commentInputRef}
                style={styles.commentInput}
                placeholder={replyingTo ? `Reply to @${replyingTo.username}...` : "Write a response..."}
                placeholderTextColor={colors.textMuted}
                value={newCommentText}
                onChangeText={setNewCommentText}
                editable={!submittingComment}
              />
              <TouchableOpacity
                style={[styles.sendButton, submittingComment && { opacity: 0.7 }]}
                onPress={handleAddComment}
                disabled={submittingComment}
              >
                {submittingComment ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.sendButtonText}>Send</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal
        animationType="slide"
        transparent={true}
        visible={reportModalVisible}
        onRequestClose={() => setReportModalVisible(false)}
      >
        <View
          style={[styles.modalOverlay, { paddingBottom: keyboardHeight }]}
        >
          <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Report Content</Text>
              <TouchableOpacity onPress={() => setReportModalVisible(false)} disabled={submittingReport}>
                <Text style={styles.closeIcon}>✕</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.reportHelperText}>
              Help us keep the community safe. Please explain why you are reporting this {reportingType}:
            </Text>

            <TextInput
              style={styles.reportInput}
              placeholder="e.g. Offensive language, harassment, spam, etc."
              placeholderTextColor={colors.textMuted}
              value={reportReason}
              onChangeText={setReportReason}
              multiline={true}
              numberOfLines={4}
              maxLength={200}
              editable={!submittingReport}
            />

            <TouchableOpacity
              style={[styles.submitReportBtn, submittingReport && { opacity: 0.7 }]}
              onPress={submitReport}
              disabled={submittingReport}
            >
              {submittingReport ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text style={styles.submitReportText}>Submit Report</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  searchIcon: {
    fontSize: 16,
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.textDark,
  },
  list: {
    paddingHorizontal: 20,
    paddingBottom: 100,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderRadius: 16,
    marginBottom: 16,
    overflow: 'hidden',
    shadowColor: colors.cardShadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  cardAccent: {
    width: 4,
    backgroundColor: colors.primary,
  },
  cardContent: {
    flex: 1,
    padding: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  userInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  avatarText: {
    color: colors.primary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  username: {
    fontSize: 14,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  usernameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  premiumBadgeForum: {
    backgroundColor: '#FFF2E6',
    borderWidth: 1,
    borderColor: '#FFD9B3',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  premiumBadgeForumText: {
    color: colors.primary,
    fontSize: 9,
    fontWeight: 'bold',
  },
  time: {
    fontSize: 11,
    color: colors.textMuted,
  },
  postTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 6,
  },
  postPreview: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 18,
    marginBottom: 12,
  },
  postFooter: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
  },
  actionButton: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: '#F8F8F8',
  },
  footerItem: {
    fontSize: 13,
    color: colors.textMuted,
  },
  fab: {
    position: 'absolute',
    bottom: 30,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  fabText: {
    fontSize: 28,
    color: colors.white,
    fontWeight: '300',
  },
  // Modal Styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: Platform.OS === 'ios' ? 44 : 24,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  closeIcon: {
    fontSize: 20,
    color: colors.textMuted,
    padding: 4,
  },
  identityBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    padding: 12,
    borderRadius: 12,
    marginBottom: 16,
    gap: 10,
  },
  bannerAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  bannerAvatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bannerAvatarText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: 'bold',
  },
  identityText: {
    fontSize: 12,
    color: colors.textMuted,
  },
  boldText: {
    fontWeight: 'bold',
    color: colors.textDark,
  },
  titleInput: {
    borderWidth: 1,
    borderColor: '#DDDDDD',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.textDark,
    marginBottom: 16,
  },
  contentInput: {
    borderWidth: 1,
    borderColor: '#DDDDDD',
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.textDark,
    marginBottom: 20,
    textAlignVertical: 'top',
    height: 120,
  },
  publishButton: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  publishButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    color: colors.textMuted,
    fontSize: 14,
  },
  // Comments Modal Styles
  commentModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  commentModalContent: {
    flex: 1,
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 20,
    // Restricts modal height to 90% of screen to look premium and allow exit clicking
    maxHeight: '92%',
  },
  commentHeaderPost: {
    paddingVertical: 16,
  },
  divider: {
    height: 1,
    backgroundColor: '#F0F0F0',
    marginVertical: 16,
  },
  commentsHeading: {
    fontSize: 18,
    fontWeight: 'bold',
    color: colors.textDark,
    marginBottom: 12,
  },
  noCommentsText: {
    color: colors.textMuted,
    textAlign: 'center',
    marginVertical: 32,
    fontSize: 14,
  },
  commentCard: {
    paddingVertical: 10,
    marginVertical: 4,
  },
  commentUserInfo: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  commentAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  commentAvatarPlaceholder: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  commentAvatarText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: 'bold',
  },
  commentUsername: {
    fontSize: 13,
    fontWeight: 'bold',
    color: colors.textDark,
  },
  replyLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  commentText: {
    fontSize: 14,
    color: '#444',
    lineHeight: 18,
    marginTop: 2,
  },
  commentReplyButton: {
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  commentReplyButtonText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  replyingBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFF2E6',
    borderWidth: 1,
    borderColor: '#FFD9B3',
    padding: 10,
    borderRadius: 10,
    marginBottom: 8,
  },
  replyingText: {
    color: colors.primary,
    fontSize: 13,
  },
  cancelReplyText: {
    color: colors.coral,
    fontSize: 13,
    fontWeight: 'bold',
  },
  commentInputContainer: {
    flexDirection: 'row',
    paddingVertical: 12,
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
    alignItems: 'center',
    gap: 10,
  },
  commentInput: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.textDark,
    maxHeight: 100,
  },
  sendButton: {
    backgroundColor: colors.primary,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 14,
  },
  noPostsText: {
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 40,
    fontSize: 16,
  },
  reportHelperText: {
    fontSize: 14,
    color: colors.textMuted,
    marginBottom: 16,
    lineHeight: 20,
  },
  reportInput: {
    borderWidth: 1,
    borderColor: '#EEEEEE',
    borderRadius: 12,
    padding: 12,
    fontSize: 14,
    color: colors.textDark,
    backgroundColor: '#FAFAFA',
    textAlignVertical: 'top',
    height: 100,
    marginBottom: 20,
  },
  submitReportBtn: {
    backgroundColor: colors.coral,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitReportText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: 'bold',
  },
});