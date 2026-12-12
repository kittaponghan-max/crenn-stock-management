import React, { useRef, useState, useMemo, useEffect, useCallback } from 'react';
import { Ingredient, StockRecord, CATEGORIES } from '../types';
import { format, isSameDay, startOfWeek, addDays, subDays, differenceInDays } from 'date-fns';
import { 
  AlertTriangle, 
  Check, 
  ShoppingCart, 
  ChevronLeft, 
  ChevronRight, 
  X, 
  RotateCcw, 
  Pencil, 
  Trash2,
  Eye,
  EyeOff,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  Calendar
} from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { 
  useObsoleteIngredients, 
  isIngredientActive, 
  setLocalObsoleteStatus, 
  syncObsoleteToSupabase, 
  reconcileObsoleteMapFromDb,
  SCHEMA_MISSING_MESSAGE 
} from '../utils/obsoleteIngredients';
import { isStockCellAlert } from '../utils/stockStatus';

import { UserRole } from './LoginForm';

interface StockTableProps {
  ingredients: Ingredient[];
  stockRecord: StockRecord;
  dateRange: { start: Date; end: Date };
  onUpdateStock: (ingredientId: string, date: Date, field: 'in' | 'out' | 'remaining', value: number | undefined) => void;
  onClearIngredientWeek: (ingredientId: string) => void;
  onClearDay: (dateKey: string) => void;
  onDeleteIngredient: (id: string) => void;
  onEditIngredient: (ingredient: Ingredient) => void;
  userRole: UserRole;
  isReadOnly?: boolean;
  branch?: string;
}

export function StockTable({ ingredients, stockRecord, dateRange, onUpdateStock, onClearIngredientWeek, onClearDay, onDeleteIngredient, onEditIngredient, userRole, isReadOnly = false, branch }: StockTableProps) {
  const currentBranch = branch || 'Rayong';
  const isAdmin = !isReadOnly;

  const [visibleCols, setVisibleCols] = React.useState({
    manage: false,
    brand: false,
    sizePerUnit: true,
    minStock: true,
    minOrder: true,
    supplier: false
  });

  const showManageCol = isAdmin && visibleCols.manage;

  const weekDays = React.useMemo(() => {
    const daysCount = Math.max(1, Math.min(7, differenceInDays(dateRange.end, dateRange.start) + 1));
    return Array.from({ length: daysCount }).map((_, i) => addDays(dateRange.start, i));
  }, [dateRange]);
  const isSingleDay = weekDays.length === 1;
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [itemToDelete, setItemToDelete] = useState<Ingredient | null>(null);
  const [itemToClear, setItemToClear] = useState<Ingredient | null>(null);
  const [dayToClear, setDayToClear] = useState<{ dateKey: string; label: string } | null>(null);

  // Obsolete / Hidden ingredients state (branch-scoped)
  const obsoleteMap = useObsoleteIngredients(currentBranch);
  const [dbActiveMap, setDbActiveMap] = useState<Record<string, boolean>>({});

  // STEP 2: showObsolete defaults to false, uses sessionStorage (resets when user opens new tab/session)
  const [showObsolete, setShowObsolete] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStorage.getItem('showObsolete');
        return saved === 'true';
      } catch {}
    }
    return false;
  });

  const handleShowObsoleteChange = useCallback((checked: boolean) => {
    setShowObsolete(checked);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem('showObsolete', String(checked));
      } catch {}
    }
  }, []);

  // STEP 4: Reset when component mounts so showObsolete is always false on fresh navigation
  useEffect(() => {
    setShowObsolete(false);
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem('showObsolete');
      } catch {}
    }
  }, []);

  // STEP 3: Sync is_active from Supabase directly (branch-isolated) to ensure state survives page refresh & navigation
  useEffect(() => {
    let isMounted = true;
    setDbActiveMap({});
    if (supabase) {
      supabase
        .from('ingredients')
        .select('id, is_active, inactive_reason, inactive_at')
        .eq('branch', currentBranch)
        .then(({ data, error }) => {
          if (isMounted && !error && data) {
            const map: Record<string, boolean> = {};
            data.forEach(row => {
              if (row.is_active !== null && row.is_active !== undefined) {
                map[String(row.id)] = Boolean(row.is_active);
              }
            });
            setDbActiveMap(map);
            reconcileObsoleteMapFromDb(data, currentBranch);
          }
        });
    }
    return () => {
      isMounted = false;
    };
  }, [currentBranch]);

  const isItemActive = useCallback((item: { id: string; is_active?: boolean; branch?: string }) => {
    const id = String(item.id);
    if (dbActiveMap[id] !== undefined) {
      return dbActiveMap[id];
    }
    return isIngredientActive(item, obsoleteMap, currentBranch);
  }, [dbActiveMap, obsoleteMap, currentBranch]);

  const [itemToObsolete, setItemToObsolete] = useState<Ingredient | null>(null);
  const [obsoleteReason, setObsoleteReason] = useState('');
  const [itemToRestore, setItemToRestore] = useState<Ingredient | null>(null);
  const [isSubmittingObsolete, setIsSubmittingObsolete] = useState(false);
  const [schemaWarning, setSchemaWarning] = useState<string | null>(null);
  const [isObsoleteListExpanded, setIsObsoleteListExpanded] = useState(false);

  // STEP 3: visibleIngredients filters based on is_active / isItemActive
  const visibleIngredients = useMemo(() => {
    if (showObsolete) {
      return ingredients || [];
    }
    return (ingredients || []).filter(item => isItemActive(item));
  }, [ingredients, showObsolete, isItemActive]);

  const hiddenIngredients = useMemo(() => {
    return (ingredients || []).filter(ing => !isItemActive(ing));
  }, [ingredients, isItemActive]);

  const handleConfirmObsolete = async () => {
    if (!itemToObsolete) return;
    const itemId = String(itemToObsolete.id);
    setIsSubmittingObsolete(true);
    setDbActiveMap(prev => ({ ...prev, [itemId]: false }));
    setLocalObsoleteStatus(itemId, false, obsoleteReason, currentBranch);
    const { schemaMissing } = await syncObsoleteToSupabase(itemId, false, obsoleteReason, currentBranch);
    if (schemaMissing) {
      setSchemaWarning(SCHEMA_MISSING_MESSAGE);
    }
    setIsSubmittingObsolete(false);
    setItemToObsolete(null);
    setObsoleteReason('');
  };

  const handleConfirmRestore = async () => {
    if (!itemToRestore) return;
    const itemId = String(itemToRestore.id);
    setIsSubmittingObsolete(true);
    setDbActiveMap(prev => ({ ...prev, [itemId]: true }));
    setLocalObsoleteStatus(itemId, true, undefined, currentBranch);
    const { schemaMissing } = await syncObsoleteToSupabase(itemId, true, undefined, currentBranch);
    if (schemaMissing) {
      setSchemaWarning(SCHEMA_MISSING_MESSAGE);
    }
    setIsSubmittingObsolete(false);
    setItemToRestore(null);
  };

  // Auto-calculate remaining logic
  const computedStock = React.useMemo(() => {
    const datesSet = new Set<string>(Object.keys(stockRecord));
    weekDays.forEach(d => datesSet.add(format(d, 'yyyy-MM-dd')));
    const allDates = Array.from(datesSet).sort();
    
    const currentRemaining: Record<string, number> = {};
    const computed: Record<string, Record<string, { in?: number; out?: number; remaining?: number; isAutoCalculated?: boolean }>> = {};

    allDates.forEach(dateKey => {
      computed[dateKey] = {};
      const dayData = stockRecord[dateKey] || {};
      
      ingredients.forEach(ing => {
        const id = ing.id;
        const val = dayData[id];
        let obj = { in: undefined as number | undefined, out: undefined as number | undefined, remaining: undefined as number | undefined, isAutoCalculated: false };

        if (typeof val === 'number') {
          obj.remaining = val;
        } else if (val) {
          obj.in = val.in === null ? undefined : val.in;
          obj.out = val.out === null ? undefined : val.out;
          obj.remaining = val.remaining === null ? undefined : val.remaining;
        }

        if (obj.remaining !== undefined) {
           // Explicit override
           currentRemaining[id] = obj.remaining;
           obj.isAutoCalculated = false;
        } else {
           // Auto Calculate
           if (currentRemaining[id] !== undefined || obj.in !== undefined || obj.out !== undefined) {
             const prevRemaining = currentRemaining[id] || 0;
             const inVal = obj.in || 0;
             const outVal = obj.out || 0;
             const calc = prevRemaining + inVal - outVal;
             obj.remaining = calc;
             currentRemaining[id] = calc;
             obj.isAutoCalculated = true;
           }
        }
        
        computed[dateKey][id] = obj;
      });
    });

    return computed;
  }, [stockRecord, ingredients, dateRange]);

  // Group ingredients by category (excluding obsolete unless showObsolete is checked)
  const groupedIngredients = useMemo<Record<string, Ingredient[]>>(() => {
    return visibleIngredients.reduce((acc, ing) => {
      if (!acc[ing.category]) acc[ing.category] = [];
      acc[ing.category].push(ing);
      return acc;
    }, {} as Record<string, Ingredient[]>);
  }, [visibleIngredients]);

  const baseColsCount = 
    (showManageCol ? 1 : 0) + 
    2 + // รูป + รายการสินค้า
    (visibleCols.brand ? 1 : 0) +
    (visibleCols.sizePerUnit ? 1 : 0) +
    (visibleCols.minStock ? 1 : 0) +
    (visibleCols.minOrder ? 1 : 0) +
    (visibleCols.supplier ? 1 : 0) +
    weekDays.length;

  const singleDayMinWidthClass = useMemo(() => {
    const fixedWidth =
      (showManageCol ? 60 : 0) +
      42 +
      175 +
      (visibleCols.brand ? 150 : 0) +
      (visibleCols.sizePerUnit ? 155 : 0) +
      (visibleCols.minStock ? 70 : 0) +
      (visibleCols.minOrder ? 70 : 0) +
      (visibleCols.supplier ? 115 : 0) +
      140;
    if (fixedWidth > 860) return 'min-w-[960px]';
    if (fixedWidth > 740) return 'min-w-[840px]';
    if (fixedWidth > 600) return 'min-w-[680px]';
    return 'min-w-[560px]';
  }, [showManageCol, visibleCols]);

  return (
    <div className="space-y-2.5 w-full">
      {/* ROW 3 — Column Visibility Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 bg-white p-3 sm:px-4 sm:py-2.5 rounded-[10px] border border-[#D4E4E3] shadow-[0_1px_4px_rgba(90,138,136,0.06)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:flex-wrap gap-2.5 lg:gap-x-3.5 lg:gap-y-1.5 min-w-0 flex-1">
          <div className="flex flex-col lg:flex-row lg:items-center gap-2 lg:gap-3">
            <span className="text-[10px] md:text-[11px] font-semibold text-[#6B8F8E] whitespace-nowrap shrink-0">
              แสดง:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:flex lg:items-center gap-x-4 gap-y-2 lg:gap-x-3.5 lg:gap-y-0">
              <label className="flex items-center gap-2 lg:gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                <input type="checkbox" checked={visibleCols.brand} onChange={(e) => setVisibleCols(prev => ({...prev, brand: e.target.checked}))} className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" />
                <span>ยี่ห้อ</span>
              </label>
              <label className="flex items-center gap-2 lg:gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                <input type="checkbox" checked={visibleCols.sizePerUnit} onChange={(e) => setVisibleCols(prev => ({...prev, sizePerUnit: e.target.checked}))} className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" />
                <span>ขนาด/หน่วย</span>
              </label>
              <label className="flex items-center gap-2 lg:gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                <input type="checkbox" checked={visibleCols.minStock} onChange={(e) => setVisibleCols(prev => ({...prev, minStock: e.target.checked}))} className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" />
                <span>คงเหลือขั้นต่ำ</span>
              </label>
              <label className="flex items-center gap-2 lg:gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                <input type="checkbox" checked={visibleCols.minOrder} onChange={(e) => setVisibleCols(prev => ({...prev, minOrder: e.target.checked}))} className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" />
                <span>สั่งซื้อขั้นต่ำ</span>
              </label>
              <label className="flex items-center gap-2 lg:gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                <input type="checkbox" checked={visibleCols.supplier} onChange={(e) => setVisibleCols(prev => ({...prev, supplier: e.target.checked}))} className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" />
                <span>ผู้จัดจำหน่าย</span>
              </label>
              {isAdmin && (
                <label className="flex lg:hidden items-center gap-2 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
                  <input
                    type="checkbox"
                    checked={visibleCols.manage}
                    onChange={(e) => setVisibleCols(prev => ({...prev, manage: e.target.checked}))}
                    className="w-4 h-4 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer"
                  />
                  <span>จัดการ</span>
                </label>
              )}
            </div>
          </div>

          <div className="pt-2.5 border-t border-[#E4EFEF] lg:pt-0 lg:border-t-0 lg:border-l lg:border-[#D4E4E3] lg:pl-3.5 flex items-center gap-2">
            <input 
              type="checkbox" 
              id="showObsolete"
              checked={showObsolete} 
              onChange={(e) => handleShowObsoleteChange(e.target.checked)} 
              className="w-4 h-4 lg:w-3.5 lg:h-3.5 rounded border-[#D4E4E3] text-[#F59E0B] focus:ring-[#F59E0B] accent-[#F59E0B] shrink-0 cursor-pointer" 
            />
            <label 
              htmlFor="showObsolete"
              className={cn(
                "text-[10px] md:text-[11px] cursor-pointer select-none flex items-center flex-wrap gap-1.5",
                showObsolete ? "text-[#92400E] font-medium" : "text-[#6B8F8E]"
              )}
            >
              <span>แสดงรายการที่ซ่อน (Obsolete)</span>
              {hiddenIngredients.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] bg-amber-100 text-amber-800 font-semibold border border-amber-200 tabular-nums leading-none">
                  {hiddenIngredients.length}
                </span>
              )}
              {showObsolete && (
                <span className="text-[9.5px] md:text-[10.5px] bg-[#FEF3C7] text-[#92400E] rounded px-1.5 py-0.5 font-semibold whitespace-nowrap">
                  กำลังแสดงรายการที่ซ่อน
                </span>
              )}
            </label>
          </div>
        </div>

        {isAdmin && (
          <div className="hidden lg:flex items-center gap-3 pl-3.5 border-l border-[#D4E4E3] shrink-0">
            <label className="flex items-center gap-1.5 text-[10px] md:text-[11px] text-[#2D4A49] font-normal cursor-pointer hover:text-[#5A8A88] whitespace-nowrap select-none">
              <input 
                type="checkbox" 
                checked={visibleCols.manage} 
                onChange={(e) => setVisibleCols(prev => ({...prev, manage: e.target.checked}))} 
                className="w-3.5 h-3.5 rounded border-[#D4E4E3] text-[#5A8A88] focus:ring-[#5A8A88] accent-[#5A8A88] shrink-0 cursor-pointer" 
              />
              <span>จัดการ</span>
            </label>
          </div>
        )}
      </div>

      {/* Database Schema Warning Banner */}
      {schemaWarning && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-[10px] md:text-[11px] flex items-start justify-between gap-3 shadow-xs animate-in fade-in">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
            <div>
              <div className="font-bold text-amber-900 mb-1">แจ้งเตือนโครงสร้างฐานข้อมูล (Supabase)</div>
              <pre className="text-[10px] md:text-[11px] whitespace-pre-line text-amber-800 bg-amber-100/60 p-2 rounded border border-amber-200 my-1">
                {schemaWarning}
              </pre>
              <p className="text-[10px] md:text-[11px] text-amber-700">
                *(ระบบทำการบันทึกสถานะซ่อนใน Local Storage ชั่วคราวให้แล้ว สามารถใช้งานต่อได้ตามปกติ)*
              </p>
            </div>
          </div>
          <button 
            onClick={() => setSchemaWarning(null)} 
            className="text-amber-500 hover:text-amber-800 p-1"
            title="ปิดการแจ้งเตือน"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Table Container */}
      <div 
        ref={tableContainerRef} 
        className="isolate overflow-y-auto overflow-x-auto max-h-[550px] md:max-h-[68vh] border border-[#D4E4E3] rounded-xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] bg-white scrollbar-thin"
      >
      <table className={cn("border-collapse relative table-fixed", isSingleDay ? cn("w-full", singleDayMinWidthClass) : "w-max min-w-full")}>
        <thead className="sticky top-0 z-40 shadow-sm">
          <tr className="bg-[#2D4A49] text-white border-b-2 border-[#5A8A88]">
            {showManageCol && (
              <th className={cn(
                "px-1 py-2 text-center border-r border-[#3D6B69]/70 bg-[#2D4A49] no-print text-[10px] md:text-[11px] font-semibold",
                isSingleDay ? "w-[60px] min-w-[60px] max-w-[60px]" : "sticky left-0 z-50 w-[64px] min-w-[64px] max-w-[64px]"
              )}>
                จัดการ
              </th>
            )}
            <th className={cn(
              "px-1 py-2 text-center font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[10px] md:text-[11px]",
              isSingleDay 
                ? "w-[42px] min-w-[42px] max-w-[42px]" 
                : cn("sticky z-50 w-[48px] min-w-[48px] max-w-[48px]", showManageCol ? "left-[64px]" : "left-0")
            )}>
              รูป
            </th>
            <th className={cn(
              "px-2.5 py-2 text-left font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[10px] md:text-[11px]",
              isSingleDay 
                ? "w-auto min-w-[165px]" 
                : cn("sticky z-50 w-[175px] min-w-[175px] max-w-[175px]", showManageCol ? "left-[112px]" : "left-[48px]")
            )}>
              รายการสินค้า
            </th>
            {visibleCols.brand && (
              <th className="px-2 py-2 text-left font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[10px] md:text-[11px] w-[150px] min-w-[150px]">
                ยี่ห้อ
              </th>
            )}
            {visibleCols.sizePerUnit && (
              <th className="px-2 py-2 text-center font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[10px] md:text-[11px] w-[155px] min-w-[155px]">
                ขนาด/หน่วย
              </th>
            )}
            {visibleCols.minStock && (
              <th className={cn(
                "px-1.5 py-2 text-center font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[9.5px] md:text-[10.5px] leading-tight",
                isSingleDay ? "w-[70px] min-w-[70px] max-w-[70px]" : "w-[80px] min-w-[80px] max-w-[80px]"
              )}>
                คงเหลือ<br/>ขั้นต่ำ
              </th>
            )}
            {visibleCols.minOrder && (
              <th className={cn(
                "px-1.5 py-2 text-center font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[9.5px] md:text-[10.5px] leading-tight",
                isSingleDay ? "w-[70px] min-w-[70px] max-w-[70px]" : "w-[80px] min-w-[80px] max-w-[80px]"
              )}>
                สั่งซื้อ<br/>ขั้นต่ำ
              </th>
            )}
            {visibleCols.supplier && (
              <th className="px-2 py-2 text-left font-semibold tracking-wide bg-[#2D4A49] border-r border-[#3D6B69]/70 text-[10px] md:text-[11px] w-[115px] min-w-[115px]">
                ผู้จัดจำหน่าย
              </th>
            )}
            {weekDays.map((day) => {
              const isToday = isSameDay(day, new Date());

              return (
                <th key={day.toString()} data-is-today={isToday ? "true" : "false"} className={cn(
                  "px-1 py-1.5 text-center font-semibold transition-colors border-r border-[#3D6B69]/70 last:border-0 relative bg-[#5A8A88] text-white",
                  isSingleDay ? "w-[135px] min-w-[125px] max-w-[145px]" : "w-[160px] min-w-[160px] max-w-[160px]",
                  isToday ? "ring-2 ring-inset ring-white/40 shadow-inner font-bold" : ""
                )}>
                  {!isReadOnly && (
                    <button
                      onClick={() => setDayToClear({ 
                        dateKey: format(day, 'yyyy-MM-dd'), 
                        label: `${format(day, 'EEE')} ${format(day, 'd/M')}` 
                      })}
                      className="absolute top-1 right-1 w-4 h-4 bg-black/20 hover:bg-[#EF4444] rounded border border-white/20 transition-all flex flex-col items-center justify-center group"
                      title="ล้างข้อมูลของวันนี้"
                    >
                      <RotateCcw className="w-2.5 h-2.5 group-hover:rotate-[-45deg] transition-transform text-white" />
                    </button>
                  )}

                  <div className="text-[10px] md:text-[11px] uppercase font-semibold text-white">{format(day, 'EEE')}</div>
                  <div className="text-[10px] md:text-[11px] font-normal text-white/90 mb-1 tabular-nums">{format(day, 'd/M')}</div>
                  <div className="grid grid-cols-3 gap-1 text-[9.5px] md:text-[10.5px] bg-[#4A7A78] rounded px-1 py-0.5 text-white font-medium text-center">
                    <div>เข้า</div>
                    <div>เบิก</div>
                    <div>เหลือ</div>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {Object.entries(groupedIngredients)
            .sort(([catA], [catB]) => {
              const indexA = CATEGORIES.indexOf(catA as any);
              const indexB = CATEGORIES.indexOf(catB as any);
              if (indexA !== -1 && indexB !== -1) return indexA - indexB;
              if (indexA !== -1) return -1;
              if (indexB !== -1) return 1;
              return catA.localeCompare(catB);
            })
            .map(([category, items]: [string, Ingredient[]]) => (
            <React.Fragment key={category}>
              <tr className="bg-[#F8FCFC] border-y border-[#E8F3F2]">
                <td colSpan={baseColsCount} className="p-0">
                  <div className="w-fit p-1.5 pl-3 font-semibold text-[9.5px] md:text-[10.5px] text-[#5A8A88] flex items-center gap-1.5 bg-[#F8FCFC] border-l-[3px] border-[#5A8A88]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#5A8A88]"></span>
                    {category}
                  </div>
                </td>
              </tr>
              {items.map((item, index) => {
                const isObsolete = !isItemActive(item);
                return (
                <tr key={item.id} className={cn(
                  "group transition-colors border-b border-[#E4EFEF]",
                  isObsolete 
                    ? "bg-[#FAFAFA] opacity-60 text-[#A8BCBB] hover:bg-[#F3F4F6]" 
                    : index % 2 === 0 ? "bg-white hover:bg-[#E8F3F2]" : "bg-[#F8FAFA] hover:bg-[#E8F3F2]"
                )}>
                  {showManageCol && (
                    <td className={cn(
                      "p-1 border-r border-[#E4EFEF] text-center whitespace-nowrap bg-inherit no-print",
                      isSingleDay ? "w-[60px] min-w-[60px] max-w-[60px]" : "sticky left-0 z-20 w-[64px] min-w-[64px] max-w-[64px]"
                    )}>
                      <div className="flex items-center justify-center gap-0.5">
                        {isObsolete ? (
                          <button 
                            onClick={() => setItemToRestore(item)}
                            className="p-1 text-[#F59E0B] bg-[#FEF3C7] hover:bg-[#FDE68A] rounded-[5px] transition-all"
                            title="คืนสถานะวัตถุดิบนี้ (Restore)"
                          >
                            <Eye size={12} />
                          </button>
                        ) : (
                          <button 
                            onClick={() => {
                              setItemToObsolete(item);
                              setObsoleteReason('');
                            }}
                            className="p-1 text-[#A8BCBB] hover:text-[#F59E0B] hover:bg-[#FEF3C7] rounded-[5px] transition-all"
                            title="ซ่อนวัตถุดิบ (Obsolete)"
                          >
                            <EyeOff size={12} />
                          </button>
                        )}
                        <button 
                          onClick={() => onEditIngredient(item)}
                          className="p-1 text-[#5A8A88] hover:text-[#4A7A78] hover:bg-[#E8F3F2] rounded-[5px] transition-all"
                          title="แก้ไข"
                        >
                          <Pencil size={12} />
                        </button>
                        <button 
                          onClick={() => setItemToDelete(item)}
                          className="p-1 text-[#EF4444] hover:text-[#DC2626] hover:bg-[#FEE2E2] rounded-[5px] transition-all"
                          title="ลบ"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </td>
                  )}
                  <td className={cn(
                    "p-1 border-r border-[#D4E4E3] text-center bg-inherit",
                    isSingleDay 
                      ? "w-[42px] min-w-[42px] max-w-[42px]" 
                      : cn("sticky z-20 w-[48px] min-w-[48px] max-w-[48px]", showManageCol ? "left-[64px]" : "left-0")
                  )}>
                    <div className={cn(
                      "rounded-md overflow-hidden bg-[#F0F5F4] mx-auto flex items-center justify-center border border-[#D4E4E3] relative",
                      isSingleDay ? "w-[26px] h-[26px]" : "w-[28px] h-[28px]"
                    )}>
                      {item.image ? (
                        <img 
                          src={item.image} 
                          alt={item.name} 
                          className="w-full h-full object-cover cursor-pointer hover:opacity-80 transition-opacity" 
                          referrerPolicy="no-referrer" 
                          onClick={() => setSelectedImage(item.image!)}
                        />
                      ) : (
                        <ShoppingCart size={isSingleDay ? 11 : 13} className="text-[#A8BCBB]" />
                      )}
                      {isObsolete && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center rounded-md pointer-events-none" title="ซ่อนอยู่">
                          <EyeOff size={10} className="text-white" />
                        </div>
                      )}
                    </div>
                  </td>
                  <td className={cn(
                    "px-2.5 py-1.5 border-r border-[#D4E4E3] bg-inherit",
                    isSingleDay 
                      ? "w-auto min-w-[165px]" 
                      : cn("sticky z-20 w-[175px] min-w-[175px] max-w-[175px] shadow-[4px_0_8px_-2px_rgba(90,138,136,0.06)]", showManageCol ? "left-[112px]" : "left-[48px]")
                  )}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <div className={cn("text-[9.5px] md:text-[10.5px] font-medium leading-[1.35] break-words", isObsolete ? "text-[#8BA3A2] line-through decoration-dotted" : "text-[#2D4A49]")} title={item.name}>
                        {item.name}
                      </div>
                      {isObsolete && (
                        <span className="shrink-0 px-1 py-0.5 rounded text-[9.5px] md:text-[10.5px] font-medium bg-[#F3F4F6] text-[#6B7280] border border-[#E5E7EB] whitespace-nowrap" title={obsoleteMap[item.id]?.inactive_reason || 'ซ่อนอยู่'}>
                          🚫 ไม่ใช้งาน
                        </span>
                      )}
                    </div>
                  </td>
                  {visibleCols.brand && (
                    <td className="px-2 py-1.5 border-r border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-normal bg-inherit w-[150px] min-w-[150px]">
                      {item.brand ? (
                        <div className="bg-[#F0F5F4] px-2 py-0.5 rounded text-[9.5px] md:text-[10.5px] inline-block text-[#2D4A49]/85 font-normal whitespace-normal break-words leading-[1.35] max-w-full border border-[#D4E4E3]" title={item.brand}>
                          {item.brand}
                        </div>
                      ) : (
                        <span className="text-[#A8BCBB] text-[9.5px] md:text-[10.5px]">-</span>
                      )}
                    </td>
                  )}
                  {visibleCols.sizePerUnit && (
                    <td className="px-2 py-1.5 border-r border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-normal text-center bg-inherit whitespace-normal break-words leading-[1.35] w-[155px] min-w-[155px]" title={item.sizePerUnit || '-'}>
                      {item.sizePerUnit || '-'}
                    </td>
                  )}
                  {visibleCols.minStock && (
                    <td className={cn(
                      "px-1 py-1.5 border-r border-[#D4E4E3] text-center bg-inherit",
                      isSingleDay ? "w-[70px] min-w-[70px] max-w-[70px]" : "w-[80px] min-w-[80px] max-w-[80px]"
                    )}>
                      <span className="bg-[#E8F3F2] text-[#5A8A88] px-1.5 py-0.5 rounded-md text-[9.5px] md:text-[10.5px] font-semibold border border-[#B8D4D2] inline-block tabular-nums">
                        {item.minStock} {item.min_stock_unit || item.unit}
                      </span>
                    </td>
                  )}
                  {visibleCols.minOrder && (
                    <td className={cn(
                      "px-1 py-1.5 border-r border-[#D4E4E3] text-center bg-inherit",
                      isSingleDay ? "w-[70px] min-w-[70px] max-w-[70px]" : "w-[80px] min-w-[80px] max-w-[80px]"
                    )}>
                      <span className="bg-[#FEF3C7] text-[#F59E0B] px-1.5 py-0.5 rounded-md text-[9.5px] md:text-[10.5px] font-semibold border border-[#FDE68A] inline-block tabular-nums">
                        {item.minOrder} {item.min_order_unit || item.unit}
                      </span>
                    </td>
                  )}
                  {visibleCols.supplier && (
                    <td className="px-2 py-1.5 border-r border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-normal bg-inherit group/supplier relative w-[115px] min-w-[115px]" title={item.supplier}>
                      <div className="whitespace-normal break-words leading-[1.35] text-[9.5px] md:text-[10.5px] font-normal">
                        {item.supplier.split(',').map((sup, idx, arr) => {
                          const isPrimary = sup.includes('(หลัก)');
                          const text = sup.replace(' (หลัก)', '').trim();
                          return (
                            <span key={idx} className={isPrimary ? "font-bold text-[#5A8A88]" : ""}>
                              {text}
                              {isPrimary && <span className="text-[#F59E0B] ml-0.5" title="ผู้จัดจำหน่ายหลัก">★</span>}
                              {idx < arr.length - 1 ? ", " : ""}
                            </span>
                          );
                        })}
                      </div>
                    </td>
                  )}
                  {weekDays.map((day) => {
                    const dateKey = format(day, 'yyyy-MM-dd');
                    const currentStockObj = computedStock[dateKey]?.[item.id] || { in: undefined, out: undefined, remaining: undefined, isAutoCalculated: false };

                    const isLowStock = isStockCellAlert(item, currentStockObj.remaining);
                    const isToday = isSameDay(day, new Date());

                    return (
                      <td 
                        key={dateKey} 
                        className={cn(
                          "p-1 border-r border-[#D4E4E3] text-center relative transition-colors",
                          isSingleDay ? "w-[135px] min-w-[125px] max-w-[145px]" : "w-[160px] min-w-[160px] max-w-[160px]",
                          isToday ? "bg-[#E8F3F2]/40" : ""
                        )}
                      >
                        <div className="grid grid-cols-3 gap-1 items-center justify-center">
                          <input
                            type="number"
                            min="0"
                            className={cn(
                              "w-full text-center focus:outline-none tabular-nums text-[9.5px] md:text-[10.5px] font-medium rounded-md border border-[#D4E4E3] bg-white text-[#2D4A49] p-0.5 focus:bg-white focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88]/20 disabled:opacity-50 disabled:bg-[#F0F5F4] disabled:cursor-not-allowed",
                              isSingleDay ? "h-[26px]" : "h-[26px] md:h-[28px]"
                            )}
                            placeholder="0"
                            value={currentStockObj.in ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? undefined : Number(e.target.value);
                              onUpdateStock(item.id, day, 'in', val);
                            }}
                            disabled={isReadOnly}
                          />
                          <input
                            type="number"
                            min="0"
                            className={cn(
                              "w-full text-center focus:outline-none tabular-nums text-[9.5px] md:text-[10.5px] font-medium rounded-md border border-[#D4E4E3] bg-white text-[#2D4A49] p-0.5 focus:bg-white focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88]/20 disabled:opacity-50 disabled:bg-[#F0F5F4] disabled:cursor-not-allowed",
                              isSingleDay ? "h-[26px]" : "h-[26px] md:h-[28px]"
                            )}
                            placeholder="0"
                            value={currentStockObj.out ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? undefined : Number(e.target.value);
                              onUpdateStock(item.id, day, 'out', val);
                            }}
                            disabled={isReadOnly}
                          />
                          <div className="relative flex items-center justify-center">
                            <input
                              type="number"
                              min="0"
                              className={cn(
                                "w-full text-center focus:outline-none tabular-nums text-[9.5px] md:text-[10.5px] font-medium rounded-md border p-0.5 transition-all shadow-xs disabled:opacity-75 disabled:cursor-not-allowed",
                                isSingleDay ? "h-[26px]" : "h-[26px] md:h-[28px]",
                                isLowStock 
                                  ? "border-[#FECACA] bg-[#FEE2E2] text-[#EF4444] font-semibold focus:border-[#EF4444] focus:ring-1 focus:ring-[#EF4444]/20" 
                                  : currentStockObj.isAutoCalculated 
                                    ? "border-[#B8D4D2] bg-[#E8F3F2] text-[#2D4A49] font-medium focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88]/20"
                                    : currentStockObj.remaining !== undefined
                                      ? "border-[#5A8A88] bg-white text-[#2D4A49] font-semibold focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88]/20"
                                      : "border-[#D4E4E3] bg-[#F0F5F4] text-[#6B8F8E] focus:bg-white focus:border-[#5A8A88] focus:text-[#2D4A49]"
                              )}
                              placeholder="0"
                              value={currentStockObj.remaining ?? ''}
                              onChange={(e) => {
                                const val = e.target.value === '' ? undefined : Number(e.target.value);
                                onUpdateStock(item.id, day, 'remaining', val);
                              }}
                              title={currentStockObj.isAutoCalculated ? "คำนวณอัตโนมัติ" : "ระบุเอง"}
                              disabled={isReadOnly}
                            />
                            {isLowStock && (
                              <div className="absolute -top-1 -right-1 pointer-events-none">
                                <span className="flex h-1.5 w-1.5">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#EF4444] opacity-75"></span>
                                  <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#EF4444]"></span>
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    );
                  })}
                </tr>
                );
              })}
            </React.Fragment>
          ))}
          {ingredients.length === 0 && (
            <tr>
              <td colSpan={baseColsCount} className="p-12 text-center text-[#6B8F8E]">
                <div className="flex flex-col items-center justify-center gap-3">
                  <div className="w-16 h-16 bg-[#F0F5F4] rounded-full flex items-center justify-center border border-[#D4E4E3]">
                    <ShoppingCart size={32} className="text-[#A8BCBB]" />
                  </div>
                  <p className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49]">ยังไม่มีรายการสินค้า</p>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">กดปุ่ม "เพิ่มรายการวัตถุดิบ" เพื่อเริ่มต้นใช้งาน</p>
                </div>
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>

      {/* SECTION: Hidden / Obsolete Ingredients Collapsible List */}
      {hiddenIngredients.length > 0 && (
        <div className="mt-4 border border-[#D4E4E3] rounded-xl bg-white shadow-[0_1px_4px_rgba(90,138,136,0.06)] overflow-hidden">
          <button
            type="button"
            onClick={() => setIsObsoleteListExpanded(prev => !prev)}
            className="w-full flex items-center justify-between p-3.5 bg-[#F9FBFA] hover:bg-[#F0F5F4] transition-colors text-left"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded-md bg-amber-100 text-amber-800 flex items-center justify-center">
                <EyeOff size={14} />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:gap-2">
                <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">
                  รายการที่ซ่อน ({hiddenIngredients.length} รายการ)
                </span>
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                  วัตถุดิบที่ถูกกำหนดสถานะไม่ใช้งาน (Obsolete) จะไม่นำไปคำนวณในแดชบอร์ด
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5 text-[10px] md:text-[11px] text-[#5A8A88] font-medium">
              <span>{isObsoleteListExpanded ? 'ซ่อนรายละเอียด' : 'ดูรายการ'}</span>
              {isObsoleteListExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </div>
          </button>

          {isObsoleteListExpanded && (
            <div className="p-3 bg-white divide-y divide-[#EBF2F1]">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 pt-1">
                {hiddenIngredients.map((item) => {
                  const meta = obsoleteMap[item.id];
                  const reason = meta?.inactive_reason || item.inactive_reason;
                  const dateStr = meta?.inactive_at || item.inactive_at;
                  return (
                    <div 
                      key={item.id} 
                      className="p-2.5 rounded-lg border border-[#D4E4E3] bg-[#FDFEFE] hover:bg-[#F7FAFA] transition-all flex items-start justify-between gap-2.5"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-md bg-[#F0F5F4] border border-[#D4E4E3] flex items-center justify-center shrink-0 overflow-hidden relative">
                          {item.image ? (
                            <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                          ) : (
                            <ShoppingCart size={14} className="text-[#A8BCBB]" />
                          )}
                          <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                            <EyeOff size={10} className="text-white" />
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-[10px] md:text-[11px] text-[#2D4A49] truncate" title={item.name}>
                            {item.name}
                          </div>
                          <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] flex items-center gap-1.5 flex-wrap mt-0.5">
                            <span className="bg-[#E8F3F2] text-[#5A8A88] px-1.5 py-0.2 rounded font-medium">
                              {item.category}
                            </span>
                            {item.brand && <span>· {item.brand}</span>}
                          </div>
                          {reason && (
                            <div className="text-[9.5px] md:text-[10.5px] text-amber-800 bg-amber-50 rounded px-1.5 py-0.5 mt-1 border border-amber-200/60 truncate" title={reason}>
                              เหตุผล: {reason}
                            </div>
                          )}
                          {dateStr && (
                            <div className="text-[8.5px] md:text-[9px] text-[#A8BCBB] mt-0.5 tabular-nums">
                              ซ่อนเมื่อ: {format(new Date(dateStr), 'dd/MM/yyyy HH:mm')}
                            </div>
                          )}
                        </div>
                      </div>

                      {!isReadOnly && (
                        <button
                          type="button"
                          onClick={() => setItemToRestore(item)}
                          className="shrink-0 px-2 py-1 bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#B45309] font-medium text-[10px] md:text-[11px] rounded-md transition-colors flex items-center gap-1 shadow-2xs"
                          title="คืนสถานะวัตถุดิบนี้"
                        >
                          <Eye size={12} />
                          คืนสถานะ
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Obsolete Modal */}
      {itemToObsolete && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" 
        >
          <div 
            className="bg-white rounded-2xl shadow-2xl p-6 max-w-md w-full text-left transform transition-all animate-in zoom-in-95 duration-200 border border-[#D4E4E3]" 
          >
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 bg-amber-100 text-[#F59E0B] rounded-xl flex items-center justify-center shrink-0">
                <EyeOff size={24} />
              </div>
              <div>
                <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">ซ่อนวัตถุดิบชั่วคราว (Obsolete)</h3>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">กำหนดสถานะไม่ใช้งานสำหรับวัตถุดิบนี้</p>
              </div>
            </div>

            {/* Item Snapshot */}
            <div className="bg-[#F0F5F4] p-3 rounded-xl border border-[#D4E4E3] flex items-center gap-3 mb-4">
              <div className="w-10 h-10 rounded-lg bg-white border border-[#D4E4E3] flex items-center justify-center overflow-hidden shrink-0">
                {itemToObsolete.image ? (
                  <img src={itemToObsolete.image} alt={itemToObsolete.name} className="w-full h-full object-cover" />
                ) : (
                  <ShoppingCart size={16} className="text-[#A8BCBB]" />
                )}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-[11px] md:text-[12px] text-[#2D4A49] truncate">{itemToObsolete.name}</div>
                <div className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                  หมวดหมู่: <span className="font-medium text-[#5A8A88]">{itemToObsolete.category}</span>
                  {itemToObsolete.brand && ` · ยี่ห้อ: ${itemToObsolete.brand}`}
                </div>
              </div>
            </div>

            {/* Optional Reason Input */}
            <div className="mb-4">
              <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1.5">
                เหตุผลที่ซ่อน <span className="text-[#6B8F8E] font-normal">(ไม่บังคับ)</span>
              </label>
              <textarea
                value={obsoleteReason}
                onChange={(e) => setObsoleteReason(e.target.value)}
                placeholder="เช่น เลิกผลิต, สินค้าขาดตลาด, ปรับสูตรใหม่, หยุดขายชั่วคราว..."
                rows={2}
                className="w-full text-[10px] md:text-[11px] p-2.5 rounded-[8px] border border-[#D4E4E3] focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88]/20 focus:outline-none"
              />
            </div>

            {/* Warning Box */}
            <div className="bg-amber-50 border border-amber-200/80 rounded-xl p-3 mb-5 flex items-start gap-2.5">
              <AlertCircle size={16} className="text-amber-600 mt-0.5 shrink-0" />
              <p className="text-[10px] md:text-[11px] text-amber-900 leading-relaxed">
                วัตถุดิบนี้จะไม่แสดงใน <strong>Dashboard</strong> และ <strong>รายงานสต็อกประจำวัน</strong> แต่ข้อมูลประวัติยังคงอยู่ในระบบ และสามารถคืนสถานะได้ตลอดเวลา
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2.5 justify-end">
              <button
                type="button"
                onClick={() => setItemToObsolete(null)}
                disabled={isSubmittingObsolete}
                className="h-[38px] md:h-[32px] px-4 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] disabled:opacity-50 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmObsolete}
                disabled={isSubmittingObsolete}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#D97706] hover:bg-[#B45309] transition-colors shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingObsolete ? <Loader2 size={14} className="animate-spin" /> : <EyeOff size={14} />}
                🚫 ซ่อนวัตถุดิบ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore Confirmation Modal */}
      {itemToRestore && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" 
        >
          <div 
            className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center transform transition-all animate-in zoom-in-95 duration-200 border border-[#D4E4E3]" 
          >
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3">
              <Eye size={28} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-1">ยืนยันการคืนสถานะวัตถุดิบ</h3>
            <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mb-5 leading-relaxed">
              ต้องการคืนสถานะวัตถุดิบ <strong className="text-[#2D4A49]">{itemToRestore.name}</strong> ให้กลับมาแสดงในสต็อกและ Dashboard ตามปกติหรือไม่?
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                type="button"
                onClick={() => setItemToRestore(null)}
                disabled={isSubmittingObsolete}
                className="flex-1 h-[38px] md:h-[32px] px-4 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] disabled:opacity-50 cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                disabled={isSubmittingObsolete}
                className="flex-1 min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#5A8A88] hover:bg-[#4A7A78] transition-colors shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
              >
                {isSubmittingObsolete ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                คืนสถานะใช้งาน
              </button>
            </div>
          </div>
        </div>
      )}
      {selectedImage && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div 
            className="relative max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden border border-[#D4E4E3]"
          >
            <button
              onClick={() => setSelectedImage(null)}
              className="absolute top-3 right-3 p-2 bg-[#2D4A49]/80 hover:bg-[#2D4A49] text-white rounded-full transition-colors z-10"
              title="Close"
            >
              <X size={20} />
            </button>
            <img
              src={selectedImage}
              alt="Enlarged view"
              className="w-full h-full object-contain max-h-[85vh]"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}

      {dayToClear && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center transform transition-all animate-in zoom-in-95 duration-200 border border-[#D4E4E3]">
            <div className="w-16 h-16 bg-red-100 text-[#EF4444] rounded-full flex items-center justify-center mx-auto mb-4">
              <RotateCcw size={32} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-2">ยืนยันการล้างข้อมูล</h3>
            <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mb-6 leading-relaxed tabular-nums">
              คุณแน่ใจหรือไม่ว่าต้องการลบข้อมูลสต็อกทั้งหมดของวันที่ <span className="font-bold text-[#2D4A49]">{dayToClear.label}</span>?
              <br />
              <span className="text-[#EF4444] text-[10px] md:text-[11px] font-medium mt-2 block">** ข้อมูล เข้า, เบิก, คงเหลือ ของวันนี้จะถูกลบออกทั้งหมด</span>
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                onClick={() => setDayToClear(null)}
                className="flex-1 h-[38px] md:h-[32px] px-4 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                onClick={() => {
                  onClearDay(dayToClear.dateKey);
                  setDayToClear(null);
                }}
                className="flex-1 min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#EF4444] hover:bg-[#DC2626] transition-colors shadow-md cursor-pointer"
              >
                ยืนยันล้างข้อมูล
              </button>
            </div>
          </div>
        </div>
      )}

      {itemToClear && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center transform transition-all animate-in zoom-in-95 duration-200 border border-[#D4E4E3]">
            <div className="w-16 h-16 bg-amber-100 text-[#F59E0B] rounded-full flex items-center justify-center mx-auto mb-4">
              <RotateCcw size={32} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-2">ยืนยันการล้างข้อมูล</h3>
            <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mb-6 leading-relaxed">
              คุณแน่ใจหรือไม่ว่าต้องการลบข้อมูล <span className="font-bold text-[#2D4A49]">เข้า, เบิก, คงเหลือ</span> ทั้งหมดของ <span className="font-bold text-[#2D4A49]">{itemToClear.name}</span> ในสัปดาห์นี้?
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                onClick={() => setItemToClear(null)}
                className="flex-1 h-[38px] md:h-[32px] px-4 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                onClick={() => {
                  onClearIngredientWeek(itemToClear.id);
                  setItemToClear(null);
                }}
                className="flex-1 min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#F59E0B] hover:bg-[#D97706] transition-colors shadow-md cursor-pointer"
              >
                ยืนยันล้างข้อมูล
              </button>
            </div>
          </div>
        </div>
      )}

      {itemToDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center transform transition-all border border-[#D4E4E3]">
            <div className="w-16 h-16 bg-red-100 text-[#EF4444] rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-2">ยืนยันการลบรายการ</h3>
            <p className="text-[#6B8F8E] text-[10px] md:text-[11px] mb-6 leading-relaxed">
              คุณแน่ใจหรือไม่ว่าต้องการลบ <span className="font-bold text-[#2D4A49]">{itemToDelete.name}</span>? การกระทำนี้ไม่สามารถย้อนกลับได้
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                onClick={() => setItemToDelete(null)}
                className="flex-1 h-[38px] md:h-[32px] px-4 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                onClick={() => {
                  onDeleteIngredient(itemToDelete.id);
                  setItemToDelete(null);
                }}
                className="flex-1 min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#EF4444] hover:bg-[#DC2626] transition-colors shadow-md cursor-pointer"
              >
                ยืนยันการลบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
