import { TransactionRecord, MemberId, PaidForTarget, PaymentMethod, TransactionType } from '../types/finance.ts';

/**
 * Computes a deterministic row hash over the 13 core spreadsheet columns.
 * Used to detect app-side vs sheet-side modifications and prevent infinite sync loops.
 */
export function computeTransactionRowHash(tx: {
  date: string;
  merchant: string;
  category: string;
  amountAed: number;
  inrEquivalent: number;
  paymentMethod: string;
  walletId: string;
  type: string;
  memberId: string;
  paidFor: string;
  note: string;
  monthKey: string;
  txId: string;
}): string {
  const canonical = [
    (tx.date || '').trim(),
    (tx.merchant || '').trim().toLowerCase(),
    (tx.category || '').trim(),
    Number(tx.amountAed || 0).toFixed(2),
    Number(tx.inrEquivalent || 0).toFixed(2),
    (tx.paymentMethod || '').trim(),
    (tx.walletId || '').trim(),
    (tx.type || '').trim(),
    (tx.memberId || '').trim(),
    (tx.paidFor || '').trim(),
    (tx.note || '').trim(),
    (tx.monthKey || '').trim(),
    (tx.txId || '').trim(),
  ].join('|');

  // FNV-1a 32-bit deterministic hash
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = (hash * 0x01000193) >>> 0;
  }
  return 'H-' + hash.toString(16).toUpperCase().padStart(8, '0');
}

export function formatAed(amount: number, showSign = false): string {
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-AE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(abs);
  const prefix = showSign ? (amount > 0 ? '+AED ' : amount < 0 ? '-AED ' : 'AED ') : amount < 0 ? '-AED ' : 'AED ';
  return `${prefix}${formatted}`;
}

export function formatInr(amount: number, showSign = false): string {
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(abs));
  const prefix = showSign ? (amount > 0 ? '+₹' : amount < 0 ? '-₹' : '₹') : amount < 0 ? '-₹' : '₹';
  return `${prefix}${formatted}`;
}

export function formatInrPrecise(amount: number): string {
  return '₹' + new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function generateTxId(dateStr: string, existingIds: Set<string>): string {
  const monthPart = (dateStr || '2026-11').slice(0, 7).replace('-', '');
  for (let seq = 1; seq < 9999; seq++) {
    const candidate = `TX-${monthPart}-${String(seq).padStart(3, '0')}`;
    if (!existingIds.has(candidate)) {
      return candidate;
    }
  }
  return `TX-${monthPart}-${Date.now().toString().slice(-4)}`;
}

export const CORE_SHEET_HEADERS = [
  'Date',
  'Merchant',
  'Category',
  'Amount (AED)',
  'INR Equivalent',
  'Payment Method',
  'Wallet ID',
  'Type',
  'Member ID',
  'Paid For',
  'Note',
  'Month Key',
  'Tx ID',
  'FX Rate',
  'Created By',
  'Last Modified By',
  'Updated At',
  'Row Hash',
];

export function transactionToSheetRow(tx: TransactionRecord, headers: string[] = CORE_SHEET_HEADERS): (string | number)[] {
  const fieldMap: Record<string, string | number> = {
    'date': tx.date,
    'merchant': tx.merchant,
    'category': tx.category,
    'amount (aed)': Number(tx.amountAed.toFixed(2)),
    'amount': Number(tx.amountAed.toFixed(2)),
    'inr equivalent': Number(tx.inrEquivalent.toFixed(2)),
    'inr': Number(tx.inrEquivalent.toFixed(2)),
    'payment method': tx.paymentMethod,
    'wallet id': tx.walletId,
    'type': tx.type,
    'member id': tx.memberId,
    'paid for': tx.paidFor,
    'note': tx.note,
    'month key': tx.monthKey,
    'tx id': tx.txId,
    'fx rate': Number((tx.exchangeRateUsed || 23.5).toFixed(4)),
    'created by': tx.createdBy,
    'last modified by': tx.lastModifiedBy,
    'updated at': tx.updatedAt,
    'row hash': tx.rowHash,
  };

  return headers.map((h) => {
    const key = h.trim().toLowerCase();
    return fieldMap[key] !== undefined ? fieldMap[key] : '';
  });
}

export function sheetRowToTransaction(
  row: any[],
  headers: string[],
  currentFxRate: number,
  rowIndex1Based?: number
): TransactionRecord | null {
  const getCol = (names: string[]): string => {
    for (const name of names) {
      const idx = headers.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
      if (idx !== -1 && row[idx] !== undefined && row[idx] !== null) {
        return String(row[idx]).trim();
      }
    }
    return '';
  };

  const txId = getCol(['Tx ID', 'TxID', 'Transaction ID', 'ID']);
  const merchant = getCol(['Merchant', 'Description', 'Payee']);
  const amountStr = getCol(['Amount (AED)', 'Amount', 'AED']).replace(/[^0-9.-]/g, '');
  if (!txId && !merchant && !amountStr) {
    return null;
  }

  const dateRaw = getCol(['Date', 'Transaction Date']) || new Date().toISOString().slice(0, 10);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw) ? dateRaw : new Date().toISOString().slice(0, 10);
  const monthKey = getCol(['Month Key', 'Month']) || date.slice(0, 7);
  const amountAed = Math.abs(parseFloat(amountStr) || 0);
  const fxRateRaw = parseFloat(getCol(['FX Rate', 'Exchange Rate']).replace(/[^0-9.]/g, ''));
  const inrRaw = parseFloat(getCol(['INR Equivalent', 'INR']).replace(/[^0-9.-]/g, ''));

  const exchangeRateUsed = fxRateRaw > 0
    ? fxRateRaw
    : (amountAed > 0 && inrRaw > 0 ? Number((inrRaw / amountAed).toFixed(4)) : currentFxRate);

  const inrEquivalent = inrRaw > 0
    ? Number(inrRaw.toFixed(2))
    : Number((amountAed * exchangeRateUsed).toFixed(2));

  const rawMember = getCol(['Member ID', 'Member']);
  const memberId: MemberId =
    rawMember.toUpperCase().includes('WIFE') || rawMember === 'M-WIFE' ? 'M-WIFE' : 'M-HUSBAND';

  const rawType = getCol(['Type']);
  const type: TransactionType =
    rawType.toLowerCase() === 'income'
      ? 'Income'
      : rawType.toLowerCase() === 'transfer'
      ? 'Transfer'
      : 'Expense';

  const rawPaidFor = getCol(['Paid For']);
  const paidFor: PaidForTarget =
    rawPaidFor.toLowerCase() === 'husband'
      ? 'Husband'
      : rawPaidFor.toLowerCase() === 'wife'
      ? 'Wife'
      : 'Shared';

  const paymentMethod = (getCol(['Payment Method', 'Method']) || 'Credit Card') as PaymentMethod;
  const walletId = getCol(['Wallet ID', 'Wallet']) || 'W-ENBD-SHARED';
  const category = getCol(['Category']) || 'Groceries & Household';
  const note = getCol(['Note', 'Notes', 'Memo']);
  const createdBy = (getCol(['Created By']) === 'M-WIFE' ? 'M-WIFE' : memberId) as MemberId;
  const lastModifiedBy = (getCol(['Last Modified By']) === 'M-WIFE' ? 'M-WIFE' : memberId) as MemberId;
  const updatedAt = getCol(['Updated At']) || new Date().toISOString();

  const finalTxId = txId || `TX-${monthKey.replace('-', '')}-S${rowIndex1Based || Math.floor(Math.random() * 900 + 100)}`;

  const baseObj = {
    txId: finalTxId,
    date,
    merchant: merchant || 'Spreadsheet Entry',
    category,
    amountAed,
    inrEquivalent,
    paymentMethod,
    walletId,
    type,
    memberId,
    paidFor,
    note,
    monthKey,
    exchangeRateUsed,
    createdBy,
    lastModifiedBy,
    createdAt: updatedAt,
    updatedAt,
    sheetRowNumber: rowIndex1Based,
  };

  const rowHash = computeTransactionRowHash(baseObj);
  return {
    ...baseObj,
    rowHash,
  };
}
