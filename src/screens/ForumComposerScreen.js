import React, { useEffect, useRef, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { usePreventRemove } from '@react-navigation/native';
import { addDoc, collection } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { BANNED_WORDS } from '../domain/forumModeration';
import { StudioScreen, StudioButton, studioStyles } from '../components/StudioScreen';

export default function ForumComposerScreen({ navigation }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [published, setPublished] = useState(false);
  const inFlight = useRef(false);

  usePreventRemove(!published && Boolean(title.trim() || body.trim()), ({ data }) => {
    if (inFlight.current) return;
    Alert.alert('Discard this draft?', 'Your unsent post will be cleared.', [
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
    if (!user?.email) { setError('Sign in again before posting.'); return; }
    const words = new Set((subject + ' ' + content).toLowerCase().split(/[^a-z]+/));
    if (BANNED_WORDS.some(word => words.has(word))) {
      setError('Please revise the language in your post before submitting.');
      return;
    }
    inFlight.current = true;
    setSending(true);
    setError('');
    try {
      await addDoc(collection(db, 'forum_posts'), {
        authorUid: user.uid, authorEmail: user.email.toLowerCase(),
        username: user.displayName || 'Active Student', photoURL: user.photoURL || null,
        title: subject, preview: content, time: 'Just now',
        likes: 0, likedBy: [], comments: 0, createdAt: new Date().toISOString(),
      });
      setPublished(true);
    } catch (failure) {
      setError(failure.code === 'permission-denied'
        ? 'Posting is unavailable for this account. Your draft is still here.'
        : 'Could not publish your post. Your draft is still here.');
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <StudioScreen header>
      <Text style={studioStyles.body}>Give your discussion a clear title and include enough context for others to respond.</Text>
      <View style={studioStyles.card}>
        <Text style={studioStyles.label}>Title</Text>
        <TextInput accessibilityLabel="Post title" placeholder="What’s your question?" style={studioStyles.field}
          value={title} onChangeText={setTitle} maxLength={160} editable={!sending}/>
        <Text style={studioStyles.label}>Message</Text>
        <TextInput accessibilityLabel="Post message" placeholder="Add details" multiline textAlignVertical="top"
          style={[studioStyles.field, { minHeight: 150 }]} value={body} onChangeText={setBody}
          maxLength={6000} editable={!sending}/>
        {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={studioStyles.error}>{error}</Text>}
        <StudioButton title={sending ? 'Publishing…' : 'Publish post'} onPress={publish} disabled={sending || published}/>
      </View>
    </StudioScreen>
  </KeyboardAvoidingView>;
}
