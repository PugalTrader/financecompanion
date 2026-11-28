import React, { useMemo } from 'react';
import { FamilyFinanceState } from '../types/finance.ts';
import {
  CORE_SHEET_HEADERS,
  formatAed,
  formatInr,
  formatInrPrecise,
  transactionToSheetRow,
} from '../utils/financeUtils.ts';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';

interface AnalyticsReportsViewProps {
  state: FamilyFinanceState;
  selectedMonth: string;
  onSelectMonth: (m: string) => void;
}

const CHART_COLORS = [
  '#059669',
  '#0284C7',
  '#4F46E5',
  '#D97706',
  '#E11D48',
  '#7C3AED',
  '#0D9488',
  '#DB2777',
];

export const AnalyticsReportsView: React.FC<AnalyticsReportsViewProps> = ({
  state,
  selectedMonth,
}) => {
  const monthTxs = useMemo(
    () => state.transactions.filter((t) => t.monthKey === selectedMonth),
    [state.transactions, selectedMonth]
  );

  // 1. Monthly Income vs Expenses vs Savings Growth across all months
  const monthlyComparisonData = useMemo(() => {
    const map = new Map<
      string,
      {
        month: string;
        incomeAed: number;
        expenseAed: number;
        savingsAed: number;
        histInrExpense: number;
      }
    >();
    for (const tx of state.transactions) {
      const cur = map.get(tx.monthKey) || {
        month: tx.monthKey,
        incomeAed: 0,
        expenseAed: 0,
        savingsAed: 0,
        histInrExpense: 0,
      };
      if (tx.type === 'Income') cur.incomeAed += tx.amountAed;
      if (tx.type === 'Expense') {
        cur.expenseAed += tx.amountAed;
        cur.histInrExpense += tx.inrEquivalent;
      }
      cur.savingsAed = cur.incomeAed - cur.expenseAed;
      map.set(tx.monthKey, cur);
    }
    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [state.transactions]);

  // 2. Category Distribution for selected month
  const categoryData = useMemo(() => {
    const map = new Map<string, { name: string; amountAed: number; histInr: number }>();
    for (const tx of monthTxs) {
      if (tx.type !== 'Expense') continue;
      const cur = map.get(tx.category) || { name: tx.category, amountAed: 0, histInr: 0 };
      cur.amountAed += tx.amountAed;
      cur.histInr += tx.inrEquivalent;
      map.set(tx.category, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.amountAed - a.amountAed);
  }, [monthTxs]);

  // 3. Top Merchants Analysis
  const merchantAnalytics = useMemo(() => {
    const map = new Map<
      string,
      { merchant: string; count: number; totalAed: number; totalHistInr: number; category: string }
    >();
    for (const tx of monthTxs) {
      if (tx.type !== 'Expense') continue;
      const cur = map.get(tx.merchant) || {
        merchant: tx.merchant,
        count: 0,
        totalAed: 0,
        totalHistInr: 0,
        category: tx.category,
      };
      cur.count += 1;
      cur.totalAed += tx.amountAed;
      cur.totalHistInr += tx.inrEquivalent;
      map.set(tx.merchant, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalAed - a.totalAed);
  }, [monthTxs]);

  // 4. Member-wise & Wallet-wise Breakdown
  const memberComparison = useMemo(() => {
    return state.members.map((m) => {
      const income = monthTxs
        .filter((t) => t.type === 'Income' && t.memberId === m.id)
        .reduce((s, t) => s + t.amountAed, 0);
      const expense = monthTxs
        .filter((t) => t.type === 'Expense' && t.memberId === m.id)
        .reduce((s, t) => s + t.amountAed, 0);
      return {
        name: `${m.role} (${m.name.split(' ')[0]})`,
        incomeAed: income,
        expenseAed: expense,
      };
    });
  }, [state.members, monthTxs]);

  // Export Multi-Section Excel-compatible CSV Report
  const handleExportExcelReport = () => {
    const summaryLines = [
      ['DIRHAM & RUPEE — FAMILY FINANCE MONTHLY REPORT', selectedMonth],
      ['Primary Currency', 'AED', 'Secondary Currency', 'INR', 'Live FX Rate', String(state.currentFxRate)],
      [],
      ['CATEGORY SUMMARY', 'Amount (AED)', 'Historical INR', 'Today INR Equivalent'],
      ...categoryData.map((c) => [
        c.name,
        c.amountAed.toFixed(2),
        c.histInr.toFixed(2),
        (c.amountAed * state.currentFxRate).toFixed(2),
      ]),
      [],
      ['FULL TRANSACTION LEDGER'],
      CORE_SHEET_HEADERS,
      ...monthTxs.map((tx) => transactionToSheetRow(tx, CORE_SHEET_HEADERS)),
    ];

    const csv = summaryLines
      .map((row) =>
        row
          .map((cell) => {
            const s = String(cell ?? '');
            return s.includes(',') || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
          })
          .join(',')
      )
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Family_Finance_Monthly_Report_${selectedMonth}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Report Header & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Monthly Financial Intelligence & Dual-Currency Reports ({selectedMonth})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Comprehensive AED & INR expenditure analysis, merchant rankings, savings velocity, and historical FX trajectory
          </p>
        </div>

        <div className="flex items-center gap-2.5 no-print">
          <button
            type="button"
            onClick={handleExportExcelReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
            Download Excel / CSV Report
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5" />
            Export Printable PDF Report
          </button>
        </div>
      </div>

      {/* Row 1: Monthly Income vs Expense & Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Income vs. Expense & Net Savings Comparison (AED)
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Month-over-month household cashflow and savings accumulation
          </p>
          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyComparisonData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(v: any) => formatAed(Number(v))}
                  contentStyle={{ borderRadius: '8px', fontSize: '12px' }}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="incomeAed" name="Income (AED)" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenseAed" name="Expenses (AED)" fill="#0284C7" radius={[4, 4, 0, 0]} />
                <Bar dataKey="savingsAed" name="Net Savings (AED)" fill="#4F46E5" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Category Expenditure Distribution ({selectedMonth})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Proportional share of household spending in AED & historical INR
          </p>
          <div className="mt-4 h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={categoryData}
                  dataKey="amountAed"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {categoryData.map((_entry, index) => (
                    <Cell key={`cell-${index}`} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => formatAed(Number(val))} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 space-y-1.5 text-xs">
            {categoryData.slice(0, 4).map((c, idx) => (
              <div key={c.name} className="flex items-center justify-between font-mono tabular-nums">
                <div className="flex items-center gap-2 font-sans">
                  <span
                    className="h-2.5 w-2.5 rounded-xs shrink-0"
                    style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                  />
                  <span className="text-slate-700 dark:text-slate-300 truncate">{c.name}</span>
                </div>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {formatAed(c.amountAed)} ({formatInr(c.histInr)})
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 2: AED -> INR Historical Exchange Rate Trajectory & Member Comparison */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Historical AED-to-INR Exchange Rate Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Preserves historical transaction conversion rates while tracking live market rate (1 AED = ₹
                {state.currentFxRate.toFixed(4)})
              </p>
            </div>
          </div>

          <div className="mt-5 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={state.fxHistory}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                <Tooltip
                  formatter={(v: any) => `₹${Number(v).toFixed(4)}`}
                  contentStyle={{ borderRadius: '8px', fontSize: '12px' }}
                />
                <Line
                  type="monotone"
                  dataKey="rateAedToInr"
                  name="1 AED in INR"
                  stroke="#059669"
                  strokeWidth={2.5}
                  dot={{ r: 3 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Husband vs. Wife Cashflow Comparison ({selectedMonth})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Direct comparison of income and expenditure recorded per family member
          </p>
          <div className="mt-5 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={memberComparison}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" opacity={0.4} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatAed(Number(v))} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="incomeAed" name="Income (AED)" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenseAed" name="Expenses (AED)" fill="#0284C7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Merchant-Wise Expenditure & Historical vs Today INR Audit Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Merchant-Wise Expenditure & Currency Conversion Audit ({selectedMonth})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compares immutable transaction-date INR conversion against today’s live INR valuation
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportExcelReport}
            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline no-print"
          >
            <Download className="h-3.5 w-3.5" />
            Export Table
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2.5 pr-4">Merchant</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">Tx Count</th>
                <th className="py-2.5 px-3 text-right">Total Spend (AED)</th>
                <th className="py-2.5 px-3 text-right">Historical INR (Locked at Tx Date)</th>
                <th className="py-2.5 pl-3 text-right">Today’s INR (@ ₹{state.currentFxRate.toFixed(2)})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {merchantAnalytics.map((m) => (
                <tr key={m.merchant} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100">
                    {m.merchant}
                  </td>
                  <td className="py-3 px-3 text-slate-600 dark:text-slate-300">{m.category}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {m.count}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatAed(m.totalAed)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatInrPrecise(m.totalHistInr)}
                  </td>
                  <td className="py-3 pl-3 text-right font-mono tabular-nums text-slate-500">
                    {formatInrPrecise(m.totalAed * state.currentFxRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
