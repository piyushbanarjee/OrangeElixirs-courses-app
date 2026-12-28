import React, { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { auth } from '../config/firebase';
import { StudioButton, StudioScreen, studio, studioStyles } from '../components/StudioScreen';
import {
  SUPPORT_CATEGORIES,
  createGuestTicket,
  createUserTicket,
  getUserTicketThread,
  listUserTickets,
  lookupGuestTicket,
  replyGuestTicket,
  replyUserTicket,
} from '../services/supportApi';
import { colors } from '../theme/colors';

const STATUS_LABEL = {
  open: 'Open',
  awaiting_user: 'Reply from support',
  resolved: 'Resolved',
};

export function SupportRequestsScreen({ navigation }) {
  const uid = auth.currentUser?.uid || '';
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(Boolean(uid));
  const [error, setError] = useState('');
  const [ticketNumber, setTicketNumber] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);

  const load = useCallback(async () => {
    if (!uid) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await listUserTickets();
      setItems(res.items || []);
    } catch (e) {
      setError(e.message || 'Could not load your requests.');
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleGuestLookup = async () => {
    if (lookupBusy) return;
    setError('');
    setLookupBusy(true);
    try {
      const res = await lookupGuestTicket(ticketNumber.trim(), accessCode.trim());
      navigation.navigate('SupportThread', {
        guest: true,
        ticketNumber: ticketNumber.trim().toUpperCase(),
        accessCode: accessCode.trim().toUpperCase(),
        initialTicket: res.ticket,
        initialMessages: res.messages,
      });
    } catch (e) {
      setError(e.message || 'Invalid ticket number or access code.');
    } finally {
      setLookupBusy(false);
    }
  };

  return (
    <StudioScreen header>
      <Text accessibilityRole="header" style={studioStyles.heading}>My requests</Text>
      <StudioButton title="New request" onPress={() => navigation.navigate('NewSupportRequest')}/>

      {uid ? (
        loading && !items.length ? (
          <ActivityIndicator color={colors.primary} style={{ marginTop: 16 }}/>
        ) : (
          <View style={styles.list}>
            {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
            {!items.length ? (
              <Text style={studioStyles.body}>You have not submitted any support requests yet.</Text>
            ) : (
              items.map(item => (
                <TouchableOpacity
                  key={item.id}
                  accessibilityRole="button"
                  style={[styles.ticketCard, item.unread && styles.ticketUnread]}
                  onPress={() => navigation.navigate('SupportThread', { ticketId: item.id, title: item.subject })}
                >
                  <View style={styles.rowBetween}>
                    <Text style={styles.ticketNum}>{item.ticketNumber}</Text>
                    <View style={styles.pillRow}>
                      {item.unread && <View style={styles.unreadDot}/>}
                      <Text style={styles.statusText}>{STATUS_LABEL[item.status] || item.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.subject}>{item.subject}</Text>
                  <Text style={styles.meta}>
                    {item.category} · {item.lastMessageAt ? new Date(item.lastMessageAt).toLocaleDateString() : ''}
                  </Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )
      ) : (
        <View style={studioStyles.card}>
          <Text style={studioStyles.label}>Check an existing guest request</Text>
          <Text style={studioStyles.body}>Enter the ticket number and one-time access code shown when you created your request.</Text>
          <TextInput
            accessibilityLabel="Ticket number"
            style={studioStyles.field}
            autoCapitalize="characters"
            placeholder="SUP-123ABC"
            value={ticketNumber}
            onChangeText={setTicketNumber}
          />
          <TextInput
            accessibilityLabel="Access code"
            style={studioStyles.field}
            autoCapitalize="characters"
            placeholder="Access code"
            value={accessCode}
            onChangeText={setAccessCode}
          />
          {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
          <StudioButton
            title={lookupBusy ? 'Checking…' : 'Open request'}
            secondary
            disabled={lookupBusy || !ticketNumber.trim() || !accessCode.trim()}
            onPress={handleGuestLookup}
          />
        </View>
      )}
    </StudioScreen>
  );
}

export function NewSupportRequestScreen({ navigation }) {
  const uid = auth.currentUser?.uid || '';
  const [category, setCategory] = useState('access');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [createdGuest, setCreatedGuest] = useState(null);

  const submit = async () => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      if (uid) {
        const res = await createUserTicket({ category, subject: subject.trim(), body: body.trim() });
        navigation.replace('SupportThread', {
          ticketId: res.ticket.id,
          initialTicket: res.ticket,
          initialMessages: [res.message],
        });
      } else {
        const res = await createGuestTicket({
          category,
          subject: subject.trim(),
          body: body.trim(),
          contact: contact.trim(),
        });
        setCreatedGuest(res);
      }
    } catch (e) {
      setError(e.message || 'Could not submit your request.');
    } finally {
      setBusy(false);
    }
  };

  if (createdGuest) {
    return (
      <StudioScreen header>
        <Text accessibilityRole="header" style={studioStyles.heading}>Request submitted</Text>
        <View style={studioStyles.card}>
          <Text style={studioStyles.body}>
            Save this ticket number and access code now. For your privacy, the access code is shown only once.
          </Text>
          <View style={styles.codeBox}>
            <Text style={styles.codeLabel}>Ticket number</Text>
            <Text selectable style={styles.codeValue}>{createdGuest.ticketNumber}</Text>
            <Text style={styles.codeLabel}>Access code</Text>
            <Text selectable style={styles.codeValue}>{createdGuest.accessCode}</Text>
          </View>
          <StudioButton
            title="View thread"
            onPress={() => navigation.replace('SupportThread', {
              guest: true,
              ticketNumber: createdGuest.ticketNumber,
              accessCode: createdGuest.accessCode,
              initialTicket: createdGuest.ticket,
              initialMessages: createdGuest.message ? [createdGuest.message] : [],
            })}
          />
          <StudioButton title="Done" secondary onPress={() => navigation.goBack()}/>
        </View>
      </StudioScreen>
    );
  }

  return (
    <StudioScreen header>
      <Text accessibilityRole="header" style={studioStyles.heading}>New request</Text>
      <View style={studioStyles.card}>
        <Text style={studioStyles.label}>Category</Text>
        <View style={styles.chips}>
          {SUPPORT_CATEGORIES.map(item => (
            <TouchableOpacity
              key={item.key}
              accessibilityRole="button"
              style={[styles.chip, category === item.key && styles.chipActive]}
              onPress={() => setCategory(item.key)}
            >
              <Text style={[styles.chipText, category === item.key && styles.chipTextActive]}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {!uid && (
          <>
            <Text style={studioStyles.label}>Reply email</Text>
            <TextInput
              accessibilityLabel="Reply email"
              style={studioStyles.field}
              keyboardType="email-address"
              autoCapitalize="none"
              placeholder="you@example.com"
              value={contact}
              onChangeText={setContact}
              maxLength={254}
            />
          </>
        )}

        <Text style={studioStyles.label}>Subject</Text>
        <TextInput
          accessibilityLabel="Subject"
          style={studioStyles.field}
          placeholder="Short summary of your issue"
          value={subject}
          onChangeText={setSubject}
          maxLength={120}
        />

        <Text style={studioStyles.label}>Message (plain text only)</Text>
        <TextInput
          accessibilityLabel="Message"
          style={[studioStyles.field, styles.textArea]}
          placeholder="Tell us how we can help…"
          multiline
          textAlignVertical="top"
          value={body}
          onChangeText={setBody}
          maxLength={4000}
        />

        {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
        <StudioButton
          title={busy ? 'Submitting…' : 'Submit request'}
          disabled={busy || !subject.trim() || !body.trim() || (!uid && !contact.trim())}
          onPress={submit}
        />
      </View>
    </StudioScreen>
  );
}

export function SupportThreadScreen({ route }) {
  const { ticketId, guest, ticketNumber, accessCode, initialTicket, initialMessages } = route.params || {};
  const [ticket, setTicket] = useState(initialTicket || null);
  const [messages, setMessages] = useState(initialMessages || []);
  const [loading, setLoading] = useState(!initialMessages);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const res = guest
        ? await lookupGuestTicket(ticketNumber, accessCode)
        : await getUserTicketThread(ticketId);
      setTicket(res.ticket);
      setMessages(res.messages || []);
    } catch (e) {
      setError(e.message || 'Could not load this conversation.');
    } finally {
      setLoading(false);
    }
  }, [guest, ticketNumber, accessCode, ticketId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const sendReply = async () => {
    if (busy || !reply.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = guest
        ? await replyGuestTicket(ticketNumber, accessCode, reply.trim())
        : await replyUserTicket(ticketId, reply.trim());
      setTicket(res.ticket);
      setMessages(prev => [...prev, res.message]);
      setReply('');
    } catch (e) {
      setError(e.message || 'Could not send reply.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <StudioScreen header>
      {ticket && (
        <View style={styles.threadHeader}>
          <Text style={styles.ticketNum}>{ticket.ticketNumber} · {ticket.category}</Text>
          <Text accessibilityRole="header" style={studioStyles.heading}>{ticket.subject}</Text>
          <Text style={styles.statusText}>{STATUS_LABEL[ticket.status] || ticket.status}</Text>
        </View>
      )}
      {loading && !messages.length ? (
        <ActivityIndicator color={colors.primary}/>
      ) : (
        <View style={styles.list}>
          {messages.map(msg => (
            <View key={msg.id} style={[styles.msgCard, msg.sender === 'staff' && styles.msgStaff]}>
              <View style={styles.rowBetween}>
                <View style={styles.pillRow}>
                  <Ionicons
                    name={msg.sender === 'staff' ? 'shield-checkmark-outline' : 'person-outline'}
                    size={14}
                    color={msg.sender === 'staff' ? colors.brandPrimary : colors.textSecondary}
                  />
                  <Text style={styles.senderLabel}>{msg.sender === 'staff' ? 'Support team' : 'You'}</Text>
                </View>
                <Text style={styles.meta}>{msg.createdAt ? new Date(msg.createdAt).toLocaleString() : ''}</Text>
              </View>
              <Text style={studioStyles.body}>{msg.body}</Text>
            </View>
          ))}
        </View>
      )}

      <View style={studioStyles.card}>
        <Text style={studioStyles.label}>Add a reply</Text>
        <TextInput
          accessibilityLabel="Reply"
          style={[studioStyles.field, styles.textArea]}
          placeholder="Write a plain-text reply…"
          multiline
          textAlignVertical="top"
          value={reply}
          onChangeText={setReply}
          maxLength={4000}
        />
        {!!error && <Text accessibilityRole="alert" style={studioStyles.error}>{error}</Text>}
        <StudioButton
          title={busy ? 'Sending…' : 'Send reply'}
          disabled={busy || !reply.trim()}
          onPress={sendReply}
        />
      </View>
    </StudioScreen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 12 },
  ticketCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: studio.line, borderRadius: 14, padding: 16, gap: 6 },
  ticketUnread: { borderColor: colors.brandPrimary, borderWidth: 1.5, backgroundColor: '#FFF8F3' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ticketNum: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  statusText: { fontSize: 12, fontWeight: '700', color: colors.brandPrimary },
  unreadDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.brandPrimary },
  subject: { fontSize: 15, fontWeight: '700', color: studio.ink },
  meta: { fontSize: 12, color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: studio.line, backgroundColor: '#fff' },
  chipActive: { backgroundColor: studio.light, borderColor: colors.brandPrimary },
  chipText: { fontSize: 13, fontWeight: '600', color: studio.muted },
  chipTextActive: { color: colors.brandPrimary },
  textArea: { minHeight: 110 },
  codeBox: { backgroundColor: studio.light, borderWidth: 1, borderColor: '#EAD0BF', borderRadius: 12, padding: 14, gap: 4 },
  codeLabel: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },
  codeValue: { fontSize: 18, fontWeight: '800', color: studio.ink, letterSpacing: 1 },
  threadHeader: { gap: 4 },
  msgCard: { backgroundColor: '#fff', borderWidth: 1, borderColor: studio.line, borderRadius: 14, padding: 14, gap: 8 },
  msgStaff: { backgroundColor: '#FFF8F3', borderColor: '#EAD0BF' },
  senderLabel: { fontSize: 13, fontWeight: '700', color: studio.ink },
});
