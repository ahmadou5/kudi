/**
 * One-time idempotent backfill script to provision Privy Stellar deposit wallets
 * (with automatic CAP-33 reserve + USDC trustline sponsorship) for all existing
 * users who don't yet have a Stellar wallet in Postgres.
 *
 * Usage:
 *   pnpm tsx packages/database/scripts/backfill-stellar-wallets.ts
 *   pnpm tsx packages/database/scripts/backfill-stellar-wallets.ts --dry-run
 */

import 'dotenv/config';
import { prisma } from '../src/index';
import { SelfCustodyProvider } from '@kudi/chains';

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  const custody = new SelfCustodyProvider();

  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      wallets: {
        select: { chain: true, address: true }
      }
    }
  });

  const missing = users.filter(
    (u) =>
      !u.wallets.some(
        (w) => w.chain?.toLowerCase().includes('stellar') || /^G[A-Z2-7]{55}$/.test(w.address || '')
      )
  );

  console.log(`[Stellar Backfill] Found ${users.length} total users; ${missing.length} missing a Stellar wallet.`);
  if (DRY_RUN) {
    console.log('[Stellar Backfill] --dry-run enabled; no wallets will be created.');
    return;
  }

  let created = 0;
  let failed = 0;

  for (const user of missing) {
    try {
      const wallet = await custody.generateWallet(user.id, 'stellar');
      const privyWalletId =
        typeof wallet.metadata?.privyWalletId === 'string' ? wallet.metadata.privyWalletId : null;

      await prisma.wallet.create({
        data: {
          userId: user.id,
          chain: 'stellar',
          address: wallet.address,
          privyWalletId,
          custodyType: privyWalletId ? 'SERVER_CUSTODY' : 'SELF_CUSTODY',
          metadata: wallet.metadata ? JSON.stringify(wallet.metadata) : null
        }
      });

      created++;
      console.log(
        `[Stellar Backfill] ✅ ${user.id} (${user.email || 'no-email'}) -> ${wallet.address} (sponsored: ${Boolean(wallet.metadata?.stellarSponsored)})`
      );
    } catch (err) {
      failed++;
      console.error(
        `[Stellar Backfill] ❌ Failed for ${user.id}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  console.log(`[Stellar Backfill] Complete. Created: ${created}, Failed: ${failed}.`);
}

main()
  .catch((err) => {
    console.error('[Stellar Backfill] Fatal error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

