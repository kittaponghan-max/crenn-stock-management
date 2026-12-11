import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export interface ObsoleteIngredientRecord {
  id: string;
  is_active: boolean;
  inactive_reason?: string;
  inactive_at?: string;
}

export type ObsoleteIngredientsMap = Record<string, ObsoleteIngredientRecord>;

export const OBSOLETE_STORAGE_KEY = 'cafe_obsolete_ingredients';
export const OBSOLETE_CHANGE_EVENT = 'obsolete_ingredients_changed';

export const SCHEMA_MISSING_MESSAGE =
  'กรุณาเพิ่มคอลัมน์ต่อไปนี้ใน Supabase ตาราง ingredients:\n' +
  '· is_active : boolean, default: true\n' +
  '· inactive_reason : text, nullable\n' +
  '· inactive_at : timestamp, nullable';

export function getObsoleteStorageKey(branch?: string): string {
  return branch ? `${OBSOLETE_STORAGE_KEY}_${branch}` : OBSOLETE_STORAGE_KEY;
}

/**
 * Get current obsolete map from localStorage (branch-scoped when branch is provided).
 */
export function getObsoleteMap(branch?: string): ObsoleteIngredientsMap {
  if (typeof window === 'undefined') return {};
  try {
    const key = getObsoleteStorageKey(branch);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);

    // Fallback to legacy non-branch key only for Rayong or unspecified branch when no branch-specific cache exists yet
    if (branch === 'Rayong') {
      const legacyRaw = localStorage.getItem(OBSOLETE_STORAGE_KEY);
      if (legacyRaw) return JSON.parse(legacyRaw);
    }
  } catch (e) {
    console.warn('Error reading obsolete ingredients:', e);
  }
  return {};
}

/**
 * Checks whether an ingredient is active (not obsolete).
 * Priority:
 * 1. Explicit branch-scoped local override (if present)
 * 2. ingredient.is_active field from Supabase (if present)
 * 3. Default: true
 */
export function isIngredientActive(
  ingredient: { id: string; is_active?: boolean; branch?: string },
  map?: ObsoleteIngredientsMap,
  branch?: string
): boolean {
  if (!ingredient || !ingredient.id) return false;
  const effectiveBranch = branch || ingredient.branch;
  const currentMap = map || getObsoleteMap(effectiveBranch);
  const override = currentMap[String(ingredient.id)];
  if (override !== undefined) {
    return Boolean(override.is_active);
  }
  return ingredient.is_active !== false;
}

/**
 * Persist obsolete status to branch-scoped localStorage and dispatch custom event.
 */
export function setLocalObsoleteStatus(
  id: string,
  isActive: boolean,
  reason?: string,
  branch?: string
): ObsoleteIngredientsMap {
  const map = getObsoleteMap(branch);
  map[id] = {
    id,
    is_active: isActive,
    inactive_reason: isActive ? undefined : reason?.trim() || undefined,
    inactive_at: isActive ? undefined : new Date().toISOString(),
  };
  const key = getObsoleteStorageKey(branch);
  try {
    localStorage.setItem(key, JSON.stringify(map));
  } catch (e) {
    console.warn('Failed to save to localStorage:', e);
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OBSOLETE_CHANGE_EVENT, { detail: { map, branch } }));
  }
  return map;
}

/**
 * Reconciles branch-scoped localStorage obsolete overrides with rows returned from Supabase.
 * Ensures remote hides AND remote restores stay in sync across devices without leaking across branches.
 */
export function reconcileObsoleteMapFromDb(
  rows: Array<{ id: string | number; is_active?: boolean | null; inactive_reason?: string | null; inactive_at?: string | null }>,
  branch?: string
): ObsoleteIngredientsMap {
  const hasAnyActiveField = rows.some(r => r.is_active !== null && r.is_active !== undefined);
  const map = getObsoleteMap(branch);
  if (!hasAnyActiveField) return map;

  let changed = false;
  rows.forEach(row => {
    if (row.is_active === null || row.is_active === undefined) return;
    const id = String(row.id);
    const dbActive = Boolean(row.is_active);
    const existing = map[id];
    const nextReason = dbActive ? undefined : row.inactive_reason?.trim() || undefined;
    const nextAt = dbActive ? undefined : row.inactive_at || existing?.inactive_at;

    if (
      !existing ||
      existing.is_active !== dbActive ||
      existing.inactive_reason !== nextReason
    ) {
      map[id] = {
        id,
        is_active: dbActive,
        inactive_reason: nextReason,
        inactive_at: nextAt,
      };
      changed = true;
    }
  });

  if (changed && typeof window !== 'undefined') {
    const key = getObsoleteStorageKey(branch);
    try {
      localStorage.setItem(key, JSON.stringify(map));
    } catch (e) {
      console.warn('Failed to reconcile obsolete map:', e);
    }
    window.dispatchEvent(new CustomEvent(OBSOLETE_CHANGE_EVENT, { detail: { map, branch } }));
  }

  return map;
}

/**
 * Attempt to update Supabase. Filters by branch when provided so IDs across branches stay isolated.
 */
export async function syncObsoleteToSupabase(
  id: string,
  isActive: boolean,
  reason?: string,
  branch?: string
): Promise<{ success: boolean; schemaMissing: boolean }> {
  if (!supabase) return { success: false, schemaMissing: false };

  try {
    const updatePayload: Record<string, any> = {
      is_active: isActive,
      inactive_reason: isActive ? null : reason?.trim() || null,
      inactive_at: isActive ? null : new Date().toISOString(),
    };

    let query = supabase.from('ingredients').update(updatePayload).eq('id', id);
    if (branch) {
      query = query.eq('branch', branch);
    }

    const { error } = await query;

    if (error) {
      if (error.code === '42703' || error.message?.includes('column') || error.message?.includes('is_active')) {
        return { success: false, schemaMissing: true };
      }
      console.warn('Supabase update obsolete error:', error);
      return { success: false, schemaMissing: false };
    }

    return { success: true, schemaMissing: false };
  } catch (err: any) {
    if (err?.code === '42703' || err?.message?.includes('column') || err?.message?.includes('is_active')) {
      return { success: false, schemaMissing: true };
    }
    return { success: false, schemaMissing: false };
  }
}

/**
 * React Hook that provides the latest branch-scoped obsolete map and keeps it synchronized across tabs/components.
 */
export function useObsoleteIngredients(branch?: string): ObsoleteIngredientsMap {
  const [obsoleteMap, setObsoleteMap] = useState<ObsoleteIngredientsMap>(() => getObsoleteMap(branch));

  useEffect(() => {
    setObsoleteMap(getObsoleteMap(branch));

    const handleUpdate = () => {
      setObsoleteMap(getObsoleteMap(branch));
    };

    window.addEventListener(OBSOLETE_CHANGE_EVENT, handleUpdate);
    window.addEventListener('storage', handleUpdate);

    return () => {
      window.removeEventListener(OBSOLETE_CHANGE_EVENT, handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [branch]);

  return obsoleteMap;
}
