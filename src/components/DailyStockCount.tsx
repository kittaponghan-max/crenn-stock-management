import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Ingredient, StockRecord, CATEGORIES } from '../types';
import { format } from 'date-fns';
import { ShoppingCart, Send, Calendar as CalendarIcon, RotateCcw, Clock, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useObsoleteIngredients, isIngredientActive } from '../utils/obsoleteIngredients';
import { isStockCellAlert } from '../utils/stockStatus';
import { SaveButton, useSaveState } from './ui';

interface DailyStockCountProps {
  ingredients: Ingredient[];
  stockRecord: StockRecord;
  onSubmit: (dateKey: string, counts: Record<string, number>) => Promise<void> | void;
  isReadOnly?: boolean;
  branch?: string;
}

export function DailyStockCount({ ingredients, stockRecord, onSubmit, isReadOnly = false, branch }: DailyStockCountProps) {
  const currentBranch = branch || 'Rayong';
  const [selectedDate, setSelectedDate] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const confirmCloseTimerRef = useRef<number | null>(null);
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
    return ingredients.filter(ing => isIngredientActive(ing, obsoleteMap, currentBranch));
  }, [ingredients, obsoleteMap, currentBranch]);

  // Initialize counts when date changes, but not automatically when stockRecord changes
  useEffect(() => {
    const dateKey = selectedDate;
    const newCounts: Record<string, number> = {};
    activeIngredients.forEach(ing => {
      const val = stockRecord[dateKey]?.[ing.id];
      const remaining = typeof val === 'number' ? val : val?.remaining;
      if (remaining !== undefined && remaining !== null) {
        newCounts[ing.id] = remaining;
      }
    });
    setCounts(newCounts);
  }, [selectedDate, activeIngredients]); // Removed stockRecord to prevent auto-fill after submit

  const lastSubmittedDate = useMemo(() => {
    const dates = Object.keys(stockRecord).filter(dateKey => {
      const recordsForDate = stockRecord[dateKey];
      return Object.keys(recordsForDate).some(ingId => activeIngredients.some(ing => ing.id === ingId));
    });
    if (dates.length === 0) return null;
    return dates.sort().reverse()[0];
  }, [stockRecord, activeIngredients]);

  const groupedIngredients = useMemo(() => {
    return activeIngredients.reduce((acc, ing) => {
      if (!acc[ing.category]) acc[ing.category] = [];
      acc[ing.category].push(ing);
      return acc;
    }, {} as Record<string, Ingredient[]>);
  }, [activeIngredients]);

  const handleSubmit = () => {
    if (Object.keys(counts).length === 0) {
      alert('กรุณากรอกข้อมูลอย่างน้อย 1 รายการ');
      return;
    }
    
    setShowConfirmModal(true);
  };

  const handleConfirmSubmit = async () => {
    await runConfirmSave(async () => {
      await onSubmit(selectedDate, counts);
      setCounts({}); // Clear the count data for the next entry
    });
    if (confirmCloseTimerRef.current !== null) {
      window.clearTimeout(confirmCloseTimerRef.current);
    }
    confirmCloseTimerRef.current = window.setTimeout(() => {
      setShowConfirmModal(false);
    }, 350);
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-white p-4 rounded-xl shadow-xs border border-[#D4E4E3] gap-4">
        <div className="flex flex-col gap-2 w-full sm:w-auto">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-[#2D4A49] font-medium whitespace-nowrap text-[10px] md:text-[11px]">
              <CalendarIcon size={16} className="text-[#5A8A88]" />
              <span className="font-semibold text-[10px] md:text-[11px]">เลือกวันที่ตรวจนับ:</span>
            </div>
            <input 
              type="date" 
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="bg-white border border-[#D4E4E3] rounded-[8px] px-2.5 py-1 h-[38px] md:h-[32px] focus:outline-none focus:border-[#5A8A88] w-full sm:w-auto text-[10px] md:text-[11px] text-[#2D4A49] tabular-nums"
            />
          </div>
          {lastSubmittedDate && (
            <div className="flex items-center gap-1.5 text-[10px] md:text-[11px] text-[#6B8F8E] font-medium pl-1 tabular-nums">
              <Clock size={13} className="text-[#6B8F8E]" />
              <span>Last Submitted Date: <span className="text-[#2D4A49] font-semibold text-[10px] md:text-[11px] tabular-nums">{lastSubmittedDate}</span></span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {!isReadOnly && (
            <>
              <button
                onClick={() => setCounts({})}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#F0F5F4] text-[#2D4A49] px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[10px] md:text-[11px] font-[600] hover:bg-[#E8F3F2] transition-colors border border-[#D4E4E3] cursor-pointer whitespace-nowrap"
              >
                <RotateCcw size={13} className="text-[#5A8A88]" />
                ล้างข้อมูล
              </button>
              <button
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#2D4A49] text-white px-4 min-h-[44px] md:min-h-0 md:h-[32px] rounded-[8px] text-[12px] md:text-[11px] font-[600] hover:bg-[#203635] transition-colors shadow-xs disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                <Send size={14} />
                {isSubmitting ? 'กำลังส่ง...' : 'ส่งรายงาน'}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="border border-[#D4E4E3] rounded-xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] bg-white overflow-hidden">
        <div className="isolate overflow-auto overscroll-none max-h-[58dvh] md:max-h-[560px] scrollbar-thin">
        <table className="w-full min-w-max border-collapse relative">
          <thead className="sticky top-0 z-40 shadow-sm">
            <tr className="bg-[#2D4A49] text-white border-b border-[#1E3A39] text-[10px] md:text-[11px] font-semibold tracking-wide">
              <th className="sticky left-0 z-50 px-2 py-2.5 text-center font-semibold tracking-wide w-[45px] min-w-[45px] max-w-[45px] bg-[#2D4A49] border-r border-[#3D6B69]">รูป</th>
              <th className="sticky left-[45px] z-50 px-3 py-2.5 text-left font-semibold tracking-wide w-[170px] min-w-[170px] max-w-[170px] bg-[#2D4A49] border-r border-[#3D6B69] shadow-[2px_0_6px_-1px_rgba(0,0,0,0.2)]">รายการสินค้า</th>
              <th className="hidden md:table-cell px-2 py-2.5 text-left font-semibold tracking-wide w-[100px] min-w-[100px] max-w-[100px] bg-[#2D4A49] border-r border-[#3D6B69]">ยี่ห้อ</th>
              <th className="hidden md:table-cell px-2 py-2.5 text-left font-semibold tracking-wide w-[100px] min-w-[100px] max-w-[100px] bg-[#2D4A49] border-r border-[#3D6B69]">ขนาด/หน่วย</th>
              <th className="px-2 py-2.5 text-center font-semibold tracking-wide text-[9.5px] md:text-[10.5px] w-[85px] min-w-[85px] max-w-[85px] bg-[#2D4A49] border-r border-[#3D6B69] leading-tight">คงเหลือ<br/>ขั้นต่ำ</th>
              <th className="px-3 py-2.5 text-center font-semibold tracking-wide w-[120px] min-w-[120px] max-w-[120px] bg-[#3D6B69] text-white">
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
                    <div className="sticky left-0 w-fit p-2.5 pl-4 font-semibold text-[9.5px] md:text-[10.5px] text-[#5A8A88] flex items-center gap-2 bg-[#F0F5F4] z-20 border-l-[3px] border-[#5A8A88]">
                      <span className="w-2 h-2 rounded-full bg-[#5A8A88]"></span>
                      {category}
                    </div>
                  </td>
                </tr>
                {items.map((item, index) => {
                  const currentValue = counts[item.id];
                  const isLowStock = isStockCellAlert(item, currentValue);

                  return (
                    <tr key={item.id} className={cn(
                      "group transition-colors border-b border-[#D4E4E3] hover:bg-[#F4F9F8]",
                      index % 2 === 0 ? "bg-white" : "bg-[#F8FAFA]"
                    )}>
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
                        <div className="truncate text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49]" title={item.name}>{item.name}</div>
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
                      <td className="px-2 py-2 w-[85px] min-w-[85px] max-w-[85px] border-r border-[#D4E4E3] tabular-nums text-[9.5px] md:text-[10.5px] text-center bg-inherit">
                        <span className="bg-[#E8F3F2] text-[#5A8A88] px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold border border-[#B8D4D2] tabular-nums whitespace-nowrap">
                          {item.minStock} {item.unit}
                        </span>
                      </td>
                      <td className="p-1.5 w-[120px] min-w-[120px] max-w-[120px] border-r border-[#D4E4E3] text-center bg-[#E8F3F2]/30">
                        <div className="relative flex items-center justify-center">
                          <input
                            type="number"
                            min="0"
                            className={cn(
                              "w-full h-[26px] md:h-[28px] text-center focus:outline-none text-[9.5px] md:text-[10.5px] font-medium rounded-[7px] border-2 bg-white transition-all disabled:opacity-50 disabled:bg-[#F0F5F4] disabled:cursor-not-allowed tabular-nums",
                              isLowStock
                                ? "border-[#FECACA] bg-[#FEE2E2] text-[#EF4444] font-bold shadow-xs focus:border-[#EF4444] focus:ring-2 focus:ring-[#EF4444]/20"
                                : "border-[#D4E4E3] text-[#2D4A49] font-medium focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/20 shadow-xs"
                            )}
                            placeholder="0"
                            value={currentValue ?? ''}
                            onChange={(e) => {
                              const val = e.target.value === '' ? undefined : Number(e.target.value);
                              setCounts(prev => {
                                if (val === undefined) {
                                  const { [item.id]: _, ...rest } = prev;
                                  return rest;
                                }
                                return { ...prev, [item.id]: val };
                              });
                            }}
                            disabled={isReadOnly}
                          />
                          {isLowStock && (
                            <div className="absolute top-1/2 -translate-y-1/2 right-2.5 text-[#EF4444] pointer-events-none" title="ต่ำกว่ายอดคงเหลือขั้นต่ำ">
                              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </React.Fragment>
            ))}
            {ingredients.length === 0 && (
              <tr>
                <td colSpan={6} className="p-12 text-center text-[#6B8F8E]">
                  <div className="flex flex-col items-center justify-center gap-3">
                    <div className="w-16 h-16 bg-[#F0F5F4] rounded-full flex items-center justify-center border border-[#D4E4E3]">
                      <ShoppingCart size={32} className="text-[#A8BCBB]" />
                    </div>
                    <p className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">ยังไม่มีรายการสินค้า</p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>

      {selectedImage && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div 
            className="relative max-w-3xl max-h-[90vh] bg-white rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200 border border-[#D4E4E3]"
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
              alt="Enlarged ingredient" 
              className="w-full h-full object-contain max-h-[85vh]"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>
      )}

      {showConfirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center transform transition-all animate-in zoom-in-95 duration-200 border border-[#D4E4E3]">
            <div className="w-16 h-16 bg-[#E8F3F2] text-[#5A8A88] rounded-full flex items-center justify-center mx-auto mb-4 border border-[#B8D4D2]">
              <Send size={32} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-2">ยืนยันการส่งรายงาน</h3>
            <p className="text-[#6B8F8E] text-[11px] md:text-[12px] mb-6">
              คุณแน่ใจหรือไม่ว่าต้องการส่งรายงานตรวจนับสต็อกประจำวันที่ <span className="font-bold text-[#2D4A49] tabular-nums">{format(new Date(selectedDate + 'T00:00:00'), 'dd/MM/yyyy')}</span>?
            </p>
            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
                className="flex-1 h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-[500] text-[#6B8F8E] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={isSubmitting}
                isDirty={true}
                justSaved={justSavedConfirm}
                onClick={handleConfirmSubmit}
                className="flex-1 justify-center"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
