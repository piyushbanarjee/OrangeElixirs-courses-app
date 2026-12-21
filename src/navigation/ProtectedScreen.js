import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, View } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { isSessionUnlocked, lockSession } from '../security/session';
import { colors } from '../theme/colors';

const BACKGROUND_LOCK_MS = 60000;

export function protectScreen(Screen) {
  return function ProtectedScreen(props) {
    const [allowed, setAllowed] = useState(false);
    const leftAt = useRef(0);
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
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'background') {
          leftAt.current = Date.now();
        } else if (state === 'active') {
          const elapsed = leftAt.current ? Date.now() - leftAt.current : 0;
          leftAt.current = 0;
          if (elapsed > BACKGROUND_LOCK_MS && auth.currentUser) {
            lockSession();
            redirect('PinLogin');
          }
        }
      });
      return () => { active = false; stopAuth(); sub.remove(); };
    }, [props.navigation]);
    if (!allowed) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator color={colors.primary} /></View>;
    return <Screen {...props} />;
  };
}
