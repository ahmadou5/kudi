import { prisma } from '@kudi/database';

export type OperatorAlertSeverity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';

export interface UpsertOperatorAlertParams {
  type: string;
  severity: OperatorAlertSeverity;
  title: string;
  body: string;
  reference: string;
  metadata?: Record<string, unknown>;
}

/**
 * Upsert a deduplicated OperatorAlert keyed on `@@unique([type, reference])`.
 * Prevents alert spam across recurring worker polling loops while refreshing
 * severity, payload, and `updatedAt` when an issue persists or recurs.
 */
export async function upsertOperatorAlert(params: UpsertOperatorAlertParams): Promise<void> {
  const metadataJson = params.metadata ? JSON.stringify(params.metadata) : null;
  try {
    await prisma.$executeRaw`
      INSERT INTO "OperatorAlert" (
        id,
        type,
        severity,
        status,
        title,
        body,
        reference,
        metadata,
        "createdAt",
        "updatedAt"
      ) VALUES (
        gen_random_uuid(),
        ${params.type},
        ${params.severity},
        'OPEN',
        ${params.title},
        ${params.body},
        ${params.reference},
        ${metadataJson},
        NOW(),
        NOW()
      )
      ON CONFLICT (type, reference) DO UPDATE SET
        severity = EXCLUDED.severity,
        status = 'OPEN',
        title = EXCLUDED.title,
        body = EXCLUDED.body,
        metadata = EXCLUDED.metadata,
        "updatedAt" = NOW()
    `;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[OperatorAlert] Failed to upsert alert (${params.type}/${params.reference}): ${msg}`);
  }
}
