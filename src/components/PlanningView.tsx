import React, { useState } from 'react';
import {
  FamilyFinanceState,
  MemberId,
  PaymentMethod,
  RecurringTransaction,
  ShoppingItem,
} from '../types/finance.ts';
import { formatAed, formatInr } from '../utils/financeUtils.ts';
import {
  CalendarClock,
  Check,
  CheckSquare,
  Plus,
  ShoppingBag,
  Trash2,
} from 'lucide-react';

interface PlanningViewProps {
  state: FamilyFinanceState;
  activeMember: MemberId;
  onUpsertRecurring: (rec: RecurringTransaction) => void;
  onDeleteRecurring: (id: string) => void;
  onRecordRecurringNow: (rec: RecurringTransaction) => void;
  onUpsertShoppingItem: (item: ShoppingItem, createTxOnPurchase?: boolean) => void;
  onDeleteShoppingItem: (id: string) => void;
}

export const PlanningView: React.FC<PlanningViewProps> = ({
  state,
  activeMember,
  onUpsertRecurring,
  onDeleteRecurring,
  onRecordRecurringNow,
  onUpsertShoppingItem,
  onDeleteShoppingItem,
}) => {
  // New Recurring Form
  const [showRecForm, setShowRecForm] = useState(false);
  const [recTitle, setRecTitle] = useState('');
  const [recMerchant, setRecMerchant] = useState('');
  const [recCategory, setRecCategory] = useState('DEWA, Telecom & Bills');
  const [recAmount, setRecAmount] = useState('');
  const [recType, setRecType] = useState<'Expense' | 'Income'>('Expense');
  const [recFreq, setRecFreq] = useState<RecurringTransaction['frequency']>('Monthly');
  const [recDueDate, setRecDueDate] = useState('2026-12-05');

  // New Shopping Item Form
  const [shopName, setShopName] = useState('');
  const [shopCategory, setShopCategory] = useState('Groceries & Household');
  const [shopQty, setShopQty] = useState('1 Unit');
  const [shopEstAed, setShopEstAed] = useState('');
  const [actualCostOverrides, setActualCostOverrides] = useState<Record<string, string>>({});

  const handleAddRecurring = (e: React.FormEvent) => {
    e.preventDefault();
    if (!recTitle.trim() || !recAmount) return;
    onUpsertRecurring({
      id: `REC-${Date.now().toString().slice(-4)}`,
      title: recTitle.trim(),
      merchant: recMerchant.trim() || recTitle.trim(),
      category: recCategory,
      amountAed: parseFloat(recAmount) || 0,
      type: recType,
      frequency: recFreq,
      nextDueDate: recDueDate,
      walletId: state.wallets[0]?.walletId || 'W-ENBD-SHARED',
      paymentMethod: 'Direct Debit' as PaymentMethod,
      memberId: activeMember,
      paidFor: 'Shared',
      autoRemindDays: 3,
      active: true,
    });
    setRecTitle('');
    setRecMerchant('');
    setRecAmount('');
    setShowRecForm(false);
  };

  const handleAddShoppingItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) return;
    onUpsertShoppingItem({
      id: `SHOP-${Date.now().toString().slice(-4)}`,
      name: shopName.trim(),
      category: shopCategory,
      quantity: shopQty.trim() || '1 Unit',
      estimatedCostAed: parseFloat(shopEstAed) || 0,
      purchased: false,
      addedBy: activeMember,
      updatedAt: new Date().toISOString(),
    });
    setShopName('');
    setShopEstAed('');
  };

  const totalEstimatedShoppingAed = state.shoppingList.reduce(
    (s, item) => s + item.estimatedCostAed,
    0
  );
  const totalActualPurchasedAed = state.shoppingList
    .filter((i) => i.purchased)
    .reduce((s, item) => s + (item.actualCostAed ?? item.estimatedCostAed), 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left 6 Cols: Recurring Income & Bills */}
      <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-emerald-600" />
              <span>Recurring Salary, Rent & Utility Bills</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Automated reminders & one-click ledger posting
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRecForm(!showRecForm)}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Recurring
          </button>
        </div>

        {showRecForm && (
          <form
            onSubmit={handleAddRecurring}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="Title (e.g. Du Home Internet)"
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5"
              />
              <input
                type="number"
                step="0.01"
                required
                placeholder="Amount (AED)"
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={recType}
                onChange={(e) => setRecType(e.target.value as 'Expense' | 'Income')}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="Expense">Expense</option>
                <option value="Income">Income</option>
              </select>
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as RecurringTransaction['frequency'])}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5"
              >
                <option value="Monthly">Monthly</option>
                <option value="Weekly">Weekly</option>
                <option value="Quarterly">Quarterly</option>
                <option value="Yearly">Yearly</option>
              </select>
              <input
                type="date"
                value={recDueDate}
                onChange={(e) => setRecDueDate(e.target.value)}
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRecForm(false)}
                className="px-3 py-1 text-slate-500"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white"
              >
                Save Schedule
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {state.recurring.map((rec) => (
            <div key={rec.id} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {rec.title}
                </div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                  {rec.category} · {rec.frequency} · Next Due:{' '}
                  <span className="font-mono text-slate-700 dark:text-slate-300">{rec.nextDueDate}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right font-mono tabular-nums mr-1">
                  <div
                    className={`font-bold ${
                      rec.type === 'Income'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {formatAed(rec.amountAed)}
                  </div>
                  <div className="text-slate-400">
                    {formatInr(rec.amountAed * state.currentFxRate)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onRecordRecurringNow(rec)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                >
                  Post to Ledger
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteRecurring(rec.id)}
                  className="rounded-md p-1.5 text-slate-400 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right 6 Cols: Two-Way Synced Family Shopping List */}
      <div className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <ShoppingBag className="h-4 w-4 text-emerald-600" />
              <span>Synchronized Family Shopping List</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Syncs with `Shopping_List` worksheet in Google Sheets · Auto-creates transaction on purchase
            </p>
          </div>
          <div className="text-right text-xs font-mono tabular-nums">
            <div className="text-slate-500">
              Est: <span className="font-semibold text-slate-900 dark:text-slate-100">{formatAed(totalEstimatedShoppingAed)}</span>
            </div>
            <div className="text-emerald-700 dark:text-emerald-400">
              Purchased: {formatAed(totalActualPurchasedAed)}
            </div>
          </div>
        </div>

        {/* Add Shopping Item Form */}
        <form onSubmit={handleAddShoppingItem} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
          <input
            type="text"
            required
            placeholder="Item name (e.g. Waitrose Organic Milk & Bread)"
            value={shopName}
            onChange={(e) => setShopName(e.target.value)}
            className="sm:col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2"
          />
          <input
            type="text"
            placeholder="Qty"
            value={shopQty}
            onChange={(e) => setShopQty(e.target.value)}
            className="sm:col-span-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2"
          />
          <input
            type="number"
            step="0.01"
            required
            placeholder="Est. AED"
            value={shopEstAed}
            onChange={(e) => setShopEstAed(e.target.value)}
            className="sm:col-span-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 font-mono"
          />
          <button
            type="submit"
            className="sm:col-span-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2 font-semibold text-white whitespace-nowrap"
          >
            Add Item
          </button>
        </form>

        {/* Shopping Items List */}
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {state.shoppingList.map((item) => {
            const actualInputVal =
              actualCostOverrides[item.id] ?? String(item.actualCostAed ?? item.estimatedCostAed);
            return (
              <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      const nextPurchased = !item.purchased;
                      const actualAed = parseFloat(actualInputVal) || item.estimatedCostAed;
                      onUpsertShoppingItem(
                        {
                          ...item,
                          purchased: nextPurchased,
                          actualCostAed: actualAed,
                          purchasedBy: activeMember,
                          purchasedAt: new Date().toISOString(),
                        },
                        nextPurchased
                      );
                    }}
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                      item.purchased
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {item.purchased && <Check className="h-3 w-3" />}
                  </button>
                  <div className="min-w-0">
                    <div
                      className={`font-semibold truncate ${
                        item.purchased
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {item.name}
                    </div>
                    <div className="text-slate-500">
                      {item.quantity} · {item.category} · Added by{' '}
                      {item.addedBy === 'M-HUSBAND' ? 'Husband' : 'Wife'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                  {!item.purchased ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-400">Est. {formatAed(item.estimatedCostAed)}</span>
                      <input
                        type="number"
                        step="0.01"
                        title="Actual Purchase Price (AED)"
                        value={actualInputVal}
                        onChange={(e) =>
                          setActualCostOverrides({
                            ...actualCostOverrides,
                            [item.id]: e.target.value,
                          })
                        }
                        className="w-20 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-right text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const actualAed = parseFloat(actualInputVal) || item.estimatedCostAed;
                          onUpsertShoppingItem(
                            {
                              ...item,
                              purchased: true,
                              actualCostAed: actualAed,
                              purchasedBy: activeMember,
                              purchasedAt: new Date().toISOString(),
                            },
                            true
                          );
                        }}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-sans font-medium text-white hover:bg-emerald-700 whitespace-nowrap"
                      >
                        <CheckSquare className="h-3 w-3" />
                        Buy & Log
                      </button>
                    </div>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      Paid {formatAed(item.actualCostAed ?? item.estimatedCostAed)}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteShoppingItem(item.id)}
                    className="rounded p-1 text-slate-400 hover:text-rose-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
