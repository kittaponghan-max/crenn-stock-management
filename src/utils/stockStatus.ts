import { format } from 'date-fns';
import { Ingredient, StockRecord } from '../types';

export type StockStatusType = 'out_of_stock' | 'low_stock' | 'normal';

export interface RollingStockEntry {
  remaining: number | undefined;
  hasRecord: boolean;
  lastDate: string | null;
}

export interface ComputedStockCell {
  in: number | undefined;
  out: number | undefined;
  remaining: number | undefined;
  isAutoCalculated: boolean;
}

export const roundStockQty = (n: number): number => Math.round(n * 10000) / 10000;

export interface EvaluatedIngredientStock {
  ing: Ingredient;
  remaining: number;
  rawRemaining: number | undefined;
  hasRecord: boolean;
  lastDate: string | null;
  status: StockStatusType;
}

/**
 * Returns local calendar date key in 'yyyy-MM-dd' format.
 */
export function getTodayDateKey(): string {
  return format(new Date(), 'yyyy-MM-dd');
}

/**
 * Normalizes department labels across Bar / Bakery / Kitchen consistently.
 */
export function normalizeStockDepartment(dept?: string | null): 'Bar' | 'Bakery' | 'Other' {
  const normalized = (dept || '').toLowerCase().trim();
  if (normalized === 'bar' || normalized === 'บาร์') return 'Bar';
  if (
    normalized === 'bakery' ||
    normalized === 'kitchen' ||
    normalized === 'ครัว' ||
    normalized === 'เบเกอรี่'
  ) {
    return 'Bakery';
  }
  return 'Other';
}

/**
 * Single Source of Truth for daily Stock Summary calculations:
 * - Remaining:
 *   1) No daily stock count and no receiving on that day => carries forward previous day's remaining.
 *   2) Daily stock count submitted first, receiving submitted later => count + received qty (stored in explicitRemaining by handlers).
 *   3) Receiving submitted first, daily stock count submitted later => daily stock count overrides remaining.
 *   (Receiving before count temporarily displays prevRemaining + in until count arrives.)
 * - Withdrawal (out):
 *   Never manually keyed; always derived as max(0, (prevRemaining + in) - remaining).
 */
export function computeStockTableMatrix(
  ingredients: Pick<Ingredient, 'id'>[],
  stockRecord: StockRecord,
  extraDateKeys: string[] = []
): Record<string, Record<string, ComputedStockCell>> {
  const datesSet = new Set<string>(Object.keys(stockRecord || {}));
  extraDateKeys.forEach(dateKey => {
    if (dateKey) datesSet.add(dateKey);
  });
  const allDates = Array.from(datesSet).sort();

  const currentRemaining: Record<string, number | undefined> = {};
  const computed: Record<string, Record<string, ComputedStockCell>> = {};

  allDates.forEach(dateKey => {
    computed[dateKey] = {};
    const dayData = stockRecord?.[dateKey] || {};

    ingredients.forEach(ing => {
      const id = ing.id;
      const val = dayData[id];

      let inVal: number | undefined = undefined;
      let explicitRemaining: number | undefined = undefined;

      if (typeof val === 'number') {
        if (!Number.isNaN(val)) {
          explicitRemaining = val;
        }
      } else if (val && typeof val === 'object') {
        if (val.in !== null && val.in !== undefined && !Number.isNaN(Number(val.in))) {
          inVal = Number(val.in);
        }
        if (val.remaining !== null && val.remaining !== undefined && !Number.isNaN(Number(val.remaining))) {
          explicitRemaining = Number(val.remaining);
        }
      }

      const prevRemaining = currentRemaining[id];
      let remaining: number | undefined = undefined;
      let outVal: number | undefined = undefined;
      let isAutoCalculated = false;

      if (explicitRemaining !== undefined) {
        remaining = explicitRemaining;
        currentRemaining[id] = remaining;
        isAutoCalculated = false;
        const available = roundStockQty((prevRemaining ?? 0) + (inVal ?? 0));
        outVal = Math.max(0, roundStockQty(available - remaining));
      } else if (prevRemaining !== undefined || inVal !== undefined) {
        remaining = roundStockQty((prevRemaining ?? 0) + (inVal ?? 0));
        currentRemaining[id] = remaining;
        isAutoCalculated = true;
        outVal = 0;
      }

      computed[dateKey][id] = {
        in: inVal,
        out: outVal,
        remaining,
        isAutoCalculated,
      };
    });
  });

  return computed;
}

/**
 * Computes forward-rolling stock remaining per ingredient up to maxDateKey (inclusive).
 * Null values from Supabase are normalized to undefined so cleared cells do not create phantom 0 records.
 */
export function computeRollingStockAsOf(
  ingredients: Ingredient[],
  stockRecord: StockRecord,
  maxDateKey?: string
): Record<string, RollingStockEntry> {
  const result: Record<string, RollingStockEntry> = {};
  ingredients.forEach(ing => {
    result[ing.id] = { remaining: undefined, hasRecord: false, lastDate: null };
  });

  if (!stockRecord) return result;

  const sortedDatesAsc = Object.keys(stockRecord).sort();

  sortedDatesAsc.forEach(dateKey => {
    if (maxDateKey && dateKey > maxDateKey) return;
    const dayData = stockRecord[dateKey];
    if (!dayData) return;

    ingredients.forEach(ing => {
      const id = ing.id;
      const val = dayData[id];
      if (val === undefined || val === null) return;

      const entry = result[id];
      if (typeof val === 'number') {
        if (!Number.isNaN(val)) {
          entry.remaining = val;
          entry.hasRecord = true;
          entry.lastDate = dateKey;
        }
        return;
      }

      const inVal =
        val.in === null || val.in === undefined || Number.isNaN(Number(val.in))
          ? undefined
          : Number(val.in);
      const explicitRemaining =
        val.remaining === null || val.remaining === undefined || Number.isNaN(Number(val.remaining))
          ? undefined
          : Number(val.remaining);

      if (explicitRemaining !== undefined) {
        entry.remaining = explicitRemaining;
        entry.hasRecord = true;
        entry.lastDate = dateKey;
      } else if (inVal !== undefined) {
        const prevRemaining = entry.remaining ?? 0;
        entry.remaining = roundStockQty(prevRemaining + inVal);
        entry.hasRecord = true;
        entry.lastDate = dateKey;
      }
    });
  });

  return result;
}

/**
 * Single Source of Truth for ingredient stock status classification:
 * - out_of_stock: stock <= 0 AND (minStock > 0 OR (hasRecord && minOrder > 0))
 *   (Items configured with minStock = 0 AND minOrder = 0, or unrecorded items with minStock = 0, are not flagged out of stock.)
 * - low_stock: minStock > 0 AND stock > 0 AND stock < minStock (strictly less than minStock; stock === minStock is normal!)
 * - normal: everything else (including stock >= minStock when minStock > 0)
 */
export function evaluateIngredientStockStatus(
  ing: Pick<Ingredient, 'minStock' | 'minOrder'>,
  remaining: number | undefined,
  hasRecord: boolean = true
): StockStatusType {
  const minStock = Number(ing.minStock) || 0;
  const minOrder = Number(ing.minOrder) || 0;
  const effectiveStock = hasRecord && remaining !== undefined ? remaining : 0;

  if (effectiveStock <= 0 && (minStock > 0 || (hasRecord && minOrder > 0))) {
    return 'out_of_stock';
  }

  if (minStock > 0 && effectiveStock > 0 && effectiveStock < minStock) {
    return 'low_stock';
  }

  return 'normal';
}

/**
 * Used by table / input cells (StockTable, DailyStockCount):
 * Only highlights cells that actually have a numeric value and evaluate to out_of_stock or low_stock.
 */
export function isStockCellAlert(
  ing: Pick<Ingredient, 'minStock' | 'minOrder'>,
  remaining: number | undefined
): boolean {
  if (remaining === undefined || remaining === null || Number.isNaN(remaining)) {
    return false;
  }
  return evaluateIngredientStockStatus(ing, remaining, true) !== 'normal';
}

/**
 * Evaluates and groups active ingredients into out_of_stock, low_stock, and normal lists as of maxDateKey.
 */
export function summarizeIngredientsStock(
  ingredients: Ingredient[],
  stockRecord: StockRecord,
  maxDateKey: string = getTodayDateKey()
) {
  const rollingMap = computeRollingStockAsOf(ingredients, stockRecord, maxDateKey);

  const outOfStockList: EvaluatedIngredientStock[] = [];
  const lowStockList: EvaluatedIngredientStock[] = [];
  const normalList: EvaluatedIngredientStock[] = [];
  const stockMap: Record<string, number> = {};
  const hasRecordMap: Record<string, boolean> = {};
  const lastDateMap: Record<string, string | null> = {};

  ingredients.forEach(ing => {
    const entry = rollingMap[ing.id] || { remaining: undefined, hasRecord: false, lastDate: null };
    const effectiveRemaining = entry.hasRecord && entry.remaining !== undefined ? entry.remaining : 0;
    const status = evaluateIngredientStockStatus(ing, entry.remaining, entry.hasRecord);

    stockMap[ing.id] = effectiveRemaining;
    hasRecordMap[ing.id] = entry.hasRecord;
    lastDateMap[ing.id] = entry.lastDate;

    const item: EvaluatedIngredientStock = {
      ing,
      remaining: effectiveRemaining,
      rawRemaining: entry.remaining,
      hasRecord: entry.hasRecord,
      lastDate: entry.lastDate,
      status,
    };

    if (status === 'out_of_stock') {
      outOfStockList.push(item);
    } else if (status === 'low_stock') {
      lowStockList.push(item);
    } else {
      normalList.push(item);
    }
  });

  return {
    rollingMap,
    stockMap,
    hasRecordMap,
    lastDateMap,
    outOfStockList,
    lowStockList,
    normalList,
    total: ingredients.length,
    outCount: outOfStockList.length,
    lowCount: lowStockList.length,
    goodCount: normalList.length,
  };
}
