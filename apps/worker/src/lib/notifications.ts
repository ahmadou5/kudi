import { prisma } from '@kudi/database';
import { REDACTED } from '@kudi/config';

const EXPO_PUSH_TIMEOUT_MS = 10_000;

interface ExpoPushTicket {
  status?: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: {
    error?: string;
    [key: string]: unknown;
  };
}

/**
 * Dispatch an Expo push notification with optional `EXPO_ACCESS_TOKEN` Bearer auth,
 * strict HTTP `res.ok` checking, ticket error inspection, and automatic pruning of
 * dead (`DeviceNotRegistered`) push tokens from `"User"` in Postgres.
 */
export async function sendExpoPushNotification(
  pushToken: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
  userId?: string
): Promise<{ ok: boolean; prunedDeadToken?: boolean; error?: string }> {
  if (!pushToken || typeof pushToken !== 'string') {
    return { ok: false, error: 'Missing push token' };
  }

  const trimmedToken = pushToken.trim();
  if (!trimmedToken) {
    return { ok: false, error: 'Empty push token' };
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Accept-Encoding': 'gzip, deflate',
    'Content-Type': 'application/json'
  };

  const expoAccessToken = process.env.EXPO_ACCESS_TOKEN?.trim();
  if (expoAccessToken) {
    headers.Authorization = `Bearer ${expoAccessToken}`;
  }

  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        to: trimmedToken,
        sound: 'default',
        priority: 'high',
        channelId: 'default',
        title,
        body,
        data: data || {}
      }),
      signal: AbortSignal.timeout(EXPO_PUSH_TIMEOUT_MS)
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const errorMsg = `Expo Push HTTP ${response.status}: ${errText.slice(0, 200)}`;
      console.warn(`[Push Engine] ⚠️ Push delivery failed for ${REDACTED}: ${errorMsg}`);
      return { ok: false, error: errorMsg };
    }

    const resData = (await response.json().catch(() => null)) as {
      data?: ExpoPushTicket | ExpoPushTicket[];
      errors?: Array<{ code?: string; message?: string }>;
    } | null;

    if (Array.isArray(resData?.errors) && resData.errors.length > 0) {
      const topErr = resData.errors.map((e) => e.message || e.code || 'unknown').join('; ');
      console.warn(`[Push Engine] ⚠️ Expo Push API returned errors for ${REDACTED}: ${topErr}`);
      return { ok: false, error: topErr };
    }

    const tickets: ExpoPushTicket[] = Array.isArray(resData?.data)
      ? resData.data
      : resData?.data
        ? [resData.data]
        : [];

    for (const ticket of tickets) {
      if (ticket?.status === 'error') {
        const errorCode = ticket.details?.error;
        const ticketErr = ticket.message || errorCode || 'Expo ticket error';
        console.warn(
          `[Push Engine] ⚠️ Push ticket error for ${REDACTED}: ${ticketErr}${errorCode ? ` (${errorCode})` : ''}`
        );

        if (errorCode === 'DeviceNotRegistered') {
          try {
            await prisma.user.updateMany({
              where: userId
                ? { id: userId, expoPushToken: trimmedToken }
                : { expoPushToken: trimmedToken },
              data: { expoPushToken: null }
            });
            console.log(
              `[Push Engine] 🧹 Pruned dead DeviceNotRegistered expoPushToken${userId ? ` for user ${userId}` : ''}.`
            );
            return { ok: false, prunedDeadToken: true, error: ticketErr };
          } catch (pruneErr: unknown) {
            console.warn(
              `[Push Engine] ⚠️ Failed to prune dead expoPushToken:`,
              pruneErr instanceof Error ? pruneErr.message : String(pruneErr)
            );
          }
        }
        return { ok: false, error: ticketErr };
      }
    }

    console.log(`[Push Engine] 📲 Push notification dispatched to ${REDACTED}`);
    return { ok: true };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[Push Engine] ⚠️ Error dispatching push notification: ${msg}`);
    return { ok: false, error: msg };
  }
}

/**
 * Create an in-app `Notification` row and best-effort dispatch an Expo Push notification
 * to the user's registered `expoPushToken`.
 */
export async function createInAppAndPushNotification(params: {
  userId: string;
  title: string;
  body: string;
  type: string;
  data?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.notification.create({
      data: {
        userId: params.userId,
        title: params.title,
        body: params.body,
        type: params.type,
        data: params.data ? JSON.stringify(params.data) : null
      }
    });
  } catch (err: unknown) {
    console.warn(
      `[Notifications] ⚠️ Failed to persist in-app notification for user ${params.userId}:`,
      err instanceof Error ? err.message : String(err)
    );
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { expoPushToken: true }
    });
    if (user?.expoPushToken) {
      await sendExpoPushNotification(
        user.expoPushToken,
        params.title,
        params.body,
        params.data,
        params.userId
      );
    }
  } catch (err: unknown) {
    console.warn(
      `[Notifications] ⚠️ Push dispatch error for user ${params.userId}:`,
      err instanceof Error ? err.message : String(err)
    );
  }
}
