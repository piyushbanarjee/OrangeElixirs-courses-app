import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import { auth } from '../config/firebase';
import { isBanned } from '../domain/forumModeration';
import { studentApi, studentApiRequest } from '../services/studentApi';
import { triggerSelectionHaptic, triggerSuccessHaptic } from '../utils/haptics';
import { StudioScreen, StudioButton, StudioLink, studio, studioStyles } from '../components/StudioScreen';
import { colors } from '../theme/colors';

export default function ForumComposerScreen({ navigation, route }) {
  const editing = route?.params?.post || null;
  const [title, setTitle] = useState(editing?.title || '');
  const [body, setBody] = useState(editing?.preview || '');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [published, setPublished] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(Boolean(editing));
  const [loadingTerms, setLoadingTerms] = useState(!editing);
  const inFlight = useRef(false);

  const dirty = editing
    ? title.trim() !== (editing.title || '').trim() || body.trim() !== (editing.preview || '').trim()
    : Boolean(title.trim() || body.trim());

  useEffect(() => {
    if (editing) return;
    let active = true;
    studentApiRequest('/account/profile', 'GET')
      .then(profile => {
        if (active && profile?.termsAcceptedAt) setAcceptedTerms(true);
      })
      .catch(() => {})
      .finally(() => { if (active) setLoadingTerms(false); });
    return () => { active = false; };
  }, [editing]);

  usePreventRemove(!published && dirty, ({ data }) => {
    if (inFlight.current) return;
    Alert.alert('Discard this draft?', 'Your unsent changes will be cleared.', [
      { text: 'Keep writing', style: 'cancel' },
      { text: 'Discard draft', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  useEffect(() => { if (published) navigation.goBack(); }, [published, navigation]);

  async function toggleTerms() {
    if (sending) return;
    const next = !acceptedTerms;
    triggerSelectionHaptic();
    setAcceptedTerms(next);
    if (next) {
      await studentApi('/account/profile', { acceptTerms: true }).catch(() => {});
    }
  }

  async function publish() {
    if (inFlight.current) return;
    const user = auth.currentUser;
    const subject = title.trim();
    const content = body.trim();
    if (!subject || !content) { setError('Enter a title and a message.'); return; }
    if (!user) { setError('Sign in again before posting.'); return; }
    if (!acceptedTerms) { setError('Accept the community guidelines and educational disclaimer before posting.'); return; }
    if (isBanned(subject + ' ' + content)) {
      setError('Please revise the language in your post before submitting.');
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError('');
    try {
      if (editing?.id) {
        await studentApiRequest('/forum/posts/' + encodeURIComponent(editing.id), 'PUT', { title: subject, body: content });
      } else {
        await studentApi('/forum/posts', { title: subject, body: content, termsAccepted: true });
      }
      triggerSuccessHaptic();
      setPublished(true);
    } catch (failure) {
      setError(failure.message || 'Could not publish your post. Your draft is still here.');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={Platform.OS === 'ios' ? 60 : 0}>
    <StudioScreen header>
      <Text style={studioStyles.body}>
        {editing ? 'Update your discussion title or details.' : 'Give your discussion a clear title and include enough context for others to respond.'}
      </Text>
      <View style={studioStyles.card}>
        <Text style={studioStyles.label}>Title</Text>
        <TextInput accessibilityLabel="Post title" placeholder="What’s your question?" style={studioStyles.field}
          value={title} onChangeText={setTitle} maxLength={160} editable={!sending}/>
        <Text style={studioStyles.label}>Message</Text>
        <TextInput accessibilityLabel="Post message" placeholder="Add details" multiline textAlignVertical="top"
          style={[studioStyles.field, { minHeight: 150 }]} value={body} onChangeText={setBody}
          maxLength={6000} editable={!sending}/>
        {!editing && <View style={{ gap: 8 }}>
          <Text style={studioStyles.body}>
            Community posts are for general market education only, not investment advice.
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: acceptedTerms, disabled: sending || loadingTerms }}
            accessibilityLabel="I agree to the Terms and Disclaimer"
            disabled={sending || loadingTerms}
            onPress={toggleTerms}
            style={styles.checkboxRow}
          >
            <View style={[styles.checkboxBox, acceptedTerms && styles.checkboxChecked]}>
              {acceptedTerms && <Ionicons name="checkmark" size={16} color="#fff"/>}
            </View>
            <Text style={styles.checkboxLabel}>
              {acceptedTerms ? 'Terms & disclaimer accepted' : 'I agree to the Terms & Disclaimer'}
            </Text>
          </Pressable>
          <StudioLink title="Read Privacy Policy & Terms" onPress={() => navigation.navigate('Legal')}/>
        </View>}
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={studioStyles.error}>{error}</Text>}
        <StudioButton title={sending ? (editing ? 'Saving…' : 'Publishing…') : (editing ? 'Save changes' : 'Publish post')} onPress={publish} disabled={sending || published}/>
      </View>
    </StudioScreen>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: studio.line,
    backgroundColor: '#fff',
  },
  checkboxBox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: studio.orange,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  checkboxChecked: {
    backgroundColor: studio.orange,
    borderColor: studio.orange,
  },
  checkboxLabel: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.textDark,
  },
});
