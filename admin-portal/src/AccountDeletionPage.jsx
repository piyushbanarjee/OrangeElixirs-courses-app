import React, { useState } from 'react';
import { GoogleAuthProvider, OAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import { auth } from './firebase';

export default function AccountDeletionPage() {
  const [account, setAccount] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [deleted, setDeleted] = useState(false);

  const run = async operation => {
    setBusy(true);
    setMessage('');
    try { await operation(); }
    catch (error) { setMessage(error.message || 'Please try again.'); }
    finally { setBusy(false); }
  };
  async function accountAction(user, action, body) {
    const token = await user.getIdToken();
    const response = await fetch('/account-api/account/' + action, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Could not complete this request.');
    return data;
  }
  const signIn = provider => run(async () => {
    const result = await signInWithPopup(auth, provider);
    try {
      const status = await accountAction(result.user, 'session', {});
      setAccount(result.user);
      if (status.deletionCancelled) setMessage('Deletion canceled. Your account is active again.');
    } catch (error) {
      await signOut(auth).catch(() => {});
      throw error;
    }
  });
  const remove = () => {
    if (!window.confirm('Schedule your Orange Elixirs account for deletion after 30 days? Signing back in before then cancels it.')) return;
    run(async () => {
      if (auth.currentUser?.uid !== account.uid) throw new Error('Sign in again to continue.');
      const data = await accountAction(account, 'deletion-request', { confirm: true });
      setDeleted(true);
      setMessage('Deletion is scheduled for ' + new Date(data.deleteAfter).toLocaleString() +
        '. Sign back in before then to cancel.');
      await signOut(auth).catch(() => {});
    });
  };

  return <main className="login">
    <section className="login-card" style={{ maxWidth: 540, margin: '48px auto' }}>
      <h1>Delete your Orange Elixirs account</h1>
      {!deleted && <p>Sign in to request deletion. Your account and data will be deleted after 30 days unless you sign back in first.</p>}
      {!deleted && auth && <>
        <button className="secondary full" disabled={busy} onClick={() => signIn(new GoogleAuthProvider())}>Sign in with Google</button>
        <button className="secondary full" disabled={busy} onClick={() => signIn(new OAuthProvider('apple.com'))}>Sign in with Apple</button>
        {account && <><p>Signed in as {account.email || account.uid}</p>
          <button className="primary full" disabled={busy} onClick={remove}>Schedule deletion</button></>}
      </>}
      <p className="hint">Signed in with Apple? Delete your account inside the Orange Elixirs mobile app (Settings → Delete account) so your Apple Sign-In authorization token is also revoked.</p>
      {!auth && <p>Account sign-in is temporarily unavailable.</p>}
      {message && <p role="status">{message}</p>}
    </section>
  </main>;
}
