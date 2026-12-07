import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  LifeBuoy,
  Mail,
  MessageCircle,
  Plus,
  Send,
  X,
} from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import { EnterSection } from '../../src/lib/animations';
import { AppVersionFooter } from '../../src/components/AppVersionFooter';
import { haptics } from '../../src/lib/haptics';
import { API_BASE_URL } from '../../src/lib/sdk';
import { useAuthStore } from '../../src/store/auth.store';

interface SupportMessage {
  id: string;
  senderType: 'USER' | 'ADMIN' | 'SYSTEM';
  senderName: string;
  body: string;
  createdAt: string;
}

interface SupportTicketSummary {
  id: string;
  ticketNumber: string;
  category: string;
  subject: string;
  transactionRef?: string | null;
  status: string;
  lastMessageAt: string;
  messageCount?: number;
  lastMessage?: SupportMessage | null;
  messages?: SupportMessage[];
}

const CATEGORIES = [
  { id: 'TRANSACTION_ISSUE', label: 'Transaction Issue' },
  { id: 'PAYOUT', label: 'Naira Payout' },
  { id: 'DEPOSIT', label: 'Crypto Deposit' },
  { id: 'KYC', label: 'KYC / Limits' },
  { id: 'ACCOUNT', label: 'Account' },
  { id: 'OTHER', label: 'Other' },
];

const FAQS = [
  {
    q: 'How fast are crypto deposits processed?',
    a: 'Solana deposits process in under 10 seconds. Monad and Stellar deposits credit automatically right after confirmation.',
  },
  {
    q: 'How does spending/off-ramping to NGN work?',
    a: 'When you spend or send NGN to a bank account, Kudi converts your USDC or AUSD at live P2P rates and sends Naira straight to the destination bank.',
  },
  {
    q: 'Are my crypto funds secure?',
    a: 'Yes. Kudi uses Privy embedded non-custodial wallets. Your keys are encrypted and only accessible through your authenticated session.',
  },
  {
    q: 'What should I do if a bank transfer is delayed?',
    a: 'Bank transfers usually settle in seconds. If delayed beyond 5 minutes, log a support request above with your transaction reference and our team will resolve it.',
  },
];

const CHEVRON_SPRING = { stiffness: 400, damping: 25, mass: 0.6 };
const HEIGHT_DURATION = 220;

function statusColor(status: string, palette: ReturnType<typeof useAppPalette>) {
  switch (status) {
    case 'RESOLVED':
    case 'CLOSED':
      return palette.success;
    case 'WAITING_ON_USER':
      return '#F59E0B';
    default:
      return '#38BDF8';
  }
}

function formatStatusLabel(status: string): string {
  if (status === 'WAITING_ON_USER') return 'Admin Replied';
  return status.replace(/_/g, ' ');
}

function FaqItem({
  q,
  a,
  isOpen,
  onToggle,
  isFirst,
}: {
  q: string;
  a: string;
  isOpen: boolean;
  onToggle: () => void;
  isFirst: boolean;
}) {
  const palette = useAppPalette();
  const progress = useSharedValue(0);
  const chevron = useSharedValue(0);
  const contentHeight = useSharedValue(0);

  useEffect(() => {
    progress.set(withTiming(isOpen ? 1 : 0, { duration: HEIGHT_DURATION }));
    chevron.set(withSpring(isOpen ? 1 : 0, CHEVRON_SPRING));
  }, [isOpen, progress, chevron]);

  const answerStyle = useAnimatedStyle(() => ({
    height: contentHeight.value * progress.value,
    opacity: progress.value,
    overflow: 'hidden' as const,
  }));

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [
      {
        rotate: `${interpolate(chevron.value, [0, 1], [0, 180], Extrapolation.CLAMP)}deg`,
      },
    ],
  }));

  return (
    <>
      {!isFirst && <View style={[styles.divider, { backgroundColor: palette.border }]} />}
      <Pressable
        onPress={() => {
          haptics.tap();
          onToggle();
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        style={({ pressed }) => [styles.faqRow, pressed && { backgroundColor: hexToRgba(palette.text, 0.04) }]}
      >
        <View style={styles.faqHeader}>
          <Text style={[Typography.currencySub, { color: palette.text, flex: 1, paddingRight: 12 }]}>{q}</Text>
          <Animated.View style={chevronStyle}>
            <ChevronDown size={18} color={palette.textSecondary} />
          </Animated.View>
        </View>
        <Animated.View style={answerStyle}>
          <View
            onLayout={(e) => {
              contentHeight.value = e.nativeEvent.layout.height;
            }}
            style={styles.faqAnswerWrap}
          >
            <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.6), lineHeight: 20 }]}>
              {a}
            </Text>
          </View>
        </Animated.View>
      </Pressable>
    </>
  );
}

export default function HelpSupportScreen() {
  const palette = useAppPalette();
  const accessToken = useAuthStore((s) => s.accessToken);
  const params = useLocalSearchParams<{ txRef?: string; category?: string }>();

  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);

  // New ticket composer modal
  const [composerOpen, setComposerOpen] = useState(false);
  const [category, setCategory] = useState('TRANSACTION_ISSUE');
  const [transactionRef, setTransactionRef] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Active ticket thread modal
  const [activeTicket, setActiveTicket] = useState<SupportTicketSummary | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const authHeaders = useCallback(
    (): Record<string, string> => ({
      'Content-Type': 'application/json',
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    }),
    [accessToken]
  );

  const fetchTickets = useCallback(async () => {
    if (!accessToken) return;
    setLoadingTickets(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/support/tickets`, {
        headers: authHeaders(),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json?.data?.tickets)) {
        setTickets(json.data.tickets);
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setLoadingTickets(false);
    }
  }, [accessToken, authHeaders]);

  useEffect(() => {
    void fetchTickets();
  }, [fetchTickets]);

  // If opened from Transaction Details with a txRef, auto-open composer pre-filled
  useEffect(() => {
    if (params.txRef) {
      setTransactionRef(String(params.txRef));
      setCategory(params.category ? String(params.category) : 'TRANSACTION_ISSUE');
      setSubject(`Issue with transaction ${String(params.txRef).slice(0, 14)}`);
      setComposerOpen(true);
    }
  }, [params.txRef, params.category]);

  const openTicketThread = async (ticket: SupportTicketSummary) => {
    haptics.tap();
    setActiveTicket(ticket);
    setLoadingThread(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/support/tickets/${ticket.id}`, {
        headers: authHeaders(),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data?.ticket) {
        setActiveTicket(json.data.ticket);
      }
    } catch {
      // Keep summary view
    } finally {
      setLoadingThread(false);
    }
  };

  const handleCreateTicket = async () => {
    if (!subject.trim() || subject.trim().length < 3) {
      setFormError('Please enter a short subject.');
      return;
    }
    if (!message.trim() || message.trim().length < 5) {
      setFormError('Please describe the issue so our team can help.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/support/tickets`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          category,
          subject: subject.trim(),
          transactionRef: transactionRef.trim() || undefined,
          message: message.trim(),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || json?.success === false) {
        setFormError(json?.error?.message || json?.message || 'Could not submit request.');
        return;
      }

      const created = json?.data?.ticket as SupportTicketSummary;
      setComposerOpen(false);
      setSubject('');
      setTransactionRef('');
      setMessage('');
      void fetchTickets();
      if (created) {
        setActiveTicket(created);
      }
    } catch {
      setFormError('Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReply = async () => {
    if (!activeTicket || !replyBody.trim()) return;
    setSendingReply(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/support/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ message: replyBody.trim() }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.data?.message) {
        const newMsg = json.data.message as SupportMessage;
        setActiveTicket((prev) =>
          prev
            ? {
                ...prev,
                status: json?.data?.ticket?.status || prev.status,
                messages: [...(prev.messages || []), newMsg],
              }
            : prev
        );
        setReplyBody('');
        void fetchTickets();
      }
    } catch {
      // Non-fatal
    } finally {
      setSendingReply(false);
    }
  };

  const handleOpenWhatsApp = () => {
    Linking.openURL('https://wa.me/2348000000000?text=Hello%20Kudi%20Support%2C%20I%20need%20assistance');
  };

  const handleOpenEmail = () => {
    Linking.openURL('mailto:support@kudi.app?subject=Kudi%20Support%20Request');
  };

  const tileTint = hexToRgba(palette.text, 0.07);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={12}
          style={({ pressed }) => [
            styles.backButton,
            { backgroundColor: palette.card, borderColor: palette.border },
            pressed && { opacity: 0.6 },
          ]}
        >
          <ArrowLeft size={20} color={palette.text} />
        </Pressable>
        <Text style={[Typography.title1, { color: palette.text, flex: 1 }]}>Support</Text>
        <Pressable
          onPress={() => {
            haptics.tap();
            setFormError(null);
            setComposerOpen(true);
          }}
          style={({ pressed }) => [
            styles.newTicketBtn,
            { backgroundColor: palette.text },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Plus size={15} color={palette.bg} />
          <Text style={[Typography.caption, { color: palette.bg, fontWeight: '700' }]}>New Ticket</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* ── My Support Tickets ── */}
        <EnterSection index={0}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>
              MY SUPPORT REQUESTS
            </Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              {loadingTickets ? (
                <View style={styles.emptyTickets}>
                  <ActivityIndicator size="small" color={palette.textSecondary} />
                </View>
              ) : tickets.length === 0 ? (
                <Pressable
                  onPress={() => {
                    haptics.tap();
                    setComposerOpen(true);
                  }}
                  style={styles.emptyTickets}
                >
                  <View style={[styles.iconTile, { backgroundColor: hexToRgba(palette.success, 0.14) }]}>
                    <LifeBuoy size={19} color={palette.success} strokeWidth={1.9} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={[Typography.currencySub, { color: palette.text }]}>
                      Log a support request
                    </Text>
                    <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                      Report a transaction error & chat directly with Kudi Ops
                    </Text>
                  </View>
                  <ChevronRight size={16} color={hexToRgba(palette.text, 0.35)} />
                </Pressable>
              ) : (
                tickets.map((t, idx) => (
                  <React.Fragment key={t.id}>
                    {idx > 0 && <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                    <Pressable
                      onPress={() => void openTicketThread(t)}
                      style={({ pressed }) => [
                        styles.row,
                        pressed && { backgroundColor: hexToRgba(palette.text, 0.05) },
                      ]}
                    >
                      <View
                        style={[
                          styles.iconTile,
                          { backgroundColor: hexToRgba(statusColor(t.status, palette), 0.14) },
                        ]}
                      >
                        <LifeBuoy size={18} color={statusColor(t.status, palette)} />
                      </View>
                      <View style={styles.rowCopy}>
                        <View style={styles.ticketTitleRow}>
                          <Text
                            numberOfLines={1}
                            style={[Typography.currencySub, { color: palette.text, flex: 1 }]}
                          >
                            {t.subject}
                          </Text>
                          <Text
                            style={[
                              styles.statusPill,
                              {
                                color: statusColor(t.status, palette),
                                borderColor: hexToRgba(statusColor(t.status, palette), 0.35),
                              },
                            ]}
                          >
                            {formatStatusLabel(t.status)}
                          </Text>
                        </View>
                        <Text
                          numberOfLines={1}
                          style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}
                        >
                          #{t.ticketNumber}
                          {t.lastMessage ? ` · ${t.lastMessage.body}` : ''}
                        </Text>
                      </View>
                      <ChevronRight size={16} color={hexToRgba(palette.text, 0.35)} />
                    </Pressable>
                  </React.Fragment>
                ))
              )}
            </View>
          </View>
        </EnterSection>

        {/* ── Contact ── */}
        <EnterSection index={1}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>DIRECT CHANNELS</Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Pressable
                onPress={handleOpenWhatsApp}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: hexToRgba('#25D366', 0.14) }]}>
                  <MessageCircle size={19} color="#25D366" strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Chat on WhatsApp</Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                    Mon – Sun, 8am – 10pm WAT
                  </Text>
                </View>
                <ExternalLink size={16} color={hexToRgba(palette.text, 0.35)} />
              </Pressable>

              <View style={[styles.divider, { backgroundColor: palette.border }]} />

              <Pressable
                onPress={handleOpenEmail}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: tileTint }]}>
                  <Mail size={19} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[Typography.currencySub, { color: palette.text }]}>Email Support</Text>
                  <Text style={[Typography.footnote, { color: hexToRgba(palette.text, 0.5) }]}>
                    support@kudi.app
                  </Text>
                </View>
                <ExternalLink size={16} color={hexToRgba(palette.text, 0.35)} />
              </Pressable>
            </View>
          </View>
        </EnterSection>

        {/* ── FAQ ── */}
        <EnterSection index={2}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>
              FREQUENTLY ASKED QUESTIONS
            </Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              {FAQS.map((faq, idx) => (
                <FaqItem
                  key={faq.q}
                  q={faq.q}
                  a={faq.a}
                  isOpen={openFaq === idx}
                  onToggle={() => setOpenFaq(openFaq === idx ? null : idx)}
                  isFirst={idx === 0}
                />
              ))}
            </View>
          </View>
        </EnterSection>

        <AppVersionFooter />
      </ScrollView>

      {/* ── New Ticket Composer Modal ── */}
      <Modal
        visible={composerOpen}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setComposerOpen(false)}
      >
        <SafeAreaView style={[styles.modalRoot, { backgroundColor: palette.bg }]}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Text style={[Typography.title3, { color: palette.text }]}>Log Support Request</Text>
              <Pressable onPress={() => setComposerOpen(false)} hitSlop={10}>
                <X size={20} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody} keyboardShouldPersistTaps="handled">
              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>CATEGORY</Text>
              <View style={styles.chipWrap}>
                {CATEGORIES.map((c) => {
                  const selected = category === c.id;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => setCategory(c.id)}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: selected ? palette.text : palette.card,
                          borderColor: selected ? palette.text : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          Typography.caption,
                          { color: selected ? palette.bg : palette.text, fontWeight: '700' },
                        ]}
                      >
                        {c.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>SUBJECT *</Text>
              <TextInput
                value={subject}
                onChangeText={setSubject}
                placeholder="e.g. Payout pending for 10 mins"
                placeholderTextColor={hexToRgba(palette.text, 0.35)}
                style={[styles.input, { backgroundColor: palette.card, borderColor: palette.border, color: palette.text }]}
              />

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                TRANSACTION REFERENCE (OPTIONAL)
              </Text>
              <TextInput
                value={transactionRef}
                onChangeText={setTransactionRef}
                placeholder="Paste tx reference or signature"
                placeholderTextColor={hexToRgba(palette.text, 0.35)}
                autoCapitalize="none"
                style={[styles.input, { backgroundColor: palette.card, borderColor: palette.border, color: palette.text }]}
              />

              <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>DETAILS *</Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                placeholder="Describe what happened so our ops team can fix it quickly…"
                placeholderTextColor={hexToRgba(palette.text, 0.35)}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                style={[
                  styles.input,
                  styles.textArea,
                  { backgroundColor: palette.card, borderColor: palette.border, color: palette.text },
                ]}
              />

              {formError && (
                <Text style={[Typography.footnote, { color: palette.error, fontWeight: '600' }]}>
                  {formError}
                </Text>
              )}

              <Pressable
                onPress={() => void handleCreateTicket()}
                disabled={submitting}
                style={({ pressed }) => [
                  styles.submitBtn,
                  { backgroundColor: palette.text },
                  (pressed || submitting) && { opacity: 0.7 },
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.bg} />
                ) : (
                  <Text style={[Typography.bodyBold, { color: palette.bg }]}>Send to Support</Text>
                )}
              </Pressable>
            </ScrollView>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* ── Ticket Conversation Thread Modal ── */}
      <Modal
        visible={Boolean(activeTicket)}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setActiveTicket(null)}
      >
        <SafeAreaView style={[styles.modalRoot, { backgroundColor: palette.bg }]}>
          <KeyboardAvoidingView
            style={{ flex: 1 }}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <View style={{ flex: 1, paddingRight: 12 }}>
                <Text numberOfLines={1} style={[Typography.title3, { color: palette.text }]}>
                  {activeTicket?.subject}
                </Text>
                <Text style={[Typography.footnote, { color: palette.textSecondary }]}>
                  #{activeTicket?.ticketNumber} · {formatStatusLabel(activeTicket?.status || 'OPEN')}
                </Text>
              </View>
              <Pressable onPress={() => setActiveTicket(null)} hitSlop={10}>
                <X size={20} color={palette.textSecondary} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.threadBody}>
              {loadingThread && !(activeTicket?.messages && activeTicket.messages.length > 0) ? (
                <ActivityIndicator size="small" color={palette.textSecondary} />
              ) : (
                (activeTicket?.messages || []).map((m) => {
                  const isAdmin = m.senderType === 'ADMIN';
                  return (
                    <View
                      key={m.id}
                      style={[
                        styles.bubble,
                        isAdmin ? styles.bubbleAdmin : styles.bubbleUser,
                        {
                          backgroundColor: isAdmin
                            ? hexToRgba(palette.success, 0.14)
                            : palette.card,
                          borderColor: isAdmin
                            ? hexToRgba(palette.success, 0.35)
                            : palette.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          Typography.caption,
                          {
                            color: isAdmin ? palette.success : palette.textSecondary,
                            fontWeight: '700',
                            marginBottom: 4,
                          },
                        ]}
                      >
                        {isAdmin ? `${m.senderName} · Support` : 'You'}
                      </Text>
                      <Text style={[Typography.footnote, { color: palette.text, lineHeight: 20 }]}>
                        {m.body}
                      </Text>
                    </View>
                  );
                })
              )}
            </ScrollView>

            <View style={[styles.replyBar, { borderTopColor: palette.border, backgroundColor: palette.bg }]}>
              <TextInput
                value={replyBody}
                onChangeText={setReplyBody}
                placeholder="Write a reply…"
                placeholderTextColor={hexToRgba(palette.text, 0.35)}
                style={[
                  styles.replyInput,
                  { backgroundColor: palette.card, borderColor: palette.border, color: palette.text },
                ]}
              />
              <Pressable
                onPress={() => void handleSendReply()}
                disabled={sendingReply || !replyBody.trim()}
                style={[
                  styles.sendBtn,
                  { backgroundColor: palette.text },
                  (!replyBody.trim() || sendingReply) && { opacity: 0.4 },
                ]}
              >
                {sendingReply ? (
                  <ActivityIndicator size="small" color={palette.bg} />
                ) : (
                  <Send size={16} color={palette.bg} />
                )}
              </Pressable>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newTicketBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 999,
  },
  content: {
    paddingHorizontal: Spacing.md,
    paddingTop: 6,
    paddingBottom: 40,
    gap: 20,
  },
  group: { gap: 8 },
  groupLabel: {
    fontFamily: Typography.family.mono,
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  groupCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  emptyTickets: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  divider: {
    height: 1,
    marginLeft: 66,
  },
  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowCopy: { flex: 1 },
  ticketTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  statusPill: {
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  faqRow: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  faqAnswerWrap: {
    paddingTop: 10,
    paddingRight: 8,
  },
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalBody: {
    padding: 18,
    gap: 12,
  },
  fieldLabel: {
    fontFamily: Typography.family.mono,
    fontSize: 11,
    letterSpacing: 1.2,
    marginTop: 4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
  },
  textArea: {
    minHeight: 110,
  },
  submitBtn: {
    marginTop: 10,
    height: 50,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  threadBody: {
    padding: 16,
    gap: 10,
  },
  bubble: {
    maxWidth: '84%',
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleAdmin: {
    alignSelf: 'flex-start',
  },
  bubbleUser: {
    alignSelf: 'flex-end',
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
