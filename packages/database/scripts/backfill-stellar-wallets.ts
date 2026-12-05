/**
 * One-time idempotent backfill script to provision Privy Stellar deposit wallets
 * (with automatic CAP-33 reserve + USDC trustline sponsorship) for all existing
 * users who don't yet have a Stellar wallet in Postgres.
 *
 * Usage:
 *   pnpm tsx packages/database/scripts/backfill-stellar-wallets.ts
 *   pnpm tsx packages/database/scripts/backfill-stellar-wallets.ts --dry-run
 */

import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');
import 'dotenv/config';
import { prisma } from '../src/index';
import { SelfCustodyProvider, StellarProvider } from '../../chains/dist/index.js';

const DRY_RUN = process.argv.includes('--dry-run');

async function main() {
  const custody = new SelfCustodyProvider();
  const stellar = new StellarProvider({
    gasWalletId: process.env.PRIVY_STELLAR_GAS_WALLET_ID || '',
    gasWalletPubkey: process.env.PRIVY_STELLAR_GAS_WALLET_PUBKEY || '',
    network: process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet',
    horizonUrl: process.env.STELLAR_HORIZON_URL
  });

  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      wallets: {
        select: { id: true, chain: true, address: true, privyWalletId: true, metadata: true }
      }
    }
  });

  const missing = users.filter(
    (u) =>
      !u.wallets.some(
        (w) => w.chain?.toLowerCase().includes('stellar') || /^G[A-Z2-7]{55}$/.test(w.address || '')
      )
  );

  const unsponsored = users
    .map((u) => {
      const w = u.wallets.find(
        (x) => x.chain?.toLowerCase().includes('stellar') || /^G[A-Z2-7]{55}$/.test(x.address || '')
      );
      if (!w || !w.privyWalletId) return null;
      const meta = w.metadata ? JSON.parse(w.metadata) : {};
      if (meta.stellarSponsored === true) return null;
      return { user: u, wallet: w, meta };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  console.log(
    `[Stellar Backfill] Found ${users.length} total users; ${missing.length} missing a Stellar wallet; ${unsponsored.length} awaiting CAP-33 sponsorship.`
  );
  if (DRY_RUN) {
    console.log('[Stellar Backfill] --dry-run enabled; no wallets will be created.');
    return;
  }

  let created = 0;
  let sponsoredCount = 0;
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

  for (const { user, wallet, meta } of unsponsored) {
    try {
      const res = await stellar.sponsorAccountAndTrustline({
        userWalletId: wallet.privyWalletId!,
        userPubkey: wallet.address
      });
      await prisma.wallet.update({
        where: { id: wallet.id },
        data: {
          metadata: JSON.stringify({
            ...meta,
            stellarSponsored: true,
            stellarActivationTxHash: res.txHash || meta.stellarActivationTxHash,
            sponsoredAssets: res.sponsoredAssets
          })
        }
      });
      sponsoredCount++;
      console.log(
        `[Stellar Backfill] ⚡ Sponsored CAP-33 for ${user.id} (${user.email || 'no-email'}) -> ${wallet.address} (tx: ${res.txHash || 'already-active'})`
      );
    } catch (err) {
      failed++;
      console.error(
        `[Stellar Backfill] ❌ CAP-33 sponsor failed for ${user.id}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  console.log(`[Stellar Backfill] Complete. Created: ${created}, Sponsored: ${sponsoredCount}, Failed: ${failed}.`);
}

main()
  .catch((err) => {
    console.error('[Stellar Backfill] Fatal error:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

