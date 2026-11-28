import {
  FamilyFinanceState,
  TransactionRecord,
  TombstoneRecord,
  SyncConflict,
  WorksheetInspection,
  SyncLogEntry,
  AuditLogItem,
  ShoppingItem,
} from '../types/finance.ts';
import {
  CORE_SHEET_HEADERS,
  computeTransactionRowHash,
  sheetRowToTransaction,
  transactionToSheetRow,
} from '../utils/financeUtils.ts';

export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) {
    return match[1];
  }
  return trimmed;
}

/**
 * Inspects actual Google Spreadsheet metadata, tabs, headers, formulas, and row counts.
 */
export async function inspectGoogleSpreadsheet(
  rawIdOrUrl: string,
  accessToken: string
): Promise<{
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  worksheets: WorksheetInspection[];
}> {
  const spreadsheetId = extractSpreadsheetId(rawIdOrUrl);
  if (!spreadsheetId) {
    throw new Error('Please provide a valid Google Spreadsheet ID or URL.');
  }

  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?includeGridData=false`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!metaRes.ok) {
    const errBody = await metaRes.json().catch(() => ({}));
    const msg =
      errBody?.error?.message ||
      `Google Sheets API returned HTTP ${metaRes.status}. Verify permissions and sign in with Google.`;
    throw new Error(msg);
  }

  const meta = await metaRes.json();
  const sheets = meta.sheets || [];
  const worksheets: WorksheetInspection[] = [];

  for (const s of sheets) {
    const props = s.properties || {};
    const title: string = props.title || 'Sheet1';
    const sheetId: number = props.sheetId ?? 0;
    const rowCount: number = props.gridProperties?.rowCount ?? 1000;
    const columnCount: number = props.gridProperties?.columnCount ?? 26;

    // Fetch first 25 rows with formulas to inspect headers, existing records & formula usage
    const range = `'${title.replace(/'/g, "''")}'!A1:Z25`;
    const valRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(range)}?valueRenderOption=FORMULA`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );

    let headers: string[] = [];
    let sampleRowCount = 0;
    let hasFormulas = false;

    if (valRes.ok) {
      const valData = await valRes.json();
      const rows: any[][] = valData.values || [];
      if (rows.length > 0) {
        headers = rows[0].map((cell: any) => String(cell ?? '').trim());
        sampleRowCount = Math.max(0, rows.length - 1);
        hasFormulas = rows.slice(1).some((r) =>
          r.some((cell) => typeof cell === 'string' && cell.startsWith('='))
        );
      }
    }

    const knownLower = new Set(CORE_SHEET_HEADERS.map((h) => h.toLowerCase()));
    const mappedColumns: Record<string, number> = {};
    const unmappedColumns: string[] = [];

    headers.forEach((h, idx) => {
      if (!h) return;
      if (knownLower.has(h.toLowerCase())) {
        mappedColumns[h] = idx;
      } else {
        unmappedColumns.push(h);
      }
    });

    worksheets.push({
      title,
      sheetId,
      rowCount,
      columnCount,
      headers,
      mappedColumns,
      unmappedColumns,
      sampleRowCount,
      hasFormulas,
    });
  }

  return {
    spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Family Finance Spreadsheet',
    spreadsheetUrl:
      meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    worksheets,
  };
}

/**
 * Creates a brand-new structured Family Finance Google Spreadsheet in the user's Google account
 * with Transactions, Shopping_List, and Budgets worksheets and seeds existing app data.
 */
export async function createNewFamilySpreadsheet(
  title: string,
  accessToken: string,
  state: FamilyFinanceState
): Promise<{
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
}> {
  const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title: title || 'Dirham & Rupee — Family Finance Ledger (AED & INR)',
      },
      sheets: [
        {
          properties: {
            title: 'Transactions',
            gridProperties: { frozenRowCount: 1, rowCount: 2000, columnCount: 20 },
          },
        },
        {
          properties: {
            title: 'Shopping_List',
            gridProperties: { frozenRowCount: 1, rowCount: 500, columnCount: 10 },
          },
        },
        {
          properties: {
            title: 'Budgets',
            gridProperties: { frozenRowCount: 1, rowCount: 200, columnCount: 8 },
          },
        },
      ],
    }),
  });

  if (!createRes.ok) {
    const errBody = await createRes.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message || `Failed to create Google Spreadsheet (HTTP ${createRes.status}).`
    );
  }

  const created = await createRes.json();
  const spreadsheetId: string = created.spreadsheetId;

  // Populate initial rows for Transactions, Shopping_List, and Budgets
  const txRows = [
    CORE_SHEET_HEADERS,
    ...state.transactions.map((tx) => transactionToSheetRow(tx, CORE_SHEET_HEADERS)),
  ];

  const shoppingHeaders = [
    'ID',
    'Item Name',
    'Category',
    'Quantity',
    'Estimated (AED)',
    'Actual (AED)',
    'Purchased',
    'Added By',
  ];
  const shoppingRows = [
    shoppingHeaders,
    ...state.shoppingList.map((item) => [
      item.id,
      item.name,
      item.category,
      item.quantity,
      item.estimatedCostAed,
      item.actualCostAed ?? '',
      item.purchased ? 'TRUE' : 'FALSE',
      item.addedBy,
    ]),
  ];

  const budgetHeaders = [
    'Budget ID',
    'Category',
    'Monthly Limit (AED)',
    'Yearly Limit (AED)',
    'Alert %',
  ];
  const budgetRows = [
    budgetHeaders,
    ...state.budgets.map((b) => [
      b.id,
      b.category,
      b.monthlyLimitAed,
      b.yearlyLimitAed,
      b.alertThresholdPercent,
    ]),
  ];

  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          { range: `'Transactions'!A1`, values: txRows },
          { range: `'Shopping_List'!A1`, values: shoppingRows },
          { range: `'Budgets'!A1`, values: budgetRows },
        ],
      }),
    }
  );

  return {
    spreadsheetId,
    spreadsheetTitle: created.properties?.title || title,
    spreadsheetUrl:
      created.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

/**
 * Executes deterministic Two-Way Synchronization between the Application Operational Store and Google Sheets.
 */
export async function performTwoWayGoogleSheetsSync(
  state: FamilyFinanceState,
  accessToken: string
): Promise<{
  transactions: TransactionRecord[];
  tombstones: TombstoneRecord[];
  conflicts: SyncConflict[];
  shoppingList: ShoppingItem[];
  worksheets: WorksheetInspection[];
  syncLog: SyncLogEntry;
  auditEntries: {
    actor: AuditLogItem['actor'];
    action: AuditLogItem['action'];
    entityId: string;
    summary: string;
    previousValue?: string;
    newValue?: string;
  }[];
}> {
  const startTime = Date.now();
  const spreadsheetId = extractSpreadsheetId(state.sheetConfig.spreadsheetId);
  if (!spreadsheetId) {
    throw new Error('No Google Spreadsheet ID configured.');
  }

  // Step 1: Inspect current spreadsheet tabs and headers
  const inspection = await inspectGoogleSpreadsheet(spreadsheetId, accessToken);
  const worksheets = inspection.worksheets;

  // Identify primary Transactions tab (preserve existing tab name!)
  const txSheet =
    worksheets.find((w) => w.title.toLowerCase() === 'transactions') ||
    worksheets.find((w) =>
      w.headers.some((h) => ['merchant', 'tx id', 'amount (aed)'].includes(h.toLowerCase()))
    ) ||
    worksheets[0];

  if (!txSheet) {
    throw new Error('Spreadsheet contains no accessible worksheets.');
  }

  const sheetTitle = txSheet.title;
  const escapedTitle = `'${sheetTitle.replace(/'/g, "''")}'`;

  // Fetch all rows from the transactions worksheet
  const readRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTitle}!A1:Z2000`)}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!readRes.ok) {
    const err = await readRes.json().catch(() => ({}));
    throw new Error(err?.error?.message || `Failed to read ${sheetTitle} from Google Sheets.`);
  }

  const readData = await readRes.json();
  const rawRows: any[][] = readData.values || [];

  // Preserve existing headers or initialize CORE_SHEET_HEADERS if sheet is empty
  let activeHeaders: string[] =
    rawRows.length > 0 && rawRows[0].some((cell) => String(cell).trim().length > 0)
      ? rawRows[0].map((c) => String(c).trim())
      : [...CORE_SHEET_HEADERS];

  // Ensure mandatory columns exist in activeHeaders (append missing ones to the right without disturbing existing columns)
  for (const requiredHeader of CORE_SHEET_HEADERS) {
    const exists = activeHeaders.some(
      (h) => h.trim().toLowerCase() === requiredHeader.toLowerCase()
    );
    if (!exists) {
      activeHeaders.push(requiredHeader);
    }
  }

  // Parse existing sheet rows into TransactionRecords
  const sheetTransactionsById = new Map<
    string,
    { tx: TransactionRecord; rawRow: any[]; rowNumber: number }
  >();

  for (let i = 1; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!row || row.every((cell) => String(cell ?? '').trim() === '')) continue;
    const parsed = sheetRowToTransaction(row, activeHeaders, state.currentFxRate, i + 1);
    if (parsed) {
      // Avoid duplicate Tx IDs within the sheet itself
      if (!sheetTransactionsById.has(parsed.txId)) {
        sheetTransactionsById.set(parsed.txId, {
          tx: parsed,
          rawRow: row,
          rowNumber: i + 1,
        });
      }
    }
  }

  const appTransactionsById = new Map<string, TransactionRecord>();
  for (const tx of state.transactions) {
    appTransactionsById.set(tx.txId, { ...tx, rowHash: computeTransactionRowHash(tx) });
  }

  const tombstonesById = new Map<string, TombstoneRecord>();
  for (const tb of state.tombstones) {
    tombstonesById.set(tb.txId, { ...tb });
  }

  const nextTransactions: TransactionRecord[] = [];
  const nextConflicts: SyncConflict[] = [...state.conflicts.filter((c) => !c.resolved)];
  const auditEntries: {
    actor: AuditLogItem['actor'];
    action: AuditLogItem['action'];
    entityId: string;
    summary: string;
    previousValue?: string;
    newValue?: string;
  }[] = [];

  let pushedCount = 0;
  let pulledCount = 0;
  let deletedCount = 0;
  let conflictCount = 0;

  const allTxIds = new Set<string>([
    ...appTransactionsById.keys(),
    ...sheetTransactionsById.keys(),
    ...tombstonesById.keys(),
  ]);

  for (const txId of allTxIds) {
    const appTx = appTransactionsById.get(txId);
    const sheetEntry = sheetTransactionsById.get(txId);
    const sheetTx = sheetEntry?.tx;
    const tombstone = tombstonesById.get(txId);

    // 1. Handle Tombstoned (Deleted) Records
    if (tombstone) {
      if (sheetTx && !tombstone.syncedToSheet) {
        // Deleted in App -> Remove from Sheet during writeback
        deletedCount++;
        tombstone.syncedToSheet = true;
        tombstonesById.set(txId, tombstone);
      } else if (sheetTx && tombstone.syncedToSheet) {
        // Re-added in Sheet after previous deletion -> resurrect from Sheet
        tombstonesById.delete(txId);
        const imported: TransactionRecord = {
          ...sheetTx,
          lastSyncedHash: sheetTx.rowHash,
        };
        nextTransactions.push(imported);
        pulledCount++;
        auditEntries.push({
          actor: 'GOOGLE_SHEETS',
          action: 'TX_CREATED',
          entityId: txId,
          summary: `Restored transaction ${txId} (${sheetTx.merchant}) re-added in Google Sheets.`,
        });
      }
      continue;
    }

    // 2. Present in BOTH App and Google Sheet
    if (appTx && sheetTx) {
      if (appTx.rowHash === sheetTx.rowHash) {
        // Perfectly in sync
        nextTransactions.push({
          ...appTx,
          lastSyncedHash: appTx.rowHash,
          sheetRowNumber: sheetEntry?.rowNumber,
        });
        continue;
      }

      const baselineHash = appTx.lastSyncedHash;
      const appChanged = !baselineHash || appTx.rowHash !== baselineHash;
      const sheetChanged = !baselineHash || sheetTx.rowHash !== baselineHash;

      if (appChanged && !sheetChanged) {
        // Modified in App only -> push App version to Google Sheets
        nextTransactions.push({
          ...appTx,
          lastSyncedHash: appTx.rowHash,
          sheetRowNumber: sheetEntry?.rowNumber,
        });
        pushedCount++;
      } else if (!appChanged && sheetChanged) {
        // Modified in Google Sheets only -> pull Sheet version into App
        // Preserve original historical exchange rate if Amount (AED) didn't change
        const preserveHistoricalInr =
          Math.abs(appTx.amountAed - sheetTx.amountAed) < 0.01 &&
          Math.abs(appTx.inrEquivalent - sheetTx.inrEquivalent) < 1;

        const updatedFromSheet: TransactionRecord = {
          ...appTx,
          ...sheetTx,
          exchangeRateUsed: preserveHistoricalInr
            ? appTx.exchangeRateUsed
            : sheetTx.exchangeRateUsed,
          inrEquivalent: preserveHistoricalInr ? appTx.inrEquivalent : sheetTx.inrEquivalent,
          updatedAt: new Date().toISOString(),
        };
        updatedFromSheet.rowHash = computeTransactionRowHash(updatedFromSheet);
        updatedFromSheet.lastSyncedHash = updatedFromSheet.rowHash;

        nextTransactions.push(updatedFromSheet);
        pulledCount++;
        auditEntries.push({
          actor: 'GOOGLE_SHEETS',
          action: 'TX_UPDATED',
          entityId: txId,
          summary: `Synced spreadsheet edit on ${txId} (${updatedFromSheet.merchant}: AED ${updatedFromSheet.amountAed.toFixed(2)}).`,
          previousValue: `${appTx.merchant} — AED ${appTx.amountAed.toFixed(2)}`,
          newValue: `${updatedFromSheet.merchant} — AED ${updatedFromSheet.amountAed.toFixed(2)}`,
        });
      } else {
        // Both modified differently since last sync -> CONFLICT DETECTED!
        conflictCount++;
        const policy = state.sheetConfig.conflictPolicy || 'FLAG_FOR_REVIEW';

        auditEntries.push({
          actor: 'SYSTEM',
          action: 'CONFLICT_DETECTED',
          entityId: txId,
          summary: `Simultaneous edit conflict on ${txId}. App: "${appTx.merchant}" (AED ${appTx.amountAed.toFixed(2)}) vs Sheet: "${sheetTx.merchant}" (AED ${sheetTx.amountAed.toFixed(2)}). Policy: ${policy}.`,
          previousValue: `App: AED ${appTx.amountAed.toFixed(2)} (${appTx.note || 'no note'})`,
          newValue: `Sheet: AED ${sheetTx.amountAed.toFixed(2)} (${sheetTx.note || 'no note'})`,
        });

        if (policy === 'SHEET_WINS') {
          nextTransactions.push({
            ...sheetTx,
            lastSyncedHash: sheetTx.rowHash,
          });
          pulledCount++;
        } else if (policy === 'APP_WINS') {
          nextTransactions.push({
            ...appTx,
            lastSyncedHash: appTx.rowHash,
          });
          pushedCount++;
        } else {
          // FLAG_FOR_REVIEW or LATEST_TIMESTAMP_WINS: keep App record active while queuing conflict for user decision
          const existingConflictIdx = nextConflicts.findIndex((c) => c.txId === txId && !c.resolved);
          const conflictItem: SyncConflict = {
            id: `CONF-${txId}-${Date.now()}`,
            txId,
            detectedAt: new Date().toISOString(),
            appRecord: appTx,
            sheetRecord: sheetTx,
            resolved: false,
          };
          if (existingConflictIdx >= 0) {
            nextConflicts[existingConflictIdx] = conflictItem;
          } else {
            nextConflicts.unshift(conflictItem);
          }
          nextTransactions.push(appTx);
        }
      }
      continue;
    }

    // 3. Present in App ONLY (Not in Sheet)
    if (appTx && !sheetTx) {
      if (appTx.lastSyncedHash) {
        // Previously synced to Google Sheets, now missing from Google Sheets -> Deleted in Google Sheets!
        deletedCount++;
        const sheetTombstone: TombstoneRecord = {
          txId,
          deletedAt: new Date().toISOString(),
          deletedBy: 'SHEET_USER',
          source: 'SHEET',
          merchantSnapshot: appTx.merchant,
          amountAedSnapshot: appTx.amountAed,
          syncedToSheet: true,
        };
        tombstonesById.set(txId, sheetTombstone);
        auditEntries.push({
          actor: 'GOOGLE_SHEETS',
          action: 'TX_DELETED',
          entityId: txId,
          summary: `Detected deletion of ${txId} (${appTx.merchant} — AED ${appTx.amountAed.toFixed(2)}) in Google Sheets; moved to tombstones.`,
        });
      } else {
        // Brand new transaction created in App -> Push to Google Sheets
        nextTransactions.push({
          ...appTx,
          lastSyncedHash: appTx.rowHash,
        });
        pushedCount++;
      }
      continue;
    }

    // 4. Present in Google Sheet ONLY (Not in App)
    if (!appTx && sheetTx) {
      const imported: TransactionRecord = {
        ...sheetTx,
        lastSyncedHash: sheetTx.rowHash,
      };
      nextTransactions.push(imported);
      pulledCount++;
      auditEntries.push({
        actor: 'GOOGLE_SHEETS',
        action: 'TX_CREATED',
        entityId: txId,
        summary: `Imported new transaction ${txId} from Google Sheets: ${sheetTx.merchant} (AED ${sheetTx.amountAed.toFixed(2)} / Hist. ₹${sheetTx.inrEquivalent.toFixed(2)}).`,
      });
    }
  }

  // Sort transactions newest first by date, then txId
  nextTransactions.sort((a, b) => {
    if (b.date !== a.date) return b.date.localeCompare(a.date);
    return b.txId.localeCompare(a.txId);
  });

  // Write reconciled Transactions back to the Google Sheet preserving custom unmapped columns
  const updatedSheetRows: (string | number)[][] = [activeHeaders];

  for (const tx of nextTransactions) {
    const existingSheetEntry = sheetTransactionsById.get(tx.txId);
    const mappedRow = transactionToSheetRow(tx, activeHeaders);

    if (existingSheetEntry && existingSheetEntry.rawRow) {
      // Preserve any unmapped user columns/formulas in this row
      const knownLower = new Set(CORE_SHEET_HEADERS.map((h) => h.toLowerCase()));
      activeHeaders.forEach((h, colIdx) => {
        if (!knownLower.has(h.trim().toLowerCase())) {
          const originalVal = existingSheetEntry.rawRow[colIdx];
          if (originalVal !== undefined) {
            mappedRow[colIdx] = originalVal;
          }
        }
      });
    }
    updatedSheetRows.push(mappedRow);
  }

  // Clear and write updated Transactions sheet so deleted tombstone rows are cleanly removed
  await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTitle}!A1:Z2000`)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  const writeRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(`${escapedTitle}!A1`)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        range: `${escapedTitle}!A1`,
        majorDimension: 'ROWS',
        values: updatedSheetRows,
      }),
    }
  );

  if (!writeRes.ok) {
    const err = await writeRes.json().catch(() => ({}));
    throw new Error(
      err?.error?.message || `Failed to write reconciled rows to Google Sheets (${writeRes.status}).`
    );
  }

  // Also synchronize Shopping_List tab if it exists in the spreadsheet
  const nextShoppingList = [...state.shoppingList];
  const shoppingSheet = worksheets.find(
    (w) => w.title.toLowerCase().replace(/[^a-z]/g, '') === 'shoppinglist'
  );
  if (shoppingSheet) {
    const shopTitle = `'${shoppingSheet.title.replace(/'/g, "''")}'`;
    const shoppingHeaders = [
      'ID',
      'Item Name',
      'Category',
      'Quantity',
      'Estimated (AED)',
      'Actual (AED)',
      'Purchased',
      'Added By',
    ];
    const shoppingRows = [
      shoppingHeaders,
      ...nextShoppingList.map((item) => [
        item.id,
        item.name,
        item.category,
        item.quantity,
        item.estimatedCostAed,
        item.actualCostAed ?? '',
        item.purchased ? 'TRUE' : 'FALSE',
        item.addedBy,
      ]),
    ];

    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${shopTitle}!A1:H500`)}:clear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    ).catch(() => {});

    await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values/${encodeURIComponent(`${shopTitle}!A1`)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          range: `${shopTitle}!A1`,
          majorDimension: 'ROWS',
          values: shoppingRows,
        }),
      }
    ).catch(() => {});
  }

  const durationMs = Date.now() - startTime;
  const syncLog: SyncLogEntry = {
    id: `SYNC-${Date.now()}`,
    timestamp: new Date().toISOString(),
    status: conflictCount > 0 ? 'PARTIAL_CONFLICT' : 'SUCCESS',
    direction: 'TWO_WAY',
    pushedCount,
    pulledCount,
    deletedCount,
    conflictCount,
    durationMs,
    message: `Two-way sync completed on "${sheetTitle}": ${pushedCount} pushed, ${pulledCount} pulled, ${deletedCount} tombstoned, ${conflictCount} conflicts (${durationMs}ms).`,
  };

  if (pushedCount > 0 || pulledCount > 0 || deletedCount > 0) {
    auditEntries.push({
      actor: 'SYSTEM',
      action: 'SHEET_SYNC_COMPLETED',
      entityId: spreadsheetId,
      summary: syncLog.message,
    });
  }

  return {
    transactions: nextTransactions,
    tombstones: Array.from(tombstonesById.values()),
    conflicts: nextConflicts,
    shoppingList: nextShoppingList,
    worksheets,
    syncLog,
    auditEntries,
  };
}
