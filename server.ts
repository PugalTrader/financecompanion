import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { INITIAL_FINANCE_STATE } from './src/data/initialFamilyData.ts';
import {
  FamilyFinanceState,
  TransactionRecord,
  AuditLogItem,
  SyncLogEntry,
  TombstoneRecord,
  SyncConflict,
} from './src/types/finance.ts';
import { computeTransactionRowHash } from './src/utils/financeUtils.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.resolve(__dirname, '.data');
const DB_FILE = path.join(DATA_DIR, 'family_finance_db.json');

function loadDatabase(): FamilyFinanceState {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as FamilyFinanceState;
      if (parsed && Array.isArray(parsed.transactions)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Error loading database file, initializing from seed:', err);
  }
  saveDatabase(INITIAL_FINANCE_STATE);
  return JSON.parse(JSON.stringify(INITIAL_FINANCE_STATE));
}

function saveDatabase(state: FamilyFinanceState): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempFile = `${DB_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tempFile, DB_FILE);
  } catch (err) {
    console.error('Failed to persist database:', err);
  }
}

let dbState: FamilyFinanceState = loadDatabase();

function appendAudit(
  actor: AuditLogItem['actor'],
  action: AuditLogItem['action'],
  entityId: string,
  summary: string,
  previousValue?: string,
  newValue?: string
) {
  const entry: AuditLogItem = {
    id: `AUD-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
    timestamp: new Date().toISOString(),
    actor,
    action,
    entityId,
    summary,
    previousValue,
    newValue,
  };
  dbState.auditLogs = [entry, ...dbState.auditLogs.slice(0, 199)];
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '10mb' }));

  // 1. Get complete operational state
  app.get('/api/state', (_req, res) => {
    res.json({
      state: dbState,
      serverTime: new Date().toISOString(),
    });
  });

  // 2. Fetch live AED -> INR exchange rate
  app.get('/api/fx/live', async (_req, res) => {
    try {
      let liveRate = dbState.currentFxRate || 23.58;
      let fetchedFromExternal = false;

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const response = await fetch('https://open.er-api.com/v6/latest/AED', {
          signal: controller.signal,
        });
        clearTimeout(timeout);
        if (response.ok) {
          const data = (await response.json()) as any;
          if (data?.rates?.INR && typeof data.rates.INR === 'number') {
            liveRate = Number(data.rates.INR.toFixed(4));
            fetchedFromExternal = true;
          }
        }
      } catch {
        // Fallback when offline or sandboxed
      }

      if (!dbState.isManualFxOverride) {
        const prevRate = dbState.currentFxRate;
        dbState.currentFxRate = liveRate;
        dbState.fxLastUpdatedAt = new Date().toISOString();
        const todayStr = new Date().toISOString().slice(0, 10);
        const existingIdx = dbState.fxHistory.findIndex((h) => h.date === todayStr);
        if (existingIdx >= 0) {
          dbState.fxHistory[existingIdx] = {
            date: todayStr,
            rateAedToInr: liveRate,
            source: 'LIVE_API',
          };
        } else {
          dbState.fxHistory.push({
            date: todayStr,
            rateAedToInr: liveRate,
            source: 'LIVE_API',
          });
        }
        if (Math.abs(prevRate - liveRate) >= 0.005) {
          appendAudit(
            'SYSTEM',
            'FX_RATE_UPDATED',
            'AED-INR',
            `Live AED/INR rate updated to ₹${liveRate.toFixed(4)} (${fetchedFromExternal ? 'Open Exchange Rates API' : 'Cached feed'}). Historical transactions remain untouched.`,
            prevRate.toFixed(4),
            liveRate.toFixed(4)
          );
        }
        saveDatabase(dbState);
      }

      res.json({
        currentFxRate: dbState.currentFxRate,
        isManualFxOverride: dbState.isManualFxOverride,
        fxLastUpdatedAt: dbState.fxLastUpdatedAt,
        fxHistory: dbState.fxHistory,
        fetchedFromExternal,
      });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'FX fetch error' });
    }
  });

  // 3. Manual FX rate override
  app.post('/api/fx/override', (req, res) => {
    const { rate, isManual, actor = 'M-HUSBAND' } = req.body;
    const prevRate = dbState.currentFxRate;

    if (isManual && typeof rate === 'number' && rate > 0) {
      dbState.currentFxRate = Number(rate.toFixed(4));
      dbState.isManualFxOverride = true;
      dbState.fxLastUpdatedAt = new Date().toISOString();
      const todayStr = new Date().toISOString().slice(0, 10);
      dbState.fxHistory = [
        ...dbState.fxHistory.filter((h) => h.date !== todayStr),
        {
          date: todayStr,
          rateAedToInr: dbState.currentFxRate,
          source: 'MANUAL_OVERRIDE',
          updatedBy: actor,
        },
      ];
      appendAudit(
        actor,
        'FX_RATE_UPDATED',
        'AED-INR',
        `Manual AED-to-INR exchange rate override set to ₹${dbState.currentFxRate.toFixed(4)}. Existing historical transactions preserve their original conversion rates.`,
        prevRate.toFixed(4),
        dbState.currentFxRate.toFixed(4)
      );
    } else {
      dbState.isManualFxOverride = false;
      appendAudit(
        actor,
        'FX_RATE_UPDATED',
        'AED-INR',
        `Manual FX override disabled; resumed automatic live AED-to-INR feed (₹${dbState.currentFxRate.toFixed(4)}).`
      );
    }

    saveDatabase(dbState);
    res.json({ state: dbState });
  });

  // 4. Unified State Mutation & Offline Queue Flush Endpoint
  app.post('/api/state/mutate', (req, res) => {
    const { type, payload, actor = 'M-HUSBAND' } = req.body;

    try {
      switch (type) {
        case 'UPSERT_TRANSACTION': {
          const tx = payload as TransactionRecord;
          const computedHash = computeTransactionRowHash(tx);
          const normalizedTx: TransactionRecord = {
            ...tx,
            rowHash: computedHash,
            updatedAt: tx.updatedAt || new Date().toISOString(),
          };
          const existingIndex = dbState.transactions.findIndex((t) => t.txId === normalizedTx.txId);
          // Remove from tombstones if re-added
          dbState.tombstones = dbState.tombstones.filter((tb) => tb.txId !== normalizedTx.txId);

          if (existingIndex >= 0) {
            const prev = dbState.transactions[existingIndex];
            dbState.transactions[existingIndex] = {
              ...prev,
              ...normalizedTx,
              // Maintain lastSyncedHash so 2-way sync detects app-side modification
              lastSyncedHash: prev.lastSyncedHash,
            };
            appendAudit(
              actor,
              'TX_UPDATED',
              normalizedTx.txId,
              `Updated ${normalizedTx.merchant} (${normalizedTx.type}: AED ${normalizedTx.amountAed.toFixed(2)} / Hist. ₹${normalizedTx.inrEquivalent.toFixed(2)} @ ₹${normalizedTx.exchangeRateUsed.toFixed(2)})`,
              `AED ${prev.amountAed.toFixed(2)} (${prev.merchant})`,
              `AED ${normalizedTx.amountAed.toFixed(2)} (${normalizedTx.merchant})`
            );
          } else {
            dbState.transactions = [normalizedTx, ...dbState.transactions];
            appendAudit(
              actor,
              'TX_CREATED',
              normalizedTx.txId,
              `Added ${normalizedTx.merchant} (${normalizedTx.type}: AED ${normalizedTx.amountAed.toFixed(2)} / Hist. ₹${normalizedTx.inrEquivalent.toFixed(2)} @ ₹${normalizedTx.exchangeRateUsed.toFixed(2)})`
            );
          }
          break;
        }

        case 'BULK_IMPORT_TRANSACTIONS': {
          const items = (payload as TransactionRecord[]) || [];
          let added = 0;
          let skippedDuplicates = 0;
          for (const rawTx of items) {
            const hash = computeTransactionRowHash(rawTx);
            const duplicateById = dbState.transactions.some((t) => t.txId === rawTx.txId);
            const duplicateBySignature = dbState.transactions.some(
              (t) =>
                t.date === rawTx.date &&
                t.merchant.toLowerCase() === rawTx.merchant.toLowerCase() &&
                Math.abs(t.amountAed - rawTx.amountAed) < 0.01 &&
                t.type === rawTx.type
            );
            if (duplicateById || duplicateBySignature) {
              skippedDuplicates++;
              continue;
            }
            dbState.transactions.unshift({
              ...rawTx,
              rowHash: hash,
            });
            added++;
          }
          appendAudit(
            actor,
            'TX_CREATED',
            'BULK-IMPORT',
            `Bulk imported ${added} transactions (${skippedDuplicates} duplicates prevented).`
          );
          break;
        }

        case 'DELETE_TRANSACTION': {
          const { txId } = payload as { txId: string };
          const target = dbState.transactions.find((t) => t.txId === txId);
          if (target) {
            dbState.transactions = dbState.transactions.filter((t) => t.txId !== txId);
            const tombstone: TombstoneRecord = {
              txId,
              deletedAt: new Date().toISOString(),
              deletedBy: actor,
              source: 'APP',
              merchantSnapshot: target.merchant,
              amountAedSnapshot: target.amountAed,
              syncedToSheet: !dbState.sheetConfig.spreadsheetId,
            };
            dbState.tombstones = [
              tombstone,
              ...dbState.tombstones.filter((tb) => tb.txId !== txId),
            ];
            dbState.conflicts = dbState.conflicts.filter((c) => c.txId !== txId);
            appendAudit(
              actor,
              'TX_DELETED',
              txId,
              `Deleted transaction ${txId} (${target.merchant} — AED ${target.amountAed.toFixed(2)}) and created deletion tombstone.`
            );
          }
          break;
        }

        case 'RESOLVE_CONFLICT': {
          const { conflictId, strategy, customRecord } = payload as {
            conflictId: string;
            strategy: 'KEEP_APP' | 'KEEP_SHEET' | 'MERGED';
            customRecord?: TransactionRecord;
          };
          const conflict = dbState.conflicts.find((c) => c.id === conflictId);
          if (conflict) {
            const winningBase =
              strategy === 'KEEP_APP'
                ? conflict.appRecord
                : strategy === 'KEEP_SHEET'
                ? conflict.sheetRecord
                : customRecord || conflict.appRecord;
            const newHash = computeTransactionRowHash(winningBase);
            const resolvedRecord: TransactionRecord = {
              ...winningBase,
              lastModifiedBy: actor,
              updatedAt: new Date().toISOString(),
              rowHash: newHash,
              // Leave lastSyncedHash different if KEEP_APP/MERGED so next sync pushes winner to sheet
              lastSyncedHash: strategy === 'KEEP_SHEET' ? newHash : undefined,
            };
            const idx = dbState.transactions.findIndex((t) => t.txId === conflict.txId);
            if (idx >= 0) {
              dbState.transactions[idx] = resolvedRecord;
            } else {
              dbState.transactions.unshift(resolvedRecord);
            }
            conflict.resolved = true;
            conflict.resolutionStrategy = strategy;
            conflict.resolvedBy = actor;
            conflict.resolvedAt = new Date().toISOString();

            appendAudit(
              actor,
              'CONFLICT_RESOLVED',
              conflict.txId,
              `Resolved sync conflict on ${conflict.txId} using ${strategy}. Original values archived in audit log.`,
              `App: AED ${conflict.appRecord.amountAed.toFixed(2)} (${conflict.appRecord.merchant}) | Sheet: AED ${conflict.sheetRecord.amountAed.toFixed(2)} (${conflict.sheetRecord.merchant})`,
              `Winner: AED ${resolvedRecord.amountAed.toFixed(2)} (${resolvedRecord.merchant})`
            );
          }
          break;
        }

        case 'UPSERT_BUDGET': {
          const budget = payload;
          const idx = dbState.budgets.findIndex((b) => b.id === budget.id || b.category === budget.category);
          if (idx >= 0) {
            dbState.budgets[idx] = { ...dbState.budgets[idx], ...budget };
          } else {
            dbState.budgets.push(budget);
          }
          appendAudit(
            actor,
            'BUDGET_UPDATED',
            budget.category,
            `Updated monthly budget for ${budget.category} to AED ${Number(budget.monthlyLimitAed).toFixed(2)}.`
          );
          break;
        }

        case 'UPSERT_CATEGORY': {
          const category = payload;
          const idx = dbState.categories.findIndex((c) => c.id === category.id);
          if (idx >= 0) {
            dbState.categories[idx] = { ...dbState.categories[idx], ...category };
          } else {
            dbState.categories.push(category);
          }
          break;
        }

        case 'DELETE_CATEGORY': {
          const { id } = payload;
          dbState.categories = dbState.categories.filter((c) => c.id !== id);
          break;
        }

        case 'UPSERT_WALLET': {
          const wallet = payload;
          const idx = dbState.wallets.findIndex((w) => w.walletId === wallet.walletId);
          if (idx >= 0) {
            dbState.wallets[idx] = { ...dbState.wallets[idx], ...wallet };
          } else {
            dbState.wallets.push(wallet);
          }
          break;
        }

        case 'UPSERT_RECURRING': {
          const rec = payload;
          const idx = dbState.recurring.findIndex((r) => r.id === rec.id);
          if (idx >= 0) {
            dbState.recurring[idx] = { ...dbState.recurring[idx], ...rec };
          } else {
            dbState.recurring.push(rec);
          }
          break;
        }

        case 'DELETE_RECURRING': {
          const { id } = payload;
          dbState.recurring = dbState.recurring.filter((r) => r.id !== id);
          break;
        }

        case 'UPSERT_SHOPPING_ITEM': {
          const item = payload;
          const idx = dbState.shoppingList.findIndex((s) => s.id === item.id);
          if (idx >= 0) {
            dbState.shoppingList[idx] = { ...dbState.shoppingList[idx], ...item, updatedAt: new Date().toISOString() };
          } else {
            dbState.shoppingList.unshift({ ...item, updatedAt: new Date().toISOString() });
          }
          break;
        }

        case 'DELETE_SHOPPING_ITEM': {
          const { id } = payload;
          dbState.shoppingList = dbState.shoppingList.filter((s) => s.id !== id);
          break;
        }

        case 'UPDATE_MEMBER': {
          const member = payload;
          const idx = dbState.members.findIndex((m) => m.id === member.id);
          if (idx >= 0) {
            dbState.members[idx] = { ...dbState.members[idx], ...member };
          }
          break;
        }

        case 'UPDATE_SHEET_CONFIG': {
          dbState.sheetConfig = {
            ...dbState.sheetConfig,
            ...payload,
          };
          break;
        }

        case 'RECORD_SYNC_RESULT': {
          const {
            transactions,
            tombstones,
            conflicts,
            shoppingList,
            sheetConfig,
            syncLog,
            auditEntries,
          } = payload as {
            transactions?: TransactionRecord[];
            tombstones?: TombstoneRecord[];
            conflicts?: SyncConflict[];
            shoppingList?: FamilyFinanceState['shoppingList'];
            sheetConfig?: Partial<FamilyFinanceState['sheetConfig']>;
            syncLog?: SyncLogEntry;
            auditEntries?: {
              actor: AuditLogItem['actor'];
              action: AuditLogItem['action'];
              entityId: string;
              summary: string;
              previousValue?: string;
              newValue?: string;
            }[];
          };

          if (transactions) dbState.transactions = transactions;
          if (tombstones) dbState.tombstones = tombstones;
          if (conflicts) dbState.conflicts = conflicts;
          if (shoppingList) dbState.shoppingList = shoppingList;
          if (sheetConfig) {
            dbState.sheetConfig = { ...dbState.sheetConfig, ...sheetConfig };
          }
          if (syncLog) {
            dbState.syncLogs = [syncLog, ...dbState.syncLogs.slice(0, 99)];
          }
          if (Array.isArray(auditEntries)) {
            for (const entry of auditEntries) {
              appendAudit(
                entry.actor,
                entry.action,
                entry.entityId,
                entry.summary,
                entry.previousValue,
                entry.newValue
              );
            }
          }
          break;
        }
      }

      saveDatabase(dbState);
      res.json({ state: dbState });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Mutation error' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Family Finance Companion Server running on http://localhost:${PORT}`);
  });
}

startServer();
