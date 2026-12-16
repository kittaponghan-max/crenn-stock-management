import { format, parseISO, subDays } from 'date-fns';
import {
  Ingredient,
  LogEntry,
  ReceivingRecord,
  StockAnomalyItem,
  StockCorrectionRequest,
  StockRecord,
  StockSubmitChangeItem,
} from '../types';
import { supabase } from '../lib/supabase';
import { computeRollingStockAsOf, normalizeStockDepartment } from './stockStatus';
import { canEditPage, RoleTemplateMap } from './permissions';

export const STOCK_CORRECTION_SETTING_KEY = 'stock_correction_requests';

export const getStockCorrectionLocalKey = (branch: string) =>
  `cafe-stock-correction-requests-${branch || 'Rayong'}`;

export const getStockDraftStorageKey = (
  branch: string,
  department: string,
  dateKey: string
) => `crenn-stock-count-draft-${branch || 'Rayong'}-${department || 'Bar'}-${dateKey}`;

export interface StockCountDraft {
  counts: Record<string, number>;
  updatedAt: string;
}

export function loadStockCountDraft(
  branch: string,
  department: string,
  dateKey: string
): StockCountDraft | null {
  try {
    const raw = localStorage.getItem(getStockDraftStorageKey(branch, department, dateKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.counts === 'object' && parsed.counts !== null) {
      return {
        counts: parsed.counts,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
  } catch (e) {
    console.warn('Failed to load stock draft:', e);
  }
  return null;
}

export function saveStockCountDraft(
  branch: string,
  department: string,
  dateKey: string,
  counts: Record<string, number>
): StockCountDraft | null {
  const key = getStockDraftStorageKey(branch, department, dateKey);
  try {
    if (!counts || Object.keys(counts).length === 0) {
      localStorage.removeItem(key);
      return null;
    }
    const payload: StockCountDraft = {
      counts,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify(payload));
    return payload;
  } catch (e) {
    console.warn('Failed to save stock draft:', e);
    return null;
  }
}

export function clearStockCountDraft(
  branch: string,
  department: string,
  dateKey: string
): void {
  try {
    localStorage.removeItem(getStockDraftStorageKey(branch, department, dateKey));
  } catch (e) {
    console.warn('Failed to clear stock draft:', e);
  }
}

export function isStockCorrectionApprover(
  user: any,
  roleTemplates: RoleTemplateMap = {}
): boolean {
  if (!user) return false;
  const roleUpper = String(user.role || '').toUpperCase();
  if (
    roleUpper.includes('ADMIN') ||
    roleUpper.includes('OWNER') ||
    roleUpper.includes('CO-FOUNDER') ||
    roleUpper.includes('BRANCH MANAGER') ||
    roleUpper === 'MANAGER'
  ) {
    return true;
  }
  return (
    canEditPage(user, 'history_stock', roleTemplates) &&
    (canEditPage(user, 'bar_stock', roleTemplates) ||
      canEditPage(user, 'kitchen_stock', roleTemplates))
  );
}

export interface ParsedStockSubmitLog {
  summary: string;
  dateKey: string | null;
  department: 'Bar' | 'Bakery' | null;
  changes: StockSubmitChangeItem[];
  isJsonData: boolean;
}

export function parseStockSubmitLog(log: LogEntry): ParsedStockSubmitLog {
  let summary = log.details || '';
  let changes: StockSubmitChangeItem[] = [];
  let dateKey: string | null = null;
  let department: 'Bar' | 'Bakery' | null = null;
  let isJsonData = false;

  try {
    const parsed = JSON.parse(log.details);
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.summary === 'string') {
        summary = parsed.summary;
      }
      if (typeof parsed.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
        dateKey = parsed.date;
      }
      if (parsed.department === 'Bar' || parsed.department === 'Bakery') {
        department = parsed.department;
      }
      if (Array.isArray(parsed.changes)) {
        changes = parsed.changes;
        isJsonData = true;
      }
    }
  } catch {
    // plain text fallback
  }

  if (!dateKey) {
    const match = summary.match(/(\d{4}-\d{2}-\d{2})/);
    if (match) dateKey = match[1];
  }

  if (!department) {
    const actionLower = (log.action || '').toLowerCase();
    if (actionLower.includes('bar') || actionLower.includes('บาร์')) {
      department = 'Bar';
    } else if (
      actionLower.includes('bakery') ||
      actionLower.includes('kitchen') ||
      actionLower.includes('ครัว') ||
      actionLower.includes('เบเกอรี่')
    ) {
      department = 'Bakery';
    }
  }

  return {
    summary,
    dateKey,
    department,
    changes,
    isJsonData,
  };
}

export interface AnalyzeAnomaliesInput {
  ingredients: Ingredient[];
  counts: Record<string, number>;
  stockRecord: StockRecord;
  selectedDate: string;
  receivingRecords?: ReceivingRecord[];
}

export interface AnalyzeAnomaliesResult {
  anomalies: StockAnomalyItem[];
  changedItems: Array<{
    ingredient: Ingredient;
    oldVal: number | null;
    prevVal: number | null;
    newVal: number;
    stockIn: number;
  }>;
  uncountedIngredients: Ingredient[];
  enteredCount: number;
}

export function analyzeStockCountAnomalies({
  ingredients,
  counts,
  stockRecord,
  selectedDate,
  receivingRecords = [],
}: AnalyzeAnomaliesInput): AnalyzeAnomaliesResult {
  let dayBeforeKey = selectedDate;
  try {
    dayBeforeKey = format(subDays(parseISO(selectedDate), 1), 'yyyy-MM-dd');
  } catch {
    dayBeforeKey = '';
  }

  const prevRollingMap = dayBeforeKey
    ? computeRollingStockAsOf(ingredients, stockRecord, dayBeforeKey)
    : {};

  // Sum receiving records for selectedDate if stockRecord[selectedDate].in is not recorded yet
  const receivingMap: Record<string, number> = {};
  receivingRecords.forEach((rec) => {
    if (rec.date === selectedDate && rec.ingredientId) {
      receivingMap[rec.ingredientId] = (receivingMap[rec.ingredientId] || 0) + (Number(rec.quantity) || 0);
    }
  });

  const anomalies: StockAnomalyItem[] = [];
  const changedItems: AnalyzeAnomaliesResult['changedItems'] = [];
  const uncountedIngredients: Ingredient[] = [];
  let enteredCount = 0;

  ingredients.forEach((ing) => {
    const enteredVal = counts[ing.id];
    if (enteredVal === undefined || enteredVal === null || Number.isNaN(enteredVal)) {
      uncountedIngredients.push(ing);
      return;
    }
    enteredCount += 1;

    const currentDayCell = stockRecord[selectedDate]?.[ing.id];
    const currentDayOldVal =
      typeof currentDayCell === 'number'
        ? currentDayCell
        : currentDayCell && typeof currentDayCell.remaining === 'number'
        ? currentDayCell.remaining
        : null;

    const prevEntry = prevRollingMap[ing.id];
    const prevVal =
      prevEntry && prevEntry.hasRecord && typeof prevEntry.remaining === 'number'
        ? prevEntry.remaining
        : null;

    const cellIn =
      currentDayCell && typeof currentDayCell === 'object' && typeof currentDayCell.in === 'number'
        ? currentDayCell.in
        : 0;
    const stockIn = Math.max(cellIn, receivingMap[ing.id] || 0);

    if (currentDayOldVal !== enteredVal) {
      changedItems.push({
        ingredient: ing,
        oldVal: currentDayOldVal,
        prevVal,
        newVal: enteredVal,
        stockIn,
      });
    }

    const baseline = prevVal;

    // Rule 1: Extreme spike (e.g. typo 3 -> 30 or missing decimal 1.5 -> 15)
    if (
      baseline !== null &&
      baseline > 0 &&
      enteredVal >= Math.max((baseline + stockIn) * 2.5, baseline + stockIn + 5)
    ) {
      anomalies.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        category: ing.category,
        type: 'extreme_spike',
        severity: 'critical',
        enteredVal,
        prevVal: baseline,
        currentDayOldVal,
        stockIn,
        message: `ยอดพุ่งสูงผิดปกติ (${enteredVal} ${ing.unit} จากเดิม ${baseline} ${ing.unit}${stockIn > 0 ? ` + รับเข้า ${stockIn}` : ''}) โปรดเช็คทศนิยมหรือตัวเลขซ้ำ`,
      });
      return;
    }

    // Rule 2: Stock increased even though zero receiving recorded on selectedDate
    if (baseline !== null && stockIn <= 0 && enteredVal > baseline + 0.0001) {
      const diff = enteredVal - baseline;
      const isMajor = diff >= 2 || (baseline > 0 && enteredVal >= baseline * 1.4);
      anomalies.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        category: ing.category,
        type: 'increase_without_in',
        severity: isMajor ? 'critical' : 'warning',
        enteredVal,
        prevVal: baseline,
        currentDayOldVal,
        stockIn,
        message: `ยอดเพิ่มจาก ${baseline} ➔ ${enteredVal} ${ing.unit} ทั้งที่ยังไม่มีบันทึกรับเข้าวันนี้`,
      });
      return;
    }

    // Rule 3: Sudden drop to 0 from meaningful stock
    if (baseline !== null && baseline >= 3 && enteredVal === 0) {
      anomalies.push({
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        category: ing.category,
        type: 'drop_to_zero',
        severity: 'warning',
        enteredVal,
        prevVal: baseline,
        currentDayOldVal,
        stockIn,
        message: `ยอดลดจาก ${baseline} เหลือ 0 ${ing.unit} (หมดสต็อก) — กรุณาตรวจสอบอีกครั้ง`,
      });
    }
  });

  // Sort critical anomalies first
  anomalies.sort((a, b) => {
    if (a.severity === b.severity) return 0;
    return a.severity === 'critical' ? -1 : 1;
  });

  return {
    anomalies,
    changedItems,
    uncountedIngredients,
    enteredCount,
  };
}

function mapDbRowToStockCorrectionRequest(row: any, fallbackBranch: string): StockCorrectionRequest {
  return {
    id: String(row.id),
    branch: String(row.branch || fallbackBranch || 'Rayong'),
    department: row.department === 'Bakery' ? 'Bakery' : 'Bar',
    targetDate: String(row.target_date || '').slice(0, 10),
    requestedBy: String(row.requested_by || ''),
    requestedByRole: String(row.requested_by_role || ''),
    requestedAt: String(row.requested_at || new Date().toISOString()),
    reason: String(row.reason || ''),
    items: Array.isArray(row.items) ? row.items : [],
    status:
      row.status === 'approved' || row.status === 'rejected' ? row.status : 'pending',
    reviewedBy: row.reviewed_by || undefined,
    reviewedAt: row.reviewed_at || undefined,
    reviewNote: row.review_note || undefined,
    sourceLogId: row.source_log_id || undefined,
  };
}

export async function fetchStockCorrectionRequests(
  branch: string
): Promise<StockCorrectionRequest[]> {
  const effectiveBranch = branch || 'Rayong';
  const localKey = getStockCorrectionLocalKey(effectiveBranch);
  const merged = new Map<string, StockCorrectionRequest>();

  const registerList = (list: StockCorrectionRequest[] | undefined | null) => {
    if (!Array.isArray(list)) return;
    list.forEach((req) => {
      if (req && req.id && !merged.has(req.id)) {
        merged.set(req.id, req);
      }
    });
  };

  if (supabase) {
    try {
      const [tableRes, settingsRes] = await Promise.all([
        supabase
          .from('stock_correction_requests')
          .select('*')
          .eq('branch', effectiveBranch)
          .order('requested_at', { ascending: false })
          .limit(200),
        supabase
          .from('app_settings')
          .select('setting_value')
          .eq('branch', effectiveBranch)
          .eq('setting_key', STOCK_CORRECTION_SETTING_KEY)
          .maybeSingle(),
      ]);

      if (!tableRes.error && Array.isArray(tableRes.data)) {
        registerList(
          tableRes.data.map((row: any) => mapDbRowToStockCorrectionRequest(row, effectiveBranch))
        );
      }
      if (!settingsRes.error && settingsRes.data && Array.isArray(settingsRes.data.setting_value)) {
        registerList(settingsRes.data.setting_value as StockCorrectionRequest[]);
      }
    } catch (e) {
      console.warn('Error fetching stock correction requests from Supabase:', e);
    }
  }

  try {
    const raw = localStorage.getItem(localKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        registerList(parsed as StockCorrectionRequest[]);
      }
    }
  } catch {}

  const list = Array.from(merged.values()).sort((a, b) =>
    String(b.requestedAt || '').localeCompare(String(a.requestedAt || ''))
  );
  if (list.length > 0) {
    try {
      localStorage.setItem(localKey, JSON.stringify(list));
    } catch {}
  }
  return list;
}

export async function saveStockCorrectionRequests(
  branch: string,
  requests: StockCorrectionRequest[]
): Promise<{ ok: boolean; error?: string }> {
  const effectiveBranch = branch || 'Rayong';
  const localKey = getStockCorrectionLocalKey(effectiveBranch);
  const trimmed = requests.slice(0, 150);

  try {
    localStorage.setItem(localKey, JSON.stringify(trimmed));
  } catch (e) {
    console.warn('Failed to save stock correction requests to localStorage:', e);
  }

  if (supabase) {
    let settingsErrorMsg: string | undefined;
    try {
      if (trimmed.length > 0) {
        const tableRows = trimmed.map((req) => ({
          id: req.id,
          branch: req.branch || effectiveBranch,
          department: req.department === 'Bakery' ? 'Bakery' : 'Bar',
          target_date: req.targetDate,
          requested_by: req.requestedBy,
          requested_by_role: req.requestedByRole || '',
          requested_at: req.requestedAt || new Date().toISOString(),
          reason: req.reason || '',
          items: Array.isArray(req.items) ? req.items : [],
          status: req.status || 'pending',
          reviewed_by: req.reviewedBy || null,
          reviewed_at: req.reviewedAt || null,
          review_note: req.reviewNote || null,
          source_log_id: req.sourceLogId || null,
        }));
        const { error: tableErr } = await supabase
          .from('stock_correction_requests')
          .upsert(tableRows, { onConflict: 'id' });
        if (
          tableErr &&
          tableErr.code !== '42P01' &&
          tableErr.code !== 'PGRST205' &&
          !tableErr.message?.includes('does not exist')
        ) {
          console.warn('stock_correction_requests table upsert note:', tableErr.message);
        }
      }
    } catch (e) {
      console.warn('stock_correction_requests table save fallback:', e);
    }

    try {
      const { error } = await supabase
        .from('app_settings')
        .upsert(
          {
            branch: effectiveBranch,
            setting_key: STOCK_CORRECTION_SETTING_KEY,
            setting_value: trimmed,
          },
          { onConflict: 'branch,setting_key' }
        );
      if (error) {
        settingsErrorMsg = error.message;
      }
    } catch (e: any) {
      settingsErrorMsg = e?.message || 'Supabase save failed';
    }

    if (settingsErrorMsg) {
      return { ok: false, error: settingsErrorMsg };
    }
  }

  return { ok: true };
}

export function inferLogDepartment(
  log: LogEntry,
  ingredients: Ingredient[]
): 'Bar' | 'Bakery' {
  const parsed = parseStockSubmitLog(log);
  if (parsed.department) return parsed.department;
  if (parsed.changes.length > 0) {
    const firstId = parsed.changes[0].ingredientId;
    const ing = ingredients.find((i) => i.id === firstId);
    if (ing && normalizeStockDepartment(ing.department) === 'Bakery') {
      return 'Bakery';
    }
  }
  return 'Bar';
}
