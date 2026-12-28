import { app, getAppCheckToken } from '../config/firebase';
import { studentApi } from './studentApi';

const PUBLIC_SUPPORT_URL = (
  process.env.EXPO_PUBLIC_PUBLIC_SUPPORT_URL ||
  `https://asia-south1-${app.options.projectId || 'orange-elixirs'}.cloudfunctions.net/publicSupportApi`
).replace(/\/$/, '');

async function publicSupportPost(path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const appCheckToken = await getAppCheckToken();
    const response = await fetch(`${PUBLIC_SUPPORT_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(appCheckToken ? { 'X-Firebase-AppCheck': appCheckToken } : {}),
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'Could not complete your support request.');
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error('The request took too long. Please check your connection and retry.');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export const SUPPORT_CATEGORIES = [
  { key: 'billing', label: 'Billing' },
  { key: 'access', label: 'Course access' },
  { key: 'content', label: 'Content' },
  { key: 'account', label: 'Account' },
  { key: 'grievance', label: 'Grievance' },
  { key: 'other', label: 'Other' },
];

export const getSupportUnreadCount = () => studentApi('/support/unread-count');
export const listUserTickets = () => studentApi('/support/tickets');
export const getUserTicketThread = ticketId => studentApi(`/support/tickets/${encodeURIComponent(ticketId)}`);
export const createUserTicket = payload => studentApi('/support/tickets', payload);
export const replyUserTicket = (ticketId, body) => studentApi(`/support/tickets/${encodeURIComponent(ticketId)}/reply`, { body });

export const createGuestTicket = payload => publicSupportPost('/tickets', payload);
export const lookupGuestTicket = (ticketNumber, accessCode) => publicSupportPost('/tickets/lookup', { ticketNumber, accessCode });
export const replyGuestTicket = (ticketNumber, accessCode, body) => publicSupportPost('/tickets/reply', { ticketNumber, accessCode, body });
