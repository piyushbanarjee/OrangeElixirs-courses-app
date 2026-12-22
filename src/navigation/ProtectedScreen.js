import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { isSessionUnlocked, lockSession } from '../security/session';
import { colors } from '../theme/colors';

const BACKGROUND_LOCK_MS = 60000;

export function protectScreen(Screen) {
  return function ProtectedScreen(props) {
    const [allowed, setAllowed] = useState(() => Boolean(auth.currentUser && isSessionUnlocked()));
    const [obscured, setObscured] = useState(() => (AppState.currentState || 'active') !== 'active');
    const leftAt = useRef(0);

    useEffect(() => {
      let active = true;
      const resetTo = name => {
        if (!active) return;
        setAllowed(false);
        props.navigation.reset({ index: 0, routes: [{ name }] });
      };
      const syncAccess = () => {
        if (!active) return;
        if (!auth.currentUser) {
          lockSession();
          resetTo('SignUp');
          return;
        }
        if (!isSessionUnlocked()) {
          setAllowed(false);
          if (props.navigation.isFocused()) {
            props.navigation.navigate('PinLogin', { resume: true });
          }
          return;
        }
        setAllowed(true);
      };

      const stopAuth = onAuthStateChanged(auth, user => {
        if (!active) return;
        if (!user) {
          lockSession();
          resetTo('SignUp');
          return;
        }
        if (!isSessionUnlocked()) {
          resetTo('PinLogin');
          return;
        }
        setAllowed(true);
      });

      const stopFocus = props.navigation.addListener('focus', syncAccess);

      const sub = AppState.addEventListener('change', state => {
        if (!active) return;
        setObscured(state !== 'active');
        if (state === 'background') {
          leftAt.current = Date.now();
        } else if (state === 'active') {
          const elapsed = leftAt.current ? Date.now() - leftAt.current : 0;
          leftAt.current = 0;
          if (elapsed > BACKGROUND_LOCK_MS && auth.currentUser) {
            lockSession();
            setAllowed(false);
            if (props.navigation.isFocused()) {
              props.navigation.navigate('PinLogin', { resume: true });
            }
          }
        }
      });

      return () => {
        active = false;
        stopAuth();
        stopFocus();
        sub.remove();
      };
    }, [props.navigation]);

    if (!allowed) {
      return (
        <View style={styles.loader}>
          <ActivityIndicator color={colors.primary}/>
        </View>
      );
    }

    return (
      <View style={styles.container}>
        <Screen {...props}/>
        {obscured && <View pointerEvents="auto" style={styles.privacyCover}/>}
      </View>
    );
  };
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { flex: 1, justifyContent: 'center', backgroundColor: colors.background },
  privacyCover: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, zIndex: 999 },
});
