import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import * as Clipboard from 'expo-clipboard';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  Banknote,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Headphones,
  HelpCircle,
  LifeBuoy,
  Mail,
  MessageCircle,
  Plus,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppPalette, hexToRgba, mixColors } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { Spacing } from '../../src/constants/spacing';
import { EnterSection } from '../../src/lib/animations';
import { AppVersionFooter } from '../../src/components/AppVersionFooter';
import { useGlobalAlert } from '../../src/components/ui/AppModal';
import { haptics } from '../../src/lib/haptics';
import { authorizedApiFetch } from '../../src/lib/sdk';
import { useAuthStore } from '../../src/store/auth.store';

const SUPPORT_WHATSAPP = (process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '').replace(/\D/g, '');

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

const TITLE3_FONT = Typography.title3.fontFamily;

const CATEGORIES = [
  { id: 'TRANSACTION_ISSUE', label: 'Transaction', Icon: ArrowLeftRight },
  { id: 'PAYOUT', label: 'Naira Payout', Icon: Banknote },
  { id: 'DEPOSIT', label: 'Crypto Deposit', Icon: Coins },
  { id: 'KYC', label: 'KYC / Limits', Icon: ShieldCheck },
  { id: 'ACCOUNT', label: 'Account', Icon: User },
  { id: 'OTHER', label: 'Other', Icon: HelpCircle },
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
  switch (status) {
    case 'WAITING_ON_USER':
      return 'Admin Replied';
    case 'IN_PROGRESS':
      return 'In Progress';
    case 'RESOLVED':
      return 'Resolved';
    case 'CLOSED':
      return 'Closed';
    case 'OPEN':
      return 'Open';
    default:
      return status.replace(/_/g, ' ');
  }
}

function formatCategoryLabel(categoryId?: string): string {
  const found = CATEGORIES.find((c) => c.id === categoryId);
  if (found) return found.label;
  return (categoryId || 'Support').replace(/_/g, ' ');
}

function formatTimestamp(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return time;
  const date = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${date}, ${time}`;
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
          <Text style={[styles.t3, { fontSize: 14, lineHeight: 20, color: palette.text, flex: 1, paddingRight: 12 }]}>
            {q}
          </Text>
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
            <Text style={[styles.t3, { fontSize: 12, color: hexToRgba(palette.text, 0.6), lineHeight: 19 }]}>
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
  const insets = useSafeAreaInsets();
  const isDark = palette.scheme === 'dark';
  const accessToken = useAuthStore((s) => s.accessToken);
  const { showAlert } = useGlobalAlert();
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
  const [focusedField, setFocusedField] = useState<'subject' | 'txRef' | 'message' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Active ticket thread modal
  const [activeTicket, setActiveTicket] = useState<SupportTicketSummary | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyBody, setReplyBody] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const threadScrollRef = useRef<ScrollView>(null);

  const fetchTickets = useCallback(async () => {
    if (!accessToken) return;
    setLoadingTickets(true);
    try {
      const res = await authorizedApiFetch('/api/v1/support/tickets');
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json?.data?.tickets)) {
        setTickets(json.data.tickets);
      }
    } catch {
      // Ignore network hiccup
    } finally {
      setLoadingTickets(false);
    }
  }, [accessToken]);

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
    setReplyError(null);
    setCopiedRef(false);
    setLoadingThread(true);
    try {
      const res = await authorizedApiFetch(`/api/v1/support/tickets/${ticket.id}`);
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

  const handlePasteTxRef = async () => {
    haptics.tap();
    try {
      const clip = await Clipboard.getStringAsync();
      if (clip && clip.trim()) {
        setTransactionRef(clip.trim());
      }
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCopyTicketRef = async (ref: string) => {
    haptics.tap();
    try {
      await Clipboard.setStringAsync(ref);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleCreateTicket = async () => {
    haptics.tap();
    if (!subject.trim() || subject.trim().length < 3) {
      setFormError('Please enter a short subject (at least 3 characters).');
      return;
    }
    if (!message.trim() || message.trim().length < 5) {
      setFormError('Please describe the issue so our team can help.');
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const res = await authorizedApiFetch('/api/v1/support/tickets', {
        method: 'POST',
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
      haptics.notify('success');
      setComposerOpen(false);
      setSubject('');
      setTransactionRef('');
      setMessage('');
      setFocusedField(null);
      void fetchTickets();
      if (created) {
        setReplyError(null);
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
    haptics.tap();
    setReplyError(null);
    setSendingReply(true);
    try {
      const res = await authorizedApiFetch(`/api/v1/support/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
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
        setTimeout(() => threadScrollRef.current?.scrollToEnd({ animated: true }), 80);
      } else {
        setReplyError(json?.error?.message || json?.message || 'Could not send reply. Please try again.');
      }
    } catch {
      setReplyError('Network error. Could not send your reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleOpenWhatsApp = async () => {
    if (!SUPPORT_WHATSAPP) return;
    haptics.tap();
    const url = `https://wa.me/${SUPPORT_WHATSAPP}?text=Hello%20Kudi%20Support%2C%20I%20need%20assistance`;
    try {
      await Linking.openURL(url);
    } catch {
      showAlert({
        title: 'Unable to Open WhatsApp',
        description: 'Please make sure WhatsApp is installed or email us at support@kudi.app.',
        type: 'warning',
        primaryText: 'OK',
      });
    }
  };

  const handleOpenEmail = async () => {
    haptics.tap();
    try {
      await Linking.openURL('mailto:support@kudi.app?subject=Kudi%20Support%20Request');
    } catch {
      showAlert({
        title: 'No Mail App Available',
        description: 'You can reach our support team directly at support@kudi.app.',
        type: 'info',
        primaryText: 'OK',
      });
    }
  };

  const tileTint = hexToRgba(palette.text, 0.07);
  const insetBg = mixColors(palette.bg, palette.text, 0.04);
  const canSubmitTicket = subject.trim().length >= 3 && message.trim().length >= 5 && !submitting;
  const activeStatusColor = statusColor(activeTicket?.status || 'OPEN', palette);

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.bg }]}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            haptics.tap();
            router.back();
          }}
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
          accessibilityRole="button"
          accessibilityLabel="New Ticket"
          style={({ pressed }) => [
            styles.newTicketBtn,
            { backgroundColor: palette.text },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Plus size={15} color={palette.bg} strokeWidth={2.4} />
          <Text style={[styles.t3, { fontSize: 12, color: palette.bg }]}>New Ticket</Text>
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
                    setFormError(null);
                    setComposerOpen(true);
                  }}
                  style={({ pressed }) => [
                    styles.emptyTickets,
                    pressed && { backgroundColor: hexToRgba(palette.text, 0.04) },
                  ]}
                >
                  <View style={[styles.iconTile, { backgroundColor: hexToRgba(palette.success, 0.14) }]}>
                    <LifeBuoy size={19} color={palette.success} strokeWidth={1.9} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={[styles.t3, { fontSize: 14, color: palette.text }]}>
                      Log a support request
                    </Text>
                    <Text style={[styles.t3, { fontSize: 12, color: hexToRgba(palette.text, 0.5), marginTop: 2 }]}>
                      Report an issue & chat directly with Kudi Ops
                    </Text>
                  </View>
                  <ChevronRight size={16} color={hexToRgba(palette.text, 0.35)} />
                </Pressable>
              ) : (
                tickets.map((t, idx) => {
                  const sColor = statusColor(t.status, palette);
                  return (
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
                            { backgroundColor: hexToRgba(sColor, 0.14) },
                          ]}
                        >
                          <LifeBuoy size={18} color={sColor} />
                        </View>
                        <View style={styles.rowCopy}>
                          <View style={styles.ticketTitleRow}>
                            <Text
                              numberOfLines={1}
                              style={[styles.t3, { fontSize: 14, color: palette.text, flex: 1 }]}
                            >
                              {t.subject}
                            </Text>
                            <View
                              style={[
                                styles.statusPill,
                                {
                                  backgroundColor: hexToRgba(sColor, 0.12),
                                  borderColor: hexToRgba(sColor, 0.32),
                                },
                              ]}
                            >
                              <View style={[styles.statusDot, { backgroundColor: sColor }]} />
                              <Text style={[styles.t3, { fontSize: 10, color: sColor }]}>
                                {formatStatusLabel(t.status)}
                              </Text>
                            </View>
                          </View>
                          <Text
                            numberOfLines={1}
                            style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.5) }]}
                          >
                            #{t.ticketNumber}
                            {t.lastMessage ? ` · ${t.lastMessage.body}` : ''}
                          </Text>
                        </View>
                        <ChevronRight size={16} color={hexToRgba(palette.text, 0.35)} />
                      </Pressable>
                    </React.Fragment>
                  );
                })
              )}
            </View>
          </View>
        </EnterSection>

        {/* ── Contact ── */}
        <EnterSection index={1}>
          <View style={styles.group}>
            <Text style={[styles.groupLabel, { color: hexToRgba(palette.text, 0.45) }]}>DIRECT CHANNELS</Text>
            <View style={[styles.groupCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
              {SUPPORT_WHATSAPP ? (
                <>
                  <Pressable
                    onPress={() => void handleOpenWhatsApp()}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
                  >
                    <View style={[styles.iconTile, { backgroundColor: hexToRgba('#25D366', 0.14) }]}>
                      <MessageCircle size={19} color="#25D366" strokeWidth={1.9} />
                    </View>
                    <View style={styles.rowCopy}>
                      <Text style={[styles.t3, { fontSize: 14, color: palette.text }]}>Chat on WhatsApp</Text>
                      <Text style={[styles.t3, { fontSize: 12, color: hexToRgba(palette.text, 0.5), marginTop: 2 }]}>
                        Mon – Sun, 8am – 10pm WAT
                      </Text>
                    </View>
                    <ExternalLink size={16} color={hexToRgba(palette.text, 0.35)} />
                  </Pressable>

                  <View style={[styles.divider, { backgroundColor: palette.border }]} />
                </>
              ) : null}

              <Pressable
                onPress={() => void handleOpenEmail()}
                accessibilityRole="button"
                style={({ pressed }) => [styles.row, pressed && { backgroundColor: hexToRgba(palette.text, 0.05) }]}
              >
                <View style={[styles.iconTile, { backgroundColor: tileTint }]}>
                  <Mail size={19} color={palette.textSecondary} strokeWidth={1.9} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={[styles.t3, { fontSize: 14, color: palette.text }]}>Email Support</Text>
                  <Text style={[styles.t3, { fontSize: 12, color: hexToRgba(palette.text, 0.5), marginTop: 2 }]}>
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
            {/* Modal Header */}
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setComposerOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Close new ticket"
                hitSlop={10}
                style={({ pressed }) => [
                  styles.backButton,
                  { backgroundColor: palette.card, borderColor: palette.border },
                  pressed && { opacity: 0.65 },
                ]}
              >
                <X size={18} color={palette.text} />
              </Pressable>
              <View style={styles.modalHeaderCopy}>
                <Text style={[Typography.title3, { color: palette.text, fontSize: 17 }]}>
                  New Support Ticket
                </Text>
                <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.5) }]}>
                  Direct line to Kudi Ops
                </Text>
              </View>
            </View>

            <ScrollView
              contentContainerStyle={styles.modalBody}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* SLA / Ops banner */}
              <View
                style={[
                  styles.infoBanner,
                  {
                    backgroundColor: hexToRgba(palette.success, isDark ? 0.1 : 0.08),
                    borderColor: hexToRgba(palette.success, 0.25),
                  },
                ]}
              >
                <View style={[styles.infoBannerIcon, { backgroundColor: hexToRgba(palette.success, 0.18) }]}>
                  <Clock size={15} color={palette.success} />
                </View>
                <Text style={[styles.t3, { fontSize: 11, lineHeight: 17, color: hexToRgba(palette.text, 0.8), flex: 1 }]}>
                  Typical response under 10 mins. Include a tx reference for faster resolution.
                </Text>
              </View>

              {/* Category selector */}
              <View style={styles.fieldBlock}>
                <Text style={[styles.fieldLabel, { color: hexToRgba(palette.text, 0.5) }]}>
                  ISSUE CATEGORY
                </Text>
                <View style={styles.categoryGrid}>
                  {CATEGORIES.map((c) => {
                    const selected = category === c.id;
                    const IconComp = c.Icon;
                    return (
                      <Pressable
                        key={c.id}
                        onPress={() => {
                          haptics.tap();
                          setCategory(c.id);
                        }}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        style={({ pressed }) => [
                          styles.categoryCard,
                          {
                            backgroundColor: selected ? palette.text : palette.card,
                            borderColor: selected ? palette.text : palette.border,
                          },
                          pressed && { opacity: 0.82 },
                        ]}
                      >
                        <IconComp
                          size={15}
                          color={selected ? palette.bg : palette.textSecondary}
                          strokeWidth={2}
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.t3,
                            {
                              fontSize: 12,
                              color: selected ? palette.bg : palette.text,
                              flexShrink: 1,
                            },
                          ]}
                        >
                          {c.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {/* Subject */}
              <View style={styles.fieldBlock}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: hexToRgba(palette.text, 0.5) }]}>
                    SUBJECT
                  </Text>
                  <Text style={[styles.t3, { fontSize: 10, color: palette.primary }]}>REQUIRED</Text>
                </View>
                <View
                  style={[
                    styles.inputShell,
                    {
                      backgroundColor: insetBg,
                      borderColor: focusedField === 'subject' ? palette.text : palette.border,
                      borderWidth: focusedField === 'subject' ? 1.5 : 1,
                    },
                  ]}
                >
                  <TextInput
                    value={subject}
                    onChangeText={(t) => {
                      setSubject(t);
                      if (formError) setFormError(null);
                    }}
                    onFocus={() => setFocusedField('subject')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="e.g. Naira payout delayed"
                    placeholderTextColor={hexToRgba(palette.text, 0.35)}
                    maxLength={120}
                    style={[styles.inputInner, { color: palette.text }]}
                  />
                  {subject.length > 0 && (
                    <Pressable
                      onPress={() => {
                        haptics.tap();
                        setSubject('');
                      }}
                      hitSlop={8}
                      accessibilityLabel="Clear subject"
                    >
                      <X size={15} color={palette.textSecondary} />
                    </Pressable>
                  )}
                </View>
              </View>

              {/* Transaction Reference */}
              <View style={styles.fieldBlock}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: hexToRgba(palette.text, 0.5) }]}>
                    TRANSACTION REFERENCE
                  </Text>
                  <Text style={[styles.t3, { fontSize: 10, color: hexToRgba(palette.text, 0.35) }]}>
                    OPTIONAL
                  </Text>
                </View>
                <View
                  style={[
                    styles.inputShell,
                    {
                      backgroundColor: insetBg,
                      borderColor: focusedField === 'txRef' ? palette.text : palette.border,
                      borderWidth: focusedField === 'txRef' ? 1.5 : 1,
                    },
                  ]}
                >
                  <TextInput
                    value={transactionRef}
                    onChangeText={setTransactionRef}
                    onFocus={() => setFocusedField('txRef')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Paste tx reference or hash"
                    placeholderTextColor={hexToRgba(palette.text, 0.35)}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.inputInner, { color: palette.text }]}
                  />
                  <Pressable
                    onPress={() => void handlePasteTxRef()}
                    style={({ pressed }) => [
                      styles.pastePill,
                      { backgroundColor: palette.card, borderColor: palette.border },
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <ClipboardPaste size={12} color={palette.text} />
                    <Text style={[styles.t3, { fontSize: 11, color: palette.text }]}>Paste</Text>
                  </Pressable>
                </View>
              </View>

              {/* Details */}
              <View style={styles.fieldBlock}>
                <View style={styles.fieldLabelRow}>
                  <Text style={[styles.fieldLabel, { color: hexToRgba(palette.text, 0.5) }]}>
                    DETAILS
                  </Text>
                  <Text style={[styles.t3, { fontSize: 10, color: hexToRgba(palette.text, 0.38) }]}>
                    {message.length}/1000
                  </Text>
                </View>
                <View
                  style={[
                    styles.textAreaShell,
                    {
                      backgroundColor: insetBg,
                      borderColor: focusedField === 'message' ? palette.text : palette.border,
                      borderWidth: focusedField === 'message' ? 1.5 : 1,
                    },
                  ]}
                >
                  <TextInput
                    value={message}
                    onChangeText={(t) => {
                      setMessage(t);
                      if (formError) setFormError(null);
                    }}
                    onFocus={() => setFocusedField('message')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Tell us what happened, amount, and time so our ops team can fix it right away…"
                    placeholderTextColor={hexToRgba(palette.text, 0.35)}
                    multiline
                    numberOfLines={5}
                    maxLength={1000}
                    textAlignVertical="top"
                    style={[styles.textAreaInner, { color: palette.text }]}
                  />
                </View>
              </View>

              {formError && (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: hexToRgba(palette.error, 0.12),
                      borderColor: hexToRgba(palette.error, 0.32),
                    },
                  ]}
                >
                  <AlertCircle size={16} color={palette.error} />
                  <Text style={[styles.t3, { fontSize: 12, lineHeight: 18, color: palette.error, flex: 1 }]}>
                    {formError}
                  </Text>
                </View>
              )}
            </ScrollView>

            {/* Sticky Footer Submit */}
            <View
              style={[
                styles.modalFooter,
                {
                  borderTopColor: palette.border,
                  backgroundColor: palette.bg,
                  paddingBottom: Math.max(insets.bottom, 16),
                },
              ]}
            >
              <Pressable
                onPress={() => void handleCreateTicket()}
                disabled={!canSubmitTicket}
                accessibilityRole="button"
                accessibilityLabel="Submit Support Request"
                style={({ pressed }) => [
                  styles.submitBtn,
                  {
                    backgroundColor: canSubmitTicket ? palette.text : hexToRgba(palette.text, 0.14),
                  },
                  pressed && canSubmitTicket && { opacity: 0.85 },
                ]}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color={palette.bg} />
                ) : (
                  <View style={styles.submitBtnContent}>
                    <Send
                      size={16}
                      color={canSubmitTicket ? palette.bg : hexToRgba(palette.text, 0.4)}
                    />
                    <Text
                      style={[
                        styles.t3,
                        {
                          fontSize: 15,
                          color: canSubmitTicket ? palette.bg : hexToRgba(palette.text, 0.4),
                        },
                      ]}
                    >
                      Submit Request
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>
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
            {/* Thread Header */}
            <View style={[styles.modalHeader, { borderBottomColor: palette.border }]}>
              <Pressable
                onPress={() => {
                  haptics.tap();
                  setActiveTicket(null);
                }}
                accessibilityRole="button"
                accessibilityLabel="Close ticket thread"
                hitSlop={10}
                style={({ pressed }) => [
                  styles.backButton,
                  { backgroundColor: palette.card, borderColor: palette.border },
                  pressed && { opacity: 0.65 },
                ]}
              >
                <ArrowLeft size={18} color={palette.text} />
              </Pressable>

              <View style={styles.modalHeaderCopy}>
                <Text numberOfLines={1} style={[Typography.title3, { color: palette.text, fontSize: 15 }]}>
                  {activeTicket?.subject}
                </Text>
                <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.5) }]}>
                  Ticket #{activeTicket?.ticketNumber}
                </Text>
              </View>

              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: hexToRgba(activeStatusColor, 0.14),
                    borderColor: hexToRgba(activeStatusColor, 0.35),
                  },
                ]}
              >
                <View style={[styles.statusDot, { backgroundColor: activeStatusColor }]} />
                <Text style={[styles.t3, { fontSize: 10, color: activeStatusColor }]}>
                  {formatStatusLabel(activeTicket?.status || 'OPEN')}
                </Text>
              </View>
            </View>

            <ScrollView
              ref={threadScrollRef}
              contentContainerStyle={styles.threadBody}
              showsVerticalScrollIndicator={false}
              onContentSizeChange={() => threadScrollRef.current?.scrollToEnd({ animated: false })}
            >
              {/* Ticket Metadata Card */}
              {activeTicket && (
                <View style={[styles.metaCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
                  <View style={styles.metaRow}>
                    <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.48) }]}>
                      CATEGORY
                    </Text>
                    <View style={[styles.metaBadge, { backgroundColor: insetBg, borderColor: palette.border }]}>
                      <Text style={[styles.t3, { fontSize: 11, color: palette.text }]}>
                        {formatCategoryLabel(activeTicket.category)}
                      </Text>
                    </View>
                  </View>

                  {activeTicket.transactionRef ? (
                    <>
                      <View style={[styles.metaDivider, { backgroundColor: palette.border }]} />
                      <View style={styles.metaRow}>
                        <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.48) }]}>
                          TX REF
                        </Text>
                        <Pressable
                          onPress={() => void handleCopyTicketRef(activeTicket.transactionRef!)}
                          style={({ pressed }) => [
                            styles.refCopyBtn,
                            { backgroundColor: insetBg, borderColor: palette.border },
                            pressed && { opacity: 0.7 },
                          ]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[styles.t3, { fontSize: 11, color: palette.text, maxWidth: 165 }]}
                          >
                            {activeTicket.transactionRef}
                          </Text>
                          {copiedRef ? (
                            <Check size={12} color={palette.success} />
                          ) : (
                            <Copy size={12} color={palette.textSecondary} />
                          )}
                        </Pressable>
                      </View>
                    </>
                  ) : null}

                  {activeTicket.lastMessageAt ? (
                    <>
                      <View style={[styles.metaDivider, { backgroundColor: palette.border }]} />
                      <View style={styles.metaRow}>
                        <Text style={[styles.t3, { fontSize: 11, color: hexToRgba(palette.text, 0.48) }]}>
                          UPDATED
                        </Text>
                        <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary }]}>
                          {formatTimestamp(activeTicket.lastMessageAt)}
                        </Text>
                      </View>
                    </>
                  ) : null}
                </View>
              )}

              {/* Messages */}
              {loadingThread && !(activeTicket?.messages && activeTicket.messages.length > 0) ? (
                <View style={styles.threadLoading}>
                  <ActivityIndicator size="small" color={palette.textSecondary} />
                  <Text style={[styles.t3, { fontSize: 12, color: palette.textSecondary, marginTop: 8 }]}>
                    Loading conversation…
                  </Text>
                </View>
              ) : (activeTicket?.messages || []).length === 0 ? (
                <View style={styles.threadLoading}>
                  <View style={[styles.emptyChatIcon, { backgroundColor: tileTint }]}>
                    <Headphones size={22} color={palette.textSecondary} />
                  </View>
                  <Text style={[styles.t3, { fontSize: 13, color: palette.text, marginTop: 10 }]}>
                    Ticket opened
                  </Text>
                  <Text
                    style={[
                      styles.t3,
                      { fontSize: 11, color: hexToRgba(palette.text, 0.5), textAlign: 'center', marginTop: 4 },
                    ]}
                  >
                    Our support team will reply here shortly. You can add more details below.
                  </Text>
                </View>
              ) : (
                (activeTicket?.messages || []).map((m) => {
                  if (m.senderType === 'SYSTEM') {
                    return (
                      <View
                        key={m.id}
                        style={[
                          styles.systemPill,
                          { backgroundColor: insetBg, borderColor: palette.border },
                        ]}
                      >
                        <Text style={[styles.t3, { fontSize: 11, color: palette.textSecondary, textAlign: 'center' }]}>
                          {m.body}
                        </Text>
                      </View>
                    );
                  }

                  const isAdmin = m.senderType === 'ADMIN';
                  const timeLabel = formatTimestamp(m.createdAt);

                  return (
                    <View
                      key={m.id}
                      style={[styles.bubbleGroup, isAdmin ? styles.bubbleGroupAdmin : styles.bubbleGroupUser]}
                    >
                      <View style={[styles.bubbleMetaRow, !isAdmin && styles.bubbleMetaRowUser]}>
                        {isAdmin && (
                          <View
                            style={[
                              styles.agentDot,
                              { backgroundColor: hexToRgba(palette.success, 0.16) },
                            ]}
                          >
                            <Headphones size={10} color={palette.success} />
                          </View>
                        )}
                        <Text
                          style={[
                            styles.t3,
                            {
                              fontSize: 10,
                              color: isAdmin ? palette.success : hexToRgba(palette.text, 0.5),
                            },
                          ]}
                        >
                          {isAdmin ? `${m.senderName || 'Kudi Ops'} · Support` : 'You'}
                        </Text>
                        {timeLabel ? (
                          <Text style={[styles.t3, { fontSize: 10, color: hexToRgba(palette.text, 0.35) }]}>
                            · {timeLabel}
                          </Text>
                        ) : null}
                      </View>

                      <View
                        style={[
                          styles.bubble,
                          isAdmin ? styles.bubbleAdmin : styles.bubbleUser,
                          {
                            backgroundColor: isAdmin
                              ? hexToRgba(palette.success, isDark ? 0.12 : 0.09)
                              : palette.card,
                            borderColor: isAdmin
                              ? hexToRgba(palette.success, 0.32)
                              : palette.border,
                          },
                        ]}
                      >
                        <Text style={[styles.t3, { fontSize: 13, color: palette.text, lineHeight: 20 }]}>
                          {m.body}
                        </Text>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>

            {/* Reply Composer Bar */}
            <View
              style={[
                styles.replyBarWrap,
                {
                  borderTopColor: palette.border,
                  backgroundColor: palette.bg,
                  paddingBottom: Math.max(insets.bottom, 12),
                },
              ]}
            >
              {replyError ? (
                <View
                  style={[
                    styles.errorBanner,
                    {
                      backgroundColor: hexToRgba(palette.error, 0.12),
                      borderColor: hexToRgba(palette.error, 0.32),
                      marginBottom: 8,
                    },
                  ]}
                >
                  <AlertCircle size={15} color={palette.error} />
                  <Text style={[styles.t3, { fontSize: 12, color: palette.error, flex: 1 }]}>
                    {replyError}
                  </Text>
                </View>
              ) : null}
              <View
                style={[
                  styles.replyComposer,
                  {
                    backgroundColor: palette.card,
                    borderColor: replyFocused ? palette.text : palette.border,
                  },
                ]}
              >
                <TextInput
                  value={replyBody}
                  onChangeText={(text) => {
                    setReplyBody(text);
                    if (replyError) setReplyError(null);
                  }}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                  placeholder="Write a reply…"
                  placeholderTextColor={hexToRgba(palette.text, 0.35)}
                  multiline
                  maxLength={1000}
                  style={[styles.replyInput, { color: palette.text }]}
                />
                <Pressable
                  onPress={() => void handleSendReply()}
                  disabled={sendingReply || !replyBody.trim()}
                  accessibilityRole="button"
                  accessibilityLabel="Send reply"
                  style={({ pressed }) => [
                    styles.sendBtn,
                    {
                      backgroundColor: replyBody.trim() ? palette.text : hexToRgba(palette.text, 0.12),
                    },
                    pressed && replyBody.trim() && { opacity: 0.8 },
                  ]}
                >
                  {sendingReply ? (
                    <ActivityIndicator size="small" color={palette.bg} />
                  ) : (
                    <Send
                      size={15}
                      color={replyBody.trim() ? palette.bg : hexToRgba(palette.text, 0.35)}
                    />
                  )}
                </Pressable>
              </View>
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  t3: {
    fontFamily: TITLE3_FONT,
  },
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
    paddingHorizontal: 14,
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
    fontFamily: TITLE3_FONT,
    fontSize: 11,
    letterSpacing: 1.4,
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
    marginBottom: 3,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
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

  // ── Modals (Create Ticket & Ticket View) ──
  modalRoot: { flex: 1 },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modalHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  modalBody: {
    paddingHorizontal: Spacing.md,
    paddingTop: 16,
    paddingBottom: 28,
    gap: 18,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
  },
  infoBannerIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldBlock: {
    gap: 8,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  fieldLabel: {
    fontFamily: TITLE3_FONT,
    fontSize: 11,
    letterSpacing: 1.2,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    width: '48.5%',
  },
  inputShell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingHorizontal: 14,
    minHeight: 50,
  },
  inputInner: {
    flex: 1,
    fontFamily: TITLE3_FONT,
    fontSize: 14,
    paddingVertical: 12,
  },
  pastePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
  },
  textAreaShell: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 132,
  },
  textAreaInner: {
    fontFamily: TITLE3_FONT,
    fontSize: 14,
    lineHeight: 21,
    minHeight: 108,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  modalFooter: {
    paddingHorizontal: Spacing.md,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  submitBtn: {
    height: 54,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },

  // ── Ticket Thread View ──
  threadBody: {
    paddingHorizontal: Spacing.md,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 14,
  },
  metaCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  metaDivider: {
    height: StyleSheet.hairlineWidth,
  },
  metaBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  refCopyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
  },
  threadLoading: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 24,
  },
  emptyChatIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  systemPill: {
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    marginVertical: 4,
  },
  bubbleGroup: {
    maxWidth: '86%',
    gap: 5,
  },
  bubbleGroupAdmin: {
    alignSelf: 'flex-start',
  },
  bubbleGroupUser: {
    alignSelf: 'flex-end',
  },
  bubbleMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
  },
  bubbleMetaRowUser: {
    justifyContent: 'flex-end',
  },
  agentDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  bubbleAdmin: {
    borderTopLeftRadius: 6,
  },
  bubbleUser: {
    borderTopRightRadius: 6,
  },
  replyBarWrap: {
    paddingHorizontal: Spacing.md,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  replyComposer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 24,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 5,
    minHeight: 48,
  },
  replyInput: {
    flex: 1,
    fontFamily: TITLE3_FONT,
    fontSize: 13,
    lineHeight: 19,
    maxHeight: 100,
    minHeight: 36,
    paddingTop: 8,
    paddingBottom: 8,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
