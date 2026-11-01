import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { isSessionUnlocked, lockSession } from '../security/session';
import { colors } from '../theme/colors';

export function protectScreen(Screen) {
  return function ProtectedScreen(props) {
    const [allowed, setAllowed] = useState(false);
    useEffect(() => {
      let active = true;
      const redirect = (name) => {
        if (!active) return;
        setAllowed(false);
        props.navigation.reset({ index: 0, routes: [{ name }] });
      };
      const stopAuth = onAuthStateChanged(auth, (user) => {
        setAllowed(false);
        if (!user) { lockSession(); redirect('SignUp'); return; }
        if (!isSessionUnlocked()) { redirect('PinLogin'); return; }
        setAllowed(true);
      });
      return () => { active = false; stopAuth(); };
    }, [props.navigation]);
    if (!allowed) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.primary} /></View>;
    return <Screen {...props} />;
  };
}
