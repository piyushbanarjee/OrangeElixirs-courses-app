import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../../theme/colors';

export default function ForumFilterBar({ search, onChangeSearch }) {
  return (
    <View style={styles.searchContainer}>
      <Ionicons name="search" size={18} color={colors.textMuted}/>
      <TextInput
        style={styles.searchInput}
        accessibilityLabel="Search discussions or members"
        returnKeyType="search"
        placeholder="Search discussions or members"
        placeholderTextColor={colors.textMuted}
        value={search}
        onChangeText={onChangeSearch}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgCard,
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 14,
    height: 46,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    fontSize: 16,
    color: colors.textDark,
  },
});
