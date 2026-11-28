import React, { useState, useEffect, useMemo } from 'react';
import {
  TransactionRecord,
  CategoryItem,
  WalletRecord,
  FamilyMember,
  MemberId,
  PaidForTarget,
  PaymentMethod,
  TransactionType,
} from '../types/finance.ts';
import {
  computeTransactionRowHash,
  formatAed,
  formatInrPrecise,
  generateTxId,
} from '../utils/financeUtils.ts';
import { AlertCircle, ArrowRightLeft, Lock, Unlock, X } from 'lucide-react';

interface TransactionModalProps {
  open: boolean;
  initialTx?: TransactionRecord | null;
  activeMember: MemberId;
  members: FamilyMember[];
  categories: CategoryItem[];
  wallets: WalletRecord[];
  existingTransactions: TransactionRecord[];
  currentFxRate: number;
  onSave: (tx: TransactionRecord) => void;
  onClose: () => void;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Credit Card',
  'Debit Card',
  'Bank Transfer',
  'Apple Pay',
  'Cash',
  'Direct Debit',
  'UPI / NRE Transfer',
];

export const TransactionModal: React.FC<TransactionModalProps> = ({
  open,
  initialTx,
  activeMember,
  members,
  categories,
  wallets,
  existingTransactions,
  currentFxRate,
  onSave,
  onClose,
}) => {
  const isEditing = Boolean(initialTx);

  const [date, setDate] = useState('2026-11-27');
  const [merchant, setMerchant] = useState('');
  const [type, setType] = useState<TransactionType>('Expense');
  const [category, setCategory] = useState('Groceries & Household');
  const [amountAed, setAmountAed] = useState('100');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Credit Card');
  const [walletId, setWalletId] = useState('W-ENBD-SHARED');
  const [memberId, setMemberId] = useState<MemberId>(activeMember);
  const [paidFor, setPaidFor] = useState<PaidForTarget>('Shared');
  const [note, setNote] = useState('');
  const [txId, setTxId] = useState('');
  const [customFxRate, setCustomFxRate] = useState(String(currentFxRate));
  const [useManualRate, setUseManualRate] = useState(false);

  const existingIds = useMemo(
    () => new Set(existingTransactions.map((t) => t.txId)),
    [existingTransactions]
  );

  useEffect(() => {
    if (!open) return;
    if (initialTx) {
      setDate(initialTx.date);
      setMerchant(initialTx.merchant);
      setType(initialTx.type);
      setCategory(initialTx.category);
      setAmountAed(String(initialTx.amountAed));
      setPaymentMethod(initialTx.paymentMethod);
      setWalletId(initialTx.walletId);
      setMemberId(initialTx.memberId);
      setPaidFor(initialTx.paidFor);
      setNote(initialTx.note);
      setTxId(initialTx.txId);
      setCustomFxRate(String(initialTx.exchangeRateUsed));
      setUseManualRate(Boolean(initialTx.isManualRate));
    } else {
      const today = new Date().toISOString().slice(0, 10);
      setDate(today);
      setMerchant('');
      setType('Expense');
      setCategory('Groceries & Household');
      setAmountAed('');
      setPaymentMethod('Credit Card');
      setWalletId(wallets[0]?.walletId || 'W-ENBD-SHARED');
      setMemberId(activeMember);
      setPaidFor('Shared');
      setNote('');
      setTxId(generateTxId(today, existingIds));
      setCustomFxRate(String(currentFxRate));
      setUseManualRate(false);
    }
  }, [open, initialTx, activeMember, currentFxRate, existingIds, wallets]);

  // Update auto-generated Tx ID if date changes on new entry
  const handleDateChange = (newDate: string) => {
    setDate(newDate);
    if (!isEditing) {
      setTxId(generateTxId(newDate, existingIds));
    }
  };

  const numericAmount = Math.max(0, parseFloat(amountAed) || 0);
  const effectiveFxRate = isEditing
    ? useManualRate
      ? Math.max(0.01, parseFloat(customFxRate) || initialTx!.exchangeRateUsed)
      : initialTx!.exchangeRateUsed
    : useManualRate
    ? Math.max(0.01, parseFloat(customFxRate) || currentFxRate)
    : currentFxRate;

  const historicalInr = Number((numericAmount * effectiveFxRate).toFixed(2));
  const todaysInr = Number((numericAmount * currentFxRate).toFixed(2));

  // Duplicate transaction detection
  const potentialDuplicate = useMemo(() => {
    if (!merchant.trim() || numericAmount <= 0) return null;
    return existingTransactions.find(
      (t) =>
        t.txId !== txId &&
        t.date === date &&
        t.merchant.trim().toLowerCase() === merchant.trim().toLowerCase() &&
        Math.abs(t.amountAed - numericAmount) < 0.01
    );
  }, [existingTransactions, txId, date, merchant, numericAmount]);

  if (!open) return null;

  const filteredCategories = categories.filter((c) =>
    type === 'Income' ? c.type === 'Income' : c.type === 'Expense'
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!merchant.trim() || numericAmount <= 0) return;

    const monthKey = date.slice(0, 7);
    const now = new Date().toISOString();
    const recordBase = {
      txId: txId.trim() || generateTxId(date, existingIds),
      date,
      merchant: merchant.trim(),
      category,
      amountAed: Number(numericAmount.toFixed(2)),
      inrEquivalent: historicalInr,
      paymentMethod,
      walletId,
      type,
      memberId,
      paidFor,
      note: note.trim(),
      monthKey,
      exchangeRateUsed: Number(effectiveFxRate.toFixed(4)),
      isManualRate: useManualRate,
      createdBy: initialTx ? initialTx.createdBy : activeMember,
      lastModifiedBy: activeMember,
      createdAt: initialTx ? initialTx.createdAt : now,
      updatedAt: now,
    };

    const rowHash = computeTransactionRowHash(recordBase);
    onSave({
      ...recordBase,
      rowHash,
      lastSyncedHash: initialTx?.lastSyncedHash,
      sheetRowNumber: initialTx?.sheetRowNumber,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl my-8">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              {isEditing ? `Edit Transaction · ${txId}` : 'Record Family Transaction'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Synchronizes with Google Sheets 13-column schema · Historical INR rate preserved
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {/* Type & Tx ID Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Transaction Type
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                {(['Expense', 'Income', 'Transfer'] as TransactionType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setType(t);
                      const match = categories.find((c) =>
                        t === 'Income' ? c.type === 'Income' : c.type === 'Expense'
                      );
                      if (match) setCategory(match.name);
                    }}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      type === t
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Date
                </label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Tx ID (Month: {date.slice(0, 7)})
                </label>
                <input
                  type="text"
                  readOnly={isEditing}
                  value={txId}
                  onChange={(e) => setTxId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-600 dark:text-slate-400"
                />
              </div>
            </div>
          </div>

          {/* Merchant & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Merchant / Payee
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Waitrose Dubai Mall, DEWA, Emaar"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              >
                {filteredCategories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Primary AED Amount & Dual-Currency Historical vs Today INR Card */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Amount in Primary Currency (AED)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    AED
                  </span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="0.00"
                    value={amountAed}
                    onChange={(e) => setAmountAed(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-12 pr-3 py-2.5 text-base font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    {useManualRate ? (
                      <Unlock className="h-3.5 w-3.5 text-amber-600" />
                    ) : (
                      <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    <span>Transaction FX Rate (1 AED → INR)</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setUseManualRate(!useManualRate)}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    {useManualRate ? 'Use Locked Rate' : 'Override Rate'}
                  </button>
                </div>
                <input
                  type="number"
                  step="0.0001"
                  min="1"
                  disabled={!useManualRate}
                  value={useManualRate ? customFxRate : effectiveFxRate}
                  onChange={(e) => setCustomFxRate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 disabled:opacity-75 tabular-nums"
                />
              </div>
            </div>

            {/* Historical vs Today INR Comparison Strip */}
            <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  Historical INR (Stored @ ₹{effectiveFxRate.toFixed(2)}):
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatInrPrecise(historicalInr)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <ArrowRightLeft className="h-3 w-3" />
                  Today’s INR Equivalent (@ ₹{currentFxRate.toFixed(2)}):
                </span>
                <span className="font-mono font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                  {formatInrPrecise(todaysInr)}
                </span>
              </div>
            </div>
          </div>

          {/* Duplicate Warning Banner */}
          {potentialDuplicate && (
            <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-3 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">Potential Duplicate Detected:</span> Transaction{' '}
                <span className="font-mono">{potentialDuplicate.txId}</span> already exists on{' '}
                {potentialDuplicate.date} for {potentialDuplicate.merchant} (
                {formatAed(potentialDuplicate.amountAed)}).
              </div>
            </div>
          )}

          {/* Wallet, Payment Method, Member, Paid For */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Wallet / Account
              </label>
              <select
                value={walletId}
                onChange={(e) => setWalletId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {wallets.map((w) => (
                  <option key={w.walletId} value={w.walletId}>
                    {w.name} ({w.walletId})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Payment Method
              </label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {PAYMENT_METHODS.map((pm) => (
                  <option key={pm} value={pm}>
                    {pm}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Family Member (Paid By / Recorded By)
              </label>
              <select
                value={memberId}
                onChange={(e) => setMemberId(e.target.value as MemberId)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.role} — {m.name} ({m.id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Paid For (Expense Allocation)
              </label>
              <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                {(['Shared', 'Husband', 'Wife'] as PaidForTarget[]).map((target) => (
                  <button
                    key={target}
                    type="button"
                    onClick={() => setPaidFor(target)}
                    className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      paidFor === target
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {target}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Note */}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Note / Memo
            </label>
            <input
              type="text"
              placeholder="Optional description or invoice details"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-5 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              {isEditing ? 'Save Changes & Queue Sync' : 'Add Transaction'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
