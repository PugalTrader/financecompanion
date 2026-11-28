import React, { useMemo, useState, useRef } from 'react';
import {
  FamilyFinanceState,
  MemberId,
  TransactionRecord,
} from '../types/finance.ts';
import {
  CORE_SHEET_HEADERS,
  formatAed,
  formatInrPrecise,
  sheetRowToTransaction,
  transactionToSheetRow,
} from '../utils/financeUtils.ts';
import {
  ArrowUpDown,
  Download,
  Edit2,
  Eye,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface TransactionsViewProps {
  state: FamilyFinanceState;
  activeMember: MemberId;
  onAddTransaction: () => void;
  onEditTransaction: (tx: TransactionRecord) => void;
  onDeleteTransaction: (tx: TransactionRecord) => void;
  onBulkImport: (records: TransactionRecord[]) => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  state,
  onAddTransaction,
  onEditTransaction,
  onDeleteTransaction,
  onBulkImport,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [memberFilter, setMemberFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [walletFilter, setWalletFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [sortField, setSortField] = useState<'date' | 'amountAed' | 'merchant'>('date');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [inspectedTx, setInspectedTx] = useState<TransactionRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const months = useMemo(() => {
    const s = new Set<string>();
    state.transactions.forEach((t) => s.add(t.monthKey));
    return Array.from(s).sort().reverse();
  }, [state.transactions]);

  const paymentMethods = useMemo(() => {
    const s = new Set<string>();
    state.transactions.forEach((t) => s.add(t.paymentMethod));
    return Array.from(s).sort();
  }, [state.transactions]);

  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.transactions
      .filter((tx) => {
        if (monthFilter !== 'ALL' && tx.monthKey !== monthFilter) return false;
        if (memberFilter !== 'ALL' && tx.memberId !== memberFilter) return false;
        if (categoryFilter !== 'ALL' && tx.category !== categoryFilter) return false;
        if (walletFilter !== 'ALL' && tx.walletId !== walletFilter) return false;
        if (paymentFilter !== 'ALL' && tx.paymentMethod !== paymentFilter) return false;
        if (typeFilter !== 'ALL' && tx.type !== typeFilter) return false;
        if (q) {
          const hay = `${tx.merchant} ${tx.note} ${tx.txId} ${tx.category} ${tx.walletId}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'date') {
          cmp = a.date.localeCompare(b.date) || a.txId.localeCompare(b.txId);
        } else if (sortField === 'amountAed') {
          cmp = a.amountAed - b.amountAed;
        } else {
          cmp = a.merchant.localeCompare(b.merchant);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [
    state.transactions,
    searchQuery,
    monthFilter,
    memberFilter,
    categoryFilter,
    walletFilter,
    paymentFilter,
    typeFilter,
    sortField,
    sortDir,
  ]);

  const totals = useMemo(() => {
    let incomeAed = 0;
    let expenseAed = 0;
    let histInrExpense = 0;
    let todayInrExpense = 0;
    for (const tx of filteredTransactions) {
      if (tx.type === 'Income') {
        incomeAed += tx.amountAed;
      } else if (tx.type === 'Expense') {
        expenseAed += tx.amountAed;
        histInrExpense += tx.inrEquivalent;
        todayInrExpense += tx.amountAed * state.currentFxRate;
      }
    }
    return { incomeAed, expenseAed, histInrExpense, todayInrExpense };
  }, [filteredTransactions, state.currentFxRate]);

  const toggleSort = (field: 'date' | 'amountAed' | 'merchant') => {
    if (sortField === field) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  // CSV Export preserving the exact 13+5 Google Sheets columns
  const handleExportCsv = () => {
    const rows = [
      CORE_SHEET_HEADERS,
      ...filteredTransactions.map((tx) => transactionToSheetRow(tx, CORE_SHEET_HEADERS)),
    ];
    const csvContent = rows
      .map((r) =>
        r
          .map((cell) => {
            const s = String(cell ?? '');
            return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Family_Finance_Transactions_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // Bulk CSV Import
  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) return;

      const parseCsvLine = (line: string): string[] => {
        const res: string[] = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (ch === '"') {
            inQuotes = !inQuotes;
          } else if (ch === ',' && !inQuotes) {
            res.push(cur.trim());
            cur = '';
          } else {
            cur += ch;
          }
        }
        res.push(cur.trim());
        return res;
      };

      const headers = parseCsvLine(lines[0]);
      const imported: TransactionRecord[] = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const parsed = sheetRowToTransaction(cols, headers, state.currentFxRate, i + 1);
        if (parsed) imported.push(parsed);
      }

      if (imported.length > 0) {
        onBulkImport(imported);
      }
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-5">
      {/* Header & Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Synchronized Transaction Ledger
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            13-Column Google Sheets schema (`Date`, `Merchant`, `Category`, `Amount (AED)`, `INR Equivalent`, `Payment Method`, `Wallet ID`, `Type`, `Member ID`, `Paid For`, `Note`, `Month Key`, `Tx ID`)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            onChange={handleFileImport}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={onAddTransaction}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </button>
        </div>
      </div>

      {/* Multi-Dimensional Filter Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-7 gap-3">
          {/* Search */}
          <div className="lg:col-span-2 relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search merchant, note, Tx ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {/* Month Filter */}
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                Month: {m}
              </option>
            ))}
          </select>

          {/* Member Filter */}
          <select
            value={memberFilter}
            onChange={(e) => setMemberFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">Both Members</option>
            {state.members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.role}: {m.name}
              </option>
            ))}
          </select>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Categories</option>
            {state.categories.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Wallet Filter */}
          <select
            value={walletFilter}
            onChange={(e) => setWalletFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Wallets</option>
            {state.wallets.map((w) => (
              <option key={w.walletId} value={w.walletId}>
                {w.name}
              </option>
            ))}
          </select>

          {/* Payment Method / Type Filter */}
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
          >
            <option value="ALL">All Payment Methods</option>
            {paymentMethods.map((pm) => (
              <option key={pm} value={pm}>
                {pm}
              </option>
            ))}
          </select>
        </div>

        {/* Summary Strip */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <span>Showing {filteredTransactions.length} records</span>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setMonthFilter('ALL');
                setMemberFilter('ALL');
                setCategoryFilter('ALL');
                setWalletFilter('ALL');
                setPaymentFilter('ALL');
                setTypeFilter('ALL');
              }}
              className="text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              Reset Filters
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">
              Inflow: {formatAed(totals.incomeAed)}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-900 dark:text-slate-100 font-semibold">
              Outflow: {formatAed(totals.expenseAed)}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Hist. INR: {formatInrPrecise(totals.histInrExpense)}
            </span>
            <span aria-hidden="true" className="text-slate-300">
              ·
            </span>
            <span className="text-slate-500">
              Today’s INR: {formatInrPrecise(totals.todayInrExpense)}
            </span>
          </div>
        </div>
      </div>

      {/* High-Density 13-Column Ledger Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-3 pl-4 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Date / Month Key
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-3">Tx ID</th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('merchant')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Merchant & Note
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-3">Category · Type</th>
                <th className="py-3 px-3">Wallet · Method</th>
                <th className="py-3 px-3">Member · Paid For</th>
                <th className="py-3 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('amountAed')}
                    className="inline-flex items-center justify-end gap-1 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    Amount (AED)
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 px-3 text-right">Historical INR</th>
                <th className="py-3 px-3 text-right">Today’s INR</th>
                <th className="py-3 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-12 text-center text-slate-500 dark:text-slate-400">
                    No transactions match your current filter criteria.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const todayInr = tx.amountAed * state.currentFxRate;
                  const isSynced = tx.lastSyncedHash === tx.rowHash;
                  return (
                    <tr
                      key={tx.txId}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {tx.date}
                        </div>
                        <div className="text-slate-400">{tx.monthKey}</div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                        <div className="text-slate-700 dark:text-slate-300">{tx.txId}</div>
                        <div className="text-slate-400">
                          {isSynced ? 'Synced' : 'Pending Sync'}
                        </div>
                      </td>
                      <td className="py-3 px-3 max-w-xs">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tx.merchant}
                        </div>
                        <div className="text-slate-500 dark:text-slate-400 truncate">
                          {tx.note || '—'}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div>{tx.category}</div>
                        <div className="text-slate-400">{tx.type}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div className="font-mono">{tx.walletId}</div>
                        <div className="text-slate-400">{tx.paymentMethod}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-700 dark:text-slate-300">
                        <div>{tx.memberId === 'M-HUSBAND' ? 'Husband' : 'Wife'}</div>
                        <div className="text-slate-400">For: {tx.paidFor}</div>
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                          tx.type === 'Income'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {tx.type === 'Income' ? '+' : '-'}
                        {formatAed(tx.amountAed)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatInrPrecise(tx.inrEquivalent)}
                        </div>
                        <div className="text-slate-400">@ ₹{tx.exchangeRateUsed.toFixed(2)}</div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                        <div>{formatInrPrecise(todayInr)}</div>
                        <div className="text-slate-400">@ ₹{state.currentFxRate.toFixed(2)}</div>
                      </td>
                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            title="Inspect Details & Audit"
                            onClick={() => setInspectedTx(tx)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Edit Transaction"
                            onClick={() => onEditTransaction(tx)}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100"
                          >
                            <Edit2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete Transaction"
                            onClick={() => onDeleteTransaction(tx)}
                            className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Transaction Inspection Modal */}
      {inspectedTx && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Transaction Record · {inspectedTx.txId}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  Row Hash: {inspectedTx.rowHash}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectedTx(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 dark:bg-slate-950 p-3 font-mono tabular-nums">
                <div>
                  <div className="text-slate-500">Primary Amount (AED)</div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatAed(inspectedTx.amountAed)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">
                    Historical INR (@ ₹{inspectedTx.exchangeRateUsed.toFixed(4)})
                  </div>
                  <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {formatInrPrecise(inspectedTx.inrEquivalent)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">
                    Today’s INR Equivalent (@ ₹{state.currentFxRate.toFixed(4)})
                  </div>
                  <div className="text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                    {formatInrPrecise(inspectedTx.amountAed * state.currentFxRate)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">FX Variance</div>
                  <div className="text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                    {formatInrPrecise(
                      inspectedTx.amountAed * state.currentFxRate - inspectedTx.inrEquivalent
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-y-2 text-slate-600 dark:text-slate-300">
                <div>Date: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.date}</span></div>
                <div>Month Key: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.monthKey}</span></div>
                <div>Merchant: <span className="font-semibold text-slate-900 dark:text-slate-100">{inspectedTx.merchant}</span></div>
                <div>Category: <span className="font-semibold text-slate-900 dark:text-slate-100">{inspectedTx.category}</span></div>
                <div>Wallet ID: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.walletId}</span></div>
                <div>Payment Method: <span className="text-slate-900 dark:text-slate-100">{inspectedTx.paymentMethod}</span></div>
                <div>Member ID: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.memberId}</span></div>
                <div>Paid For: <span className="text-slate-900 dark:text-slate-100">{inspectedTx.paidFor}</span></div>
                <div>Created By: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.createdBy}</span></div>
                <div>Last Modified By: <span className="font-mono text-slate-900 dark:text-slate-100">{inspectedTx.lastModifiedBy}</span></div>
              </div>

              {inspectedTx.note && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-slate-400">Note: </span>
                  <span className="text-slate-800 dark:text-slate-200">{inspectedTx.note}</span>
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = inspectedTx;
                  setInspectedTx(null);
                  onEditTransaction(target);
                }}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white"
              >
                Edit Record
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
