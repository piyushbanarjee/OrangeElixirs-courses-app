import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth, app } from '../config/firebase';
import { studentApi } from '../services/studentApi';

const CACHE_KEY = 'content_bundle_cache:v1';
const ETAG_KEY = 'content_bundle_etag:v1';
const LAST_SEEN_KEY = 'updates_last_seen_at:v1';
const PUBLIC_BUNDLE_URL = process.env.EXPO_PUBLIC_CONTENT_URL
  ? `${process.env.EXPO_PUBLIC_CONTENT_URL.replace(/\/$/, '')}/bundle.json`
  : `https://asia-south1-${app.options.projectId || 'orange-elixirs'}.cloudfunctions.net/publicContent`;

export const DEFAULT_CONTENT_BUNDLE = {
  content: {
    home: {
      title: 'Orange Elixirs',
      body: 'Structured market education chapters for focused personal study.',
    },
    about: {
      title: "What you'll learn",
      body: '• Core investing and market structure fundamentals\n• Step-by-step financial concepts\n• Practical risk awareness for independent study',
    },
    faq: {
      title: 'FAQ',
      body: 'Paid chapters unlock through a monthly auto-renewing subscription managed in Google Play or the App Store.',
    },
    contact: {
      title: 'Educator',
      body: 'Orange Elixirs Educator',
    },
    config: {
      title: 'Course info',
      body: 'Educational content only.',
    },
  },
  announcements: [],
  legal: {},
};

function mergeBundle(raw) {
  return {
    content: { ...DEFAULT_CONTENT_BUNDLE.content, ...(raw?.content || {}) },
    announcements: Array.isArray(raw?.announcements) ? raw.announcements : [],
    legal: raw?.legal && typeof raw.legal === 'object' ? raw.legal : {},
  };
}

export function useContentBundle() {
  const [bundle, setBundle] = useState(DEFAULT_CONTENT_BUNDLE);
  const [loading, setLoading] = useState(true);
  const [unreadAnnouncements, setUnreadAnnouncements] = useState(0);

  const computeUnread = useCallback(async announcements => {
    if (!Array.isArray(announcements) || !announcements.length) {
      setUnreadAnnouncements(0);
      return;
    }
    try {
      const lastSeen = await AsyncStorage.getItem(LAST_SEEN_KEY);
      const lastSeenMs = lastSeen ? Date.parse(lastSeen) : 0;
      const count = announcements.filter(item => {
        const ts = Date.parse(item?.publishedAt || item?.createdAt || '');
        return Number.isFinite(ts) && ts > lastSeenMs;
      }).length;
      setUnreadAnnouncements(count);
    } catch {
      setUnreadAnnouncements(announcements.length);
    }
  }, []);

  const markAnnouncementsRead = useCallback(async () => {
    try {
      await AsyncStorage.setItem(LAST_SEEN_KEY, new Date().toISOString());
      setUnreadAnnouncements(0);
    } catch {
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [cachedRaw, etag] = await Promise.all([
        AsyncStorage.getItem(CACHE_KEY).catch(() => null),
        AsyncStorage.getItem(ETAG_KEY).catch(() => null),
      ]);
      if (cachedRaw) {
        const merged = mergeBundle(JSON.parse(cachedRaw));
        setBundle(merged);
        computeUnread(merged.announcements);
      }

      if (auth.currentUser) {
        const next = await studentApi('/content/bundle', undefined, etag ? { 'If-None-Match': etag } : undefined).catch(() => null);
        if (next && !next.notModified && next.content) {
          const merged = mergeBundle(next);
          setBundle(merged);
          await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(merged)).catch(() => {});
          computeUnread(merged.announcements);
          return;
        }
      }

      const res = await fetch(PUBLIC_BUNDLE_URL).catch(() => null);
      if (res?.ok) {
        const data = await res.json();
        const merged = mergeBundle(data);
        setBundle(merged);
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(merged)).catch(() => {});
        computeUnread(merged.announcements);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  }, [computeUnread]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { bundle, loading, unreadAnnouncements, markAnnouncementsRead, refresh };
}
