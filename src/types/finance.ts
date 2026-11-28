export type MemberId = 'M-HUSBAND' | 'M-WIFE';
export type PaidForTarget = 'Shared' | 'Husband' | 'Wife';
export type TransactionType = 'Expense' | 'Income' | 'Transfer';
export type PaymentMethod =
  | 'Credit Card'
  | 'Debit Card'
  | 'Bank Transfer'
  | 'Apple Pay'
  | 'Cash'
  | 'Direct Debit'
  | 'UPI / NRE Transfer';

export interface FamilyMember {
  id: MemberId;
  role: 'Husband' | 'Wife';
  name: string;
  email: string;
  avatarUrl: string;
  monthlyIncomeTargetAed: number;
  personalAllowanceAed: number;
  lastActiveAt: string;
}

export interface TransactionRecord {
  txId: string;               // Column M: Tx ID
  date: string;               // Column A: Date (YYYY-MM-DD)
  merchant: string;           // Column B: Merchant
  category: string;           // Column C: Category
  amountAed: number;          // Column D: Amount (AED)
  inrEquivalent: number;      // Column E: INR Equivalent (Historical stored value)
  paymentMethod: PaymentMethod; // Column F: Payment Method
  walletId: string;           // Column G: Wallet ID
  type: TransactionType;      // Column H: Type
  memberId: MemberId;         // Column I: Member ID
  paidFor: PaidForTarget;     // Column J: Paid For
  note: string;               // Column K: Note
  monthKey: string;           // Column L: Month Key (YYYY-MM)
  // Extended Currency & Sync Audit Metadata
  exchangeRateUsed: number;   // Column N: FX Rate Used at creation
  isManualRate?: boolean;
  createdBy: MemberId;        // Column O: Created By
  lastModifiedBy: MemberId;   // Column P: Last Modified By
  createdAt: string;
  updatedAt: string;          // Column Q: Updated At
  rowHash: string;            // Column R: Row Hash
  lastSyncedHash?: string;
  sheetRowNumber?: number;
}

export interface TombstoneRecord {
  txId: string;
  deletedAt: string;
  deletedBy: MemberId | 'SHEET_USER';
  source: 'APP' | 'SHEET';
  merchantSnapshot?: string;
  amountAedSnapshot?: number;
  syncedToSheet: boolean;
}

export interface SyncConflict {
  id: string;
  txId: string;
  detectedAt: string;
  appRecord: TransactionRecord;
  sheetRecord: TransactionRecord;
  resolved: boolean;
  resolutionStrategy?: 'KEEP_APP' | 'KEEP_SHEET' | 'MERGED';
  resolvedBy?: MemberId;
  resolvedAt?: string;
}

export interface CategoryItem {
  id: string;
  name: string;
  type: 'Expense' | 'Income';
  color: string;
  iconName: string;
  isSystem?: boolean;
}

export interface BudgetRecord {
  id: string;
  category: string;
  monthlyLimitAed: number;
  yearlyLimitAed: number;
  alertThresholdPercent: number; // e.g., 80
  monthKey: string;
}

export interface WalletRecord {
  walletId: string;
  name: string;
  type: 'Cash' | 'Bank Account' | 'Credit Card' | 'Debit Card' | 'Savings Vault';
  owner: 'Shared' | 'Husband' | 'Wife';
  institution: string;
  startingBalanceAed: number;
  currency: 'AED' | 'INR';
  accountNumberLast4: string;
}

export interface RecurringTransaction {
  id: string;
  title: string;
  merchant: string;
  category: string;
  amountAed: number;
  type: 'Expense' | 'Income';
  frequency: 'Monthly' | 'Weekly' | 'Quarterly' | 'Yearly';
  nextDueDate: string; // YYYY-MM-DD
  walletId: string;
  paymentMethod: PaymentMethod;
  memberId: MemberId;
  paidFor: PaidForTarget;
  autoRemindDays: number;
  active: boolean;
  lastRecordedMonth?: string;
}

export interface ShoppingItem {
  id: string;
  name: string;
  category: string;
  quantity: string;
  estimatedCostAed: number;
  actualCostAed?: number;
  purchased: boolean;
  addedBy: MemberId;
  purchasedBy?: MemberId;
  purchasedAt?: string;
  linkedTxId?: string;
  updatedAt: string;
}

export interface ExchangeRateHistoryItem {
  date: string; // YYYY-MM-DD
  rateAedToInr: number;
  source: 'LIVE_API' | 'MANUAL_OVERRIDE' | 'HISTORICAL_SEED';
  updatedBy?: string;
}

export interface AuditLogItem {
  id: string;
  timestamp: string;
  actor: MemberId | 'GOOGLE_SHEETS' | 'SYSTEM';
  action:
    | 'TX_CREATED'
    | 'TX_UPDATED'
    | 'TX_DELETED'
    | 'CONFLICT_DETECTED'
    | 'CONFLICT_RESOLVED'
    | 'SHEET_SYNC_COMPLETED'
    | 'SHEET_SYNC_FAILED'
    | 'FX_RATE_UPDATED'
    | 'BUDGET_UPDATED'
    | 'SHOPPING_SYNCED';
  entityId: string;
  summary: string;
  previousValue?: string;
  newValue?: string;
}

export interface SyncLogEntry {
  id: string;
  timestamp: string;
  status: 'SUCCESS' | 'PARTIAL_CONFLICT' | 'FAILED';
  direction: 'TWO_WAY' | 'PUSH_TO_SHEET' | 'PULL_FROM_SHEET' | 'INSPECT';
  pushedCount: number;
  pulledCount: number;
  deletedCount: number;
  conflictCount: number;
  durationMs: number;
  message: string;
}

export interface WorksheetInspection {
  title: string;
  sheetId: number;
  rowCount: number;
  columnCount: number;
  headers: string[];
  mappedColumns: Record<string, number>;
  unmappedColumns: string[];
  sampleRowCount: number;
  hasFormulas: boolean;
}

export interface SheetSyncConfig {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  connectedEmail: string;
  autoSyncEnabled: boolean;
  pollIntervalSeconds: number;
  conflictPolicy: 'FLAG_FOR_REVIEW' | 'LATEST_TIMESTAMP_WINS' | 'SHEET_WINS' | 'APP_WINS';
  lastSyncAt: string | null;
  lastSyncStatus: 'IDLE' | 'SYNCING' | 'SUCCESS' | 'CONFLICT' | 'ERROR';
  lastSyncError: string | null;
  worksheets: WorksheetInspection[];
}

export interface FinancialAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info' | 'success';
  category: 'BUDGET' | 'RECURRING' | 'SYNC' | 'SPENDING' | 'FAMILY';
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
}

export interface FamilyFinanceState {
  members: FamilyMember[];
  transactions: TransactionRecord[];
  tombstones: TombstoneRecord[];
  conflicts: SyncConflict[];
  categories: CategoryItem[];
  budgets: BudgetRecord[];
  wallets: WalletRecord[];
  recurring: RecurringTransaction[];
  shoppingList: ShoppingItem[];
  fxHistory: ExchangeRateHistoryItem[];
  currentFxRate: number;
  fxLastUpdatedAt: string;
  isManualFxOverride: boolean;
  auditLogs: AuditLogItem[];
  syncLogs: SyncLogEntry[];
  sheetConfig: SheetSyncConfig;
}
