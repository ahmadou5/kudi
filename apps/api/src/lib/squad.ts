import axios, { AxiosError } from 'axios';
import { isRealCredential } from './placeholders';

type SquadVirtualAccount = {
  virtual_account_number: string;
  account_name: string;
  bank_name: string;
  bank_code: string;
  customer_identifier: string;
};

function createSquadClient() {
  const baseUrl =
    process.env.SQUAD_BASE_URL ||
    (process.env.NODE_ENV === 'production'
      ? 'https://api-d.squadco.com'
      : 'https://sandbox-api-d.squadco.com');

  return axios.create({
    baseURL: baseUrl.replace(/\/$/, ''),
    headers: {
      Authorization: `Bearer ${(process.env.SQUAD_SECRET_KEY ?? '').trim()}`,
      'Content-Type': 'application/json',
    },
    timeout: 15000,
  });
}

function wrapSquadError(error: unknown, fallbackMsg: string): never {
  if (error instanceof AxiosError) {
    const message = error.response?.data?.message ?? fallbackMsg;
    throw new Error(`[Squad API] ${message}`);
  }
  if (error instanceof Error && error.message.startsWith('[Squad API]')) {
    throw error;
  }
  throw new Error(`[Squad API] ${error instanceof Error ? error.message : fallbackMsg}`);
}

export interface CreateSquadVirtualAccountParams {
  customerIdentifier: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  mobileNum?: string;
  dob?: string; // Expects mm/dd/yyyy format per Squad API
  email?: string;
  bvn?: string;
  gender?: '1' | '2' | string; // "1" for Male, "2" for Female
  address?: string;
  beneficiaryAccount?: string;
}

function formatSquadDob(dob?: string): string | undefined {
  if (!dob || !dob.trim()) return undefined;
  const trimmed = dob.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const parts = trimmed.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length === 4) {
      // yyyy-mm-dd -> mm/dd/yyyy
      const [year, month, day] = parts;
      return `${month.padStart(2, '0')}/${day.padStart(2, '0')}/${year}`;
    } else if (parts[2].length === 4) {
      // dd-mm-yyyy -> mm/dd/yyyy
      const [day, month, year] = parts;
      return `${month.padStart(2, '0')}/${day.padStart(2, '0')}/${year}`;
    }
  }
  return trimmed;
}

function sanitizeMobileNum(phone?: string): string | null {
  if (!phone || !phone.trim()) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length === 13) {
    return `0${digits.slice(3)}`;
  }
  if (digits.length === 10) {
    return `0${digits}`;
  }
  if (digits.length === 11) {
    return digits;
  }
  return null;
}

export async function createSquadVirtualAccount(
  customerIdentifierOrParams: string | CreateSquadVirtualAccountParams,
  firstName?: string,
  lastName?: string,
  mobileNum?: string,
  bvn?: string
): Promise<SquadVirtualAccount> {
  const params: CreateSquadVirtualAccountParams =
    typeof customerIdentifierOrParams === 'string'
      ? {
          customerIdentifier: customerIdentifierOrParams,
          firstName: firstName || '',
          lastName: lastName || '',
          mobileNum,
          bvn,
        }
      : customerIdentifierOrParams;

  const secretKey = process.env.SQUAD_SECRET_KEY;
  if (!isRealCredential(secretKey)) {
    throw new Error('[Squad API] SQUAD_SECRET_KEY is not configured — cannot issue virtual accounts');
  }

  const cleanFirst = (params.firstName || '').trim();
  const cleanLast = (params.lastName || '').trim();
  if (!cleanFirst || !cleanLast) {
    throw new Error('[Squad API] Customer first name and last name are required to provision a Squad virtual account');
  }

  const cleanPhone = sanitizeMobileNum(params.mobileNum);
  if (!cleanPhone) {
    throw new Error('[Squad API] A valid Nigerian phone number (11 digits) is required to provision a Squad virtual account');
  }

  const cleanDob = formatSquadDob(params.dob);
  if (!cleanDob) {
    throw new Error('[Squad API] Customer date of birth is required to provision a Squad virtual account');
  }

  const cleanAddress = (params.address || '').trim();
  if (!cleanAddress) {
    throw new Error('[Squad API] Customer residential address is required to provision a Squad virtual account');
  }

  try {
    const payload: Record<string, any> = {
      customer_identifier: params.customerIdentifier,
      first_name: cleanFirst,
      last_name: cleanLast,
      mobile_num: cleanPhone,
      dob: cleanDob,
      address: cleanAddress,
      gender: params.gender || '1',
      beneficiary_account: params.beneficiaryAccount || process.env.SQUAD_BENEFICIARY_ACCOUNT,
    };

    if (params.bvn) payload.bvn = params.bvn;
    if (params.middleName) payload.middle_name = params.middleName;
    if (params.email) payload.email = params.email;

    const squad = createSquadClient();
    const res = await squad.post('/virtual-account', payload);

    const data = res.data?.data;
    if (!data?.virtual_account_number) {
      throw new Error('[Squad API] Squad returned no virtual account number');
    }
    return {
      virtual_account_number: data.virtual_account_number,
      account_name: `${cleanFirst} ${cleanLast}`,
      bank_name: data.bank_name ?? 'HabariPay GTBank',
      bank_code: data.bank_code ?? '058',
      customer_identifier: params.customerIdentifier,
    };
  } catch (err) {
    wrapSquadError(err, 'Dedicated VA creation failed');
  }
}
