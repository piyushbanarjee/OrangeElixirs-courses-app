import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { auth } from '../config/firebase';
import { validateDisplayName } from '../domain/forumModeration';
import { studentApi } from '../services/studentApi';
import { authorizePinChange } from '../security/session';
import { StudioBrand, StudioButton, StudioScreen, studioStyles } from '../components/StudioScreen';

export default function ChooseNameScreen({ navigation }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const user = auth.currentUser;
    if (!user) {
      navigation.replace('SignUp');
      return;
    }
    const check = validateDisplayName(name);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await studentApi('/account/profile', { displayName: check.name });
      await user.reload().catch(() => {});
      await user.getIdToken(true).catch(() => {});
      authorizePinChange(user.uid);
      navigation.replace('PinSetup');
    } catch (e) {
      setError(e.message || 'Could not save your name. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StudioScreen>
        <StudioBrand large/>
        <Text accessibilityRole="header" style={studioStyles.heading}>Choose your name</Text>
        <Text style={studioStyles.body}>
          This is how your posts and replies will appear in the community forum.
        </Text>
        <View style={studioStyles.card}>
          <Text style={studioStyles.label}>Display name</Text>
          <TextInput
            accessibilityLabel="Display name"
            placeholder="Your full name"
            style={studioStyles.field}
            value={name}
            onChangeText={value => { setName(value); if (error) setError(''); }}
            maxLength={60}
            autoCapitalize="words"
            editable={!busy}
          />
          {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
          <StudioButton title={busy ? 'Saving…' : 'Continue'} onPress={submit} disabled={busy}/>
        </View>
      </StudioScreen>
    </KeyboardAvoidingView>
  );
}
