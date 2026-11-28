import React, { useMemo, useState } from 'react';
import {
  BudgetRecord,
  CategoryItem,
  FamilyFinanceState,
  FamilyMember,
  WalletRecord,
} from '../types/finance.ts';
import { formatAed, formatInr, formatInrPrecise } from '../utils/financeUtils.ts';
import {
  CreditCard,
  Edit3,
  FolderKanban,
  Plus,
  Save,
  Trash2,
  Users,
  Wallet,
} from 'lucide-react';

interface BudgetsWalletsViewProps {
  state: FamilyFinanceState;
  selectedMonth: string;
  onUpsertBudget: (budget: BudgetRecord) => void;
  onUpsertWallet: (wallet: WalletRecord) => void;
  onUpsertCategory: (cat: CategoryItem) => void;
  onDeleteCategory: (id: string) => void;
  onUpdateMember: (member: FamilyMember) => void;
}

export const BudgetsWalletsView: React.FC<BudgetsWalletsViewProps> = ({
  state,
  selectedMonth,
  onUpsertBudget,
  onUpsertWallet,
  onUpsertCategory,
  onDeleteCategory,
  onUpdateMember,
}) => {
  const [subTab, setSubTab] = useState<'budgets' | 'wallets' | 'categories' | 'members'>('budgets');
  const [selectedWalletId, setSelectedWalletId] = useState<string>(
    state.wallets[0]?.walletId || 'W-ENBD-SHARED'
  );

  // Budget form state
  const [editingBudgetId, setEditingBudgetId] = useState<string | null>(null);
  const [budgetMonthlyAed, setBudgetMonthlyAed] = useState('');

  // New Wallet form state
  const [showWalletForm, setShowWalletForm] = useState(false);
  const [walletName, setWalletName] = useState('');
  const [walletType, setWalletType] = useState<WalletRecord['type']>('Bank Account');
  const [walletOwner, setWalletOwner] = useState<WalletRecord['owner']>('Shared');
  const [walletInstitution, setWalletInstitution] = useState('');
  const [walletStartBal, setWalletStartBal] = useState('0');
  const [walletLast4, setWalletLast4] = useState('');

  // New Category form state
  const [catName, setCatName] = useState('');
  const [catType, setCatType] = useState<'Expense' | 'Income'>('Expense');
  const [catColor, setCatColor] = useState('#0284C7');

  // Member edit state
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memberNameInput, setMemberNameInput] = useState('');
  const [memberEmailInput, setMemberEmailInput] = useState('');
  const [memberTargetInput, setMemberTargetInput] = useState('');

  const monthTransactions = useMemo(
    () => state.transactions.filter((t) => t.monthKey === selectedMonth),
    [state.transactions, selectedMonth]
  );

  // Wallet computed balances & history
  const walletAnalytics = useMemo(() => {
    return state.wallets.map((w) => {
      const txs = state.transactions.filter((t) => t.walletId === w.walletId);
      const inflowAed = txs
        .filter((t) => t.type === 'Income')
        .reduce((s, t) => s + t.amountAed, 0);
      const outflowAed = txs
        .filter((t) => t.type === 'Expense')
        .reduce((s, t) => s + t.amountAed, 0);
      const currentBalanceAed = w.startingBalanceAed + inflowAed - outflowAed;
      return {
        wallet: w,
        inflowAed,
        outflowAed,
        currentBalanceAed,
        currentBalanceInr: currentBalanceAed * state.currentFxRate,
        txs,
      };
    });
  }, [state.wallets, state.transactions, state.currentFxRate]);

  const activeWalletData =
    walletAnalytics.find((w) => w.wallet.walletId === selectedWalletId) || walletAnalytics[0];

  const handleAddWallet = (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletName.trim()) return;
    const id = `W-${walletName.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8)}-${Math.floor(
      Math.random() * 90 + 10
    )}`;
    onUpsertWallet({
      walletId: id,
      name: walletName.trim(),
      type: walletType,
      owner: walletOwner,
      institution: walletInstitution.trim() || 'UAE Bank',
      startingBalanceAed: parseFloat(walletStartBal) || 0,
      currency: 'AED',
      accountNumberLast4: walletLast4.trim() || '0000',
    });
    setWalletName('');
    setWalletInstitution('');
    setWalletStartBal('0');
    setWalletLast4('');
    setShowWalletForm(false);
  };

  const handleAddCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim()) return;
    const id = `CAT-${Date.now().toString().slice(-4)}`;
    onUpsertCategory({
      id,
      name: catName.trim(),
      type: catType,
      color: catColor,
      iconName: 'Tag',
    });
    if (catType === 'Expense') {
      onUpsertBudget({
        id: `B-${id}`,
        category: catName.trim(),
        monthlyLimitAed: 1500,
        yearlyLimitAed: 18000,
        alertThresholdPercent: 80,
        monthKey: selectedMonth,
      });
    }
    setCatName('');
  };

  return (
    <div className="space-y-6">
      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setSubTab('budgets')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'budgets'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <FolderKanban className="h-3.5 w-3.5" />
            Budgets ({state.budgets.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('wallets')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'wallets'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            Wallets & Cards ({state.wallets.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('categories')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'categories'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            Categories ({state.categories.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('members')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              subTab === 'members'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Family Members (Husband & Wife)
          </button>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
          Primary: AED · Live INR Rate: ₹{state.currentFxRate.toFixed(4)}
        </div>
      </div>

      {/* SUB-TAB 1: BUDGETS */}
      {subTab === 'budgets' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Monthly & Yearly Category Budgets ({selectedMonth})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                All limits defined in AED with live & historical INR equivalents · Click Edit on any category to adjust limit
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <th className="py-3 pr-4">Category</th>
                  <th className="py-3 px-3 text-right">Monthly Budget (AED / INR)</th>
                  <th className="py-3 px-3 text-right">Yearly Budget (AED)</th>
                  <th className="py-3 px-3 text-right">Actual Spent ({selectedMonth})</th>
                  <th className="py-3 px-4 w-56">Utilization Progress</th>
                  <th className="py-3 pl-3 text-right">Edit Limit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {state.budgets.map((b) => {
                  const spentAed = monthTransactions
                    .filter((t) => t.type === 'Expense' && t.category === b.category)
                    .reduce((acc, t) => acc + t.amountAed, 0);
                  const spentHistInr = monthTransactions
                    .filter((t) => t.type === 'Expense' && t.category === b.category)
                    .reduce((acc, t) => acc + t.inrEquivalent, 0);
                  const pct = b.monthlyLimitAed > 0 ? (spentAed / b.monthlyLimitAed) * 100 : 0;
                  const isEditing = editingBudgetId === b.id;

                  return (
                    <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 pr-4 font-semibold text-slate-900 dark:text-slate-100">
                        {b.category}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            value={budgetMonthlyAed}
                            onChange={(e) => setBudgetMonthlyAed(e.target.value)}
                            className="w-28 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-right text-xs font-mono"
                          />
                        ) : (
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {formatAed(b.monthlyLimitAed)}
                            </div>
                            <div className="text-slate-400">
                              {formatInr(b.monthlyLimitAed * state.currentFxRate)}
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {formatAed(b.yearlyLimitAed)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatAed(spentAed)}
                        </div>
                        <div className="text-slate-400">Hist. {formatInrPrecise(spentHistInr)}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums mb-1">
                          <span
                            className={
                              pct >= 100
                                ? 'text-rose-600 font-semibold'
                                : pct >= b.alertThresholdPercent
                                ? 'text-amber-600 font-medium'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            {pct.toFixed(1)}%
                          </span>
                          <span className="text-slate-400">
                            {formatAed(Math.max(0, b.monthlyLimitAed - spentAed))} left
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 100
                                ? 'bg-rose-600'
                                : pct >= b.alertThresholdPercent
                                ? 'bg-amber-500'
                                : 'bg-emerald-600'
                            }`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 pl-3 text-right">
                        {isEditing ? (
                          <button
                            type="button"
                            onClick={() => {
                              const nextLimit = Math.max(100, parseFloat(budgetMonthlyAed) || b.monthlyLimitAed);
                              onUpsertBudget({
                                ...b,
                                monthlyLimitAed: nextLimit,
                                yearlyLimitAed: nextLimit * 12,
                              });
                              setEditingBudgetId(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            <Save className="h-3 w-3" />
                            Save
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBudgetId(b.id);
                              setBudgetMonthlyAed(String(b.monthlyLimitAed));
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: WALLETS */}
      {subTab === 'wallets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Household Wallets & Accounts
              </h2>
              <button
                type="button"
                onClick={() => setShowWalletForm(!showWalletForm)}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Wallet
              </button>
            </div>

            {showWalletForm && (
              <form
                onSubmit={handleAddWallet}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  New Bank Account, Card, or Cash Wallet
                </div>
                <input
                  type="text"
                  required
                  placeholder="Wallet Name (e.g. Mashreq Neo Joint)"
                  value={walletName}
                  onChange={(e) => setWalletName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={walletType}
                    onChange={(e) => setWalletType(e.target.value as WalletRecord['type'])}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  >
                    <option value="Bank Account">Bank Account</option>
                    <option value="Credit Card">Credit Card</option>
                    <option value="Debit Card">Debit Card</option>
                    <option value="Cash">Cash</option>
                    <option value="Savings Vault">Savings Vault</option>
                  </select>
                  <select
                    value={walletOwner}
                    onChange={(e) => setWalletOwner(e.target.value as WalletRecord['owner'])}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs"
                  >
                    <option value="Shared">Shared</option>
                    <option value="Husband">Husband</option>
                    <option value="Wife">Wife</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    placeholder="Starting Balance (AED)"
                    value={walletStartBal}
                    onChange={(e) => setWalletStartBal(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                  />
                  <input
                    type="text"
                    placeholder="Last 4 digits"
                    value={walletLast4}
                    onChange={(e) => setWalletLast4(e.target.value)}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowWalletForm(false)}
                    className="px-3 py-1 text-xs text-slate-500"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Save Wallet
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-3">
              {walletAnalytics.map(({ wallet, currentBalanceAed, currentBalanceInr, txs }) => {
                const isSelected = wallet.walletId === activeWalletData?.wallet.walletId;
                return (
                  <div
                    key={wallet.walletId}
                    onClick={() => setSelectedWalletId(wallet.walletId)}
                    className={`rounded-xl border p-4 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/30 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {wallet.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {wallet.type} · Owner: {wallet.owner} · {wallet.walletId}
                        </div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {formatAed(currentBalanceAed)}
                        </div>
                        <div className="text-xs text-slate-500">{formatInr(currentBalanceInr)}</div>
                      </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between text-xs text-slate-400 font-mono">
                      <span>{wallet.institution} (•••• {wallet.accountNumberLast4})</span>
                      <span>{txs.length} transactions</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right 7 Cols: Wallet Transaction History */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            {activeWalletData && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      {activeWalletData.wallet.name} — Ledger Activity
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Starting Balance: {formatAed(activeWalletData.wallet.startingBalanceAed)} · Net Current Balance:{' '}
                      {formatAed(activeWalletData.currentBalanceAed)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {activeWalletData.txs.length === 0 ? (
                    <div className="py-8 text-center text-slate-400">
                      No transactions recorded for this wallet yet.
                    </div>
                  ) : (
                    activeWalletData.txs.map((tx) => (
                      <div key={tx.txId} className="py-3 flex items-center justify-between gap-4">
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {tx.merchant}
                          </div>
                          <div className="text-slate-500 font-mono">
                            {tx.date} · {tx.txId} · {tx.category}
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums">
                          <div
                            className={`font-bold ${
                              tx.type === 'Income'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {tx.type === 'Income' ? '+' : '-'}
                            {formatAed(tx.amountAed)}
                          </div>
                          <div className="text-slate-400">
                            Hist. {formatInrPrecise(tx.inrEquivalent)}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: CATEGORIES */}
      {subTab === 'categories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Create Custom Category
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Automatically available in Google Sheets dropdowns and budgets
            </p>
            <form onSubmit={handleAddCategory} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Category Name
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Gold & Bullion, Education"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Type
                  </label>
                  <select
                    value={catType}
                    onChange={(e) => setCatType(e.target.value as 'Expense' | 'Income')}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
                  >
                    <option value="Expense">Expense</option>
                    <option value="Income">Income</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Accent Color
                  </label>
                  <input
                    type="color"
                    value={catColor}
                    onChange={(e) => setCatColor(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2 font-semibold text-white transition-colors"
              >
                Add Category
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 mb-4">
              Category Analytics & Configuration
            </h2>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {state.categories.map((cat) => {
                const txs = state.transactions.filter((t) => t.category === cat.name);
                const totalAed = txs.reduce((s, t) => s + t.amountAed, 0);
                const totalHistInr = txs.reduce((s, t) => s + t.inrEquivalent, 0);
                return (
                  <div key={cat.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span
                        className="h-3 w-3 rounded-xs shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {cat.name}
                        </div>
                        <div className="text-slate-500">
                          {cat.type} · {txs.length} transaction(s)
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {formatAed(totalAed)}
                        </div>
                        <div className="text-slate-400">{formatInrPrecise(totalHistInr)}</div>
                      </div>
                      {!cat.isSystem && (
                        <button
                          type="button"
                          onClick={() => onDeleteCategory(cat.id)}
                          className="rounded-md p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: HUSBAND & WIFE MEMBER PROFILES */}
      {subTab === 'members' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {state.members.map((member) => {
            const memberTxs = state.transactions.filter((t) => t.memberId === member.id);
            const totalIncomeAed = memberTxs
              .filter((t) => t.type === 'Income')
              .reduce((s, t) => s + t.amountAed, 0);
            const totalExpenseAed = memberTxs
              .filter((t) => t.type === 'Expense')
              .reduce((s, t) => s + t.amountAed, 0);
            const sharedContributionAed = memberTxs
              .filter((t) => t.type === 'Expense' && t.paidFor === 'Shared')
              .reduce((s, t) => s + t.amountAed, 0);
            const personalSpendAed = totalExpenseAed - sharedContributionAed;
            const isEditing = editingMemberId === member.id;

            return (
              <div
                key={member.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <img
                      src={member.avatarUrl}
                      alt={member.name}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                    />
                    <div>
                      <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                        {member.role} Profile · {member.id}
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        {member.name}
                      </h3>
                      <div className="text-xs text-slate-500">{member.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditing) {
                        onUpdateMember({
                          ...member,
                          name: memberNameInput.trim() || member.name,
                          email: memberEmailInput.trim() || member.email,
                          monthlyIncomeTargetAed:
                            parseFloat(memberTargetInput) || member.monthlyIncomeTargetAed,
                        });
                        setEditingMemberId(null);
                      } else {
                        setEditingMemberId(member.id);
                        setMemberNameInput(member.name);
                        setMemberEmailInput(member.email);
                        setMemberTargetInput(String(member.monthlyIncomeTargetAed));
                      }
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {isEditing ? 'Save Profile' : 'Edit Profile'}
                  </button>
                </div>

                {isEditing && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-slate-50 dark:bg-slate-950 p-3 text-xs">
                    <input
                      type="text"
                      value={memberNameInput}
                      onChange={(e) => setMemberNameInput(e.target.value)}
                      placeholder="Full Name"
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                    />
                    <input
                      type="email"
                      value={memberEmailInput}
                      onChange={(e) => setMemberEmailInput(e.target.value)}
                      placeholder="Google Account Email"
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
                    />
                    <input
                      type="number"
                      value={memberTargetInput}
                      onChange={(e) => setMemberTargetInput(e.target.value)}
                      placeholder="Monthly Income (AED)"
                      className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs font-mono tabular-nums">
                  <div>
                    <div className="text-slate-500">Total Recorded Income</div>
                    <div className="text-base font-bold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {formatAed(totalIncomeAed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Total Recorded Outflow</div>
                    <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                      {formatAed(totalExpenseAed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Shared Household Paid</div>
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      {formatAed(sharedContributionAed)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Individual Personal Spend</div>
                    <div className="text-sm font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                      {formatAed(personalSpendAed)}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
