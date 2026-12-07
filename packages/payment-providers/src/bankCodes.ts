/**
 * Shared bank-code normalization and account-name validation helpers
 * for Nigerian payout providers (Bachs and Squad).
 */

/**
 * Rejects empty strings and generic placeholder names like
 * "Verified Account", "Squad Verified Account", "Verified Recipient", etc.
 */
export function isPlaceholderAccountName(name: unknown): boolean {
  if (typeof name !== 'string') return true;
  const trimmed = name.trim();
  if (!trimmed) return true;
  return (
    /\bverified\s+(account|recipient|user)\b/i.test(trimmed) ||
    /^demo\s+account\b/i.test(trimmed) ||
    /^test\s+account\b/i.test(trimmed)
  );
}

/**
 * Maps standard CBN / nigerianbanks.xyz bank codes (3-digit / 5-digit / 6-digit)
 * to Squad's 6-digit NIP bank codes required by `/payout/account/lookup` and `/payout/transfer`.
 */
export const CBN_TO_SQUAD_NIP_CODE: Record<string, string> = {
  // Commercial banks
  '044': '000014', // Access Bank
  '063': '000005', // Access Bank (Diamond)
  '023': '000009', // Citibank Nigeria
  '050': '000010', // Ecobank Nigeria
  '070': '000007', // Fidelity Bank
  '011': '000016', // First Bank of Nigeria
  '214': '000003', // FCMB
  '058': '000013', // GTBank
  '030': '000020', // Heritage Bank
  '301': '000006', // Jaiz Bank
  '082': '000002', // Keystone Bank
  '304': '000029', // Lotus Bank
  '076': '000008', // Polaris Bank
  '101': '000023', // Providus Bank
  '221': '000012', // Stanbic IBTC Bank
  '068': '000021', // Standard Chartered Bank
  '232': '000001', // Sterling Bank
  '100': '000022', // SunTrust Bank
  '302': '000026', // TAJBank
  '102': '000025', // Titan Trust Bank
  '318': '000025', // Titan Trust Bank (alt)
  '032': '000018', // Union Bank of Nigeria
  '033': '000004', // United Bank for Africa (UBA)
  '215': '000011', // Unity Bank
  '035': '000017', // Wema Bank
  '035A': '000017', // ALAT by Wema
  '057': '000015', // Zenith Bank
  '103': '000027', // Globus Bank
  '307': '000027', // Globus Bank (alt)
  '104': '000030', // Parallex Bank
  '105': '000031', // PremiumTrust Bank
  '315': '000031', // PremiumTrust Bank (alt)
  '106': '000034', // Signature Bank
  '107': '000036', // Optimus Bank
  '305': '000036', // Optimus Bank (alt)

  // Digital banks, MFBs & PSBs
  '999992': '100004', // OPay
  '999991': '100033', // PalmPay
  '50515': '090405', // Moniepoint MFB
  '50211': '090267', // Kuda Bank
  '565': '100026', // Carbon
  '50126': '100026', // Carbon (alt)
  '51318': '090551', // FairMoney MFB
  '566': '090110', // VFD MFB
  '50304': '090110', // VFD MFB (alt)
  '120001': '120001', // 9PSB
  '120003': '120003', // MTN MoMo PSB
  '120004': '120004', // Airtel Smartcash PSB
  '120002': '120002', // HopePSB
  '100002': '100002', // Paga
  '090616': '100002', // Paga (alt)
  '51226': '090328', // Eyowo
  '50746': '090286', // Safe Haven MFB
  '51113': '090286', // Safe Haven MFB (alt)
  '50739': '090175', // Rubies MFB
  '51310': '090325', // Sparkle MFB
  '50992': '090136', // Baobab MFB
  '50823': '090154', // CEMCS MFB
};

/**
 * Converts a CBN/nigerianbanks.xyz bank code to Squad's 6-digit NIP code when known.
 */
export function toSquadBankCode(bankCode: string): string {
  const clean = String(bankCode || '').trim();
  return CBN_TO_SQUAD_NIP_CODE[clean] || clean;
}

/**
 * Alternate codes for common Nigerian digital banks/fintechs where providers
 * disagree between CBN/Paystack codes and 6-digit NIP codes.
 */
export const BANK_CODE_ALTERNATES: Record<string, string[]> = {
  '999992': ['100004', '305'], // OPay
  '100004': ['999992'], // OPay
  '999991': ['100033'], // PalmPay
  '100033': ['999991'], // PalmPay
  '50515': ['090405'], // Moniepoint MFB
  '090405': ['50515'], // Moniepoint MFB
  '50211': ['090267'], // Kuda Bank
  '090267': ['50211'], // Kuda Bank
  '035A': ['035'], // ALAT by Wema -> Wema
  '51318': ['090551'], // FairMoney
  '090551': ['51318'], // FairMoney
  '566': ['090110', '50304'], // VFD MFB
  '50304': ['090110', '566'], // VFD MFB
  '090110': ['566', '50304'], // VFD MFB
};

