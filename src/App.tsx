import React, { useEffect, useState, useCallback } from 'react';
import { INITIAL_FINANCE_STATE } from './data/initialFamilyData.ts';
import {
  BudgetRecord,
  CategoryItem,
  FamilyFinanceState,
  FamilyMember,
  MemberId,
  RecurringTransaction,
  SheetSyncConfig,
  ShoppingItem,
  TransactionRecord,
  WalletRecord,
} from './types/finance.ts';
import {
  computeTransactionRowHash,
  formatAed,
  generateTxId,
} from './utils/financeUtils.ts';
import {
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './services/auth.ts';
import {
  createNewFamilySpreadsheet,
  inspectGoogleSpreadsheet,
  performTwoWayGoogleSheetsSync,
} from './services/sheetsSync.ts';
import { DashboardView } from './components/DashboardView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { BudgetsWalletsView } from './components/BudgetsWalletsView.tsx';
import { PlanningView } from './components/PlanningView.tsx';
import { AnalyticsReportsView } from './components/AnalyticsReportsView.tsx';
import { SheetsSyncCenter } from './components/SheetsSyncCenter.tsx';
import { TransactionModal } from './components/TransactionModal.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';
import {
  BarChart3,
  CalendarClock,
  FileSpreadsheet,
  LayoutDashboard,
  ListOrdered,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Wallet,
} from 'lucide-react';

type ActiveTab =
  | 'dashboard'
  | 'transactions'
  | 'budgets'
  | 'planning'
  | 'analytics'
  | 'sync';

interface QueuedMutation {
  id: string;
  type: string;
  payload: any;
  actor: MemberId;
  queuedAt: string;
}

const OFFLINE_QUEUE_KEY = 'family_finance_offline_queue_v1';

export default function App() {
  const [state, setState] = useState<FamilyFinanceState>(INITIAL_FINANCE_STATE);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<string>('2026-11');
  const [activeMember, setActiveMember] = useState<MemberId>('M-HUSBAND');
  const [darkMode, setDarkMode] = useState<boolean>(false);

  // Google OAuth state (token stored strictly in memory in auth.ts)
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);

  // Offline Queue state
  const [isOfflineSimulated, setIsOfflineSimulated] = useState<boolean>(false);
  const [offlineQueue, setOfflineQueue] = useState<QueuedMutation[]>(() => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Transaction Modal state
  const [txModalOpen, setTxModalOpen] = useState<boolean>(false);
  const [editingTx, setEditingTx] = useState<TransactionRecord | null>(null);

  // Explicit Confirmation Dialog state (Mandatory for destructive / Google Sheets write operations)
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    details?: string[];
    confirmLabel?: string;
    variant?: 'danger' | 'primary';
    onConfirm: () => void;
  }>({
    open: false,
    title: '',
    description: '',
    onConfirm: () => {},
  });

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  // Persist offline queue in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
    } catch {
      // ignore storage errors
    }
  }, [offlineQueue]);

  // Initialize Firebase Auth listener
  useEffect(() => {
    const unsub = initAuth(
      (user, token) => {
        setAccessToken(token);
        setUserEmail(user.email);
        if (user.email) {
          const matchedWife = state.members.find(
            (m) => m.id === 'M-WIFE' && m.email.toLowerCase() === user.email?.toLowerCase()
          );
          if (matchedWife) setActiveMember('M-WIFE');
        }
      },
      (user) => {
        setAccessToken(null);
        setUserEmail(user?.email || null);
      }
    );
    return () => unsub();
  }, []);

  // Load initial state from Express backend + fetch live AED -> INR rate
  const fetchBackendState = useCallback(async () => {
    try {
      const res = await fetch('/api/state');
      if (res.ok) {
        const data = await res.json();
        if (data?.state) {
          setState(data.state);
        }
      }
    } catch {
      // Offline fallback uses current state
    }
  }, []);

  const refreshLiveFxRate = useCallback(async () => {
    try {
      const res = await fetch('/api/fx/live');
      if (res.ok) {
        const data = await res.json();
        setState((prev) => ({
          ...prev,
          currentFxRate: data.currentFxRate ?? prev.currentFxRate,
          isManualFxOverride: data.isManualFxOverride ?? prev.isManualFxOverride,
          fxLastUpdatedAt: data.fxLastUpdatedAt ?? prev.fxLastUpdatedAt,
          fxHistory: data.fxHistory ?? prev.fxHistory,
        }));
      }
    } catch {
      // Keep cached FX rate
    }
  }, []);

  useEffect(() => {
    fetchBackendState().then(() => {
      refreshLiveFxRate();
    });
  }, [fetchBackendState, refreshLiveFxRate]);

  // Unified mutation dispatcher with offline-safe queue support
  const dispatchMutation = useCallback(
    async (type: string, payload: any, actor: MemberId = activeMember) => {
      if (isOfflineSimulated || !navigator.onLine) {
        const item: QueuedMutation = {
          id: `Q-${Date.now()}-${Math.floor(Math.random() * 100)}`,
          type,
          payload,
          actor,
          queuedAt: new Date().toISOString(),
        };
        setOfflineQueue((prev) => [...prev, item]);
        return;
      }

      try {
        const res = await fetch('/api/state/mutate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type, payload, actor }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.state) {
            setState(data.state);
          }
        }
      } catch {
        // Queue locally if network request fails
        const item: QueuedMutation = {
          id: `Q-${Date.now()}-${Math.floor(Math.random() * 100)}`,
          type,
          payload,
          actor,
          queuedAt: new Date().toISOString(),
        };
        setOfflineQueue((prev) => [...prev, item]);
      }
    },
    [activeMember, isOfflineSimulated]
  );

  // Flush offline queue when back online
  const flushOfflineQueue = useCallback(async () => {
    if (offlineQueue.length === 0) return;
    const items = [...offlineQueue];
    setOfflineQueue([]);
    for (const item of items) {
      await fetch('/api/state/mutate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: item.type,
          payload: item.payload,
          actor: item.actor,
        }),
      }).catch(() => {});
    }
    await fetchBackendState();
  }, [offlineQueue, fetchBackendState]);

  // Google Sign-In handler
  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    try {
      const result = await googleSignIn();
      if (result) {
        setAccessToken(result.accessToken);
        setUserEmail(result.user.email);
      }
    } catch (err) {
      console.error('Sign in failed:', err);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await logout();
    setAccessToken(null);
    setUserEmail(null);
  };

  // Override FX Rate
  const handleOverrideFxRate = async (rate: number | null) => {
    try {
      const res = await fetch('/api/fx/override', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rate,
          isManual: rate !== null,
          actor: activeMember,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.state) setState(data.state);
      }
    } catch {
      // fallback local update
    }
  };

  // Upsert Transaction
  const handleSaveTransaction = (tx: TransactionRecord) => {
    // Optimistic local state update
    setState((prev) => {
      const exists = prev.transactions.some((t) => t.txId === tx.txId);
      const nextTxs = exists
        ? prev.transactions.map((t) => (t.txId === tx.txId ? tx : t))
        : [tx, ...prev.transactions];
      return { ...prev, transactions: nextTxs };
    });
    dispatchMutation('UPSERT_TRANSACTION', tx, activeMember);
  };

  // Delete Transaction with Mandatory Confirmation Dialog
  const handleRequestDeleteTransaction = (tx: TransactionRecord) => {
    setConfirmState({
      open: true,
      title: `Delete Transaction ${tx.txId}?`,
      description: `This will remove "${tx.merchant}" (${formatAed(
        tx.amountAed
      )}) from the household ledger and record a deletion tombstone so it is also removed from Google Sheets on the next synchronization.`,
      details: [
        `Tx ID: ${tx.txId} · Date: ${tx.date}`,
        `Merchant: ${tx.merchant} (${tx.category})`,
        `Amount: ${formatAed(tx.amountAed)} (Hist. INR ₹${tx.inrEquivalent.toFixed(2)})`,
      ],
      confirmLabel: 'Delete & Create Tombstone',
      variant: 'danger',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        setState((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.txId !== tx.txId),
        }));
        dispatchMutation('DELETE_TRANSACTION', { txId: tx.txId }, activeMember);
      },
    });
  };

  // Record Recurring Transaction Now
  const handleRecordRecurringNow = (rec: RecurringTransaction) => {
    const today = new Date().toISOString().slice(0, 10);
    const existingIds = new Set(state.transactions.map((t) => t.txId));
    const txId = generateTxId(today, existingIds);
    const inrEquivalent = Number((rec.amountAed * state.currentFxRate).toFixed(2));
    const baseTx = {
      txId,
      date: today,
      merchant: rec.merchant,
      category: rec.category,
      amountAed: rec.amountAed,
      inrEquivalent,
      paymentMethod: rec.paymentMethod,
      walletId: rec.walletId,
      type: rec.type,
      memberId: activeMember,
      paidFor: rec.paidFor,
      note: `Recurring ${rec.frequency} commitment: ${rec.title}`,
      monthKey: today.slice(0, 7),
      exchangeRateUsed: state.currentFxRate,
      createdBy: activeMember,
      lastModifiedBy: activeMember,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const newTx: TransactionRecord = {
      ...baseTx,
      rowHash: computeTransactionRowHash(baseTx),
    };
    handleSaveTransaction(newTx);
    setSelectedMonth(today.slice(0, 7));
  };

  // Upsert Shopping Item (and optionally create transaction when purchased)
  const handleUpsertShoppingItem = (item: ShoppingItem, createTxOnPurchase = false) => {
    setState((prev) => {
      const exists = prev.shoppingList.some((s) => s.id === item.id);
      const nextList = exists
        ? prev.shoppingList.map((s) => (s.id === item.id ? item : s))
        : [item, ...prev.shoppingList];
      return { ...prev, shoppingList: nextList };
    });
    dispatchMutation('UPSERT_SHOPPING_ITEM', item, activeMember);

    if (createTxOnPurchase && item.purchased) {
      const today = new Date().toISOString().slice(0, 10);
      const existingIds = new Set(state.transactions.map((t) => t.txId));
      const txId = generateTxId(today, existingIds);
      const costAed = item.actualCostAed ?? item.estimatedCostAed;
      const inrEquivalent = Number((costAed * state.currentFxRate).toFixed(2));
      const baseTx = {
        txId,
        date: today,
        merchant: `Shopping List: ${item.name}`,
        category: item.category || 'Groceries & Household',
        amountAed: costAed,
        inrEquivalent,
        paymentMethod: 'Credit Card' as const,
        walletId: state.wallets[0]?.walletId || 'W-ENBD-SHARED',
        type: 'Expense' as const,
        memberId: activeMember,
        paidFor: 'Shared' as const,
        note: `Purchased from Family Shopping List (${item.quantity})`,
        monthKey: today.slice(0, 7),
        exchangeRateUsed: state.currentFxRate,
        createdBy: activeMember,
        lastModifiedBy: activeMember,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      handleSaveTransaction({
        ...baseTx,
        rowHash: computeTransactionRowHash(baseTx),
      });
    }
  };

  // Inspect Google Spreadsheet
  const handleInspectSheet = async (spreadsheetIdOrUrl: string) => {
    let token = await getAccessToken();
    if (!token) {
      const authRes = await googleSignIn();
      if (!authRes) {
        throw new Error('Google Sign-In is required to inspect your Google Sheet.');
      }
      token = authRes.accessToken;
      setAccessToken(token);
      setUserEmail(authRes.user.email);
    }

    setIsSyncing(true);
    try {
      const inspected = await inspectGoogleSpreadsheet(spreadsheetIdOrUrl, token);
      await dispatchMutation('UPDATE_SHEET_CONFIG', {
        spreadsheetId: inspected.spreadsheetId,
        spreadsheetTitle: inspected.spreadsheetTitle,
        spreadsheetUrl: inspected.spreadsheetUrl,
        worksheets: inspected.worksheets,
        lastSyncStatus: 'IDLE',
        lastSyncError: null,
      });
    } finally {
      setIsSyncing(false);
    }
  };

  // Create New Google Spreadsheet (with explicit user confirmation modal per workspace-integration rules)
  const handleRequestCreateNewSheet = async (title: string) => {
    setConfirmState({
      open: true,
      title: 'Create & Populate New Google Spreadsheet?',
      description: `This will create a new Google Spreadsheet named "${title}" in your Google Drive and write ${state.transactions.length} transactions, ${state.shoppingList.length} shopping items, and ${state.budgets.length} budgets to its worksheets.`,
      details: [
        `Worksheet 1: Transactions (${state.transactions.length} records, 18 columns)`,
        `Worksheet 2: Shopping_List (${state.shoppingList.length} items)`,
        `Worksheet 3: Budgets (${state.budgets.length} category allocations)`,
      ],
      confirmLabel: 'Create Google Sheet',
      variant: 'primary',
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        let token = await getAccessToken();
        if (!token) {
          const authRes = await googleSignIn();
          if (!authRes) return;
          token = authRes.accessToken;
          setAccessToken(token);
          setUserEmail(authRes.user.email);
        }
        setIsSyncing(true);
        try {
          const created = await createNewFamilySpreadsheet(title, token, state);
          const inspected = await inspectGoogleSpreadsheet(created.spreadsheetId, token);
          const syncedTxs = state.transactions.map((t) => ({
            ...t,
            lastSyncedHash: t.rowHash,
          }));
          await dispatchMutation('RECORD_SYNC_RESULT', {
            transactions: syncedTxs,
            sheetConfig: {
              spreadsheetId: created.spreadsheetId,
              spreadsheetTitle: created.spreadsheetTitle,
              spreadsheetUrl: created.spreadsheetUrl,
              worksheets: inspected.worksheets,
              lastSyncAt: new Date().toISOString(),
              lastSyncStatus: 'SUCCESS',
              lastSyncError: null,
            },
            auditEntries: [
              {
                actor: activeMember,
                action: 'SHEET_SYNC_COMPLETED',
                entityId: created.spreadsheetId,
                summary: `Created and populated new Google Spreadsheet "${created.spreadsheetTitle}".`,
              },
            ],
          });
        } catch (err: any) {
          await dispatchMutation('UPDATE_SHEET_CONFIG', {
            lastSyncStatus: 'ERROR',
            lastSyncError: err?.message || 'Failed to create spreadsheet.',
          });
        } finally {
          setIsSyncing(false);
        }
      },
    });
  };

  // Trigger Two-Way Sync (with explicit confirmation before writing to Google Sheets)
  const executeTwoWaySyncNow = async () => {
    let token = await getAccessToken();
    if (!token) {
      const authRes = await googleSignIn();
      if (!authRes) return;
      token = authRes.accessToken;
      setAccessToken(token);
      setUserEmail(authRes.user.email);
    }

    if (!state.sheetConfig.spreadsheetId) {
      setActiveTab('sync');
      return;
    }

    setIsSyncing(true);
    try {
      const result = await performTwoWayGoogleSheetsSync(state, token);
      await dispatchMutation('RECORD_SYNC_RESULT', {
        transactions: result.transactions,
        tombstones: result.tombstones,
        conflicts: result.conflicts,
        shoppingList: result.shoppingList,
        sheetConfig: {
          worksheets: result.worksheets,
          lastSyncAt: new Date().toISOString(),
          lastSyncStatus: result.conflicts.length > 0 ? 'CONFLICT' : 'SUCCESS',
          lastSyncError: null,
        },
        syncLog: result.syncLog,
        auditEntries: result.auditEntries,
      });
    } catch (err: any) {
      await dispatchMutation('UPDATE_SHEET_CONFIG', {
        lastSyncStatus: 'ERROR',
        lastSyncError: err?.message || 'Two-way Google Sheets sync failed.',
      });
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRequestTwoWaySync = () => {
    if (!state.sheetConfig.spreadsheetId) {
      setActiveTab('sync');
      return;
    }
    const unsyncedCount = state.transactions.filter(
      (t) => t.rowHash !== t.lastSyncedHash
    ).length;
    const pendingTombstones = state.tombstones.filter((tb) => !tb.syncedToSheet).length;

    setConfirmState({
      open: true,
      title: 'Synchronize with Google Sheets?',
      description: `This will read all external changes from "${state.sheetConfig.spreadsheetTitle}" and write ${unsyncedCount} modified/new app record(s) and ${pendingTombstones} deletion(s) back to the Google Spreadsheet.`,
      details: [
        `Target Spreadsheet: ${state.sheetConfig.spreadsheetTitle}`,
        `Pending App → Sheet Updates: ${unsyncedCount} record(s)`,
        `Pending App → Sheet Tombstone Deletions: ${pendingTombstones} record(s)`,
      ],
      confirmLabel: 'Run Two-Way Sync',
      variant: 'primary',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        executeTwoWaySyncNow();
      },
    });
  };

  const currentMemberObj =
    state.members.find((m) => m.id === activeMember) || state.members[0];
  const unresolvedConflictCount = state.conflicts.filter((c) => !c.resolved).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* MANDATORY 3-ZONE TOP BAR CONTRACT (frontend-design §2) */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-8 px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs no-print">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#dashboard"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('dashboard');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          Dirham &amp; Rupee
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a
            href="#dashboard"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('dashboard');
            }}
            className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 py-1 ${
              activeTab === 'dashboard'
                ? 'text-slate-900 dark:text-slate-100 underline underline-offset-8 decoration-2 decoration-emerald-600'
                : ''
            }`}
          >
            Dashboard
          </a>
          <a
            href="#transactions"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('transactions');
            }}
            className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 py-1 ${
              activeTab === 'transactions'
                ? 'text-slate-900 dark:text-slate-100 underline underline-offset-8 decoration-2 decoration-emerald-600'
                : ''
            }`}
          >
            Transactions
          </a>
          <a
            href="#budgets"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('budgets');
            }}
            className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 py-1 ${
              activeTab === 'budgets'
                ? 'text-slate-900 dark:text-slate-100 underline underline-offset-8 decoration-2 decoration-emerald-600'
                : ''
            }`}
          >
            Budgets &amp; Wallets
          </a>
          <a
            href="#planning"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('planning');
            }}
            className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 py-1 ${
              activeTab === 'planning'
                ? 'text-slate-900 dark:text-slate-100 underline underline-offset-8 decoration-2 decoration-emerald-600'
                : ''
            }`}
          >
            Recurring &amp; Shopping
          </a>
          <a
            href="#sync"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('sync');
            }}
            className={`hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 py-1 ${
              activeTab === 'sync'
                ? 'text-slate-900 dark:text-slate-100 underline underline-offset-8 decoration-2 decoration-emerald-600'
                : ''
            }`}
          >
            Sheets Sync{unresolvedConflictCount > 0 ? ` (${unresolvedConflictCount})` : ''}
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingTx(null);
              setTxModalOpen(true);
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Transaction
          </button>
        </div>
      </header>

      {/* Workspace Sub-Toolbar: Husband/Wife Active Profile Switcher, Reports Link, Sync Status & Theme Toggle */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-2.5 no-print">
        <div className="mx-auto max-w-[1360px] flex flex-wrap items-center justify-between gap-4 text-xs">
          {/* Active Member Profile Switcher (Husband vs Wife) */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-slate-500 dark:text-slate-400">Active Family Member:</span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1">
              {state.members.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setActiveMember(m.id)}
                  className={`inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    activeMember === m.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  <img
                    src={m.avatarUrl}
                    alt={m.name}
                    referrerPolicy="no-referrer"
                    className="h-4 w-4 rounded-full object-cover"
                  />
                  <span>
                    {m.role}: {m.name.split(' ')[0]}
                  </span>
                </button>
              ))}
            </div>
            <span className="hidden sm:inline text-slate-400">
              All edits recorded as {currentMemberObj.name} ({currentMemberObj.id})
            </span>
          </div>

          {/* Right Utilities: Reports View, Quick Two-Way Sync & Theme Toggle */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'analytics'
                  ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Monthly Reports &amp; Analytics
            </button>

            <button
              type="button"
              onClick={handleRequestTwoWaySync}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 text-emerald-600 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>
                {state.sheetConfig.spreadsheetId
                  ? state.sheetConfig.lastSyncAt
                    ? `Synced ${new Date(state.sheetConfig.lastSyncAt).toLocaleTimeString()}`
                    : 'Sync Sheet Now'
                  : 'Connect Google Sheet'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDarkMode(!darkMode)}
              title="Toggle Light / Dark Theme"
              className="rounded-lg border border-slate-200 dark:border-slate-700 p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 mx-auto w-full max-w-[1360px] px-4 sm:px-6 py-6 pb-20 md:pb-10">
        {activeTab === 'dashboard' && (
          <DashboardView
            state={state}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
            onAddTransaction={() => {
              setEditingTx(null);
              setTxModalOpen(true);
            }}
            onEditTransaction={(tx) => {
              setEditingTx(tx);
              setTxModalOpen(true);
            }}
            onRecordRecurring={handleRecordRecurringNow}
            onRefreshLiveFx={refreshLiveFxRate}
            onOverrideFxRate={handleOverrideFxRate}
            onNavigateTab={(tab) => setActiveTab(tab as ActiveTab)}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsView
            state={state}
            activeMember={activeMember}
            onAddTransaction={() => {
              setEditingTx(null);
              setTxModalOpen(true);
            }}
            onEditTransaction={(tx) => {
              setEditingTx(tx);
              setTxModalOpen(true);
            }}
            onDeleteTransaction={handleRequestDeleteTransaction}
            onBulkImport={(records) =>
              dispatchMutation('BULK_IMPORT_TRANSACTIONS', records, activeMember)
            }
          />
        )}

        {activeTab === 'budgets' && (
          <BudgetsWalletsView
            state={state}
            selectedMonth={selectedMonth}
            onUpsertBudget={(b: BudgetRecord) =>
              dispatchMutation('UPSERT_BUDGET', b, activeMember)
            }
            onUpsertWallet={(w: WalletRecord) =>
              dispatchMutation('UPSERT_WALLET', w, activeMember)
            }
            onUpsertCategory={(c: CategoryItem) =>
              dispatchMutation('UPSERT_CATEGORY', c, activeMember)
            }
            onDeleteCategory={(id: string) =>
              dispatchMutation('DELETE_CATEGORY', { id }, activeMember)
            }
            onUpdateMember={(m: FamilyMember) =>
              dispatchMutation('UPDATE_MEMBER', m, activeMember)
            }
          />
        )}

        {activeTab === 'planning' && (
          <PlanningView
            state={state}
            activeMember={activeMember}
            onUpsertRecurring={(rec: RecurringTransaction) =>
              dispatchMutation('UPSERT_RECURRING', rec, activeMember)
            }
            onDeleteRecurring={(id: string) =>
              dispatchMutation('DELETE_RECURRING', { id }, activeMember)
            }
            onRecordRecurringNow={handleRecordRecurringNow}
            onUpsertShoppingItem={handleUpsertShoppingItem}
            onDeleteShoppingItem={(id: string) =>
              dispatchMutation('DELETE_SHOPPING_ITEM', { id }, activeMember)
            }
          />
        )}

        {activeTab === 'analytics' && (
          <AnalyticsReportsView
            state={state}
            selectedMonth={selectedMonth}
            onSelectMonth={setSelectedMonth}
          />
        )}

        {activeTab === 'sync' && (
          <SheetsSyncCenter
            state={state}
            activeMember={activeMember}
            accessToken={accessToken}
            userEmail={userEmail}
            isSigningIn={isSigningIn}
            isSyncing={isSyncing}
            isOfflineSimulated={isOfflineSimulated}
            offlineQueueCount={offlineQueue.length}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onInspectSheet={handleInspectSheet}
            onCreateNewSheet={handleRequestCreateNewSheet}
            onTriggerTwoWaySync={handleRequestTwoWaySync}
            onUpdateSheetConfig={(partial: Partial<SheetSyncConfig>) =>
              dispatchMutation('UPDATE_SHEET_CONFIG', partial, activeMember)
            }
            onResolveConflict={(conflictId, strategy) =>
              dispatchMutation(
                'RESOLVE_CONFLICT',
                { conflictId, strategy },
                activeMember
              )
            }
            onToggleOfflineSimulation={() => setIsOfflineSimulated(!isOfflineSimulated)}
            onFlushOfflineQueue={flushOfflineQueue}
            onUpsertTransaction={handleSaveTransaction}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation (< 15% viewport height cap) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2 py-1.5 grid grid-cols-5 gap-1 text-xs no-print">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center py-1 rounded-md ${
            activeTab === 'dashboard'
              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="h-4 w-4" />
          <span className="text-[11px] mt-0.5">Home</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('transactions')}
          className={`flex flex-col items-center py-1 rounded-md ${
            activeTab === 'transactions'
              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <ListOrdered className="h-4 w-4" />
          <span className="text-[11px] mt-0.5">Ledger</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('budgets')}
          className={`flex flex-col items-center py-1 rounded-md ${
            activeTab === 'budgets'
              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <Wallet className="h-4 w-4" />
          <span className="text-[11px] mt-0.5">Budgets</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('planning')}
          className={`flex flex-col items-center py-1 rounded-md ${
            activeTab === 'planning'
              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <CalendarClock className="h-4 w-4" />
          <span className="text-[11px] mt-0.5">Planning</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('sync')}
          className={`flex flex-col items-center py-1 rounded-md ${
            activeTab === 'sync'
              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
              : 'text-slate-500'
          }`}
        >
          <FileSpreadsheet className="h-4 w-4" />
          <span className="text-[11px] mt-0.5">Sheets</span>
        </button>
      </nav>

      {/* Add / Edit Transaction Modal */}
      <TransactionModal
        open={txModalOpen}
        initialTx={editingTx}
        activeMember={activeMember}
        members={state.members}
        categories={state.categories}
        wallets={state.wallets}
        existingTransactions={state.transactions}
        currentFxRate={state.currentFxRate}
        onSave={handleSaveTransaction}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
        }}
      />

      {/* Explicit Confirmation Dialog for Destructive & Google Sheets Write Operations */}
      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        details={confirmState.details}
        confirmLabel={confirmState.confirmLabel}
        variant={confirmState.variant}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
