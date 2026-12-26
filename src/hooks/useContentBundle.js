import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../config/firebase';
import { studentApi } from '../services/studentApi';

const CACHE_KEY = 'content_bundle_cache:v1';
const ETAG_KEY = 'content_bundle_etag:v1';
const SEEN_ANNOUNCEMENTS_PREFIX = 'seen_announcements:';

export const DEFAULT_CONTENT_BUNDLE = {
  content: {
    home: {
      title: 'Orange Elixirs',
      body: 'Structured market education chapters for focused personal study.',
    },
    about: {
      title: 'What you will learn',
      body: '• Core investing and market structure fundamentals\n• Reading financial concepts step by step\n• Practical risk awareness for independent study',
    },
    faq: {
      title: 'Frequently asked questions',
      body: 'Access is granted through a monthly auto-renewing subscription managed in Google Play or the App Store. You can cancel anytime from your store account settings.',
    },
    contact: {
      title: 'Help & Educator',
      body: 'Orange Elixirs Educator · For account or billing help, use Contact support in Settings.',
    },
    config: {
      title: 'Course info',
      body: 'Educational content only — not investment advice.',
    },
  },
  announcements: [],
  legal: {},
};

export function useContentBundle() {
  const [bundle, setBundle] = useState(DEFAULT_CONTENT_BUNDLE);
  const [loading, setLoading] = useState(true);
  const [unreadAnnouncements, setUnreadAnnouncements] = useState(0);

  const computeUnread = useCallback(async announcements => {
    const uid = auth.currentUser?.uid;
    if (!uid || !Array.isArray(announcements) || !announcements.length) {
      setUnreadAnnouncements(0);
      return;
    }
    try {
      const raw = await AsyncStorage.getItem(`${SEEN_ANNOUNCEMENTS_PREFIX}${uid}`);
      const seen = new Set(raw ? JSON.parse(raw) : []);
      setUnreadAnnouncements(announcements.filter(item => item?.id && !seen.has(item.id)).length);
    } catch {
      setUnreadAnnouncements(announcements.length);
    }
  }, []);

  const markAnnouncementsRead = useCallback(async (ids = []) => {
    const uid = auth.currentUser?.uid;
    if (!uid || !ids.length) return;
    try {
      const raw = await AsyncStorage.getItem(`${SEEN_ANNOUNCEMENTS_PREFIX}${uid}`);
      const seen = new Set(raw ? JSON.parse(raw) : []);
      ids.forEach(id => seen.add(id));
      await AsyncStorage.setItem(`${SEEN_ANNOUNCEMENTS_PREFIX}${uid}`, JSON.stringify([...seen].slice(-100)));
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
        const parsed = JSON.parse(cachedRaw);
        const merged = {
          content: { ...DEFAULT_CONTENT_BUNDLE.content, ...(parsed.content || {}) },
          announcements: Array.isArray(parsed.announcements) ? parsed.announcements : [],
          legal: parsed.legal || {},
        };
        setBundle(merged);
        computeUnread(merged.announcements);
      }
      if (!auth.currentUser) {
        setLoading(false);
        return;
      }
      const next = await studentApi('/content/bundle', undefined, etag ? { 'If-None-Match': etag } : undefined).catch(() => null);
      if (next && typeof next === 'object' && next.content) {
        const merged = {
          content: { ...DEFAULT_CONTENT_BUNDLE.content, ...(next.content || {}) },
          announcements: Array.isArray(next.announcements) ? next.announcements : [],
          legal: next.legal || {},
        };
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
