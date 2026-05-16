import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  SafeAreaView,
} from 'react-native';
import { colors } from '../theme/colors';

const DUMMY_POSTS = [
  {
    id: '1',
    username: '@morning_glow',
    time: '2 hours ago',
    title: 'Best stocks to watch this week',
    preview: 'I have been tracking these three stocks and the patterns are looking very interesting...',
    likes: 24,
    comments: 8,
  },
  {
    id: '2',
    username: '@zen_trader',
    time: '5 hours ago',
    title: 'Understanding support and resistance',
    preview: 'Just wanted to share how I use support and resistance levels in my daily trading...',
    likes: 56,
    comments: 12,
  },
  {
    id: '3',
    username: '@stillness_seeker',
    time: '1 day ago',
    title: 'Momentum vs Value investing',
    preview: 'I find that when markets are volatile, switching between momentum and value strategies...',
    likes: 18,
    comments: 34,
  },
  {
    id: '4',
    username: '@market_mind',
    time: '2 days ago',
    title: 'How I manage trading psychology',
    preview: 'The hardest part of trading is not the analysis, it is managing your emotions when...',
    likes: 42,
    comments: 19,
  },
];

export default function ForumScreen() {
  const [search, setSearch] = useState('');

  const filteredPosts = DUMMY_POSTS.filter(post =>
    post.title.toLowerCase().includes(search.toLowerCase())
  );

  const renderPost = ({ item }) => (
    <TouchableOpacity style={styles.card}>
      <View style={styles.cardAccent} />
      <View style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <View style={styles.userInfo}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>
                {item.username[1].toUpperCase()}
              </Text>
            </View>
            <View>
              <Text style={styles.username}>{item.username}</Text>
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
        <Text style={styles.headerTitle}>Forum</Text>
      </View>

      {/* Search */}
      <View style={styles.searchContainer}>
        <Text style={styles.searchIcon}>🔍</Text>
        <TextInput
          style={styles.searchInput}
          placeholder="Search discussions..."
          placeholderTextColor={colors.textMuted}
          value={search}
          onChangeText={setSearch}
        />
      </View>

      {/* Posts */}
      <FlatList
        data={filteredPosts}
        keyExtractor={item => item.id}
        renderItem={renderPost}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
      />

      {/* Floating + Button */}
      <TouchableOpacity style={styles.fab}>
        <Text style={styles.fabText}>+</Text>
      </TouchableOpacity>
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
    fontSize: 32,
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
    gap: 8,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.peach,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.primary,
    fontWeight: 'bold',
    fontSize: 14,
  },
  username: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textDark,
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
    bottom: 90,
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
});