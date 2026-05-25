import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  SafeAreaView,
  Modal,
  Image,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { collection, getDocs, addDoc, query, orderBy } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth, db } from '../config/firebase';
import { colors } from '../theme/colors';

const INITIAL_POSTS = [
  {
    id: '1',
    username: 'Ananya Sharma',
    photoURL: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=150&q=80',
    time: '2 hours ago',
    title: 'Best financial habits for teens',
    preview: 'I have started separating my allowance into saving, spending, and investing buckets. The habit change is amazing...',
    likes: 24,
    comments: 8,
    isPremiumUser: false,
  },
  {
    id: '2',
    username: 'Kabir Mehta',
    photoURL: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
    time: '5 hours ago',
    title: 'Understanding stock basics',
    preview: 'Just wanted to share how I analyze stocks. I look at companies I actually use like Apple, Google, or Netflix...',
    likes: 56,
    comments: 12,
    isPremiumUser: true,
  },
  {
    id: '3',
    username: 'Rohan Das',
    photoURL: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&q=80',
    time: '1 day ago',
    title: 'What is compound interest?',
    preview: 'Einstein called it the eighth wonder of the world. Here is a simple explanation of how compound interest works for beginners...',
    likes: 18,
    comments: 34,
    isPremiumUser: false,
  },
];

// Inappropriate or toxic words filter list (Requirement 11)
const BANNED_WORDS = ['bitch', 'fuck', 'sex','pimp', 'whore', 'bdsm','porn','pornography','piss','ass','shit', 'rape', 'chutiya','chod','chud','gaand','bhosdi','kutta','randi'];

export default function ForumScreen() {
  const [posts, setPosts] = useState(INITIAL_POSTS);
  const [search, setSearch] = useState('');
  const [modalVisible, setModalVisible] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [isSubscribed, setIsSubscribed] = useState(false);

  const currentUser = auth.currentUser;
  const authorName = currentUser?.displayName || 'Active Student';
  const authorPhoto = currentUser?.photoURL || null;

  const filteredPosts = posts.filter(post =>
    post.title.toLowerCase().includes(search.toLowerCase()) ||
    post.username.toLowerCase().includes(search.toLowerCase())
  );

  useEffect(() => {
    loadPosts();
  }, []);

  const loadPosts = async () => {
    // 1. Immediately load posts from local storage so the student sees content instantly
    try {
      const localData = await AsyncStorage.getItem('local_forum_posts');
      if (localData) {
        setPosts(JSON.parse(localData));
      } else {
        setPosts(INITIAL_POSTS);
        await AsyncStorage.setItem('local_forum_posts', JSON.stringify(INITIAL_POSTS));
      }
    } catch (error) {
      console.log('AsyncStorage initial load error:', error);
    }
    
    // Stop the loading indicator immediately so the screen is interactive
    setLoading(false);

    // Also load subscription status
    try {
      const subStatus = await AsyncStorage.getItem('user_subscribed');
      setIsSubscribed(subStatus === 'true');
    } catch (err) {
      console.log('Error reading subscription in forum:', err);
    }

    // 2. Query Firestore in the background with a strict 3-second timeout
    try {
      const q = query(collection(db, 'forum_posts'), orderBy('id', 'desc'));
      
      const fetchPromise = getDocs(q);
      const timeoutPromise = new Promise((_, reject) => 
        setTimeout(() => reject(new Error('Firestore connection timeout')), 3000)
      );

      // Race the network request against our 3-second timeout
      const querySnapshot = await Promise.race([fetchPromise, timeoutPromise]);
      
      if (!querySnapshot.empty) {
        const cloudPosts = [];
        querySnapshot.forEach((doc) => {
          cloudPosts.push({ id: doc.id, ...doc.data() });
        });
        setPosts(cloudPosts);
        // Backup the synced posts locally
        await AsyncStorage.setItem('local_forum_posts', JSON.stringify(cloudPosts));
      }
    } catch (error) {
      console.log('Firestore background sync bypassed (expected if offline or console DB not set up yet):', error.message);
    }
  };

  const handleCreatePost = async () => {
    if (!newTitle.trim() || !newContent.trim()) {
      Alert.alert('Empty Fields', 'Please enter both a title and details for your question.');
      return;
    }

    // Safety Filter / Moderation check (Requirement 11)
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

    const newPost = {
      username: authorName,
      photoURL: authorPhoto,
      time: 'Just now',
      title: newTitle.trim(),
      preview: newContent.trim(),
      likes: 0,
      comments: 0,
      isPremiumUser: isSubscribed,
    };

    setLoading(true);
    let postsUpdated = false;

    // 1. Try saving to Firestore Cloud Database
    try {
      const docRef = await addDoc(collection(db, 'forum_posts'), {
        ...newPost,
        id: Date.now().toString(), // Keep an id for fallback sorting
      });
      
      if (docRef.id) {
        postsUpdated = true;
        await loadPosts();
      }
    } catch (error) {
      console.log('Could not post to Firestore (expected if rules/DB not active), saving locally:', error);
    }

    // 2. Local fallback if Firestore is not set up
    if (!postsUpdated) {
      try {
        const localPost = { ...newPost, id: Date.now().toString() };
        const updatedPosts = [localPost, ...posts];
        setPosts(updatedPosts);
        await AsyncStorage.setItem('local_forum_posts', JSON.stringify(updatedPosts));
      } catch (error) {
        console.error('Error saving post locally:', error);
      }
    }

    setLoading(false);
    setNewTitle('');
    setNewContent('');
    setModalVisible(false);
    
    Alert.alert('Post Published!', 'Your educational discussion is now live for all students to learn from.');
  };

  const renderPost = ({ item }) => (
    <TouchableOpacity style={styles.card} activeOpacity={0.95}>
      <View style={styles.cardAccent} />
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <View style={styles.userInfo}>
            {item.photoURL ? (
              <Image source={{ uri: item.photoURL }} style={styles.avatarImage} />
            ) : (
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {item.username[0]?.toUpperCase()}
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
              </View>
              <Text style={styles.time}>{item.time}</Text>
            </View>
          </View>
          <View style={styles.freeBadge}>
            <Text style={styles.freeBadgeText}>FREE ACCESS</Text>
          </View>
        </View>
        <Text style={styles.postTitle}>{item.title}</Text>
        <Text style={styles.postPreview}>{item.preview}</Text>
        <View style={styles.postFooter}>
          <Text style={styles.footerItem}>♥ {item.likes}</Text>
          <Text style={styles.footerItem}>💬 {item.comments}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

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
          <Text style={styles.loadingText}>Syncing Discussions...</Text>
        </View>
      ) : (
        <FlatList
          data={filteredPosts}
          keyExtractor={item => item.id}
          renderItem={renderPost}
          contentContainerStyle={styles.list}
          showsVerticalScrollIndicator={false}
          onRefresh={loadPosts}
          refreshing={loading}
        />
      )}

      {/* Floating + Button */}
      <TouchableOpacity 
        style={styles.fab} 
        onPress={() => setModalVisible(true)}
        activeOpacity={0.8}
      >
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>

      {/* Creation Modal */}
      <Modal
        animationType="slide"
        transparent={true}
        visible={modalVisible}
        onRequestClose={() => setModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={styles.modalContent}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Ask a Question</Text>
              <TouchableOpacity onPress={() => setModalVisible(false)}>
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
            />

            <TextInput
              style={styles.contentInput}
              placeholder="Explain what you want to learn or discuss..."
              placeholderTextColor={colors.textMuted}
              value={newContent}
              onChangeText={setNewContent}
              multiline={true}
              numberOfLines={6}
            />

            {/* Publish Button */}
            <TouchableOpacity 
              style={styles.publishButton}
              onPress={handleCreatePost}
              activeOpacity={0.8}
            >
              <Text style={styles.publishButtonText}>Publish Question</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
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
  freeBadge: {
    backgroundColor: colors.peach,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 20,
  },
  freeBadgeText: {
    fontSize: 10,
    color: colors.primary,
    fontWeight: '700',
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
});