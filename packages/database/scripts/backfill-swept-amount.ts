#!/usr/bin/env npx tsx
/**
 * Backfill script: normalize Deposit rows that have a recorded cashOutTxHash
 * but are missing cashOutStatus / cashOutType.
 *
 * Uses strictly parameterized Prisma queries ($queryRaw / $executeRaw) and
 * aligns with the current Deposit schema columns (no legacy sweepStatus /
 * sweptAmountUSDC columns).
 *
 * Usage: npx tsx packages/database/scripts/backfill-swept-amount.ts
 */

import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('[Backfill] Checking Deposit rows with cashOutTxHash and missing cashOutStatus...');

  const pendingDeposits = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM "Deposit"
    WHERE "cashOutTxHash" IS NOT NULL
      AND "cashOutStatus" IS NULL
  `;

  console.log(`[Backfill] Found ${pendingDeposits.length} Deposit row(s) needing cashOutStatus backfill`);

  if (pendingDeposits.length === 0) {
    console.log('[Backfill] Nothing to backfill. Exiting.');
    return;
  }

  const batchSize = 100;
  let updated = 0;

  for (let i = 0; i < pendingDeposits.length; i += batchSize) {
    const ids = pendingDeposits.slice(i, i + batchSize).map((row) => row.id);

    const affected = await prisma.$executeRaw`
      UPDATE "Deposit"
      SET "cashOutStatus" = 'CONFIRMED',
          "cashOutType" = COALESCE("cashOutType", 'CRYPTO'),
          "updatedAt" = NOW()
      WHERE id = ANY(${ids}::text[])
        AND "cashOutTxHash" IS NOT NULL
        AND "cashOutStatus" IS NULL
    `;

    updated += Number(affected);
    console.log(`[Backfill] Updated ${updated}/${pendingDeposits.length} deposits...`);
  }

  console.log(`[Backfill] Complete. Updated ${updated} deposit(s).`);
}

main()
  .catch((err) => {
    console.error('[Backfill] Failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
