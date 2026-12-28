import { app } from './firebase';

const rawBase = process.env.EXPO_PUBLIC_CONTENT_URL
  ? process.env.EXPO_PUBLIC_CONTENT_URL.replace(/\/$/, '')
  : `https://asia-south1-${app.options.projectId || 'orange-elixirs'}.cloudfunctions.net/publicContent`;

export const PUBLIC_BUNDLE_URL = process.env.EXPO_PUBLIC_CONTENT_URL
  ? `${rawBase}/bundle.json`
  : rawBase;

export const PUBLIC_COURSE_URL = `${rawBase}/public/course`;
