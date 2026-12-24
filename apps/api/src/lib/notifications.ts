import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk';
import { prisma } from '@kudi/database';

const expo = new Expo(
  process.env.EXPO_ACCESS_TOKEN
    ? { accessToken: process.env.EXPO_ACCESS_TOKEN }
    : undefined
);

export type NotificationEventType =
  | 'DEPOSIT_RECEIVED'
  | 'SPEND_COMPLETED'
  | 'PAYOUT_REVERSED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'BILL_PAYMENT_SUCCESS'
  | 'VIRTUAL_CARD_CREATED'
  | 'VIRTUAL_ACCOUNT_READY'
  | 'SUPPORT_REPLY';

type NotificationPayload = {
  title: string;
  body: string;
  data?: Record<string, unknown>;
};

function formatNGN(amount: number) {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(amount);
}

async function clearStalePushToken(token: string): Promise<void> {
  try {
    await prisma.user.updateMany({
      where: { expoPushToken: token },
      data: { expoPushToken: null },
    });
    console.warn('[Expo Push] Cleared stale DeviceNotRegistered push token from DB');
  } catch (err) {
    console.warn('[Expo Push] Failed to clear stale push token:', err instanceof Error ? err.message : err);
  }
}

function handleTicketErrors(messages: ExpoPushMessage[], tickets: ExpoPushTicket[]): void {
  for (let i = 0; i < tickets.length; i += 1) {
    const ticket = tickets[i];
    if (ticket?.status === 'error') {
      const errorCode = (ticket.details as { error?: string } | undefined)?.error;
      const to = messages[i]?.to;
      if (errorCode === 'DeviceNotRegistered' && typeof to === 'string') {
        void clearStalePushToken(to);
      }
    }
  }
}

function buildNotificationPayload(type: NotificationEventType, payload: Record<string, unknown>): NotificationPayload {
  const resolveRoute = (fallback: string) =>
    typeof payload.route === 'string' && payload.route.trim().length > 0 ? payload.route.trim() : fallback;

  switch (type) {
    case 'DEPOSIT_RECEIVED': {
      const amountUSDC = Number(payload.amountUSDC ?? 0);
      const formattedUSDC = Number.isFinite(amountUSDC) ? amountUSDC.toFixed(2) : '0.00';
      const amountNGN = Number(payload.amountNGN ?? 0);
      const currency = typeof payload.currency === 'string' && payload.currency ? payload.currency.toUpperCase() : '';
      const fiatAmount = Number(payload.fiatAmount ?? 0);
      const tokenSymbol = typeof payload.tokenSymbol === 'string' && payload.tokenSymbol ? payload.tokenSymbol : 'USDC';
      const chain = typeof payload.chain === 'string' && payload.chain ? payload.chain : '';

      if (currency && ['USD', 'GBP', 'EUR'].includes(currency) && Number.isFinite(fiatAmount) && fiatAmount > 0) {
        return {
          title: `${currency} Deposit Received`,
          body: `You received ${currency} ${fiatAmount.toFixed(2)} into your Kudi ${currency} account.`,
          data: { type: 'DEPOSIT_RECEIVED', depositKind: 'global_fiat', ...payload, route: resolveRoute('/(tabs)/history') },
        };
      }

      if (Number.isFinite(amountNGN) && amountNGN > 0) {
        return {
          title: 'Deposit Received',
          body: `You received ${formatNGN(amountNGN)} (${formattedUSDC} USDC) via bank transfer into your Kudi wallet.`,
          data: { type: 'DEPOSIT_RECEIVED', depositKind: 'fiat', ...payload, route: resolveRoute('/(tabs)/history') },
        };
      }

      return {
        title: 'Deposit Received',
        body: `You received ${formattedUSDC} ${tokenSymbol}${chain ? ` on ${chain}` : ''} into your Kudi wallet.`,
        data: { type: 'DEPOSIT_RECEIVED', depositKind: 'crypto', ...payload, route: resolveRoute('/(tabs)/history') },
      };
    }
    case 'SPEND_COMPLETED': {
      const currency = typeof payload.currency === 'string' ? payload.currency.toUpperCase() : 'NGN';
      const amountLabel =
        currency === 'NGN'
          ? formatNGN(Number(payload.amountNGN ?? 0))
          : `${currency} ${Number(payload.amount ?? payload.amountNGN ?? 0).toFixed(2)}`;
      return {
        title: 'Instant Payout Completed',
        body: `Successfully sent ${amountLabel} to ${payload.recipientAccountName ?? 'recipient'}.`,
        data: { type: 'SPEND_COMPLETED', ...payload, route: resolveRoute('/(tabs)/history') },
      };
    }
    case 'PAYOUT_REVERSED': {
      const amountUSDC = Number(payload.amountUSDC ?? 0);
      const currency = typeof payload.currency === 'string' ? payload.currency.toUpperCase() : 'NGN';
      const amountLabel =
        currency === 'NGN'
          ? `${formatNGN(Number(payload.amountNGN ?? 0))} (${amountUSDC.toFixed(2)} USDC)`
          : `${currency} ${Number(payload.amount ?? payload.amountNGN ?? 0).toFixed(2)}`;
      return {
        title: 'Payout Reversed — Balance Restored',
        body: `Your payout of ${amountLabel} could not be completed and has been refunded to your wallet.`,
        data: { type: 'PAYOUT_REVERSED', ...payload, route: resolveRoute('/(tabs)/history') },
      };
    }
    case 'KYC_APPROVED':
      return {
        title: 'KYC Verified',
        body: `Your identity has been verified${payload.tier ? ` (${String(payload.tier).replace('_', ' ')})` : ''} and higher limits are now active.`,
        data: { type: 'KYC_APPROVED', ...payload, route: resolveRoute('/kyc') },
      };
    case 'KYC_REJECTED':
      return {
        title: 'KYC Action Required',
        body: `Your identity verification could not be completed. Reason: ${payload.reason ?? 'Verification issue'}.`,
        data: { type: 'KYC_REJECTED', ...payload, route: resolveRoute('/kyc') },
      };
    case 'BILL_PAYMENT_SUCCESS':
      return {
        title: 'Bill Payment Successful',
        body: `Your ${payload.billType ?? 'utility'} payment of ${formatNGN(Number(payload.amountNGN ?? 0))} was completed.`,
        data: { type: 'BILL_PAYMENT_SUCCESS', ...payload, route: resolveRoute('/(tabs)/history') },
      };
    case 'VIRTUAL_CARD_CREATED':
      return {
        title: 'Virtual Card Issued',
        body: `Your virtual card ending in ${payload.last4 ?? '0000'} is active and ready for online spending.`,
        data: payload,
      };
    case 'VIRTUAL_ACCOUNT_READY': {
      const currency = String(payload.currency || 'USD').toUpperCase();
      const bankName = String(payload.bankName || 'Kudi Partner Bank');
      const railLabel = String(payload.railLabel || 'bank transfers');
      return {
        title: `Your ${currency} Account is Ready`,
        body: `Your dedicated ${currency} account (${bankName}) is now active. You can receive ${railLabel} right away.`,
        data: { type: 'VIRTUAL_ACCOUNT_READY', ...payload, route: resolveRoute('/(tabs)') },
      };
    }
    case 'SUPPORT_REPLY': {
      const ticketNumber = typeof payload.ticketNumber === 'string' ? ` #${payload.ticketNumber}` : '';
      const preview = typeof payload.body === 'string' && payload.body.trim()
        ? payload.body.trim().slice(0, 140)
        : 'Kudi Support replied to your ticket.';
      return {
        title: `Support Reply${ticketNumber}`,
        body: preview,
        data: { type: 'SUPPORT_REPLY', ...payload, route: resolveRoute('/settings/support') },
      };
    }
    default:
      return {
        title: 'Kudi Update',
        body: 'You have a new update on Kudi.',
        data: payload,
      };
  }
}

export async function sendPushNotification(
  expoPushToken: string,
  type: NotificationEventType,
  payloadData: Record<string, unknown>
) {
  if (!Expo.isExpoPushToken(expoPushToken)) {
    console.warn(`[Expo Push] Invalid Expo push token`);
    return { success: false, error: 'INVALID_PUSH_TOKEN' };
  }

  const payload = buildNotificationPayload(type, payloadData);
  const messages: ExpoPushMessage[] = [
    {
      to: expoPushToken,
      sound: 'default',
      title: payload.title,
      body: payload.body,
      data: payload.data,
      priority: 'high',
      channelId: 'default',
    },
  ];

  try {
    const chunks = expo.chunkPushNotifications(messages);
    const tickets: ExpoPushTicket[] = [];
    for (const chunk of chunks) {
      const ticketChunk = await expo.sendPushNotificationsAsync(chunk);
      handleTicketErrors(chunk, ticketChunk);
      tickets.push(...ticketChunk);
    }
    return { success: true, tickets };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error(`[Expo Push Error] ${errorMsg}`);
    return { success: false, error: errorMsg };
  }
}

export async function sendBulkPushNotifications(
  tokens: string[],
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<{ attempted: number; sent: number; failed: number }> {
  const validTokens = Array.from(new Set(tokens.filter((token) => Expo.isExpoPushToken(token))));
  const attempted = validTokens.length;

  if (attempted === 0) {
    return { attempted: 0, sent: 0, failed: 0 };
  }

  const messages: ExpoPushMessage[] = validTokens.map((token) => ({
    to: token,
    sound: 'default',
    title,
    body,
    data,
    priority: 'high',
    channelId: 'default',
  }));

  const chunks = expo.chunkPushNotifications(messages);
  let sent = 0;
  let failed = 0;

  for (const chunk of chunks) {
    try {
      const ticketChunk = await expo.sendPushNotificationsAsync(chunk);
      handleTicketErrors(chunk, ticketChunk);
      for (const ticket of ticketChunk) {
        if (ticket.status === 'ok') {
          sent += 1;
        } else {
          failed += 1;
        }
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`[Expo Bulk Push Error] ${errorMsg}`);
      failed += chunk.length;
    }
  }

  return { attempted, sent, failed };
}
