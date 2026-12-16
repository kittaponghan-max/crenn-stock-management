import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Ingredient,
  StockRecord,
  ReceivingRecord,
  StockCorrectionItem,
  CATEGORIES,
} from '../types';
import { format } from 'date-fns';
import {
  ShoppingCart,
  Send,
  Calendar as CalendarIcon,
  RotateCcw,
  Clock,
  X,
  AlertTriangle,
  CheckCircle2,
  FileEdit,
  Search,
  Save,
  Trash2,
  ClipboardCheck,
  Plus,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useObsoleteIngredients, isIngredientActive } from '../utils/obsoleteIngredients';
import { isStockCellAlert } from '../utils/stockStatus';
import {
  analyzeStockCountAnomalies,
  clearStockCountDraft,
  loadStockCountDraft,
  saveStockCountDraft,
} from '../utils/stockCorrections';
import { SaveButton, useSaveState } from './ui';

interface DailyStockCountProps {
  ingredients: Ingredient[];
  stockRecord: StockRecord;
  receivingRecords?: ReceivingRecord[];
  department?: 'Bar' | 'Bakery';
  onSubmit: (dateKey: string, counts: Record<string, number>) => Promise<void> | void;
  onSubmitCorrectionRequest?: (payload: {
    department: 'Bar' | 'Bakery';
    targetDate: string;
    reason: string;
    items: StockCorrectionItem[];
  }) => Promise<boolean>;
  pendingCorrectionCount?: number;
  onOpenCorrectionHistory?: () => void;
  isReadOnly?: boolean;
  branch?: string;
}

const CORRECTION_REASON_PRESETS = [
  'คีย์ตัวเลขผิด / ทศนิยมคลาดเคลื่อน',
  'ลืมนับสต็อกสำรองในตู้แช่ / หลังร้าน',
  'นับหน่วยผิด (เช่น แพ็ค / ถุง / กรัม)',
  'บันทึกยอดสลับรายการวัตถุดิบ',
];

export function DailyStockCount({
  ingredients,
  stockRecord,
  receivingRecords = [],
  department = 'Bar',
  onSubmit,
  onSubmitCorrectionRequest,
  pendingCorrectionCount = 0,
  onOpenCorrectionHistory,
  isReadOnly = false,
  branch,
}: DailyStockCountProps) {
  const currentBranch = branch || 'Rayong';
  const [selectedDate, setSelectedDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [draftUpdatedAt, setDraftUpdatedAt] = useState<string | null>(null);
  const [hasActiveDraft, setHasActiveDraft] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [listFilter, setListFilter] = useState<'all' | 'uncounted' | 'changed'>('all');

  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [anomalyAckChecked, setAnomalyAckChecked] = useState(false);
  const [inlineFeedback, setInlineFeedback] = useState<{
    type: 'error' | 'success' | 'info';
    message: string;
  } | null>(null);

  // Stock Correction Request modal state
  const [showCorrectionModal, setShowCorrectionModal] = useState(false);
  const [correctionItems, setCorrectionItems] = useState<StockCorrectionItem[]>([]);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionSearch, setCorrectionSearch] = useState('');
  const [isSubmittingCorrection, setIsSubmittingCorrection] = useState(false);

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const confirmCloseTimerRef = useRef<number | null>(null);
  const skipNextDraftSaveRef = useRef(true);

  const {
    isSaving: isSubmitting,
    justSaved: justSavedConfirm,
    runSave: runConfirmSave,
  } = useSaveState({ enableUnloadGuard: false });

  useEffect(() => {
    return () => {
      if (confirmCloseTimerRef.current !== null) {
        window.clearTimeout(confirmCloseTimerRef.current);
      }
    };
  }, []);

  const obsoleteMap = useObsoleteIngredients(currentBranch);
  const activeIngredients = useMemo(() => {
    return ingredients.filter((ing) => isIngredientActive(ing, obsoleteMap, currentBranch));
  }, [ingredients, obsoleteMap, currentBranch]);

  // Existing submitted counts on selectedDate
  const submittedCountsForDate = useMemo(() => {
    const map: Record<string, number> = {};
    activeIngredients.forEach((ing) => {
      const val = stockRecord[selectedDate]?.[ing.id];
      const remaining = typeof val === 'number' ? val : val?.remaining;
      if (remaining !== undefined && remaining !== null && !Number.isNaN(Number(remaining))) {
        map[ing.id] = Number(remaining);
      }
    });
    return map;
  }, [stockRecord, selectedDate, activeIngredients]);

  const existingSubmittedCount = Object.keys(submittedCountsForDate).length;

  // Initialize counts when date/branch/department changes, merging any unsaved localStorage draft
  useEffect(() => {
    skipNextDraftSaveRef.current = true;
    const baseCounts: Record<string, number> = { ...submittedCountsForDate };
    const draft = loadStockCountDraft(currentBranch, department, selectedDate);

    if (draft && Object.keys(draft.counts).length > 0) {
      const merged: Record<string, number> = { ...baseCounts, ...draft.counts };
      setCounts(merged);
      setHasActiveDraft(true);
      setDraftUpdatedAt(draft.updatedAt);
    } else {
      setCounts(baseCounts);
      setHasActiveDraft(false);
      setDraftUpdatedAt(null);
    }
    setInlineFeedback(null);
  }, [selectedDate, currentBranch, department, activeIngredients.length]);

  // Auto-save Draft whenever counts are modified by the user
  useEffect(() => {
    if (skipNextDraftSaveRef.current) {
      skipNextDraftSaveRef.current = false;
      return;
    }
    if (isReadOnly) return;

    const saved = saveStockCountDraft(currentBranch, department, selectedDate, counts);
    if (saved) {
      setHasActiveDraft(true);
      setDraftUpdatedAt(saved.updatedAt);
    } else {
      setHasActiveDraft(false);
      setDraftUpdatedAt(null);
    }
  }, [counts, currentBranch, department, selectedDate, isReadOnly]);

  const lastSubmittedDate = useMemo(() => {
    const dates = Object.keys(stockRecord).filter((dateKey) => {
      const recordsForDate = stockRecord[dateKey];
      return Object.keys(recordsForDate).some((ingId) =>
        activeIngredients.some((ing) => ing.id === ingId)
      );
    });
    if (dates.length === 0) return null;
    return dates.sort().reverse()[0];
  }, [stockRecord, activeIngredients]);

  // Live anomaly & summary analysis for review modal and toolbar
  const analysis = useMemo(() => {
    return analyzeStockCountAnomalies({
      ingredients: activeIngredients,
      counts,
      stockRecord,
      selectedDate,
      receivingRecords,
    });
  }, [activeIngredients, counts, stockRecord, selectedDate, receivingRecords]);

  const criticalAnomaliesCount = useMemo(
    () => analysis.anomalies.filter((a) => a.severity === 'critical').length,
    [analysis.anomalies]
  );

  // Filter ingredients for table display
  const filteredIngredients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeIngredients.filter((ing) => {
      if (q) {
        const match =
          ing.name.toLowerCase().includes(q) ||
          (ing.brand || '').toLowerCase().includes(q) ||
          (ing.category || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      if (listFilter === 'uncounted') {
        return counts[ing.id] === undefined || counts[ing.id] === null;
      }
      if (listFilter === 'changed') {
        const oldVal = submittedCountsForDate[ing.id];
        const newVal = counts[ing.id];
        return newVal !== undefined && newVal !== oldVal;
      }
      return true;
    });
  }, [activeIngredients, searchQuery, listFilter, counts, submittedCountsForDate]);

  const groupedIngredients = useMemo(() => {
    return filteredIngredients.reduce((acc, ing) => {
      if (!acc[ing.category]) acc[ing.category] = [];
      acc[ing.category].push(ing);
      return acc;
    }, {} as Record<string, Ingredient[]>);
  }, [filteredIngredients]);

  const handleClearDraftAndReset = () => {
    clearStockCountDraft(currentBranch, department, selectedDate);
    skipNextDraftSaveRef.current = true;
    setCounts({ ...submittedCountsForDate });
    setHasActiveDraft(false);
    setDraftUpdatedAt(null);
    setInlineFeedback({
      type: 'info',
      message:
        existingSubmittedCount > 0
          ? 'ล้างแบบร่างและรีเซ็ตกลับเป็นยอดที่ส่งล่าสุดแล้ว'
          : 'ล้างแบบร่างเรียบร้อยแล้ว',
    });
  };

  const handleClearAllInputs = () => {
    clearStockCountDraft(currentBranch, department, selectedDate);
    skipNextDraftSaveRef.current = true;
    setCounts({});
    setHasActiveDraft(false);
    setDraftUpdatedAt(null);
  };

  const handleSubmit = () => {
    if (Object.keys(counts).length === 0) {
      setInlineFeedback({
        type: 'error',
        message: 'กรุณากรอกข้อมูลยอดตรวจนับอย่างน้อย 1 รายการก่อนส่งรายงาน',
      });
      return;
    }
    setInlineFeedback(null);
    setAnomalyAckChecked(false);
    setShowConfirmModal(true);
  };

  const handleConfirmSubmit = async () => {
    await runConfirmSave(async () => {
      await onSubmit(selectedDate, counts);
      clearStockCountDraft(currentBranch, department, selectedDate);
      skipNextDraftSaveRef.current = true;
      setHasActiveDraft(false);
      setDraftUpdatedAt(null);
    });
    if (confirmCloseTimerRef.current !== null) {
      window.clearTimeout(confirmCloseTimerRef.current);
    }
    confirmCloseTimerRef.current = window.setTimeout(() => {
      setShowConfirmModal(false);
      setInlineFeedback({
        type: 'success',
        message: `ส่งรายงานตรวจนับประจำวันที่ ${selectedDate} เรียบร้อยแล้ว`,
      });
    }, 350);
  };

  const openCorrectionModalFromCurrent = () => {
    const changed = analysis.changedItems.map((ch) => ({
      ingredientId: ch.ingredient.id,
      ingredientName: ch.ingredient.name,
      unit: ch.ingredient.unit,
      currentVal: ch.oldVal,
      requestedVal: ch.newVal,
    }));
    setCorrectionItems(changed);
    setCorrectionReason('');
    setCorrectionSearch('');
    setShowConfirmModal(false);
    setShowCorrectionModal(true);
  };

  const addIngredientToCorrection = (ing: Ingredient) => {
    if (correctionItems.some((item) => item.ingredientId === ing.id)) return;
    const currentVal = submittedCountsForDate[ing.id] ?? null;
    const draftVal = counts[ing.id];
    setCorrectionItems((prev) => [
      ...prev,
      {
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        currentVal,
        requestedVal: draftVal !== undefined ? draftVal : currentVal ?? 0,
      },
    ]);
  };

  const handleSubmitCorrection = async () => {
    if (!onSubmitCorrectionRequest) return;
    if (correctionItems.length === 0) {
      setInlineFeedback({
        type: 'error',
        message: 'กรุณาเลือกวัตถุดิบที่ต้องการขอแก้ไขอย่างน้อย 1 รายการ',
      });
      return;
    }
    if (!correctionReason.trim()) {
      setInlineFeedback({
        type: 'error',
        message: 'กรุณาระบุเหตุผลในการขอแก้ยอดสต็อก',
      });
      return;
    }
    setIsSubmittingCorrection(true);
    try {
      const ok = await onSubmitCorrectionRequest({
        department,
        targetDate: selectedDate,
        reason: correctionReason.trim(),
        items: correctionItems,
      });
      if (ok) {
        clearStockCountDraft(currentBranch, department, selectedDate);
        setHasActiveDraft(false);
        setDraftUpdatedAt(null);
        setShowCorrectionModal(false);
        setInlineFeedback({
          type: 'success',
          message: `ส่งคำขอแก้ไขยอดสต็อกวันที่ ${selectedDate} จำนวน ${correctionItems.length} รายการ เพื่อรอผู้จัดการอนุมัติแล้ว`,
        });
      }
    } finally {
      setIsSubmittingCorrection(false);
    }
  };

  const addableCorrectionIngredients = useMemo(() => {
    const q = correctionSearch.trim().toLowerCase();
    return activeIngredients
      .filter((ing) => !correctionItems.some((ci) => ci.ingredientId === ing.id))
      .filter(
        (ing) =>
          !q ||
          ing.name.toLowerCase().includes(q) ||
          (ing.category || '').toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [activeIngredients, correctionItems, correctionSearch]);

  const uncountedCount = analysis.uncountedIngredients.length;
  const changedCount = analysis.changedItems.length;

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Top Toolbar */}
      <div className="bg-white p-4 rounded-xl shadow-xs border border-[#D4E4E3] space-y-3">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
          <div className="flex flex-col gap-1.5 w-full lg:w-auto">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-[#2D4A49] font-medium whitespace-nowrap text-[11px] md:text-[12px]">
                <CalendarIcon size={16} className="text-[#5A8A88]" />
                <span className="font-semibold">เลือกวันที่ตรวจนับ:</span>
              </div>
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="bg-white border border-[#D4E4E3] rounded-[8px] px-2.5 py-1 h-[38px] md:h-[32px] focus:outline-none focus:border-[#5A8A88] w-full sm:w-auto text-[11px] text-[#2D4A49] tabular-nums"
              />
              {existingSubmittedCount > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#16A34A] tabular-nums">
                  <CheckCircle2 size={13} />
                  วันที่นี้ส่งยอดไว้แล้ว {existingSubmittedCount} รายการ
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 flex-wrap text-[10px] md:text-[11px] text-[#6B8F8E] pl-0.5 tabular-nums">
              {lastSubmittedDate && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock size={12} className="text-[#6B8F8E]" />
                  ส่งล่าสุด: <strong className="text-[#2D4A49]">{lastSubmittedDate}</strong>
                </span>
              )}
              <span>·</span>
              <span>
                กรอกแล้ว <strong className="text-[#2D4A49]">{analysis.enteredCount}</strong> / {activeIngredients.length} รายการ
              </span>
              {analysis.anomalies.length > 0 && (
                <>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-[#D97706] font-semibold">
                    <AlertTriangle size={12} />
                    จุดควรตรวจทาน {analysis.anomalies.length} รายการ
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap justify-start lg:justify-end">
            {onOpenCorrectionHistory && (
              <button
                type="button"
                onClick={onOpenCorrectionHistory}
                className="flex items-center justify-center gap-1.5 bg-white text-[#2D4A49] px-3 h-[38px] md:h-[32px] rounded-[8px] text-[11px] font-medium hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer whitespace-nowrap"
              >
                <ClipboardCheck size={13} className="text-[#5A8A88]" />
                <span>ติดตามคำขอแก้ยอด</span>
                {pendingCorrectionCount > 0 && (
                  <span className="font-bold text-[#D97706] tabular-nums">
                    ({pendingCorrectionCount})
                  </span>
                )}
              </button>
            )}

            {!isReadOnly && existingSubmittedCount > 0 && onSubmitCorrectionRequest && (
              <button
                type="button"
                onClick={openCorrectionModalFromCurrent}
                className="flex items-center justify-center gap-1.5 bg-[#FFFBEB] text-[#B45309] px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[11px] font-semibold hover:bg-[#FEF3C7] transition-colors border border-[#FDE68A] cursor-pointer whitespace-nowrap"
              >
                <FileEdit size={13} />
                <span>ขอแก้ยอดที่ส่งแล้ว</span>
              </button>
            )}

            {!isReadOnly && (
              <>
                <button
                  type="button"
                  onClick={handleClearAllInputs}
                  className="flex items-center justify-center gap-1.5 bg-[#F0F5F4] text-[#2D4A49] px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[11px] font-semibold hover:bg-[#E8F3F2] transition-colors border border-[#D4E4E3] cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw size={13} className="text-[#5A8A88]" />
                  <span>ล้างข้อมูล</span>
                </button>
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#2D4A49] text-white px-4 min-h-[40px] md:min-h-0 md:h-[32px] rounded-[8px] text-[12px] md:text-[11px] font-semibold hover:bg-[#203635] transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <Send size={14} />
                  <span>{isSubmitting ? 'กำลังส่ง...' : 'ตรวจสอบและส่งรายงาน'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Draft status + Quick search & progress filter row */}
        <div className="pt-2.5 border-t border-[#F0F5F4] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 sm:w-[220px]">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#A8BCBB]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อวัตถุดิบ / หมวดหมู่..."
                className="w-full h-[34px] md:h-[30px] pl-8 pr-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] placeholder:text-[#6B8F8E] focus:outline-none focus:border-[#5A8A88]"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-[#F0F5F4] rounded-lg border border-[#D4E4E3]/70">
              <button
                type="button"
                onClick={() => setListFilter('all')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                  listFilter === 'all'
                    ? 'bg-white text-[#2D4A49] shadow-2xs font-semibold'
                    : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                )}
              >
                ทั้งหมด ({activeIngredients.length})
              </button>
              <button
                type="button"
                onClick={() => setListFilter('uncounted')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums',
                  listFilter === 'uncounted'
                    ? 'bg-white text-[#2D4A49] shadow-2xs font-semibold'
                    : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                )}
              >
                ยังไม่กรอก ({uncountedCount})
              </button>
              <button
                type="button"
                onClick={() => setListFilter('changed')}
                className={cn(
                  'px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums',
                  listFilter === 'changed'
                    ? 'bg-white text-[#2D4A49] shadow-2xs font-semibold'
                    : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                )}
              >
                ยอดเปลี่ยน ({changedCount})
              </button>
            </div>
          </div>

          {hasActiveDraft && (
            <div className="flex items-center justify-between sm:justify-end gap-2.5 text-[10.5px] text-[#5A8A88] bg-[#F0F5F4] px-2.5 py-1 rounded-lg border border-[#D4E4E3]">
              <span className="inline-flex items-center gap-1.5 font-medium tabular-nums">
                <Save size={12} />
                บันทึกร่างอัตโนมัติ
                {draftUpdatedAt ? ` (${format(new Date(draftUpdatedAt), 'HH:mm:ss')})` : ''}
              </span>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={handleClearDraftAndReset}
                  className="inline-flex items-center gap-1 text-[#DC2626] hover:underline font-medium cursor-pointer"
                >
                  <Trash2 size={11} />
                  ลบร่าง
                </button>
              )}
            </div>
          )}
        </div>

        {/* Inline Feedback Banner (replaces window.alert) */}
        {inlineFeedback && (
          <div
            className={cn(
              'flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-[11px] font-medium',
              inlineFeedback.type === 'error' && 'bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]',
              inlineFeedback.type === 'success' && 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]',
              inlineFeedback.type === 'info' && 'bg-[#F0F5F4] border-[#D4E4E3] text-[#2D4A49]'
            )}
          >
            <div className="flex items-center gap-2">
              {inlineFeedback.type === 'error' ? (
                <AlertTriangle size={14} className="shrink-0" />
              ) : (
                <CheckCircle2 size={14} className="shrink-0" />
              )}
              <span>{inlineFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setInlineFeedback(null)}
              className="p-0.5 hover:opacity-70 cursor-pointer"
              aria-label="ปิดข้อความแจ้งเตือน"
            >
              <X size={13} />
            </button>
          </div>
        )}
      </div>

      {/* Main Daily Count Table */}
      <div className="border border-[#D4E4E3] rounded-xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] bg-white overflow-hidden">
        <div className="isolate overflow-auto overscroll-none max-h-[58dvh] md:max-h-[560px] scrollbar-thin">
          <table className="w-full min-w-max border-collapse relative">
            <thead className="sticky top-0 z-40 shadow-sm">
              <tr className="bg-[#2D4A49] text-white border-b border-[#1E3A39] text-[10px] md:text-[11px] font-semibold tracking-wide">
                <th className="sticky left-0 z-50 px-2 py-2.5 text-center font-semibold tracking-wide w-[45px] min-w-[45px] max-w-[45px] bg-[#2D4A49] border-r border-[#3D6B69]">รูป</th>
                <th className="sticky left-[45px] z-50 px-3 py-2.5 text-left font-semibold tracking-wide w-[170px] min-w-[170px] max-w-[170px] bg-[#2D4A49] border-r border-[#3D6B69] shadow-[2px_0_6px_-1px_rgba(0,0,0,0.2)]">รายการสินค้า</th>
                <th className="hidden md:table-cell px-2 py-2.5 text-left font-semibold tracking-wide w-[100px] min-w-[100px] max-w-[100px] bg-[#2D4A49] border-r border-[#3D6B69]">ยี่ห้อ</th>
                <th className="hidden md:table-cell px-2 py-2.5 text-left font-semibold tracking-wide w-[100px] min-w-[100px] max-w-[100px] bg-[#2D4A49] border-r border-[#3D6B69]">ขนาด/หน่วย</th>
                <th className="px-2 py-2.5 text-center font-semibold tracking-wide text-[9.5px] md:text-[10.5px] w-[85px] min-w-[85px] max-w-[85px] bg-[#2D4A49] border-r border-[#3D6B69] leading-tight">คงเหลือ<br />ขั้นต่ำ</th>
                <th className="px-3 py-2.5 text-center font-semibold tracking-wide w-[140px] min-w-[140px] max-w-[140px] bg-[#3D6B69] text-white">
                  ยอดตรวจนับ
                </th>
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
                    <tr className="bg-[#F0F5F4] border-y border-[#D4E4E3]">
                      <td colSpan={6} className="p-0">
                        <div className="sticky left-0 w-fit p-2.5 pl-4 font-semibold text-[9.5px] md:text-[10.5px] text-[#5A8A88] flex items-center gap-2 bg-[#F0F5F4] z-20">
                          {category}
                        </div>
                      </td>
                    </tr>
                    {items.map((item, index) => {
                      const currentValue = counts[item.id];
                      const isLowStock = isStockCellAlert(item, currentValue);
                      const rowAnomaly = analysis.anomalies.find((a) => a.ingredientId === item.id);

                      return (
                        <tr
                          key={item.id}
                          className={cn(
                            'group transition-colors border-b border-[#D4E4E3] hover:bg-[#F4F9F8]',
                            index % 2 === 0 ? 'bg-white' : 'bg-[#F8FAFA]'
                          )}
                        >
                          <td className="sticky left-0 z-20 p-1 w-[45px] min-w-[45px] max-w-[45px] border-r border-[#D4E4E3] font-medium text-[#2D4A49] text-center bg-inherit">
                            <div className="w-[30px] h-[30px] rounded-lg overflow-hidden bg-[#F0F5F4] mx-auto flex items-center justify-center border border-[#D4E4E3]">
                              {item.image ? (
                                <img
                                  src={item.image}
                                  alt={item.name}
                                  className="w-full h-full object-cover cursor-pointer hover:opacity-80 transition-opacity flex-shrink-0"
                                  referrerPolicy="no-referrer"
                                  onClick={() => setSelectedImage(item.image!)}
                                />
                              ) : (
                                <ShoppingCart size={14} className="text-[#A8BCBB]" />
                              )}
                            </div>
                          </td>
                          <td className="sticky left-[45px] z-20 px-2.5 py-2 w-[170px] min-w-[170px] max-w-[170px] border-r border-[#D4E4E3] font-medium text-[#2D4A49] bg-inherit shadow-[2px_0_6px_-1px_rgba(90,138,136,0.06)]">
                            <div className="truncate text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49]" title={item.name}>
                              {item.name}
                            </div>
                            <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] truncate md:hidden mt-0.5">
                              {item.brand ? <span>{item.brand} · </span> : null}
                              <span>{item.sizePerUnit || item.unit}</span>
                            </div>
                          </td>
                          <td className="hidden md:table-cell px-2 py-2 w-[100px] min-w-[100px] max-w-[100px] border-r border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#6B8F8E] bg-inherit">
                            <div className="bg-[#F0F5F4] px-1.5 py-0.5 rounded text-[9.5px] md:text-[10.5px] inline-block text-[#6B8F8E] font-normal truncate max-w-full border border-[#D4E4E3]" title={item.brand || '-'}>
                              {item.brand || '-'}
                            </div>
                          </td>
                          <td className="hidden md:table-cell px-2 py-2 w-[100px] min-w-[100px] max-w-[100px] border-r border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums bg-inherit truncate" title={item.sizePerUnit || '-'}>
                            {item.sizePerUnit || '-'}
                          </td>
                          <td className="px-2 py-2 w-[85px] min-w-[85px] max-w-[85px] border-r border-[#D4E4E3] tabular-nums text-[9.5px] md:text-[10.5px] text-center bg-inherit text-[#5A8A88] font-medium">
                            {item.minStock} {item.unit}
                          </td>
                          <td className="p-1.5 w-[140px] min-w-[140px] max-w-[140px] border-r border-[#D4E4E3] text-center bg-[#E8F3F2]/30">
                            <div className="relative flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                className={cn(
                                  'w-full h-[30px] md:h-[28px] text-center focus:outline-none text-[10.5px] font-medium rounded-[7px] border-2 bg-white transition-all disabled:opacity-50 disabled:bg-[#F0F5F4] disabled:cursor-not-allowed tabular-nums',
                                  rowAnomaly
                                    ? 'border-[#F59E0B] bg-[#FFFBEB] text-[#B45309] font-bold focus:border-[#D97706]'
                                    : isLowStock
                                    ? 'border-[#FECACA] bg-[#FEE2E2] text-[#EF4444] font-bold shadow-xs focus:border-[#EF4444] focus:ring-2 focus:ring-[#EF4444]/20'
                                    : 'border-[#D4E4E3] text-[#2D4A49] font-medium focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 shadow-xs'
                                )}
                                placeholder="0"
                                value={currentValue ?? ''}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const val = raw === '' ? undefined : Math.max(0, Number(raw));
                                  setCounts((prev) => {
                                    if (val === undefined || Number.isNaN(val)) {
                                      const { [item.id]: _, ...rest } = prev;
                                      return rest;
                                    }
                                    return { ...prev, [item.id]: val };
                                  });
                                }}
                                disabled={isReadOnly}
                              />
                              {rowAnomaly && (
                                <span
                                  className="shrink-0 text-[#D97706]"
                                  title={rowAnomaly.message}
                                >
                                  <AlertTriangle size={14} />
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </React.Fragment>
                ))}
              {filteredIngredients.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-[#6B8F8E]">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <ShoppingCart size={28} className="text-[#A8BCBB]" />
                      <p className="text-[11px] font-semibold text-[#2D4A49]">
                        {ingredients.length === 0 ? 'ยังไม่มีรายการสินค้า' : 'ไม่พบรายการตามตัวกรองที่เลือก'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Image Preview Modal */}
      {selectedImage && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="relative max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-[#D4E4E3]">
            <button
              type="button"
              onClick={() => setSelectedImage(null)}
              className="absolute top-3 right-3 p-2 bg-[#2D4A49]/80 hover:bg-[#2D4A49] text-white rounded-full transition-colors z-10 cursor-pointer"
              title="Close"
            >
              <X size={20} />
            </button>
            <img
              src={selectedImage}
              alt="Enlarged ingredient"
              className="w-full h-full object-contain max-h-[85vh]"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}

      {/* Pre-Submit Review & Anomaly Warning Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#D4E4E3] bg-[#F0F5F4]/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    'w-10 h-10 rounded-xl flex items-center justify-center border shrink-0',
                    analysis.anomalies.length > 0
                      ? 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]'
                      : 'bg-[#E8F3F2] text-[#5A8A88] border-[#B8D4D2]'
                  )}
                >
                  {analysis.anomalies.length > 0 ? <AlertTriangle size={20} /> : <Send size={18} />}
                </div>
                <div>
                  <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                    ตรวจสอบความถูกต้องก่อนส่งรายงาน ({department})
                  </h3>
                  <p className="text-[11px] text-[#6B8F8E] tabular-nums">
                    ประจำวันที่ {format(new Date(selectedDate + 'T00:00:00'), 'dd/MM/yyyy')} · กรอกแล้ว {analysis.enteredCount}/{activeIngredients.length} รายการ · เปลี่ยนแปลง {analysis.changedItems.length} รายการ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
                className="p-1.5 rounded-lg text-[#6B8F8E] hover:bg-[#E8F3F2] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Uncounted items notice */}
              {uncountedCount > 0 && (
                <div className="p-3 rounded-xl bg-[#F8FAFA] border border-[#D4E4E3] flex items-center justify-between gap-3 text-[11px]">
                  <span className="text-[#4A6B6A] tabular-nums">
                    ยังมีรายการที่ไม่ได้กรอกตัวเลข <strong className="text-[#2D4A49]">{uncountedCount} รายการ</strong> (ระบบจะไม่เขียนทับช่องที่ไม่ได้กรอก)
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowConfirmModal(false);
                      setListFilter('uncounted');
                    }}
                    className="text-[#5A8A88] font-semibold hover:underline shrink-0 cursor-pointer"
                  >
                    กลับไปกรอกเพิ่ม
                  </button>
                </div>
              )}

              {/* Anomalies Panel with live inline fix inputs */}
              {analysis.anomalies.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-[12px] font-bold text-[#B45309] flex items-center gap-1.5">
                      <AlertTriangle size={15} />
                      พบตัวเลขที่อาจผิดปกติ ({analysis.anomalies.length} รายการ) — แก้ไขได้ทันทีด้านล่าง
                    </h4>
                  </div>

                  <div className="divide-y divide-[#FDE68A]/70 border border-[#FDE68A] rounded-xl bg-[#FFFDF5] overflow-hidden">
                    {analysis.anomalies.map((anom) => (
                      <div
                        key={anom.ingredientId}
                        className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[12px] font-semibold text-[#2D4A49]">
                              {anom.ingredientName}
                            </span>
                            <span
                              className={cn(
                                'text-[10px] font-bold',
                                anom.severity === 'critical' ? 'text-[#DC2626]' : 'text-[#D97706]'
                              )}
                            >
                              {anom.severity === 'critical' ? '· ผิดปกติมาก' : '· ควรตรวจสอบ'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#78350F] tabular-nums">{anom.message}</p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10.5px] text-[#6B8F8E] tabular-nums">แก้ยอด:</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={counts[anom.ingredientId] ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const val = raw === '' ? undefined : Math.max(0, Number(raw));
                              setCounts((prev) => {
                                if (val === undefined || Number.isNaN(val)) {
                                  const { [anom.ingredientId]: _, ...rest } = prev;
                                  return rest;
                                }
                                return { ...prev, [anom.ingredientId]: val };
                              });
                            }}
                            className="w-[84px] h-[34px] text-center rounded-lg border border-[#F59E0B] bg-white text-[12px] font-bold text-[#2D4A49] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#F59E0B]/30"
                          />
                          <span className="text-[11px] text-[#6B8F8E] w-[36px] truncate">
                            {anom.unit}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center gap-2.5 text-[11.5px] text-[#047857] font-medium">
                  <CheckCircle2 size={16} className="shrink-0" />
                  <span>ไม่พบตัวเลขผิดปกติ ยอดตรวจนับสอดคล้องกับการรับเข้าและวันก่อนหน้า</span>
                </div>
              )}

              {/* Changed Items Summary */}
              {analysis.changedItems.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11.5px] font-semibold text-[#2D4A49] tabular-nums">
                    สรุปรายการที่จะบันทึก/เปลี่ยนแปลง ({analysis.changedItems.length} รายการ)
                  </h4>
                  <div className="max-h-[190px] overflow-y-auto border border-[#D4E4E3] rounded-xl divide-y divide-[#F0F5F4]">
                    {analysis.changedItems.map((ch) => (
                      <div
                        key={ch.ingredient.id}
                        className="px-3 py-2 flex items-center justify-between gap-3 text-[11px]"
                      >
                        <span className="font-medium text-[#2D4A49] truncate">
                          {ch.ingredient.name}
                        </span>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-[#A8BCBB]">
                            {ch.oldVal !== null ? ch.oldVal : ch.prevVal !== null ? `เดิม ${ch.prevVal}` : '-'}
                          </span>
                          <span className="text-[#6B8F8E]">➔</span>
                          <span className="font-bold text-[#2D4A49]">
                            {ch.newVal} {ch.ingredient.unit}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Acknowledge checkbox when critical anomalies exist */}
              {criticalAnomaliesCount > 0 && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={anomalyAckChecked}
                    onChange={(e) => setAnomalyAckChecked(e.target.checked)}
                    className="mt-0.5 rounded border-[#EF4444] text-[#DC2626] focus:ring-[#EF4444]"
                  />
                  <span className="text-[11px] font-medium text-[#991B1B] leading-snug">
                    ฉันได้ตรวจสอบรายการที่แจ้งเตือนตัวเลขผิดปกติแล้ว และยืนยันว่านับสต็อกตรงตามความจริง
                  </span>
                </label>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-[#D4E4E3] bg-[#F8FAFA] flex items-center justify-between gap-2.5 flex-wrap">
              <div>
                {existingSubmittedCount > 0 &&
                  analysis.changedItems.length > 0 &&
                  onSubmitCorrectionRequest && (
                    <button
                      type="button"
                      onClick={openCorrectionModalFromCurrent}
                      className="inline-flex items-center gap-1.5 px-3 h-[36px] md:h-[32px] rounded-[8px] text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] transition-colors cursor-pointer"
                    >
                      <FileEdit size={13} />
                      ส่งเป็นคำขอแก้ยอด (รออนุมัติ)
                    </button>
                  )}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  disabled={isSubmitting}
                  className="h-[36px] md:h-[32px] px-4 rounded-[8px] text-[11px] font-medium text-[#6B8F8E] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer disabled:opacity-50"
                >
                  กลับไปแก้ไข
                </button>
                <SaveButton
                  label="ยืนยันส่งรายงาน"
                  isSaving={isSubmitting}
                  isDirty={true}
                  justSaved={justSavedConfirm}
                  disabled={criticalAnomaliesCount > 0 && !anomalyAckChecked}
                  onClick={handleConfirmSubmit}
                  className="justify-center"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Stock Correction Request Modal */}
      {showCorrectionModal && onSubmitCorrectionRequest && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200">
            <div className="px-5 py-4 border-b border-[#D4E4E3] bg-[#F0F5F4]/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#FFFBEB] text-[#D97706] border border-[#FDE68A] flex items-center justify-center shrink-0">
                  <FileEdit size={18} />
                </div>
                <div>
                  <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                    ส่งคำขอแก้ไขยอดสต็อกที่ส่งแล้ว ({department})
                  </h3>
                  <p className="text-[11px] text-[#6B8F8E] tabular-nums">
                    วันที่ต้องการแก้ไข: {selectedDate} · คำขอจะถูกส่งให้ผู้จัดการ / Admin อนุมัติก่อนอัปเดตตารางหลัก
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCorrectionModal(false)}
                className="p-1.5 rounded-lg text-[#6B8F8E] hover:bg-[#E8F3F2] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {/* Add ingredient picker */}
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-[#2D4A49] block">
                  เพิ่มรายการวัตถุดิบที่ต้องการขอแก้ไข
                </label>
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A8BCBB]" />
                  <input
                    type="text"
                    value={correctionSearch}
                    onChange={(e) => setCorrectionSearch(e.target.value)}
                    placeholder="พิมพ์ชื่อวัตถุดิบเพื่อเพิ่มในคำขอ..."
                    className="w-full h-[36px] pl-8 pr-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                  />
                </div>
                {(correctionSearch.trim() !== '' || correctionItems.length === 0) && (
                  <div className="flex flex-wrap gap-1.5 max-h-[96px] overflow-y-auto pt-1">
                    {addableCorrectionIngredients.map((ing) => (
                      <button
                        key={ing.id}
                        type="button"
                        onClick={() => addIngredientToCorrection(ing)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[10.5px] font-medium text-[#2D4A49] cursor-pointer"
                      >
                        <Plus size={11} className="text-[#5A8A88]" />
                        <span>{ing.name}</span>
                        <span className="text-[#6B8F8E] tabular-nums">
                          ({submittedCountsForDate[ing.id] ?? '-'} {ing.unit})
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Selected correction items */}
              <div className="space-y-2">
                <h4 className="text-[11px] font-semibold text-[#2D4A49] tabular-nums">
                  รายการในคำขอแก้ไข ({correctionItems.length} รายการ)
                </h4>
                {correctionItems.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-[#D4E4E3] text-center text-[11px] text-[#6B8F8E]">
                    ยังไม่มีรายการ — เลือกวัตถุดิบด้านบนหรือแก้ไขตัวเลขในตารางแล้วกดขอแก้ไข
                  </div>
                ) : (
                  <div className="border border-[#D4E4E3] rounded-xl divide-y divide-[#F0F5F4]">
                    {correctionItems.map((item) => (
                      <div
                        key={item.ingredientId}
                        className="p-3 flex items-center justify-between gap-3 flex-wrap"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-semibold text-[#2D4A49] truncate">
                            {item.ingredientName}
                          </div>
                          <div className="text-[10.5px] text-[#6B8F8E] tabular-nums">
                            ยอดปัจจุบันในระบบ: {item.currentVal !== null ? `${item.currentVal} ${item.unit}` : 'ยังไม่เคยบันทึก'}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[10.5px] text-[#6B8F8E]">ขอแก้เป็น:</span>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={item.requestedVal}
                            onChange={(e) => {
                              const nextVal = Math.max(0, Number(e.target.value) || 0);
                              setCorrectionItems((prev) =>
                                prev.map((ci) =>
                                  ci.ingredientId === item.ingredientId
                                    ? { ...ci, requestedVal: nextVal }
                                    : ci
                                )
                              );
                            }}
                            className="w-[84px] h-[34px] text-center rounded-lg border border-[#5A8A88] bg-white text-[12px] font-bold text-[#2D4A49] tabular-nums focus:outline-none"
                          />
                          <span className="text-[11px] text-[#6B8F8E] w-[36px] truncate">
                            {item.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCorrectionItems((prev) =>
                                prev.filter((ci) => ci.ingredientId !== item.ingredientId)
                              )
                            }
                            className="p-1.5 text-[#A8BCBB] hover:text-[#DC2626] rounded cursor-pointer"
                            title="ลบรายการ"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Reason presets + textarea */}
              <div className="space-y-2">
                <label className="text-[11px] font-semibold text-[#2D4A49] block">
                  เหตุผลที่ขอแก้ไขยอด <span className="text-[#DC2626]">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CORRECTION_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCorrectionReason(preset)}
                      className={cn(
                        'px-2.5 py-1 rounded-lg border text-[10.5px] transition-colors cursor-pointer',
                        correctionReason === preset
                          ? 'bg-[#E8F3F2] border-[#5A8A88] text-[#2D4A49] font-semibold'
                          : 'bg-[#F8FAFA] border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49]'
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={2}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="ระบุรายละเอียดเพิ่มเติม เช่น นับสลับระหว่างนมโอ๊ตกับนมอัลมอนด์..."
                  className="w-full p-2.5 rounded-xl border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4E4E3] bg-[#F8FAFA] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCorrectionModal(false)}
                className="h-[36px] md:h-[32px] px-4 rounded-[8px] text-[11px] font-medium text-[#6B8F8E] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSubmittingCorrection || correctionItems.length === 0 || !correctionReason.trim()}
                onClick={handleSubmitCorrection}
                className="h-[36px] md:h-[32px] px-4 rounded-[8px] text-[11px] font-semibold text-white bg-[#2D4A49] hover:bg-[#203635] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer inline-flex items-center gap-1.5"
              >
                <Send size={13} />
                {isSubmittingCorrection ? 'กำลังส่งคำขอ...' : 'ส่งคำขออนุมัติแก้ยอด'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
