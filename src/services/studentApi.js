import { auth, app, getAppCheckToken } from '../config/firebase';

export async function studentApiRequest(path, method = 'GET', body, extraHeaders = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in again.');
  const base = process.env.EXPO_PUBLIC_STUDENT_API_URL || `https://asia-south1-${app.options.projectId}.cloudfunctions.net/studentApi`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const [token, appCheckToken] = await Promise.all([user.getIdToken(), getAppCheckToken()]);
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(appCheckToken ? { 'X-Firebase-AppCheck': appCheckToken } : {}),
        'Content-Type': 'application/json',
        ...extraHeaders,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: controller.signal,
    });
    if (response.status === 304) return { notModified: true, etag: response.headers.get('etag') || null };
    if (!response.headers.get('content-type')?.includes('application/json')) {
      const error = new Error('The learning service is not connected yet. Please try again later.');
      error.status = response.status;
      throw error;
    }
    const data = await response.json();
    if (!response.ok) { const error = new Error(data.error || 'Could not complete this request.'); error.status = response.status; throw error; }
    if (auth.currentUser?.uid !== user.uid) throw new Error('Your account changed. Please open this page again.');
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw new Error('The request took too long. Please check your connection and retry.');
    throw error;
  } finally { clearTimeout(timer); }
}

export function studentApi(path, body, extraHeaders) {
  return studentApiRequest(path, body === undefined ? 'GET' : 'POST', body, extraHeaders);
}
