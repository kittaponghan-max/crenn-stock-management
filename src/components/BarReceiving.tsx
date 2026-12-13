import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Ingredient, ReceivingRecord } from '../types';
import { format } from 'date-fns';
import { 
  Calendar, 
  Package, 
  Save, 
  Trash2, 
  RotateCcw, 
  Plus, 
  Search, 
  ChevronDown, 
  AlertCircle, 
  ClipboardList, 
  CheckCircle2,
  ScanLine,
  Camera,
  Upload,
  AlertTriangle,
  Loader2,
  X,
  Check
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useObsoleteIngredients, isIngredientActive } from '../utils/obsoleteIngredients';
import { normalizeStockDepartment } from '../utils/stockStatus';
import { SaveButton, useSaveState } from './ui';

interface BarReceivingProps {
  ingredients: Ingredient[];
  receivingRecords: ReceivingRecord[];
  onAddRecord: (record: Omit<ReceivingRecord, 'id'>) => void;
  onDeleteRecord: (id: string) => void;
  isReadOnly?: boolean;
  department?: 'Bar' | 'Bakery';
  branch?: string;
}

type RowData = {
  id: string;
  ingredientId: string;
  supplier: string;
  quantity: string;
  expiryDate: string;
};

function SearchableIngredientSelect({ 
  value, 
  onChange, 
  ingredients, 
  disabled 
}: { 
  value: string; 
  onChange: (value: string) => void; 
  ingredients: Ingredient[]; 
  disabled?: boolean 
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedIngredient = ingredients.find(ing => ing.id === value);
  const displayValue = selectedIngredient ? `${selectedIngredient.name} ${selectedIngredient.brand ? `(${selectedIngredient.brand})` : ''}` : '-- เลือกรายการ --';

  const filtered = ingredients.filter(ing => 
    ing.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    (ing.brand && ing.brand.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="relative w-full" ref={wrapperRef}>
      <div 
        className={cn(
          "w-full h-[26px] md:h-[28px] px-2 border border-[#D4E4E3] rounded-[7px] outline-none text-[9.5px] md:text-[10.5px] bg-white flex justify-between items-center cursor-pointer transition-colors shadow-xs",
          disabled ? "opacity-50 bg-[#F0F5F4] cursor-not-allowed" : "focus-within:border-[#5A8A88] focus-within:ring-2 focus-within:ring-[#5A8A88]/15 hover:border-[#5A8A88] hover:bg-[#F8FAF9]"
        )}
        onClick={() => !disabled && setIsOpen(!isOpen)}
      >
        <span className={cn("truncate mr-1", value ? "text-[#2D4A49] font-medium" : "text-[#7A9E9C]")}>
          {displayValue}
        </span>
        <ChevronDown size={13} className="text-[#7A9E9C] shrink-0" />
      </div>
      
      {isOpen && (
        <div className="absolute z-[60] left-0 w-full min-w-[240px] sm:min-w-[260px] mt-1 bg-white border border-[#D4E4E3] rounded-xl shadow-xl max-h-[280px] flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-2 duration-150">
          <div className="p-2 border-b border-[#D4E4E3] bg-[#F8FAF9] sticky top-0">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-2.5 text-[#5A8A88]" />
              <input
                type="text"
                className="w-full pl-8 pr-2.5 h-[38px] md:h-[32px] border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88] bg-white shadow-xs"
                placeholder="พิมพ์เพื่อค้นหารายการ..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                autoFocus
                onClick={(e) => e.stopPropagation()}
              />
            </div>
          </div>
          <div className="overflow-y-auto w-full custom-scrollbar">
            <div
              className={cn(
                "px-2.5 py-2 md:py-1.5 text-[10px] md:text-[11px] cursor-pointer hover:bg-[#F0F5F4] transition-colors border-b border-[#D4E4E3]",
                !value ? "bg-[#E8F3F2] text-[#5A8A88] font-semibold" : "text-[#6B8F8E]"
              )}
              onClick={() => {
                onChange('');
                setIsOpen(false);
                setSearchTerm('');
              }}
            >
              -- ยกเลิกการเลือก --
            </div>
            {filtered.length > 0 ? filtered.map(ing => (
              <div
                key={ing.id}
                className={cn(
                  "px-2.5 py-2 md:py-1.5 text-[10px] md:text-[11px] cursor-pointer hover:bg-[#F0F5F4] transition-colors flex flex-col gap-0.5 border-b border-[#F0F5F4] last:border-b-0",
                  value === ing.id ? "bg-[#E8F3F2] text-[#5A8A88] font-semibold" : "text-[#2D4A49]"
                )}
                onClick={() => {
                  onChange(ing.id);
                  setIsOpen(false);
                  setSearchTerm('');
                }}
              >
                <span className="font-medium leading-tight">{ing.name}</span>
                {ing.brand && <span className={cn("text-[9.5px] md:text-[10.5px]", value === ing.id ? "text-[#5A8A88]" : "text-[#6B8F8E]")}>แบรนด์: {ing.brand}</span>}
              </div>
            )) : (
              <div className="px-3 py-5 text-center text-[#6B8F8E] text-[10px] md:text-[11px] flex flex-col items-center gap-1.5 bg-[#F8FAF9]">
                <Search size={16} className="text-[#7A9E9C]" />
                <span>ไม่พบรายการ "{searchTerm}"</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function BarReceiving({ ingredients, receivingRecords, onAddRecord, onDeleteRecord, isReadOnly = false, department = 'Bar', branch }: BarReceivingProps) {
  const [date, setDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  
  const createEmptyRow = (): RowData => ({
    id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
    ingredientId: '',
    supplier: '',
    quantity: '',
    expiryDate: ''
  });

  const [rows, setRows] = useState<RowData[]>(Array.from({ length: 10 }, createEmptyRow));
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [itemToDelete, setItemToDelete] = useState<string | null>(null);
  const confirmCloseTimerRef = useRef<number | null>(null);
  const {
    isSaving: isSavingConfirm,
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

  const obsoleteMap = useObsoleteIngredients(branch);

  // Filter ingredients for department (excluding obsolete items)
  const filteredIngredients = useMemo(() => {
    return ingredients.filter(ing => {
      const normDept = normalizeStockDepartment(ing.department);
      const matchesDept = department === 'Bar' ? (normDept === 'Bar' || !ing.department) : normDept === 'Bakery';
      return matchesDept && isIngredientActive(ing, obsoleteMap, branch);
    });
  }, [ingredients, department, obsoleteMap, branch]);
  
  // Get unique suppliers from filtered ingredients
  const suppliers = Array.from(new Set(filteredIngredients.map(ing => ing.supplier).filter(Boolean))).sort();

  // Filter receiving records for department
  const departmentRecords = useMemo(() => {
    return (receivingRecords || [])
      .filter(record => {
        const ing = ingredients.find(i => i.id === record.ingredientId);
        if (!ing) return false;
        const normDept = normalizeStockDepartment(ing.department);
        return department === 'Bar' ? (normDept === 'Bar' || !ing.department) : normDept === 'Bakery';
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [receivingRecords, ingredients, department]);

  const handleRowChange = (id: string, field: keyof RowData, value: string) => {
    setRows(prev => prev.map(row => {
      if (row.id === id) {
        const updatedRow = { ...row, [field]: value };
        // Auto-select supplier if ingredient is selected
        if (field === 'ingredientId' && value) {
          const ing = filteredIngredients.find(i => i.id === value);
          if (ing && ing.supplier) {
            updatedRow.supplier = ing.supplier;
          }
        }
        return updatedRow;
      }
      return row;
    }));
  };

  const addMoreRows = () => {
    setRows(prev => [...prev, ...Array.from({ length: 5 }, createEmptyRow)]);
  };

  const removeRow = (id: string) => {
    if (rows.length > 1) {
      setRows(prev => prev.filter(row => row.id !== id));
    }
  };

  const clearForm = () => {
    setRows(Array.from({ length: 10 }, createEmptyRow));
  };

  const isValidRow = (row: RowData) => {
    return row.ingredientId && row.supplier && row.quantity && parseInt(row.quantity) > 0;
  };

  const validRows = rows.filter(isValidRow);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || validRows.length === 0) {
      alert('กรุณากรอกข้อมูลให้ครบอย่างน้อย 1 รายการ');
      return;
    }
    setShowConfirmModal(true);
  };

  const handleConfirmSubmit = async () => {
    await runConfirmSave(async () => {
      // Only process valid rows
      validRows.forEach(row => {
        onAddRecord({
          date,
          ingredientId: row.ingredientId,
          supplier: row.supplier,
          quantity: Number(row.quantity),
          expiryDate: row.expiryDate
        });
      });

      clearForm();
    });
    if (confirmCloseTimerRef.current !== null) {
      window.clearTimeout(confirmCloseTimerRef.current);
    }
    confirmCloseTimerRef.current = window.setTimeout(() => {
      setShowConfirmModal(false);
    }, 350);
  };

  const getIngredientUnit = (id: string) => {
    const ing = ingredients.find(i => i.id === id);
    return ing ? ing.unit : '';
  };

  // ── AI DELIVERY SLIP SCAN STATE & HANDLERS ────────────────
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [selectedImageUrl, setSelectedImageUrl] = useState<string | null>(null);
  const [showImagePreview, setShowImagePreview] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [scanResults, setScanResults] = useState<{
    id: string;
    scanned_name: string;
    quantity: number;
    unit: string;
    supplier: string;
    expiry_date: string;
    matched_ingredient: Ingredient | null;
    status: 'matched' | 'not_found';
    checked: boolean;
  }[]>([]);
  const [showScanResults, setShowScanResults] = useState(false);

  const openCamera = () => {
    setAnalysisError(null);
    fileInputRef.current?.click();
  };

  const openFilePicker = () => {
    setAnalysisError(null);
    uploadInputRef.current?.click();
  };

  const handleImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedImageFile(file);
    const objectUrl = URL.createObjectURL(file);
    setSelectedImageUrl(objectUrl);
    setShowImagePreview(true);
    setAnalysisError(null);

    // Reset value so user can re-select the same file
    e.target.value = '';
  };

  const imageToBase64 = (fileOrUrl: File | string): Promise<{ base64: string; mimeType: string }> => {
    return new Promise((resolve, reject) => {
      if (typeof fileOrUrl === 'string') {
        const matches = fileOrUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (matches) {
          resolve({ mimeType: matches[1], base64: matches[2] });
          return;
        }
        fetch(fileOrUrl)
          .then(res => res.blob())
          .then(blob => {
            const reader = new FileReader();
            reader.onload = () => {
              const res = reader.result as string;
              const m = res.match(/^data:([^;]+);base64,(.+)$/);
              if (m) resolve({ mimeType: m[1], base64: m[2] });
              else resolve({ mimeType: blob.type || 'image/jpeg', base64: res });
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          })
          .catch(reject);
        return;
      }

      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result as string;
        const matches = result.match(/^data:([^;]+);base64,(.+)$/);
        if (matches) {
          resolve({ mimeType: matches[1], base64: matches[2] });
        } else {
          resolve({ mimeType: fileOrUrl.type || 'image/jpeg', base64: result });
        }
      };
      reader.onerror = error => reject(error);
      reader.readAsDataURL(fileOrUrl);
    });
  };

  const matchWithDatabase = (scannedItems: any[]) => {
    const matchResults = scannedItems.map(item => {
      const rawName = String(item.name || '').trim();
      const cleanItemName = rawName.toLowerCase();

      // Case-insensitive partial match
      let matched = filteredIngredients.find(ing => {
        const ingName = ing.name.toLowerCase().trim();
        const ingBrand = (ing.brand || '').toLowerCase().trim();
        return (
          ingName === cleanItemName ||
          cleanItemName.includes(ingName) ||
          ingName.includes(cleanItemName) ||
          (ingBrand && cleanItemName.includes(ingBrand))
        );
      });

      if (!matched) {
        matched = ingredients.find(ing => {
          const ingName = ing.name.toLowerCase().trim();
          const ingBrand = (ing.brand || '').toLowerCase().trim();
          return (
            ingName === cleanItemName ||
            cleanItemName.includes(ingName) ||
            ingName.includes(cleanItemName) ||
            (ingBrand && cleanItemName.includes(ingBrand))
          );
        });
      }

      return {
        id: Math.random().toString(36).substring(2, 9),
        scanned_name: rawName || 'ไม่ระบุชื่อ',
        quantity: Number(item.quantity) || 1,
        unit: item.unit || '',
        supplier: item.supplier || '',
        expiry_date: item.expiry_date || '',
        matched_ingredient: matched || null,
        status: matched ? ('matched' as const) : ('not_found' as const),
        checked: Boolean(matched)
      };
    });

    setScanResults(matchResults);
    setShowScanResults(true);
    setShowImagePreview(false);
  };

  const analyzeImage = async () => {
    if (!selectedImageFile && !selectedImageUrl) return;
    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      const { base64, mimeType } = await imageToBase64(selectedImageFile || selectedImageUrl!);

      const apiKey =
        (import.meta as any).env?.VITE_GEMINI_API_KEY ||
        (typeof process !== 'undefined' ? process.env?.GEMINI_API_KEY : '') ||
        (typeof window !== 'undefined' && (window as any).__GEMINI_API_KEY__) ||
        '';

      if (!apiKey) {
        throw new Error('ไม่พบ API Key สำหรับ Gemini ในระบบ (VITE_GEMINI_API_KEY)');
      }

      const modelsToTry = ['gemini-3.8-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash'];
      let responseData: any = null;
      let lastErrorMessage = '';

      for (const model of modelsToTry) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{
                  parts: [
                    {
                      text: `วิเคราะห์รูปใบส่งสินค้านี้
และดึงรายการวัตถุดิบออกมาในรูปแบบ JSON
โดยมีข้อมูลดังนี้ต่อรายการ:
- name: ชื่อวัตถุดิบ
- quantity: จำนวน (ตัวเลขเท่านั้น)
- unit: หน่วย (ถุง/กล่อง/ขวด/etc.)
- supplier: ชื่อผู้จัดจำหน่าย (ถ้ามี)
- expiry_date: วันหมดอายุ (DD/MM/YYYY ถ้ามี)

ตอบเป็น JSON array เท่านั้น ไม่ต้องมีคำอธิบายหรือ markdown code blocks:
[{"name":"...","quantity":0,"unit":"...","supplier":"...","expiry_date":"..."}]`
                    },
                    {
                      inline_data: {
                        mime_type: mimeType || 'image/jpeg',
                        data: base64
                      }
                    }
                  ]
                }]
              })
            }
          );

          const result = await res.json();
          if (res.ok && result.candidates?.[0]?.content?.parts?.[0]?.text) {
            responseData = result;
            break;
          } else {
            if (result.error?.code === 402 || result.error?.message?.includes('credits are depleted')) {
              throw new Error('โควต้า AI ชั่วคราวเต็ม (Prepayment credits depleted) กรุณาตรวจสอบสถานะ API Key');
            }
            lastErrorMessage = result.error?.message || `Model ${model} failed`;
          }
        } catch (err: any) {
          if (err.message && err.message.includes('Prepayment credits')) {
            throw err;
          }
          lastErrorMessage = err.message || 'Call failed';
        }
      }

      if (!responseData) {
        throw new Error(lastErrorMessage || 'วิเคราะห์รูปไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
      }

      const text = responseData.candidates[0].content.parts[0].text;
      const jsonMatch = text.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const items = JSON.parse(jsonMatch[0]);
        matchWithDatabase(items);
      } else {
        throw new Error('ไม่สามารถแยกข้อมูลรายการวัตถุดิบจากรูปภาพนี้ได้');
      }
    } catch (err: any) {
      console.error('AI analysis error:', err);
      setAnalysisError(err.message || 'วิเคราะห์รูปไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const autoFillForm = (selectedItems: typeof scanResults) => {
    const newRows: RowData[] = selectedItems
      .filter(item => item.status === 'matched' && item.matched_ingredient && item.checked)
      .map(item => {
        let formattedExpiry = '';
        if (item.expiry_date) {
          const trimmed = String(item.expiry_date).trim();
          const slashParts = trimmed.split('/');
          const dashParts = trimmed.split('-');
          if (slashParts.length === 3) {
            const day = slashParts[0].padStart(2, '0');
            const month = slashParts[1].padStart(2, '0');
            let year = slashParts[2];
            if (year.length === 2) year = '20' + year;
            formattedExpiry = `${year}-${month}-${day}`;
          } else if (dashParts.length === 3 && dashParts[0].length === 4) {
            formattedExpiry = trimmed;
          } else if (dashParts.length === 3) {
            const day = dashParts[0].padStart(2, '0');
            const month = dashParts[1].padStart(2, '0');
            let year = dashParts[2];
            if (year.length === 2) year = '20' + year;
            formattedExpiry = `${year}-${month}-${day}`;
          }
        }

        return {
          id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
          ingredientId: item.matched_ingredient!.id,
          supplier: item.supplier || item.matched_ingredient!.supplier || '',
          quantity: String(item.quantity || 1),
          expiryDate: formattedExpiry
        };
      });

    setRows(prev => {
      // Remove empty rows first
      const nonEmpty = prev.filter(r => r.ingredientId && r.ingredientId.trim() !== '');
      const combined = [...nonEmpty, ...newRows];
      if (combined.length < 10) {
        const toAdd = 10 - combined.length;
        return [...combined, ...Array.from({ length: toAdd }, createEmptyRow)];
      }
      return combined;
    });

    setShowScanResults(false);
    setSelectedImageFile(null);
    setSelectedImageUrl(null);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      {/* ── PAGE HEADER & ENTRY FORM ───────────────────────── */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)]">
        
        {/* HEADER ROW WITH TITLE (LEFT) & DATE PICKER (RIGHT) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-[#F0F5F4]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#E8F3F2] rounded-[10px] border border-[#D4E4E3]/50 shadow-xs text-[#5A8A88] flex items-center justify-center shrink-0">
              <Package size={18} className="text-[#5A8A88]" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-snug">
                  บันทึกรับวัตถุดิบประจำวัน ({department === 'Bar' ? 'บาร์' : 'ครัว'})
                </h1>
                <span className="text-[10px] md:text-[11px] font-[600] text-[#5A8A88] bg-[#E8F3F2] px-[7px] py-[2px] rounded-[5px] border border-[#D4E4E3] whitespace-nowrap">
                  แผนก{department === 'Bar' ? 'บาร์' : 'ครัว'}
                </span>
              </div>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 leading-relaxed">
                บันทึกการตรวจรับวัตถุดิบเข้าสต็อกร้านประจำวันเพื่อความถูกต้องของยอดคงเหลือ
              </p>
            </div>
          </div>

          {/* DATE PICKER ALIGNED TOP RIGHT */}
          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            <span className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E] whitespace-nowrap">
              วันที่รับ:
            </span>
            <div className="relative w-[160px]">
              <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none">
                <Calendar size={13} className="text-[#5A8A88]" />
              </div>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-[38px] md:h-[32px] pl-8 pr-2 py-1 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] tabular-nums focus:outline-none focus:border-[#5A8A88] focus:ring-2 focus:ring-[#5A8A88]/15 shadow-xs transition-all"
              />
            </div>
          </div>
        </div>

        {/* ── AI DELIVERY SLIP SCAN SECTION ── */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onChange={handleImageSelected}
        />
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleImageSelected}
        />

        <div className="bg-[#E8F3F2] border border-dashed border-[#5A8A88] rounded-[12px] p-4 sm:px-5 mb-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-white/80 border border-[#D4E4E3] flex items-center justify-center shrink-0 text-[#5A8A88]">
              <ScanLine size={18} className="text-[#5A8A88]" />
            </div>
            <div>
              <div className="text-[12px] md:text-[13px] font-semibold text-[#2D4A49] flex items-center gap-1.5 flex-wrap">
                <span>สแกนใบส่งสินค้า (AI)</span>
                <span className="bg-[#5A8A88] text-white text-[9.5px] md:text-[10.5px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap">AI Powered</span>
              </div>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                อัปโหลดรูปใบส่งสินค้าเพื่อกรอกข้อมูลอัตโนมัติ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap justify-end">
            <button
              type="button"
              onClick={openCamera}
              disabled={isReadOnly}
              className="flex-1 sm:flex-none bg-[#5A8A88] hover:bg-[#4A7A78] text-white text-[10px] md:text-[11px] font-semibold px-3.5 h-[38px] md:h-[32px] rounded-[8px] flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Camera size={14} className="text-white" />
              <span>ถ่ายรูป</span>
            </button>

            <button
              type="button"
              onClick={openFilePicker}
              disabled={isReadOnly}
              className="flex-1 sm:flex-none bg-white hover:bg-[#F8FAF9] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium px-3.5 h-[38px] md:h-[32px] rounded-[8px] flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Upload size={14} className="text-[#5A8A88]" />
              <span>อัปโหลดรูป</span>
            </button>
          </div>
        </div>
        
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* ── DATA ENTRY TABLE (WITH MOBILE HORIZONTAL SCROLL BUDGET) ──────────────────── */}
          <div className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-[0_2px_8px_rgba(90,138,136,0.06)]">
            <div className="w-full overflow-x-auto overscroll-x-none scrollbar-thin">
              <table className="w-full min-w-[680px] text-left border-collapse">
                <thead>
                  <tr className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold tracking-wide border-b border-[#1E3A39]">
                    <th className="py-2.5 px-2 text-center w-[40px] border-r border-[#3D6B69] whitespace-nowrap">#</th>
                    <th className="py-2.5 px-2.5 min-w-[210px] border-r border-[#3D6B69] whitespace-nowrap">รายการวัตถุดิบ</th>
                    <th className="py-2.5 px-2.5 min-w-[150px] border-r border-[#3D6B69] whitespace-nowrap">ผู้จัดจำหน่าย</th>
                    <th className="py-2.5 px-2 text-center w-[125px] border-r border-[#3D6B69] whitespace-nowrap">จำนวนที่รับ</th>
                    <th className="py-2.5 px-2 text-center w-[135px] border-r border-[#3D6B69] whitespace-nowrap">วันหมดอายุ</th>
                    <th className="py-2.5 px-2 text-center w-[42px] whitespace-nowrap">ลบ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#2D4A49]">
                  {rows.map((row, index) => (
                    <tr 
                      key={row.id} 
                      className="odd:bg-white even:bg-[#F8FAF9] hover:bg-[#F4F9F8] transition-colors"
                    >
                      {/* Row number badge */}
                      <td className="py-2 px-1.5 text-center">
                        <span className="w-5 h-5 rounded bg-[#E8F3F2] text-[#5A8A88] text-[9.5px] md:text-[10.5px] font-bold flex items-center justify-center mx-auto tabular-nums">
                          {index + 1}
                        </span>
                      </td>

                      {/* Dropdown -- เลือกรายการ -- */}
                      <td className="py-2 px-1.5 relative">
                        <SearchableIngredientSelect
                          value={row.ingredientId}
                          onChange={(val) => handleRowChange(row.id, 'ingredientId', val)}
                          ingredients={filteredIngredients}
                          disabled={isReadOnly}
                        />
                      </td>

                      {/* Dropdown -- ผู้จัดจำหน่าย -- */}
                      <td className="py-2 px-1.5">
                        <select
                          value={row.supplier}
                          onChange={(e) => handleRowChange(row.id, 'supplier', e.target.value)}
                          className="w-full h-[26px] md:h-[28px] px-2 py-1 border border-[#D4E4E3] rounded-[7px] text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] disabled:opacity-50 disabled:bg-[#F0F5F4] transition-all shadow-2xs truncate cursor-pointer"
                          disabled={isReadOnly}
                        >
                          <option value="" className="text-[#7A9E9C]">-- ผู้จัดจำหน่าย --</option>
                          {suppliers.map(sup => (
                            <option key={sup} value={sup}>{sup}</option>
                          ))}
                        </select>
                      </td>

                      {/* Number input จำน. */}
                      <td className="py-2 px-1.5">
                        <div className="flex items-center justify-center gap-1">
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={row.quantity}
                            onChange={(e) => handleRowChange(row.id, 'quantity', e.target.value)}
                            className="w-16 h-[26px] md:h-[28px] px-1.5 border border-[#D4E4E3] rounded-[7px] text-center text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] disabled:opacity-50 disabled:bg-[#F0F5F4] shadow-xs tabular-nums"
                            placeholder="จำน."
                            disabled={isReadOnly}
                          />
                          {row.ingredientId && (
                            <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-normal shrink-0 truncate max-w-[40px]">
                              {getIngredientUnit(row.ingredientId)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Date input dd-mmm-yyyy */}
                      <td className="py-2 px-1.5">
                        <div className="relative group/date">
                          <div className={cn(
                            "w-full h-[26px] md:h-[28px] px-2 border border-[#D4E4E3] rounded-[7px] flex items-center justify-between text-[9.5px] md:text-[10.5px] bg-white transition-colors overflow-hidden shadow-xs",
                            isReadOnly ? 'opacity-50 bg-[#F0F5F4] cursor-not-allowed' : 'cursor-pointer group-hover/date:border-[#5A8A88] group-hover/date:bg-[#E8F3F2]/40'
                          )}>
                            <span className={cn("truncate text-[9.5px] md:text-[10.5px] tabular-nums", row.expiryDate ? "text-[#2D4A49] font-medium" : "text-[#7A9E9C]")}>
                              {row.expiryDate ? format(new Date(row.expiryDate), 'dd-MMM-yyyy') : 'dd-mmm-yyyy'}
                            </span>
                            <Calendar size={12} className={row.expiryDate ? "text-[#5A8A88] shrink-0 ml-0.5" : "text-[#7A9E9C] shrink-0 ml-0.5"} />
                          </div>
                          {!isReadOnly && (
                            <input
                              type="date"
                              value={row.expiryDate}
                              onChange={(e) => handleRowChange(row.id, 'expiryDate', e.target.value)}
                              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                            />
                          )}
                        </div>
                      </td>

                      {/* Delete button (🗑️) */}
                      <td className="py-2 px-1 text-center">
                        <button
                          type="button"
                          onClick={() => removeRow(row.id)}
                          className="p-1.5 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                          disabled={rows.length <= 1 || isReadOnly}
                          title="ลบแถวนี้"
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* ── BOTTOM ACTION AREA ────────────────── */}
          {!isReadOnly && (
            <div className="flex flex-col sm:flex-row justify-between items-stretch sm:items-center gap-3 pt-2">
              {/* + เพิ่มรายการ button */}
              <button
                type="button"
                onClick={addMoreRows}
                className="flex items-center justify-center gap-1.5 bg-[#E8F3F2] border border-[#D4E4E3] text-[#5A8A88] text-[10px] md:text-[11px] font-medium rounded-[8px] px-4 h-[38px] md:h-[32px] hover:bg-[#B8D4D2] transition-colors cursor-pointer shadow-xs active:scale-95"
              >
                <Plus size={14} className="text-[#5A8A88]" />
                <span>+ เพิ่มรายการอีก 5 แถว</span>
              </button>

              <div className="flex gap-2 w-full sm:w-auto">
                {/* ล้างทั้งหมด button */}
                <button
                  type="button"
                  onClick={clearForm}
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#F0F5F4] border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] px-3.5 h-[38px] md:h-[32px] rounded-[8px] text-[10px] md:text-[11px] font-[600] transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw size={13} className="text-[#5A8A88]" />
                  <span>ล้างทั้งหมด</span>
                </button>

                {/* บันทึกข้อมูล / Submit button */}
                <button
                  type="submit"
                  className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 bg-[#2D4A49] hover:bg-[#203635] text-white px-4 min-h-[44px] md:min-h-0 md:h-[32px] rounded-[8px] text-[12px] md:text-[11px] font-[600] transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <Save size={14} className="text-white" />
                  <span>บันทึกการรับ</span>
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* ── RECENT RECEIVING HISTORY ───────────────────────── */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3.5">
          <div className="flex items-center gap-3">
            <div className="bg-[#E8F3F2] rounded-xl p-2 text-[#5A8A88] flex items-center justify-center shrink-0">
              <ClipboardList size={18} className="text-[#5A8A88]" />
            </div>
            <div>
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                ประวัติการตรวจรับวัตถุดิบล่าสุด ({department === 'Bar' ? 'บาร์' : 'ครัว'})
              </h3>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                รายการรับเข้าสต็อกที่บันทึกแล้วในระบบ ({departmentRecords.length} รายการ)
              </p>
            </div>
          </div>
        </div>

        {departmentRecords.length === 0 ? (
          <div className="py-6 text-center text-[#6B8F8E] text-[10px] md:text-[11px] bg-[#F8FAF9] rounded-xl border border-[#D4E4E3]">
            ยังไม่มีรายการบันทึกรับวัตถุดิบสำหรับแผนกนี้
          </div>
        ) : (
          <div className="rounded-xl border border-[#D4E4E3] overflow-hidden">
            <div className="w-full overflow-x-auto overscroll-x-none scrollbar-thin">
            <table className="w-full min-w-[660px] text-left border-collapse">
              <thead>
                <tr className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold tracking-wide border-b border-[#1E3A39]">
                  <th className="py-2.5 px-2.5 w-[95px] border-r border-[#3D6B69] whitespace-nowrap">วันที่รับ</th>
                  <th className="py-2.5 px-2.5 min-w-[200px] border-r border-[#3D6B69] whitespace-nowrap">รายการวัตถุดิบ</th>
                  <th className="py-2.5 px-2.5 min-w-[140px] border-r border-[#3D6B69] whitespace-nowrap">ผู้จัดจำหน่าย</th>
                  <th className="py-2.5 px-2.5 text-center w-[95px] border-r border-[#3D6B69] whitespace-nowrap">จำนวนที่รับ</th>
                  <th className="py-2.5 px-2.5 text-center w-[105px] border-r border-[#3D6B69] last:border-r-0 whitespace-nowrap">วันหมดอายุ</th>
                  {!isReadOnly && <th className="py-2.5 px-2 text-center w-[42px] whitespace-nowrap">ลบ</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D4E4E3] text-[9px] md:text-[10px] text-[#2D4A49]">
                {departmentRecords.slice(0, 50).map((record) => {
                  const ing = ingredients.find(i => i.id === record.ingredientId);
                  return (
                    <tr key={record.id} className="hover:bg-[#F4F9F8] transition-colors">
                      <td className="py-2 px-2.5 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] whitespace-nowrap tabular-nums">
                        {format(new Date(record.date), 'dd/MM/yyyy')}
                      </td>
                      <td className="py-2 px-2.5 font-semibold text-[#2D4A49]">
                        {ing?.name || record.ingredientId}
                        {ing?.brand && <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] block font-normal">แบรนด์: {ing.brand}</span>}
                      </td>
                      <td className="py-2 px-2.5 text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">{record.supplier}</td>
                      <td className="py-2 px-2.5 text-center font-bold text-[#5A8A88] whitespace-nowrap tabular-nums">
                        {record.quantity} {ing?.unit || ''}
                      </td>
                      <td className="py-2 px-2.5 text-center text-[9.5px] md:text-[10.5px] text-[#6B8F8E] whitespace-nowrap tabular-nums">
                        {record.expiryDate ? format(new Date(record.expiryDate), 'dd-MMM-yyyy') : '-'}
                      </td>
                      {!isReadOnly && (
                        <td className="py-2 px-1 text-center">
                          <button
                            type="button"
                            onClick={() => setItemToDelete(record.id)}
                            className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors cursor-pointer"
                            title="ลบรายการนี้"
                          >
                            <Trash2 size={13} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center border border-[#D4E4E3] transform transition-all animate-in zoom-in-95 duration-150">
            <div className="w-14 h-14 bg-[#E8F3F2] text-[#5A8A88] rounded-full flex items-center justify-center mx-auto mb-3.5">
              <Package size={28} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-1.5">ยืนยันการบันทึกรับวัตถุดิบ</h3>
            <p className="text-[#6B8F8E] text-[11px] md:text-[12px] mb-5">
              คุณกำลังจะบันทึกการรับวัตถุดิบจำนวน <span className="font-bold text-[#5A8A88] tabular-nums">{validRows.length}</span> รายการ
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSavingConfirm}
                className="flex-1 h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-[600] text-[#6B8F8E] hover:text-[#2D4A49] bg-[#F0F5F4] hover:bg-[#E2EAE9] transition-colors border border-[#D4E4E3] cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={isSavingConfirm}
                isDirty={true}
                justSaved={justSavedConfirm}
                onClick={handleConfirmSubmit}
                className="flex-1 justify-center"
              />
            </div>
          </div>
        </div>
      )}

      {/* Delete Item Modal */}
      {itemToDelete && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl p-6 max-w-sm w-full text-center border border-[#D4E4E3] transform transition-all animate-in zoom-in-95 duration-150">
            <div className="w-14 h-14 bg-[#FEE2E2] text-[#EF4444] rounded-full flex items-center justify-center mx-auto mb-3.5">
              <AlertCircle size={28} />
            </div>
            <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mb-1.5">ยืนยันการลบรายการ</h3>
            <p className="text-[#6B8F8E] text-[11px] md:text-[12px] mb-5">
              คุณแน่ใจหรือไม่ว่าต้องการลบรายการรับวัตถุดิบนี้? การกระทำนี้ไม่สามารถย้อนกลับได้
            </p>
            <div className="flex gap-2.5 justify-center">
              <button
                type="button"
                onClick={() => setItemToDelete(null)}
                className="flex-1 h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-semibold text-[#6B8F8E] hover:text-[#2D4A49] bg-[#F0F5F4] hover:bg-[#E2EAE9] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteRecord(itemToDelete);
                  setItemToDelete(null);
                }}
                className="flex-1 min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#EF4444] hover:bg-[#DC2626] transition-colors shadow-xs cursor-pointer"
              >
                ยืนยันการลบ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── IMAGE PREVIEW MODAL ── */}
      {showImagePreview && selectedImageUrl && (
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-[4px] p-4 animate-in fade-in duration-150"
        >
          <div 
            className="bg-white rounded-[20px] p-6 max-w-[500px] w-[90%] max-h-[85vh] overflow-y-auto border border-[#D4E4E3] shadow-2xl animate-in zoom-in-95 duration-150 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#F0F5F4]">
              <div className="flex items-center gap-2">
                <ScanLine size={18} className="text-[#5A8A88]" />
                <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                  ตรวจสอบรูปใบส่งสินค้า
                </h3>
              </div>
              {!isAnalyzing && (
                <button 
                  type="button"
                  onClick={() => setShowImagePreview(false)}
                  className="text-[#7A9E9C] hover:text-[#2D4A49] p-1 rounded-lg hover:bg-[#F0F5F4] cursor-pointer"
                >
                  <X size={18} />
                </button>
              )}
            </div>

            {/* Image Preview */}
            <div className="relative w-full max-h-[300px] overflow-hidden rounded-[12px] border border-[#D4E4E3] bg-[#F8FAF9] flex items-center justify-center min-h-[180px]">
              <img 
                src={selectedImageUrl} 
                alt="Delivery slip preview" 
                className="w-full max-h-[300px] object-contain rounded-[12px]"
              />

              {/* Loading State Overlay */}
              {isAnalyzing && (
                <div className="absolute inset-0 bg-white/90 backdrop-blur-xs flex flex-col items-center justify-center gap-3 p-4 text-center z-10 animate-in fade-in">
                  <Loader2 size={40} className="text-[#5A8A88] animate-spin" />
                  <div>
                    <p className="text-[11px] md:text-[12px] font-semibold text-[#6B8F8E]">กำลังวิเคราะห์รูปภาพด้วย AI...</p>
                    <p className="text-[10px] md:text-[11px] text-[#A8BCBB] mt-0.5">อาจใช้เวลา 5-15 วินาที</p>
                  </div>
                </div>
              )}
            </div>

            {/* Error Message if any */}
            {analysisError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-red-700 text-[11px] md:text-[12px] flex items-start gap-2">
                <AlertCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <span className="font-semibold">ข้อผิดพลาด: </span>
                  {analysisError}
                </div>
              </div>
            )}

            {/* Buttons */}
            <div className="flex gap-2.5 justify-end pt-2">
              <button
                type="button"
                onClick={() => setShowImagePreview(false)}
                disabled={isAnalyzing}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={analyzeImage}
                disabled={isAnalyzing}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-5 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#5A8A88] hover:bg-[#4A7A78] transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {isAnalyzing ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
                🔍 วิเคราะห์รูปภาพ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── SCAN RESULTS MODAL ── */}
      {showScanResults && (
        <div 
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-[4px] p-4 animate-in fade-in duration-150"
        >
          <div 
            className="bg-white rounded-[20px] p-6 max-w-[520px] w-[95%] max-h-[85vh] overflow-y-auto border border-[#D4E4E3] shadow-2xl animate-in zoom-in-95 duration-150 flex flex-col gap-4"
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#F0F5F4]">
              <div>
                <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                  ผลการวิเคราะห์ใบส่งสินค้า
                </h3>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                  ระบบตรวจจับรายการและเทียบกับฐานข้อมูลวัตถุดิบอัตโนมัติ
                </p>
              </div>
              <button 
                type="button"
                onClick={() => setShowScanResults(false)}
                className="text-[#7A9E9C] hover:text-[#2D4A49] p-1 rounded-lg hover:bg-[#F0F5F4] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Summary Row */}
            <div className="flex items-center justify-between bg-[#F8FAF9] p-2.5 px-3.5 rounded-xl border border-[#D4E4E3] text-[10px] md:text-[11px] font-medium text-[#2D4A49] tabular-nums">
              <span>พบ {scanResults.length} รายการ</span>
              <div className="flex items-center gap-3">
                <span className="text-[#059669] font-semibold flex items-center gap-1">
                  <CheckCircle2 size={13} className="text-[#059669]" />
                  ตรงกัน: {scanResults.filter(r => r.status === 'matched').length}
                </span>
                <span className="text-[#D97706] font-semibold flex items-center gap-1">
                  <AlertTriangle size={13} className="text-[#D97706]" />
                  ไม่พบ: {scanResults.filter(r => r.status === 'not_found').length}
                </span>
              </div>
            </div>

            {/* Results List */}
            <div className="space-y-1.5 max-h-[350px] overflow-y-auto pr-1">
              {scanResults.map((item) => {
                const isMatched = item.status === 'matched';
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "rounded-[8px] p-2.5 px-3.5 flex items-start justify-between gap-3 transition-colors mb-1.5",
                      isMatched
                        ? "bg-[#E8F3F2] border border-[#B8D4D2]"
                        : "bg-[#FEF3C7] border border-[#FDE68A] border-l-[3px] border-l-[#F59E0B]"
                    )}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div className="mt-0.5 shrink-0">
                        {isMatched ? (
                          <CheckCircle2 size={16} className="text-[#059669]" />
                        ) : (
                          <AlertTriangle size={16} className="text-[#D97706]" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={cn("text-[11px] md:text-[12px] font-bold leading-tight", isMatched ? "text-[#2D4A49]" : "text-[#92400E]")}>
                            {item.scanned_name}
                          </span>
                          {item.quantity ? (
                            <span className="text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-semibold bg-white/80 px-1.5 py-0.2 rounded border border-[#D4E4E3] tabular-nums">
                              {item.quantity} {item.unit || ''}
                            </span>
                          ) : null}
                        </div>

                        {isMatched && item.matched_ingredient && (
                          <div className="text-[10px] md:text-[11px] text-[#5A8A88] mt-1 flex items-center gap-1 font-medium flex-wrap">
                            <span>→ ตรงกับ:</span>
                            <span className="font-bold underline decoration-[#5A8A88]/40">
                              [{item.matched_ingredient.name}]
                            </span>
                            {item.matched_ingredient.brand && (
                              <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">({item.matched_ingredient.brand})</span>
                            )}
                          </div>
                        )}

                        {!isMatched && (
                          <div className="text-[10px] md:text-[11px] text-[#F59E0B] font-semibold mt-1">
                            ❗ ไม่พบในฐานข้อมูล
                          </div>
                        )}

                        <div className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1 flex items-center gap-2 flex-wrap tabular-nums">
                          {item.supplier && <span>ผู้จัดจำหน่าย: {item.supplier}</span>}
                          {item.expiry_date && <span>หมดอายุ: {item.expiry_date}</span>}
                        </div>
                      </div>
                    </div>

                    {/* Pre-checked for matched, disabled for not_found */}
                    <div className="shrink-0 pt-0.5">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        disabled={!isMatched}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setScanResults(prev => prev.map(r => r.id === item.id ? { ...r, checked } : r));
                        }}
                        className={cn(
                          "w-4 h-4 rounded border-[#D4E4E3] accent-[#5A8A88] focus:ring-[#5A8A88]",
                          !isMatched ? "opacity-30 cursor-not-allowed" : "cursor-pointer"
                        )}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Action Buttons */}
            <div className="flex gap-2.5 justify-end pt-2 border-t border-[#F0F5F4]">
              <button
                type="button"
                onClick={() => setShowScanResults(false)}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={() => {
                  const selected = scanResults.filter(r => r.status === 'matched' && r.checked);
                  if (selected.length === 0) {
                    alert('กรุณาเลือกรายการที่ต้องการเพิ่มอย่างน้อย 1 รายการ');
                    return;
                  }
                  autoFillForm(selected);
                }}
                disabled={scanResults.filter(r => r.status === 'matched' && r.checked).length === 0}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-5 rounded-[8px] text-[12px] md:text-[11px] font-semibold text-white bg-[#5A8A88] hover:bg-[#4A7A78] transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check size={14} />
                <span>✓ เพิ่มรายการที่เลือกลงฟอร์ม ({scanResults.filter(r => r.status === 'matched' && r.checked).length})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
