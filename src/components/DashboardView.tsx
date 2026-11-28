import React, { useMemo, useState } from 'react';
import {
  FamilyFinanceState,
  FinancialAlert,
  RecurringTransaction,
  TransactionRecord,
} from '../types/finance.ts';
import { formatAed, formatInr, formatInrPrecise } from '../utils/financeUtils.ts';
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRightLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  TrendingUp,
} from 'lucide-react';

interface DashboardViewProps {
  state: FamilyFinanceState;
  selectedMonth: string;
  onSelectMonth: (month: string) => void;
  onAddTransaction: () => void;
  onEditTransaction: (tx: TransactionRecord) => void;
  onRecordRecurring: (rec: RecurringTransaction) => void;
  onRefreshLiveFx: () => void;
  onOverrideFxRate: (rate: number | null) => void;
  onNavigateTab: (tab: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  selectedMonth,
  onSelectMonth,
  onAddTransaction,
  onEditTransaction,
  onRecordRecurring,
  onRefreshLiveFx,
  onOverrideFxRate,
  onNavigateTab,
}) => {
  const [trendGranularity, setTrendGranularity] = useState<'Daily' | 'Weekly' | 'Monthly'>('Daily');
  const [editingFx, setEditingFx] = useState(false);
  const [fxInput, setFxInput] = useState(String(state.currentFxRate));

  const availableMonths = useMemo(() => {
    const set = new Set<string>(['2026-11', '2026-10']);
    state.transactions.forEach((t) => {
      if (t.monthKey) set.add(t.monthKey);
    });
    return Array.from(set).sort().reverse();
  }, [state.transactions]);

  const monthTransactions = useMemo(
    () => state.transactions.filter((t) => t.monthKey === selectedMonth),
    [state.transactions, selectedMonth]
  );

  // Total Family Balance across all Wallets (Starting balance + all-time Income - all-time Expense)
  const totalWalletStartingAed = useMemo(
    () => state.wallets.reduce((acc, w) => acc + w.startingBalanceAed, 0),
    [state.wallets]
  );

  const allTimeNetFlowAed = useMemo(
    () =>
      state.transactions.reduce((acc, t) => {
        if (t.type === 'Income') return acc + t.amountAed;
        if (t.type === 'Expense') return acc - t.amountAed;
        return acc;
      }, 0),
    [state.transactions]
  );

  const totalFamilyBalanceAed = totalWalletStartingAed + allTimeNetFlowAed;
  const totalFamilyBalanceTodayInr = totalFamilyBalanceAed * state.currentFxRate;

  // Selected Month Income, Expense, Net Savings (both Historical INR and Today's INR)
  const metrics = useMemo(() => {
    let incomeAed = 0;
    let incomeHistInr = 0;
    let expenseAed = 0;
    let expenseHistInr = 0;

    for (const tx of monthTransactions) {
      if (tx.type === 'Income') {
        incomeAed += tx.amountAed;
        incomeHistInr += tx.inrEquivalent;
      } else if (tx.type === 'Expense') {
        expenseAed += tx.amountAed;
        expenseHistInr += tx.inrEquivalent;
      }
    }

    const netSavingsAed = incomeAed - expenseAed;
    const netSavingsHistInr = incomeHistInr - expenseHistInr;
    const savingsRate = incomeAed > 0 ? (netSavingsAed / incomeAed) * 100 : 0;

    return {
      incomeAed,
      incomeHistInr,
      incomeTodayInr: incomeAed * state.currentFxRate,
      expenseAed,
      expenseHistInr,
      expenseTodayInr: expenseAed * state.currentFxRate,
      netSavingsAed,
      netSavingsHistInr,
      netSavingsTodayInr: netSavingsAed * state.currentFxRate,
      savingsRate,
    };
  }, [monthTransactions, state.currentFxRate]);

  // Budget Utilization for selected month
  const budgetSummary = useMemo(() => {
    const totalBudgetAed = state.budgets.reduce((acc, b) => acc + b.monthlyLimitAed, 0);
    const utilizationPct =
      totalBudgetAed > 0 ? Math.min(999, (metrics.expenseAed / totalBudgetAed) * 100) : 0;

    const categoryRows = state.budgets.map((b) => {
      const spentAed = monthTransactions
        .filter((t) => t.type === 'Expense' && t.category === b.category)
        .reduce((acc, t) => acc + t.amountAed, 0);
      const spentHistInr = monthTransactions
        .filter((t) => t.type === 'Expense' && t.category === b.category)
        .reduce((acc, t) => acc + t.inrEquivalent, 0);
      const pct = b.monthlyLimitAed > 0 ? (spentAed / b.monthlyLimitAed) * 100 : 0;
      return {
        ...b,
        spentAed,
        spentHistInr,
        pct,
      };
    });

    return { totalBudgetAed, utilizationPct, categoryRows };
  }, [state.budgets, monthTransactions, metrics.expenseAed]);

  // Member Breakdown
  const memberSpending = useMemo(() => {
    return state.members.map((m) => {
      const incomeAed = monthTransactions
        .filter((t) => t.type === 'Income' && t.memberId === m.id)
        .reduce((s, t) => s + t.amountAed, 0);
      const expenseAed = monthTransactions
        .filter((t) => t.type === 'Expense' && t.memberId === m.id)
        .reduce((s, t) => s + t.amountAed, 0);
      const sharedPaidAed = monthTransactions
        .filter((t) => t.type === 'Expense' && t.memberId === m.id && t.paidFor === 'Shared')
        .reduce((s, t) => s + t.amountAed, 0);
      const personalPaidAed = expenseAed - sharedPaidAed;
      return {
        member: m,
        incomeAed,
        expenseAed,
        sharedPaidAed,
        personalPaidAed,
        sharePct: metrics.expenseAed > 0 ? (expenseAed / metrics.expenseAed) * 100 : 0,
      };
    });
  }, [state.members, monthTransactions, metrics.expenseAed]);

  // Spending Trends Data (Daily, Weekly, Monthly)
  const trendChartData = useMemo(() => {
    if (trendGranularity === 'Daily') {
      const map = new Map<
        string,
        { label: string; expenseAed: number; expenseInr: number; incomeAed: number }
      >();
      const sorted = [...monthTransactions]
        .filter((t) => t.type === 'Expense')
        .sort((a, b) => a.date.localeCompare(b.date));
      for (const tx of sorted) {
        const day = tx.date.slice(5); // MM-DD
        const cur = map.get(day) || { label: day, expenseAed: 0, expenseInr: 0, incomeAed: 0 };
        cur.expenseAed += tx.amountAed;
        cur.expenseInr += tx.inrEquivalent;
        map.set(day, cur);
      }
      return Array.from(map.values());
    }

    if (trendGranularity === 'Weekly') {
      const weeks = [
        { label: 'Week 1 (01–07)', expenseAed: 0, expenseInr: 0, incomeAed: 0 },
        { label: 'Week 2 (08–14)', expenseAed: 0, expenseInr: 0, incomeAed: 0 },
        { label: 'Week 3 (15–21)', expenseAed: 0, expenseInr: 0, incomeAed: 0 },
        { label: 'Week 4 (22–31)', expenseAed: 0, expenseInr: 0, incomeAed: 0 },
      ];
      for (const tx of monthTransactions) {
        if (tx.type !== 'Expense') continue;
        const dayNum = parseInt(tx.date.slice(8, 10), 10) || 1;
        const idx = dayNum <= 7 ? 0 : dayNum <= 14 ? 1 : dayNum <= 21 ? 2 : 3;
        weeks[idx].expenseAed += tx.amountAed;
        weeks[idx].expenseInr += tx.inrEquivalent;
      }
      return weeks;
    }

    // Monthly across all months
    const monthMap = new Map<
      string,
      { label: string; expenseAed: number; expenseInr: number; incomeAed: number }
    >();
    for (const tx of state.transactions) {
      const cur = monthMap.get(tx.monthKey) || {
        label: tx.monthKey,
        expenseAed: 0,
        expenseInr: 0,
        incomeAed: 0,
      };
      if (tx.type === 'Expense') {
        cur.expenseAed += tx.amountAed;
        cur.expenseInr += tx.inrEquivalent;
      }
      if (tx.type === 'Income') cur.incomeAed += tx.amountAed;
      monthMap.set(tx.monthKey, cur);
    }
    return Array.from(monthMap.values()).sort((a, b) => a.label.localeCompare(b.label));
  }, [trendGranularity, monthTransactions, state.transactions]);

  // Active Financial Alerts
  const financialAlerts = useMemo<FinancialAlert[]>(() => {
    const list: FinancialAlert[] = [];

    for (const row of budgetSummary.categoryRows) {
      if (row.pct >= 100) {
        list.push({
          id: `AL-EX-${row.id}`,
          severity: 'critical',
          category: 'BUDGET',
          title: `${row.category} budget exceeded (${row.pct.toFixed(0)}%)`,
          description: `Spent ${formatAed(row.spentAed)} against monthly allocation of ${formatAed(
            row.monthlyLimitAed
          )}.`,
          timestamp: 'Active this month',
          read: false,
        });
      } else if (row.pct >= row.alertThresholdPercent) {
        list.push({
          id: `AL-AP-${row.id}`,
          severity: 'warning',
          category: 'BUDGET',
          title: `${row.category} at ${row.pct.toFixed(0)}% of budget`,
          description: `${formatAed(row.monthlyLimitAed - row.spentAed)} remaining before reaching ${formatAed(
            row.monthlyLimitAed
          )} threshold.`,
          timestamp: 'Active this month',
          read: false,
        });
      }
    }

    const unresolvedConflicts = state.conflicts.filter((c) => !c.resolved);
    if (unresolvedConflicts.length > 0) {
      list.push({
        id: 'AL-CONF',
        severity: 'critical',
        category: 'SYNC',
        title: `${unresolvedConflicts.length} Google Sheets sync conflict(s) awaiting resolution`,
        description: 'Simultaneous edits detected between the app and Google Sheets.',
        timestamp: 'Action required',
        read: false,
      });
    }

    for (const rec of state.recurring.filter((r) => r.active && r.type === 'Expense').slice(0, 2)) {
      list.push({
        id: `AL-REC-${rec.id}`,
        severity: 'info',
        category: 'RECURRING',
        title: `Upcoming recurring: ${rec.title}`,
        description: `${formatAed(rec.amountAed)} due on ${rec.nextDueDate} via ${rec.paymentMethod}.`,
        timestamp: `Due ${rec.nextDueDate}`,
        read: false,
      });
    }

    return list;
  }, [budgetSummary.categoryRows, state.conflicts, state.recurring]);

  return (
    <div className="space-y-6">
      {/* Workspace Toolbar: Month Selector, Live FX Strip & Sync Status */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Ledger Period:
            </span>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
            {availableMonths.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => onSelectMonth(m)}
                className={`rounded-md px-3 py-1 text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedMonth === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        {/* Live AED -> INR Conversion Bar with Manual Override */}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
            <ArrowRightLeft className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Primary: AED</span>
            <span aria-hidden="true">·</span>
            <span>Secondary: INR</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              1 AED = ₹{state.currentFxRate.toFixed(4)}
            </span>
            <span className="text-slate-400">
              ({state.isManualFxOverride ? 'Manual Override' : 'Live Feed'})
            </span>
          </div>

          {!editingFx ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefreshLiveFx}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3 w-3" />
                Refresh Rate
              </button>
              <button
                type="button"
                onClick={() => {
                  setFxInput(String(state.currentFxRate));
                  setEditingFx(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Edit3 className="h-3 w-3" />
                Override FX
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                step="0.0001"
                value={fxInput}
                onChange={(e) => setFxInput(e.target.value)}
                className="w-24 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(fxInput);
                  if (val > 0) onOverrideFxRate(val);
                  setEditingFx(false);
                }}
                className="rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
              >
                Save
              </button>
              {state.isManualFxOverride && (
                <button
                  type="button"
                  onClick={() => {
                    onOverrideFxRate(null);
                    setEditingFx(false);
                  }}
                  className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0"
                >
                  Auto
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingFx(false)}
                className="px-1.5 py-1 text-xs text-slate-400 hover:text-slate-600"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 4-Column Executive KPI Strip (AED Primary + Historical INR & Live INR Equivalents) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Family Balance */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Total Household Liquidity</span>
            <span>5 Wallets</span>
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
            {formatAed(totalFamilyBalanceAed)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            <span>Today’s INR (@ ₹{state.currentFxRate.toFixed(2)})</span>
            <span className="font-semibold text-slate-700 dark:text-slate-300">
              {formatInr(totalFamilyBalanceTodayInr)}
            </span>
          </div>
        </div>

        {/* Card 2: Monthly Income */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Monthly Income ({selectedMonth})</span>
            <ArrowUpRight className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums">
            {formatAed(metrics.incomeAed)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Historical INR:</span>
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                {formatInr(metrics.incomeHistInr)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400 dark:text-slate-500">
              <span>Today’s INR:</span>
              <span>{formatInr(metrics.incomeTodayInr)}</span>
            </div>
          </div>
        </div>

        {/* Card 3: Monthly Expenses */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Monthly Expenses ({selectedMonth})</span>
            <ArrowDownRight className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
            {formatAed(metrics.expenseAed)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Historical INR:</span>
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                {formatInr(metrics.expenseHistInr)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400 dark:text-slate-500">
              <span>Today’s INR:</span>
              <span>{formatInr(metrics.expenseTodayInr)}</span>
            </div>
          </div>
        </div>

        {/* Card 4: Net Savings & Budget Utilization */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Net Monthly Savings</span>
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {metrics.savingsRate.toFixed(1)}% Saved
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900 dark:text-slate-100 tabular-nums">
            {formatAed(metrics.netSavingsAed, true)}
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 space-y-0.5 text-xs font-mono tabular-nums">
            <div className="flex justify-between text-slate-500 dark:text-slate-400">
              <span>Historical INR:</span>
              <span className="text-slate-800 dark:text-slate-200 font-medium">
                {formatInr(metrics.netSavingsHistInr, true)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400 dark:text-slate-500">
              <span>Budget Used:</span>
              <span>{budgetSummary.utilizationPct.toFixed(1)}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Analytics & Husband/Wife Split Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left 8 Columns: Spending Trend Chart & Historical vs Live INR Explanation */}
        <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Household Expenditure Velocity (AED)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Synchronized transaction outflow across {selectedMonth} · Primary currency AED
                </p>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
                {(['Daily', 'Weekly', 'Monthly'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setTrendGranularity(g)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      trendGranularity === g
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                {trendGranularity === 'Monthly' ? (
                  <BarChart data={trendChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val: any) => formatAed(Number(val))}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="incomeAed" name="Income (AED)" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expenseAed" name="Expense (AED)" fill="#0284c7" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <AreaChart data={trendChartData}>
                    <defs>
                      <linearGradient id="aedAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip
                      formatter={(val: any) => formatAed(Number(val))}
                      contentStyle={{
                        borderRadius: '8px',
                        border: '1px solid #e2e8f0',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="expenseAed"
                      name="Spending (AED)"
                      stroke="#059669"
                      strokeWidth={2}
                      fill="url(#aedAreaGrad)"
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Historical INR Integrity Benchmark Strip */}
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="text-slate-600 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-200">
                Dual-Currency Integrity Guarantee:
              </span>{' '}
              Historical INR values ({formatInrPrecise(metrics.expenseHistInr)}) are locked at each
              transaction’s creation rate and never overwritten by today’s rate (
              {formatInrPrecise(metrics.expenseTodayInr)} @ ₹{state.currentFxRate.toFixed(2)}).
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('analytics')}
              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              View FX Rate Ledger →
            </button>
          </div>
        </div>

        {/* Right 4 Columns: Husband & Wife Shared Family Allocation */}
        <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Husband & Wife Ledger
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('budgets')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                Member Profiles
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Individual contributions & shared household expenses ({selectedMonth})
            </p>

            <div className="mt-5 space-y-5">
              {memberSpending.map(({ member, incomeAed, expenseAed, sharedPaidAed, personalPaidAed, sharePct }) => (
                <div
                  key={member.id}
                  className="pb-4 border-b border-slate-100 dark:border-slate-800 last:border-none last:pb-0"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={member.avatarUrl}
                        alt={member.name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                        className="h-10 w-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {member.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {member.role} · {sharePct.toFixed(1)}% of monthly spend
                        </div>
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {formatAed(expenseAed)}
                      </div>
                      <div className="text-xs text-emerald-700 dark:text-emerald-400">
                        +{formatAed(incomeAed)} in
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    <div>Shared Paid: {formatAed(sharedPaidAed)}</div>
                    <div className="text-right">Personal: {formatAed(personalPaidAed)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onAddTransaction}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              Record Shared or Personal Expense
            </button>
          </div>
        </div>
      </div>

      {/* Category Budgets vs Actuals & Financial Alerts / Recurring Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Category Budget Utilization (7 cols) */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Category Budget Utilization ({selectedMonth})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Actual spending vs allocated monthly AED limits
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('budgets')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              Manage Budgets →
            </button>
          </div>

          <div className="space-y-4">
            {budgetSummary.categoryRows.map((row) => {
              const isOver = row.pct >= 100;
              const isWarn = !isOver && row.pct >= row.alertThresholdPercent;
              return (
                <div key={row.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {row.category}
                      </span>
                      <span className="text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span
                        className={`font-mono tabular-nums ${
                          isOver
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : isWarn
                            ? 'text-amber-600 dark:text-amber-400 font-medium'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {row.pct.toFixed(0)}% used
                        {isOver ? ' (Exceeded)' : isWarn ? ' (Approaching Limit)' : ''}
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      <span className="font-semibold">{formatAed(row.spentAed)}</span>
                      <span className="text-slate-400"> / {formatAed(row.monthlyLimitAed)}</span>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        isOver
                          ? 'bg-rose-600'
                          : isWarn
                          ? 'bg-amber-500'
                          : 'bg-emerald-600'
                      }`}
                      style={{ width: `${Math.min(100, row.pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Upcoming Recurring & Alerts (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Active Alerts */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Financial Alerts & Sync Notifications
            </h2>
            <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800">
              {financialAlerts.map((alert) => (
                <div key={alert.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                  {alert.severity === 'critical' ? (
                    <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                  ) : alert.severity === 'warning' ? (
                    <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {alert.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Upcoming Recurring Commitments */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Upcoming Recurring Bills & Payroll
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('planning')}
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                All Recurring →
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.recurring.slice(0, 4).map((rec) => (
                <div
                  key={rec.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {rec.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      Due {rec.nextDueDate} · {rec.frequency}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-xs font-mono font-semibold tabular-nums ${
                        rec.type === 'Income'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatAed(rec.amountAed)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRecordRecurring(rec)}
                      className="rounded-md border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      Post Now
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Synchronized Transactions Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Recent Household Transactions ({selectedMonth})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Showing locked historical INR alongside live today’s INR (@ ₹
              {state.currentFxRate.toFixed(2)})
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('transactions')}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
          >
            Open Full 13-Column Ledger →
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">Date · Tx ID</th>
                <th className="py-2.5 px-3">Merchant</th>
                <th className="py-2.5 px-3">Category · Paid For</th>
                <th className="py-2.5 px-3">Member · Wallet</th>
                <th className="py-2.5 px-3 text-right">Amount (AED)</th>
                <th className="py-2.5 px-3 text-right">Historical INR (Locked)</th>
                <th className="py-2.5 pl-3 text-right">Today’s INR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 text-xs">
              {monthTransactions.slice(0, 7).map((tx) => {
                const member = state.members.find((m) => m.id === tx.memberId);
                const todayInr = tx.amountAed * state.currentFxRate;
                return (
                  <tr
                    key={tx.txId}
                    onClick={() => onEditTransaction(tx)}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                  >
                    <td className="py-3 pr-4 font-mono tabular-nums whitespace-nowrap">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{tx.date}</div>
                      <div className="text-slate-400">{tx.txId}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {tx.merchant}
                      </div>
                      {tx.note && (
                        <div className="text-slate-500 dark:text-slate-400 truncate max-w-xs">
                          {tx.note}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <span>{tx.category}</span>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">{tx.paidFor}</span>
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      <span>{member?.role || tx.memberId}</span>
                      <span className="mx-1.5 text-slate-400" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-slate-500">{tx.paymentMethod}</span>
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
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        {formatInrPrecise(tx.inrEquivalent)}
                      </div>
                      <div className="text-slate-400">@ ₹{tx.exchangeRateUsed.toFixed(2)}</div>
                    </td>
                    <td className="py-3 pl-3 text-right font-mono text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatInrPrecise(todayInr)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
