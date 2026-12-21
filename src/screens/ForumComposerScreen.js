import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePreventRemove } from '@react-navigation/native';
import { auth } from '../config/firebase';
import { isBanned } from '../domain/forumModeration';
import { studentApi, studentApiRequest } from '../services/studentApi';
import { StudioScreen, StudioButton, StudioLink, studioStyles } from '../components/StudioScreen';

const TERMS_KEY = 'forum_terms_accepted:v1';

export default function ForumComposerScreen({ navigation, route }) {
  const editing = route?.params?.post || null;
  const [title, setTitle] = useState(editing?.title || '');
  const [body, setBody] = useState(editing?.preview || '');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [published, setPublished] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(Boolean(editing));
  const inFlight = useRef(false);

  const dirty = editing
    ? title.trim() !== (editing.title || '').trim() || body.trim() !== (editing.preview || '').trim()
    : Boolean(title.trim() || body.trim());

  useEffect(() => {
    if (editing) return;
    AsyncStorage.getItem(TERMS_KEY).then(value => {
      if (value === '1') setTermsAccepted(true);
    }).catch(() => {});
  }, [editing]);

  usePreventRemove(!published && dirty, ({ data }) => {
    if (inFlight.current) return;
    Alert.alert('Discard this draft?', 'Your unsent changes will be cleared.', [
      { text: 'Keep writing', style: 'cancel' },
      { text: 'Discard draft', style: 'destructive', onPress: () => navigation.dispatch(data.action) },
    ]);
  });

  useEffect(() => { if (published) navigation.goBack(); }, [published, navigation]);

  async function publish() {
    if (inFlight.current) return;
    const user = auth.currentUser;
    const subject = title.trim();
    const content = body.trim();
    if (!subject || !content) { setError('Enter a title and a message.'); return; }
    if (!user) { setError('Sign in again before posting.'); return; }
    if (!termsAccepted) { setError('Accept the community guidelines and educational disclaimer before posting.'); return; }
    if (isBanned(subject + ' ' + content)) {
      setError('Please revise the language in your post before submitting.');
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError('');
    try {
      await AsyncStorage.setItem(TERMS_KEY, '1').catch(() => {});
      if (editing?.id) {
        await studentApiRequest('/forum/posts/' + encodeURIComponent(editing.id), 'PUT', { title: subject, body: content });
      } else {
        await studentApi('/forum/posts', { title: subject, body: content });
      }
      setPublished(true);
    } catch (failure) {
      setError(failure.message || 'Could not publish your post. Your draft is still here.');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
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
          <StudioButton
            title={termsAccepted ? 'Terms & disclaimer accepted' : 'I agree to the Terms & Disclaimer'}
            secondary
            disabled={sending}
            onPress={() => setTermsAccepted(v => !v)}
          />
          <StudioLink title="Read Privacy Policy & Terms" onPress={() => navigation.navigate('Legal')}/>
        </View>}
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={studioStyles.error}>{error}</Text>}
        <StudioButton title={sending ? (editing ? 'Saving…' : 'Publishing…') : (editing ? 'Save changes' : 'Publish post')} onPress={publish} disabled={sending || published}/>
      </View>
    </StudioScreen>
  </KeyboardAvoidingView>;
}
