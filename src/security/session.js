import { auth } from '../config/firebase';

let unlockedUid = null;
let pinChangeUid = null;
let pendingNavigation = null;

export function setPendingNavigation(target) {
  pendingNavigation = target || null;
}

export function consumePendingNavigation() {
  const next = pendingNavigation;
  pendingNavigation = null;
  return next;
}

export function unlockSession(uid) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('Please sign in again.');
  unlockedUid = uid;
}

export function isSessionUnlocked() {
  return Boolean(auth.currentUser && unlockedUid === auth.currentUser.uid);
}

export function lockSession() {
  unlockedUid = null;
  pinChangeUid = null;
}

export function authorizePinChange(uid) {
  if (!uid || auth.currentUser?.uid !== uid) throw new Error('Please sign in again.');
  pinChangeUid = uid;
}

export function canChangePin(uid) {
  return Boolean(uid && auth.currentUser?.uid === uid && pinChangeUid === uid);
}

export function finishPinChange() { pinChangeUid = null; }
