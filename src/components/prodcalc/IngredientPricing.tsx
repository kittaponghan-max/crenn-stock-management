import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { supabase } from '../../lib/supabase';
import { sendDiscordNotification } from '../../lib/discordNotify';
import { ProdcalcIngredientPrice, SourcingOption } from '../../types/prodcalc';
import { BAR_CATEGORIES, BAKERY_CATEGORIES } from '../../types';
import {
  Search,
  RefreshCw,
  Star,
  Plus,
  Trash2,
  Edit3,
  X,
  ChevronDown,
  ChevronUp,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Package,
  FlaskConical,
  Filter,
  Save,
  Download,
  Upload,
  FileSpreadsheet,
  LayoutGrid,
  Coffee,
  ChefHat,
  Info,
  AlertCircle
} from 'lucide-react';
import {
  PageHeaderBanner,
  StandardDropdown,
  StandardTableCard,
  StandardTable,
  StandardThead,
  StandardHeaderRow,
  StandardTh,
  StandardTbody,
  StandardTr,
  StandardTd,
  StandardTableEmpty,
  SaveButton,
  useSaveState,
  ExportButton
} from '../ui';

interface IngredientPricingProps {
  currentBranch: string;
  isReadOnly?: boolean;
}

type DepartmentFilter = 'ALL' | 'Bar' | 'Kitchen';

interface IngredientMetaEntry {
  department?: 'Bar' | 'Kitchen';
  category?: string;
}

interface IngredientImportPreviewRow {
  rowIndex: number;
  ingredient_name: string;
  department: 'Bar' | 'Kitchen';
  category: string;
  ingredient_brand: string;
  size_per_unit: string;
  ingredient_unit: string;
  source_name: string;
  price: number;
  qty: number;
  source_unit: string;
  yield_pct: number;
  status: 'new' | 'duplicate_existing' | 'duplicate_file';
  action: 'add' | 'update' | 'skip';
  matchedItem?: ProdcalcIngredientPrice;
}

interface IngredientImportPreviewState {
  fileName: string;
  rows: IngredientImportPreviewRow[];
}

export function IngredientPricing({ currentBranch, isReadOnly = false }: IngredientPricingProps) {
  const [items, setItems] = useState<ProdcalcIngredientPrice[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<DepartmentFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [showPricedOnly, setShowPricedOnly] = useState(false);

  // Refs for Export / Import
  const excelInputRef = useRef<HTMLInputElement>(null);
  const tableExportRef = useRef<HTMLDivElement>(null);

  // Import Preview & Confirmation Modal State
  const [importPreview, setImportPreview] = useState<IngredientImportPreviewState | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importCloseTimerRef = useRef<number | null>(null);
  const importSave = useSaveState({ enableUnloadGuard: false });

  // Expanded row ID for inline sourcing view
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Edit Modal State for detailed editing
  const [editingItem, setEditingItem] = useState<ProdcalcIngredientPrice | null>(null);
  const closeModalTimerRef = useRef<number | null>(null);
  const {
    isDirty: isEditDirty,
    setIsDirty: setIsEditDirty,
    isSaving: isEditSaving,
    justSaved: justSavedEdit,
    markDirty: markEditDirty,
    runSave: runEditSave,
  } = useSaveState({ enableUnloadGuard: false });

  useEffect(() => {
    return () => {
      if (closeModalTimerRef.current !== null) {
        window.clearTimeout(closeModalTimerRef.current);
      }
      if (importCloseTimerRef.current !== null) {
        window.clearTimeout(importCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setIsEditDirty(false);
  }, [editingItem?.id, setIsEditDirty]);

  const storageKey = `prodcalc-ingredient-prices-${currentBranch}`;
  const metaStorageKey = `prodcalc-ingredient-meta-${currentBranch}`;

  // Helper to automatically select the sourcing option with the highest unit price as default
  const autoSelectHighestPriceSourcing = (sourcingList: SourcingOption[]): SourcingOption[] => {
    if (!sourcingList || sourcingList.length === 0) return sourcingList;

    let highestIdx = -1;
    let maxUnitPrice = -1;

    sourcingList.forEach((source, idx) => {
      const qty = source.qty > 0 ? source.qty : 1;
      const unitPrice = source.price > 0 ? source.price / qty : 0;
      if (unitPrice > maxUnitPrice && unitPrice > 0) {
        maxUnitPrice = unitPrice;
        highestIdx = idx;
      }
    });

    if (highestIdx >= 0) {
      return sourcingList.map((s, idx) => ({
        ...s,
        is_default: idx === highestIdx
      }));
    }

    const hasDefault = sourcingList.some(s => s.is_default);
    if (!hasDefault && sourcingList.length > 0) {
      return sourcingList.map((s, idx) => ({
        ...s,
        is_default: idx === 0
      }));
    }

    return sourcingList;
  };

  // Helper to calculate effective cost
  const calculateEffectiveCost = (sourcing: SourcingOption[], yieldPct: number): number => {
    const autoSourcing = autoSelectHighestPriceSourcing(sourcing);
    const defaultSource = autoSourcing.find(s => s.is_default) || autoSourcing[0];
    if (!defaultSource || !defaultSource.price || !defaultSource.qty || defaultSource.qty <= 0) {
      return 0;
    }
    const safeYield = yieldPct > 0 ? yieldPct / 100 : 1;
    const rawCostPerQty = defaultSource.price / defaultSource.qty;
    return Number((rawCostPerQty / safeYield).toFixed(4));
  };

  // Normalization helpers for department & duplicate matching
  const normalizeTextKey = (val?: string): string =>
    String(val ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

  const normalizeDepartment = (raw?: string): 'Bar' | 'Kitchen' | undefined => {
    const s = normalizeTextKey(raw);
    if (!s) return undefined;
    if (s === 'bar' || s.includes('บาร์')) return 'Bar';
    if (s === 'bakery' || s === 'kitchen' || s.includes('ครัว') || s.includes('เบเกอรี่')) return 'Kitchen';
    return undefined;
  };

  const inferDepartmentFromCategory = (category?: string): 'Bar' | 'Kitchen' | undefined => {
    const catKey = normalizeTextKey(category);
    if (!catKey) return undefined;
    if (BAR_CATEGORIES.some((c) => normalizeTextKey(c) === catKey)) return 'Bar';
    if (BAKERY_CATEGORIES.some((c) => normalizeTextKey(c) === catKey)) return 'Kitchen';
    return undefined;
  };

  const formatDepartmentLabel = (dept?: 'Bar' | 'Kitchen'): string => {
    if (dept === 'Bar') return 'บาร์';
    if (dept === 'Kitchen') return 'ครัว';
    return '-';
  };

  const showToast = (type: 'success' | 'error', text: string, durationMs = 4000) => {
    setStatusMessage({ type, text });
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev?.text === text ? null : prev));
    }, durationMs);
  };

  // Load existing ProdCalc ingredient prices from Supabase / localStorage (preserving all existing DB data without CMS sync)
  const loadData = async () => {
    setIsLoading(true);
    let loadedItems: ProdcalcIngredientPrice[] = [];

    // 1. Load metadata mirror (department / category) from localStorage & Supabase app_settings
    const metaMap: Record<string, IngredientMetaEntry> = {};
    try {
      const localMetaRaw = localStorage.getItem(metaStorageKey);
      if (localMetaRaw) {
        Object.assign(metaMap, JSON.parse(localMetaRaw));
      }
    } catch {}

    if (supabase) {
      try {
        const { data: settingsData } = await supabase
          .from('app_settings')
          .select('setting_value')
          .eq('branch', currentBranch)
          .eq('setting_key', 'prodcalc_ingredient_meta')
          .maybeSingle();

        if (settingsData?.setting_value && typeof settingsData.setting_value === 'object') {
          Object.assign(metaMap, settingsData.setting_value as Record<string, IngredientMetaEntry>);
        }
      } catch (err) {
        console.warn('prodcalc_ingredient_meta fetch notice:', err);
      }
    }

    // Read-only local CMS cache lookup only to map department/category for legacy records
    const cmsById = new Map<string, { department?: string; category?: string; image?: string }>();
    const cmsByName = new Map<string, { department?: string; category?: string; image?: string }>();
    try {
      const localCMS =
        localStorage.getItem(`cafe-ingredients-v4-${currentBranch}`) ||
        (currentBranch === 'Rayong' ? localStorage.getItem('cafe-ingredients-v4') : null);
      if (localCMS) {
        const parsedCMS = JSON.parse(localCMS);
        if (Array.isArray(parsedCMS)) {
          parsedCMS.forEach((ing: any) => {
            if (ing?.id) cmsById.set(String(ing.id), ing);
            if (ing?.name) cmsByName.set(normalizeTextKey(ing.name), ing);
          });
        }
      }
    } catch {}

    // 2. Load existing ProdCalc prices from Supabase (no modifications / no CMS sync)
    if (supabase) {
      try {
        const { data: prodData, error: prodErr } = await supabase
          .from('prodcalc_ingredient_prices')
          .select('*')
          .eq('branch', currentBranch);

        if (!prodErr && prodData && prodData.length > 0) {
          loadedItems = prodData.map((d: any) => {
            const rawSourcing = Array.isArray(d.sourcing) ? d.sourcing : [];
            const autoSourcing = autoSelectHighestPriceSourcing(rawSourcing);
            const yieldPct = Number(d.yield_pct) || 100;
            const meta = metaMap[d.ingredient_id] || {};
            const cmsRef = cmsById.get(String(d.ingredient_id)) || cmsByName.get(normalizeTextKey(d.ingredient_name));
            const resolvedCategory = d.category || meta.category || cmsRef?.category || '';
            const resolvedDept =
              normalizeDepartment(d.department) ||
              normalizeDepartment(meta.department) ||
              normalizeDepartment(cmsRef?.department) ||
              inferDepartmentFromCategory(resolvedCategory) ||
              (String(d.ingredient_id || '').startsWith('b-')
                ? 'Kitchen'
                : /^\d+$/.test(String(d.ingredient_id || ''))
                  ? 'Bar'
                  : undefined);

            return {
              id: d.id,
              ingredient_id: d.ingredient_id,
              ingredient_name: d.ingredient_name,
              ingredient_brand: d.ingredient_brand || '-',
              ingredient_unit: d.ingredient_unit || 'หน่วย',
              size_per_unit: d.size_per_unit || d.ingredient_size_per_unit || '',
              department: resolvedDept,
              yield_pct: yieldPct,
              sourcing: autoSourcing,
              effective_cost_per_unit: calculateEffectiveCost(autoSourcing, yieldPct),
              branch: d.branch || currentBranch,
              category: resolvedCategory,
              image: d.image || cmsRef?.image || ''
            };
          });
        }
      } catch (err) {
        console.warn('prodcalc_ingredient_prices query notice:', err);
      }
    }

    // 3. Fallback to localStorage if Supabase returned no items
    if (loadedItems.length === 0) {
      const saved = localStorage.getItem(storageKey);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            loadedItems = parsed.map((item: any) => {
              const autoSourcing = autoSelectHighestPriceSourcing(item.sourcing || []);
              const meta = metaMap[item.ingredient_id] || {};
              const cmsRef = cmsById.get(String(item.ingredient_id)) || cmsByName.get(normalizeTextKey(item.ingredient_name));
              const resolvedCategory = item.category || meta.category || cmsRef?.category || '';
              const resolvedDept =
                normalizeDepartment(item.department) ||
                normalizeDepartment(meta.department) ||
                normalizeDepartment(cmsRef?.department) ||
                inferDepartmentFromCategory(resolvedCategory) ||
                (String(item.ingredient_id || '').startsWith('b-')
                  ? 'Kitchen'
                  : /^\d+$/.test(String(item.ingredient_id || ''))
                    ? 'Bar'
                    : undefined);

              return {
                ...item,
                department: resolvedDept,
                category: resolvedCategory,
                image: item.image || cmsRef?.image || '',
                sourcing: autoSourcing,
                effective_cost_per_unit: calculateEffectiveCost(autoSourcing, item.yield_pct || 100)
              };
            });
          }
        } catch {}
      }
    }

    setItems(loadedItems);
    if (loadedItems.length > 0) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(loadedItems));
      } catch {}
    }
    setIsLoading(false);
  };

  // Save to ProdCalc table, LocalStorage, and department/category metadata mirror
  const saveItems = async (updatedList: ProdcalcIngredientPrice[]) => {
    if (isReadOnly) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(updatedList));

      const metaMap: Record<string, IngredientMetaEntry> = {};
      updatedList.forEach((item) => {
        if (item.department || item.category) {
          metaMap[item.ingredient_id] = {
            ...(item.department ? { department: item.department } : {}),
            ...(item.category ? { category: item.category } : {})
          };
        }
      });
      localStorage.setItem(metaStorageKey, JSON.stringify(metaMap));

      if (supabase) {
        const payload = updatedList.map(item => ({
          id: item.id,
          ingredient_id: item.ingredient_id,
          ingredient_name: item.ingredient_name,
          ingredient_brand: item.ingredient_brand,
          ingredient_unit: item.ingredient_unit,
          size_per_unit: item.size_per_unit || item.ingredient_unit,
          yield_pct: item.yield_pct,
          sourcing: item.sourcing,
          effective_cost_per_unit: item.effective_cost_per_unit,
          branch: item.branch,
          updated_at: new Date().toISOString()
        }));

        await supabase
          .from('prodcalc_ingredient_prices')
          .upsert(payload, { onConflict: 'ingredient_id,branch' });

        await supabase
          .from('app_settings')
          .upsert(
            {
              branch: currentBranch,
              setting_key: 'prodcalc_ingredient_meta',
              setting_value: metaMap,
              updated_at: new Date().toISOString()
            },
            { onConflict: 'branch,setting_key' }
          );
      }
    } catch (err) {
      console.warn('prodcalc_ingredient_prices save note:', err);
    }
  };

  useEffect(() => {
    loadData();
  }, [currentBranch]);

  // Update a single item's yield or sourcing
  const handleUpdateItem = (updated: ProdcalcIngredientPrice) => {
    if (isReadOnly) return;
    const autoSourcing = autoSelectHighestPriceSourcing(updated.sourcing);
    const effectiveCost = calculateEffectiveCost(autoSourcing, updated.yield_pct);
    const finalItem = {
      ...updated,
      sourcing: autoSourcing,
      effective_cost_per_unit: effectiveCost
    };

    const nextList = items.map(item => item.id === finalItem.id ? finalItem : item);
    setItems(nextList);
    saveItems(nextList);
  };

  // Reset an item's pricing (does NOT affect CMS data)
  const handleResetPricing = (item: ProdcalcIngredientPrice) => {
    if (isReadOnly) return;
    if (window.confirm(`ต้องการล้างข้อมูลราคาของ "${item.ingredient_name}" ใน ProdCalc หรือไม่? (ข้อมูลสต็อกใน CMS จะไม่ได้รับผลกระทบ)`)) {
      const resetItem: ProdcalcIngredientPrice = {
        ...item,
        yield_pct: 100,
        sourcing: [{
          id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 9),
          source_name: 'Makro',
          price: 0,
          qty: 1,
          unit: item.ingredient_unit,
          is_default: true
        }],
        effective_cost_per_unit: 0
      };
      const nextList = items.map(it => it.id === item.id ? resetItem : it);
      setItems(nextList);
      saveItems(nextList);
    }
  };

  // Department counts & scoped categories
  const departmentOptions = useMemo(() => {
    const barCount = items.filter((i) => i.department === 'Bar').length;
    const kitchenCount = items.filter((i) => i.department === 'Kitchen').length;
    return [
      { value: 'ALL' as DepartmentFilter, label: 'ทั้งหมด', icon: <LayoutGrid size={12} />, count: items.length },
      { value: 'Bar' as DepartmentFilter, label: 'บาร์', icon: <Coffee size={12} />, count: barCount },
      { value: 'Kitchen' as DepartmentFilter, label: 'ครัว', icon: <ChefHat size={12} />, count: kitchenCount },
    ];
  }, [items]);

  const deptScopedItems = useMemo(() => {
    if (departmentFilter === 'ALL') return items;
    return items.filter((i) => i.department === departmentFilter);
  }, [items, departmentFilter]);

  // Available categories within selected department
  const categories = useMemo(() => {
    const set = new Set<string>();
    deptScopedItems.forEach(i => {
      if (i.category) set.add(i.category);
    });
    return Array.from(set);
  }, [deptScopedItems]);

  useEffect(() => {
    if (categoryFilter !== 'ALL' && !categories.includes(categoryFilter)) {
      setCategoryFilter('ALL');
    }
  }, [categories, categoryFilter]);

  const categoryOptions = useMemo(() => [
    { value: 'ALL', label: 'ทุกหมวดหมู่', count: deptScopedItems.length },
    ...categories.map(cat => ({
      value: cat,
      label: cat,
      count: deptScopedItems.filter(i => i.category === cat).length
    }))
  ], [categories, deptScopedItems]);

  // Filtered ingredients
  const filteredItems = useMemo(() => {
    return deptScopedItems.filter(item => {
      const matchSearch =
        item.ingredient_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (item.ingredient_brand && item.ingredient_brand.toLowerCase().includes(searchTerm.toLowerCase()));

      const matchCategory = categoryFilter === 'ALL' || item.category === categoryFilter;
      const matchPriced = !showPricedOnly || item.effective_cost_per_unit > 0;

      return matchSearch && matchCategory && matchPriced;
    });
  }, [deptScopedItems, searchTerm, categoryFilter, showPricedOnly]);

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // EXPORT TEMPLATE / EXPORT DATA / IMPORT EXCEL
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  const handleDownloadTemplate = () => {
    try {
      const templateRows = [
        {
          'ชื่อวัตถุดิบ': 'ผงมัทฉะเกรดพิธีการ',
          'แผนก (บาร์/ครัว)': 'บาร์',
          'หมวดหมู่': 'Powders',
          'ยี่ห้อ': 'Kyoto',
          'ขนาด/หน่วย': '1 ถุง (100 กรัม)',
          'หน่วย': 'ถุง',
          'แหล่งซื้อ (Vendor)': 'นิยมหวาน',
          'ราคา (บาท)': 450,
          'ปริมาณ': 100,
          'หน่วยที่ใช้คำนวณ': 'กรัม',
          'Yield %': 100
        },
        {
          'ชื่อวัตถุดิบ': 'วิปปิ้งครีม',
          'แผนก (บาร์/ครัว)': 'ครัว',
          'หมวดหมู่': 'ผลิตภัณฑ์นม (Dairy)',
          'ยี่ห้อ': 'Anchor',
          'ขนาด/หน่วย': '1 กล่อง (1,000 กรัม)',
          'หน่วย': 'กล่อง',
          'แหล่งซื้อ (Vendor)': 'Makro',
          'ราคา (บาท)': 215,
          'ปริมาณ': 1000,
          'หน่วยที่ใช้คำนวณ': 'กรัม',
          'Yield %': 95
        }
      ];

      const guideRows = [
        { 'คอลัมน์': 'ชื่อวัตถุดิบ', 'จำเป็น': 'จำเป็น', 'คำอธิบาย': 'ชื่อวัตถุดิบ (ใช้เทียบกับรายการเดิมในระบบเพื่อตรวจสอบข้อมูลซ้ำ)' },
        { 'คอลัมน์': 'แผนก (บาร์/ครัว)', 'จำเป็น': 'จำเป็น', 'คำอธิบาย': 'ระบุ "บาร์" หรือ "ครัว" (รองรับ Bar / Bakery / Kitchen)' },
        { 'คอลัมน์': 'หมวดหมู่', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'หมวดหมู่ของวัตถุดิบ เช่น Powders, ผลิตภัณฑ์นม (Dairy)' },
        { 'คอลัมน์': 'ยี่ห้อ', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'ชื่อยี่ห้อ หรือใส่ - หากไม่ระบุ' },
        { 'คอลัมน์': 'ขนาด/หน่วย', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'รายละเอียดขนาดบรรจุ เช่น 1 ถุง (1 กิโลกรัม)' },
        { 'คอลัมน์': 'หน่วย', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'หน่วยจัดซื้อ เช่น ถุง, กล่อง, ขวด' },
        { 'คอลัมน์': 'แหล่งซื้อ (Vendor)', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'ชื่อร้านค้า/ผู้จัดจำหน่าย เช่น Makro, หนมตุน' },
        { 'คอลัมน์': 'ราคา (บาท)', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'ราคาซื้อต่อแหล่งจัดจำหน่าย (ตัวเลขเท่านั้น)' },
        { 'คอลัมน์': 'ปริมาณ', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'ปริมาณที่นำมาหารหาต้นทุนต่อหน่วย (ค่าเริ่มต้น 1)' },
        { 'คอลัมน์': 'หน่วยที่ใช้คำนวณ', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'หน่วยย่อยที่ใช้คำนวณต้นทุนในสูตร เช่น กรัม, ml, ชิ้น' },
        { 'คอลัมน์': 'Yield %', 'จำเป็น': 'ไม่บังคับ', 'คำอธิบาย': 'เปอร์เซ็นต์ที่ใช้ได้จริง 1-100 (ค่าเริ่มต้น 100)' }
      ];

      const wb = XLSX.utils.book_new();
      const wsTemplate = XLSX.utils.json_to_sheet(templateRows);
      wsTemplate['!cols'] = [
        { wch: 26 },
        { wch: 16 },
        { wch: 24 },
        { wch: 14 },
        { wch: 22 },
        { wch: 12 },
        { wch: 18 },
        { wch: 12 },
        { wch: 12 },
        { wch: 18 },
        { wch: 10 }
      ];
      XLSX.utils.book_append_sheet(wb, wsTemplate, 'วัตถุดิบ_Template');

      const wsGuide = XLSX.utils.json_to_sheet(guideRows);
      wsGuide['!cols'] = [{ wch: 22 }, { wch: 12 }, { wch: 62 }];
      XLSX.utils.book_append_sheet(wb, wsGuide, 'คำแนะนำ');

      XLSX.writeFile(wb, 'ProdCalc_Ingredient_Template.xlsx');
      showToast('success', 'ดาวน์โหลดไฟล์เทมเพลต ProdCalc_Ingredient_Template.xlsx เรียบร้อยแล้ว');
    } catch (err: any) {
      showToast('error', `ไม่สามารถสร้างไฟล์เทมเพลตได้: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    }
  };

  const exportExcelRows = useMemo(() => {
    return filteredItems.map((item) => {
      const defaultSource = item.sourcing.find((s) => s.is_default) || item.sourcing[0];
      return {
        'ชื่อวัตถุดิบ': item.ingredient_name,
        'แผนก (บาร์/ครัว)': formatDepartmentLabel(item.department),
        'หมวดหมู่': item.category || '-',
        'ยี่ห้อ': item.ingredient_brand || '-',
        'ขนาด/หน่วย': item.size_per_unit || item.ingredient_unit || '-',
        'หน่วย': item.ingredient_unit || 'หน่วย',
        'แหล่งซื้อ (Vendor)': defaultSource?.source_name || 'Makro',
        'ราคา (บาท)': Number(defaultSource?.price || 0),
        'ปริมาณ': Number(defaultSource?.qty || 1),
        'หน่วยที่ใช้คำนวณ': defaultSource?.unit || item.ingredient_unit || 'หน่วย',
        'Yield %': Number(item.yield_pct || 100),
        'ต้นทุน/หน่วยหลัง Yield': Number(item.effective_cost_per_unit || 0)
      };
    });
  }, [filteredItems]);

  const exportFileName = useMemo(() => {
    const deptTag = departmentFilter === 'ALL' ? 'All' : departmentFilter;
    const now = new Date();
    const dateTag = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    return `ProdCalc_Ingredients_${currentBranch}_${deptTag}_${dateTag}`;
  }, [currentBranch, departmentFilter]);

  const mapExcelColumn = (row: Record<string, any>, keywords: string[]): string => {
    const keys = Object.keys(row);
    for (const kw of keywords) {
      const target = kw.toLowerCase().trim();
      const matchedKey = keys.find((k) => k.toLowerCase().trim() === target);
      if (matchedKey !== undefined && String(row[matchedKey] ?? '').trim() !== '') {
        return String(row[matchedKey]).trim();
      }
    }
    for (const kw of keywords) {
      const target = kw.toLowerCase().trim();
      const matchedKey = keys.find((k) => k.toLowerCase().trim().includes(target));
      if (matchedKey !== undefined && String(row[matchedKey] ?? '').trim() !== '') {
        return String(row[matchedKey]).trim();
      }
    }
    return '';
  };

  const handleExcelFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        showToast('error', 'ไม่พบแผ่นงาน (Sheet) ในไฟล์ที่เลือก');
        return;
      }

      const dataSheetName =
        workbook.SheetNames.find((name) => !name.includes('คำแนะนำ') && !name.toLowerCase().includes('guide')) ||
        workbook.SheetNames[0];
      const ws = workbook.Sheets[dataSheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: '' });

      if (!rawRows || rawRows.length === 0) {
        showToast('error', 'ไม่พบข้อมูลรายการวัตถุดิบในไฟล์ Excel กรุณาใช้ไฟล์เทมเพลต');
        return;
      }

      // Build existing item lookup maps (by name+brand and by name)
      const existingByNameBrand = new Map<string, ProdcalcIngredientPrice>();
      const existingByName = new Map<string, ProdcalcIngredientPrice>();
      items.forEach((it) => {
        const nameKey = normalizeTextKey(it.ingredient_name);
        const brandKey = it.ingredient_brand && it.ingredient_brand !== '-' ? normalizeTextKey(it.ingredient_brand) : '';
        if (nameKey) {
          existingByNameBrand.set(`${nameKey}||${brandKey}`, it);
          if (!existingByName.has(nameKey)) {
            existingByName.set(nameKey, it);
          }
        }
      });

      const seenFileKeys = new Set<string>();
      const previewRows: IngredientImportPreviewRow[] = [];

      rawRows.forEach((row, idx) => {
        const name = mapExcelColumn(row, [
          'ชื่อวัตถุดิบ',
          'ชื่อสินค้า',
          'ชื่อรายการสินค้า',
          'รายการวัตถุดิบ',
          'ingredient_name',
          'name',
          'item name'
        ]).replace(/\s+/g, ' ');

        if (!name) return;

        const deptStr = mapExcelColumn(row, ['แผนก (บาร์/ครัว)', 'แผนก', 'department', 'dept']);
        const category = mapExcelColumn(row, ['หมวดหมู่', 'category']);
        const brandRaw = mapExcelColumn(row, ['ยี่ห้อ', 'brand', 'ingredient_brand']);
        const brand = brandRaw || '-';
        const unit = mapExcelColumn(row, ['หน่วย', 'หน่วยนับ', 'unit', 'ingredient_unit']) || 'หน่วย';
        const sizePerUnit = mapExcelColumn(row, ['ขนาด/หน่วย', 'ขนาดบรรจุ', 'size_per_unit', 'size']) || unit;
        const sourceName =
          mapExcelColumn(row, ['แหล่งซื้อ (vendor)', 'แหล่งซื้อ', 'ผู้จัดจำหน่าย', 'vendor', 'supplier', 'source_name']) ||
          'Makro';

        const priceRaw = mapExcelColumn(row, ['ราคา (บาท)', 'ราคา', 'price']);
        const parsedPrice = Number(String(priceRaw).replace(/,/g, ''));
        const price = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : 0;

        const qtyRaw = mapExcelColumn(row, ['ปริมาณ', 'qty', 'quantity']);
        const parsedQty = Number(String(qtyRaw).replace(/,/g, ''));
        const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

        const sourceUnit =
          mapExcelColumn(row, ['หน่วยที่ใช้คำนวณ', 'หน่วยคำนวณ', 'calc_unit', 'source_unit']) || unit;

        const yieldRaw = mapExcelColumn(row, ['yield %', 'yield', 'yield_pct']);
        const parsedYield = Number(String(yieldRaw).replace(/[%,\s]/g, ''));
        const yieldPct =
          yieldRaw !== '' && Number.isFinite(parsedYield)
            ? Math.min(100, Math.max(1, parsedYield))
            : 100;

        const resolvedDept: 'Bar' | 'Kitchen' =
          normalizeDepartment(deptStr) ||
          inferDepartmentFromCategory(category) ||
          (departmentFilter === 'Bar' || departmentFilter === 'Kitchen' ? departmentFilter : 'Bar');

        const nameKey = normalizeTextKey(name);
        const brandKey = brand !== '-' ? normalizeTextKey(brand) : '';
        const fileKey = `${nameKey}||${brandKey}`;

        const matchedItem =
          existingByNameBrand.get(fileKey) ||
          existingByName.get(nameKey);

        if (seenFileKeys.has(fileKey)) {
          previewRows.push({
            rowIndex: idx + 2,
            ingredient_name: name,
            department: resolvedDept,
            category: category === '-' ? '' : category,
            ingredient_brand: brand,
            size_per_unit: sizePerUnit,
            ingredient_unit: unit,
            source_name: sourceName,
            price,
            qty,
            source_unit: sourceUnit,
            yield_pct: yieldPct,
            status: 'duplicate_file',
            action: 'skip',
            matchedItem
          });
        } else if (matchedItem) {
          seenFileKeys.add(fileKey);
          previewRows.push({
            rowIndex: idx + 2,
            ingredient_name: name,
            department: resolvedDept,
            category: category === '-' ? '' : category,
            ingredient_brand: brand,
            size_per_unit: sizePerUnit,
            ingredient_unit: unit,
            source_name: sourceName,
            price,
            qty,
            source_unit: sourceUnit,
            yield_pct: yieldPct,
            status: 'duplicate_existing',
            action: 'skip',
            matchedItem
          });
        } else {
          seenFileKeys.add(fileKey);
          previewRows.push({
            rowIndex: idx + 2,
            ingredient_name: name,
            department: resolvedDept,
            category: category === '-' ? '' : category,
            ingredient_brand: brand,
            size_per_unit: sizePerUnit,
            ingredient_unit: unit,
            source_name: sourceName,
            price,
            qty,
            source_unit: sourceUnit,
            yield_pct: yieldPct,
            status: 'new',
            action: 'add'
          });
        }
      });

      if (previewRows.length === 0) {
        showToast('error', 'ไม่พบแถวข้อมูลที่มีชื่อวัตถุดิบในไฟล์ กรุณาตรวจสอบหัวตารางหรือใช้ไฟล์เทมเพลต');
        return;
      }

      const hasPending = previewRows.some((r) => r.action === 'add' || r.action === 'update');
      importSave.setIsDirty(hasPending);
      setImportPreview({
        fileName: file.name,
        rows: previewRows
      });
    } catch (err: any) {
      console.error('ProdCalc Excel import error:', err);
      showToast('error', `ไม่สามารถอ่านไฟล์ Excel ได้: ${err?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`);
    } finally {
      if (excelInputRef.current) {
        excelInputRef.current.value = '';
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview || importSave.isSaving) return;

    const rowsToAdd = importPreview.rows.filter((r) => r.status === 'new' && r.action === 'add');
    const rowsToUpdate = importPreview.rows.filter((r) => r.status === 'duplicate_existing' && r.action === 'update' && r.matchedItem);

    if (rowsToAdd.length === 0 && rowsToUpdate.length === 0) {
      setImportError('กรุณาเลือกรายการใหม่อย่างน้อย 1 รายการ หรือเลือก "อัปเดตทับ" สำหรับรายการที่ซ้ำก่อนบันทึก');
      return;
    }

    setImportError(null);
    const makeId = () =>
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `imp_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    try {
      let nextList = [...items];

      // 1. Update duplicates if user opted to overwrite/update
      if (rowsToUpdate.length > 0) {
        const updateById = new Map<string, IngredientImportPreviewRow>();
        rowsToUpdate.forEach((r) => {
          if (r.matchedItem) updateById.set(r.matchedItem.id, r);
        });

        nextList = nextList.map((existing) => {
          const patch = updateById.get(existing.id);
          if (!patch) return existing;

          const existingSourcing = Array.isArray(existing.sourcing) ? [...existing.sourcing] : [];
          const srcIdx = existingSourcing.findIndex(
            (s) => normalizeTextKey(s.source_name) === normalizeTextKey(patch.source_name)
          );

          if (srcIdx >= 0) {
            existingSourcing[srcIdx] = {
              ...existingSourcing[srcIdx],
              price: patch.price,
              qty: patch.qty,
              unit: patch.source_unit
            };
          } else {
            existingSourcing.push({
              id: makeId(),
              source_name: patch.source_name,
              price: patch.price,
              qty: patch.qty,
              unit: patch.source_unit,
              is_default: existingSourcing.length === 0
            });
          }

          const autoSourcing = autoSelectHighestPriceSourcing(existingSourcing);
          const nextYield = patch.yield_pct || existing.yield_pct || 100;
          return {
            ...existing,
            department: patch.department || existing.department,
            category: patch.category || existing.category,
            ingredient_brand: patch.ingredient_brand !== '-' ? patch.ingredient_brand : existing.ingredient_brand,
            size_per_unit: patch.size_per_unit || existing.size_per_unit,
            ingredient_unit: patch.ingredient_unit || existing.ingredient_unit,
            yield_pct: nextYield,
            sourcing: autoSourcing,
            effective_cost_per_unit: calculateEffectiveCost(autoSourcing, nextYield),
            updated_at: new Date().toISOString()
          };
        });
      }

      // 2. Append newly imported items
      const addedItems: ProdcalcIngredientPrice[] = rowsToAdd.map((r, idx) => {
        const sourcingOption: SourcingOption = {
          id: makeId(),
          source_name: r.source_name,
          price: r.price,
          qty: r.qty,
          unit: r.source_unit,
          is_default: true
        };
        const autoSourcing = autoSelectHighestPriceSourcing([sourcingOption]);
        const ingId = `ing_imp_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
        return {
          id: makeId(),
          ingredient_id: ingId,
          ingredient_name: r.ingredient_name,
          ingredient_brand: r.ingredient_brand,
          ingredient_unit: r.ingredient_unit,
          size_per_unit: r.size_per_unit,
          department: r.department,
          category: r.category,
          image: '',
          yield_pct: r.yield_pct,
          sourcing: autoSourcing,
          effective_cost_per_unit: calculateEffectiveCost(autoSourcing, r.yield_pct),
          branch: currentBranch,
          updated_at: new Date().toISOString()
        };
      });

      const finalItems = [...addedItems, ...nextList];

      await importSave.runSave(async () => {
        setItems(finalItems);
        await saveItems(finalItems);
      });

      const summaryParts: string[] = [];
      if (addedItems.length > 0) summaryParts.push(`เพิ่มใหม่ ${addedItems.length} รายการ`);
      if (rowsToUpdate.length > 0) summaryParts.push(`อัปเดต ${rowsToUpdate.length} รายการ`);
      showToast('success', `นำเข้าข้อมูลวัตถุดิบสำเร็จ (${summaryParts.join(', ')})`);

      importCloseTimerRef.current = window.setTimeout(() => {
        setImportPreview(null);
        importCloseTimerRef.current = null;
      }, 350);
    } catch (err: any) {
      setImportError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูลนำเข้า');
    }
  };

  return (
    <div className="space-y-4">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* HEADER BANNER & FILTER TOOLBAR */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <PageHeaderBanner
        variant="sub"
        icon={<FlaskConical size={18} />}
        title="รายการวัตถุดิบ (Ingredient Pricing)"
        branchLabel={`สาขา: ${currentBranch}`}
        subtitle="จัดการรายการวัตถุดิบ แยกตามแผนก บาร์/ครัว · อัปเดต Yield และราคาจากแหล่งจัดซื้อเพื่อคำนวณต้นทุน"
        actions={
          <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto justify-start md:justify-end">
            {!isReadOnly && (
              <>
                <input
                  ref={excelInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                  title="ดาวน์โหลดไฟล์เทมเพลต Excel สำหรับกรอกข้อมูลวัตถุดิบ"
                >
                  <Download size={13} className="text-[#5A8A88]" />
                  <span>โหลดเทมเพลต</span>
                </button>
                <button
                  type="button"
                  onClick={() => excelInputRef.current?.click()}
                  className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                  title="นำเข้ารายการวัตถุดิบจากไฟล์ Excel (.xlsx, .xls, .csv)"
                >
                  <Upload size={13} className="text-[#5A8A88]" />
                  <span>นำเข้า Excel</span>
                </button>
              </>
            )}

            <ExportButton
              excelConfig={{
                rows: exportExcelRows,
                fileName: exportFileName,
                sheetName: 'Ingredients'
              }}
              pngConfig={{
                targetRef: tableExportRef,
                fileName: exportFileName,
                backgroundColor: '#F0F5F4'
              }}
              onExportPrint={() => window.print()}
              disabled={isLoading}
            />
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
            <div className="flex items-center gap-2 flex-1 min-w-[220px] flex-wrap">
              <div className="relative flex-1 min-w-[180px]">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none" />
                <input
                  type="text"
                  placeholder="ค้นหาชื่อวัตถุดิบ หรือยี่ห้อ..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-2.5 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88] transition-colors"
                />
              </div>

              <StandardDropdown
                label="แผนก:"
                options={departmentOptions}
                value={departmentFilter}
                onChange={setDepartmentFilter}
                ariaLabel="เลือกดูวัตถุดิบตามแผนก"
                triggerClassName="min-w-[125px]"
              />

              {categories.length > 0 && (
                <StandardDropdown
                  options={categoryOptions}
                  value={categoryFilter}
                  onChange={setCategoryFilter}
                  leadingIcon={<Filter size={12} />}
                  ariaLabel="กรองตามหมวดหมู่"
                />
              )}
            </div>

            <label className="flex items-center gap-2 cursor-pointer select-none min-h-[36px] md:min-h-0 text-[10px] md:text-[11px] text-[#2D4A49] font-medium">
              <input
                type="checkbox"
                checked={showPricedOnly}
                onChange={(e) => setShowPricedOnly(e.target.checked)}
                className="w-4 h-4 md:w-3.5 md:h-3.5 rounded accent-[#5A8A88] border-[#D4E4E3] focus:ring-0 cursor-pointer"
              />
              <span className="tabular-nums">แสดงเฉพาะที่ตั้งราคาแล้ว ({deptScopedItems.filter(i => i.effective_cost_per_unit > 0).length})</span>
            </label>
          </div>
        }
      />

      {/* Status Toast Notification */}
      {statusMessage && (
        <div
          className={`p-2.5 rounded-xl text-[10px] md:text-[11px] font-medium flex items-center justify-between animate-in fade-in duration-200 border ${
            statusMessage.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-[#E8F3F2] border-[#5A8A88]/60 text-[#2D4A49]'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'error' ? (
              <AlertCircle size={14} className="text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 size={14} className="text-[#5A8A88] shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button type="button" onClick={() => setStatusMessage(null)} className="text-[#6B8F8E] hover:text-[#2D4A49] cursor-pointer">
            <X size={13} />
          </button>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TABLE */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div ref={tableExportRef}>
      <StandardTableCard>
        <StandardTable fixedLayout minWidthClassName="min-w-[930px]">
          <colgroup>
            <col className="w-[44px]" />
            <col className="w-auto" />
            <col className="w-[130px]" />
            <col className="w-[68px]" />
            <col className="w-[82px]" />
            <col className="w-[104px]" />
            <col className="w-[148px]" />
            <col className="w-[72px]" />
            <col className="w-[96px]" />
            {!isReadOnly && <col className="w-[66px]" />}
          </colgroup>
          <StandardThead sticky={false}>
            <StandardHeaderRow>
              <StandardTh compact align="center">รูป</StandardTh>
              <StandardTh compact>ชื่อวัตถุดิบ</StandardTh>
              <StandardTh compact>หมวดหมู่</StandardTh>
              <StandardTh compact align="center">แผนก</StandardTh>
              <StandardTh compact>ยี่ห้อ</StandardTh>
              <StandardTh compact>ขนาด/หน่วย</StandardTh>
              <StandardTh compact>Sourcing (แหล่งราคา)</StandardTh>
              <StandardTh compact align="center">Yield %</StandardTh>
              <StandardTh compact align="right">ต้นทุน/หน่วย</StandardTh>
              {!isReadOnly && <StandardTh compact align="right">จัดการ</StandardTh>}
            </StandardHeaderRow>
          </StandardThead>
          <StandardTbody>
            {isLoading ? (
              <tr>
                <td colSpan={isReadOnly ? 9 : 10} className="py-10 text-center text-[#6B8F8E]">
                  <div className="flex flex-col items-center gap-2">
                    <RefreshCw size={20} className="animate-spin text-[#5A8A88]" />
                    <span className="text-[10px] md:text-[11px]">กำลังโหลดข้อมูลวัตถุดิบ...</span>
                  </div>
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <StandardTableEmpty
                colSpan={isReadOnly ? 9 : 10}
                icon={<Package size={22} />}
                title="ไม่พบรายการวัตถุดิบ"
                description={!isReadOnly ? 'สามารถกดปุ่ม "นำเข้า Excel" เพื่อเพิ่มรายการวัตถุดิบ หรือปรับเปลี่ยนตัวกรองด้านบน' : 'ลองปรับเปลี่ยนตัวกรองหรือคำค้นหาด้านบน'}
              />
            ) : (
              filteredItems.map((item, index) => {
                const defaultSource = item.sourcing.find(s => s.is_default) || item.sourcing[0];
                const hasPrice = item.effective_cost_per_unit > 0;
                const isExpanded = expandedId === item.id;
                const rowBg = index % 2 === 0 ? 'bg-white' : 'bg-[#F8FCFC]';

                return (
                  <React.Fragment key={item.id}>
                    <StandardTr className={isExpanded ? 'bg-[#E8F3F2]/80' : rowBg}>
                      {/* Image */}
                      <StandardTd compact align="center">
                        {item.image ? (
                          <img
                            src={item.image}
                            alt={item.ingredient_name}
                            className="w-7 h-7 rounded-lg object-cover mx-auto border border-[#D4E4E3]"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded-lg bg-[#E8F3F2] border border-[#D4E4E3]/60 flex items-center justify-center mx-auto text-[#5A8A88]">
                            <FlaskConical size={13} />
                          </div>
                        )}
                      </StandardTd>

                      {/* Name */}
                      <StandardTd compact>
                        <div className="font-semibold text-[#2D4A49] text-[9.5px] md:text-[10.5px] leading-[1.35] break-words">
                          {item.ingredient_name}
                        </div>
                      </StandardTd>

                      {/* Category */}
                      <StandardTd compact>
                        {item.category ? (
                          <span className="inline-block text-[9.5px] md:text-[10.5px] font-medium text-[#6B8F8E] bg-[#F0F5F4] px-1.5 py-0.5 rounded-[5px] border border-[#D4E4E3] leading-snug break-words">
                            {item.category}
                          </span>
                        ) : (
                          <span className="text-[#A8BCBB] text-[9.5px] md:text-[10.5px]">-</span>
                        )}
                      </StandardTd>

                      {/* Department */}
                      <StandardTd compact align="center" nowrap>
                        {item.department ? (
                          <span
                            className={`inline-block text-[9.5px] md:text-[10.5px] font-bold px-2 py-0.5 rounded-[5px] border whitespace-nowrap ${
                              item.department === 'Bar'
                                ? 'bg-sky-50 text-sky-700 border-sky-200'
                                : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {item.department === 'Bar' ? 'บาร์' : 'ครัว'}
                          </span>
                        ) : (
                          <span className="text-[#A8BCBB] text-[9.5px] md:text-[10.5px]">-</span>
                        )}
                      </StandardTd>

                      {/* Brand */}
                      <StandardTd compact className="text-[#6B8F8E] text-[9.5px] md:text-[10.5px] break-words">
                        {item.ingredient_brand || '-'}
                      </StandardTd>

                      {/* Size Per Unit */}
                      <StandardTd compact numeric className="text-[#2D4A49] font-medium text-[9.5px] md:text-[10.5px] leading-[1.35] break-words">
                        {item.size_per_unit || item.ingredient_unit}
                      </StandardTd>

                      {/* Sourcing */}
                      <StandardTd compact>
                        <div className="flex items-center justify-between gap-1.5">
                          {defaultSource && defaultSource.price > 0 ? (
                            <div className="min-w-0 leading-tight">
                              <div className="text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49] truncate">
                                {defaultSource.source_name}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5 whitespace-nowrap">
                                <span className="font-bold text-[#2D4A49] tabular-nums text-[9.5px] md:text-[10.5px]">
                                  ฿{defaultSource.price.toLocaleString()}
                                </span>
                                <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums">
                                  /{defaultSource.qty} {defaultSource.unit}
                                </span>
                                {item.sourcing.length > 1 && (
                                  <span className="text-[9.5px] md:text-[10.5px] bg-[#E8F3F2] text-[#5A8A88] border border-[#D4E4E3] px-1 py-0.2 rounded-[5px] font-bold tabular-nums shrink-0">
                                    +{item.sourcing.length - 1}
                                  </span>
                                )}
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[6px] text-[9.5px] md:text-[10.5px] font-semibold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap shrink-0">
                              <AlertTriangle size={10} className="shrink-0" />
                              ยังไม่ตั้งราคา
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : item.id)}
                            title={isExpanded ? 'ซ่อนแหล่งราคา' : (isReadOnly ? 'ดูแหล่งราคา' : 'จัดการแหล่งราคา')}
                            aria-label={isExpanded ? 'ซ่อนแหล่งราคา' : (isReadOnly ? 'ดูแหล่งราคา' : 'จัดการแหล่งราคา')}
                            aria-expanded={isExpanded}
                            className={`w-[28px] h-[28px] md:w-[26px] md:h-[26px] rounded-[6px] border transition-colors inline-flex items-center justify-center cursor-pointer shrink-0 ${
                              isExpanded
                                ? 'bg-[#5A8A88] border-[#5A8A88] text-white hover:bg-[#476E6C]'
                                : 'border-[#D4E4E3] bg-white text-[#5A8A88] hover:bg-[#E8F3F2] hover:border-[#5A8A88]'
                            }`}
                          >
                            {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>
                        </div>
                      </StandardTd>

                      {/* Yield % */}
                      <StandardTd compact align="center" nowrap>
                        <div className="inline-flex items-center justify-center gap-1">
                          <input
                            type="number"
                            disabled={isReadOnly}
                            min="1"
                            max="100"
                            value={item.yield_pct}
                            onChange={(e) => {
                              if (isReadOnly) return;
                              const val = Math.min(100, Math.max(1, Number(e.target.value) || 100));
                              handleUpdateItem({ ...item, yield_pct: val });
                            }}
                            className={`w-11 h-[26px] md:h-[28px] text-center rounded-[6px] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] font-bold tabular-nums outline-none focus:border-[#5A8A88] bg-white disabled:bg-[#F0F5F4] disabled:cursor-not-allowed ${
                              item.yield_pct === 100 ? 'text-emerald-600' : item.yield_pct >= 70 ? 'text-[#2D4A49]' : 'text-amber-600'
                            }`}
                          />
                          <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-semibold">%</span>
                        </div>
                      </StandardTd>

                      {/* Effective Cost Per Unit */}
                      <StandardTd compact align="right" numeric nowrap>
                        {hasPrice ? (
                          <div className="inline-flex flex-col items-end">
                            <span className="px-2 py-0.5 rounded-[6px] bg-[#E8F3F2] border border-[#D4E4E3] font-bold text-[9.5px] md:text-[10.5px] text-[#2D4A49] tabular-nums whitespace-nowrap">
                              ฿{item.effective_cost_per_unit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] mt-0.5 whitespace-nowrap">
                              ต่อ {defaultSource?.unit || item.ingredient_unit}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#A8BCBB] tabular-nums text-[9.5px] md:text-[10.5px]">—</span>
                        )}
                      </StandardTd>

                      {/* Actions */}
                      {!isReadOnly && (
                        <StandardTd compact align="right" nowrap>
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingItem(item)}
                              title="แก้ไขราคาและแหล่งซื้อ"
                              className="w-[28px] h-[28px] md:w-[26px] md:h-[26px] inline-flex items-center justify-center rounded-[6px] border border-transparent text-[#5A8A88] hover:bg-[#E8F3F2] hover:border-[#D4E4E3] transition-colors cursor-pointer shrink-0"
                            >
                              <Edit3 size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResetPricing(item)}
                              title="ล้างข้อมูลราคาใน ProdCalc"
                              className="w-[28px] h-[28px] md:w-[26px] md:h-[26px] inline-flex items-center justify-center rounded-[6px] border border-transparent text-rose-500 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer shrink-0"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </StandardTd>
                      )}
                    </StandardTr>

                      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
                      {/* EXPANDED SOURCING PANEL */}
                      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
                      {isExpanded && (
                        <tr className="bg-[#EAF2F1]/75">
                          <td colSpan={isReadOnly ? 9 : 10} className="px-3 py-3 sm:px-4 sm:py-3.5 border-b-2 border-[#5A8A88]/30">
                            <div className="bg-white rounded-xl border border-[#5A8A88]/40 border-l-4 border-l-[#5A8A88] shadow-[0_4px_14px_rgba(45,74,73,0.08)] overflow-hidden">
                              <div className="bg-[#F4F9F8] px-3.5 py-2.5 border-b border-[#D4E4E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="inline-flex items-center gap-1.5 font-bold text-[#2D4A49] text-[12px] md:text-[13px] leading-snug">
                                      <Package size={14} className="text-[#5A8A88] shrink-0" />
                                      <span>แหล่งจัดซื้อ (Sourcing Options)</span>
                                    </span>
                                    <span className="text-[10px] md:text-[11px] font-semibold text-[#5A8A88] bg-white px-2 py-0.5 rounded-[5px] border border-[#D4E4E3]">
                                      {item.ingredient_name}
                                    </span>
                                  </div>
                                  {!isReadOnly && (
                                    <p className="text-[10px] md:text-[11px] text-[#6B8F8E] leading-relaxed">
                                      คลิก ⭐ เพื่อเลือกเป็นราคาหลัก (ระบบจะเลือกรายการราคาสูงสุดให้อัตโนมัติ)
                                    </p>
                                  )}
                                </div>

                                {!isReadOnly && (
                                  <div className="flex items-center justify-end gap-2 w-full sm:w-auto shrink-0">
                                    {/* ปุ่ม เพิ่มแหล่งซื้อ */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const newSource: SourcingOption = {
                                          id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 9),
                                          source_name: '',
                                          price: 0,
                                          qty: 1,
                                          unit: item.ingredient_unit,
                                          is_default: false
                                        };
                                        handleUpdateItem({
                                          ...item,
                                          sourcing: [...item.sourcing, newSource]
                                        });
                                      }}
                                      className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white text-[#2D4A49] border border-[#5A8A88] hover:bg-[#5A8A88] hover:text-white text-[10px] md:text-[11px] font-[600] inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-2xs cursor-pointer"
                                    >
                                      <Plus size={13} className="shrink-0" />
                                      <span>เพิ่มแหล่งซื้อ</span>
                                    </button>

                                    {/* ปุ่ม บันทึก (Save button) */}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleUpdateItem(item);
                                        const effectiveCost = calculateEffectiveCost(item.sourcing, item.yield_pct);
                                        const unitLabel = item.sourcing.find(s => s.is_default)?.unit || item.ingredient_unit;
                                        sendDiscordNotification(
                                          `🧮 **[อัปเดตราคาวัตถุดิบ ProdCalc - สาขา ${currentBranch}]**\n` +
                                          `📦 วัตถุดิบ: ${item.ingredient_name}\n` +
                                          `🧪 Yield: ${item.yield_pct}%\n` +
                                          `💰 ต้นทุนสุทธิ: ฿${effectiveCost.toFixed(2)} / ${unitLabel}`,
                                          'notifyOnProdCalcIngredients'
                                        );
                                        setExpandedId(null);
                                      }}
                                      className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-[600] inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 active:scale-95 transition-all shadow-xs cursor-pointer"
                                      title="บันทึกข้อมูลแหล่งจัดซื้อ"
                                    >
                                      <Save size={13} className="shrink-0" />
                                      <span>บันทึก</span>
                                    </button>
                                  </div>
                                )}
                              </div>

                              <div className="p-3 bg-white">
                                <StandardTableCard className="border-[#D4E4E3] shadow-none">
                                  <StandardTable minWidthClassName="min-w-[640px]">
                                    <StandardThead sticky={false}>
                                      <tr className="bg-[#E8F3F2] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold tracking-wide border-b border-[#D4E4E3]">
                                        <StandardTh compact align="center" className="w-[72px] !border-r !border-[#D4E4E3]/80">ราคาหลัก</StandardTh>
                                        <StandardTh compact className="!border-r !border-[#D4E4E3]/80">ชื่อแหล่งซื้อ (Vendor/Store)</StandardTh>
                                        <StandardTh compact className="w-32 !border-r !border-[#D4E4E3]/80">ราคา (บาท)</StandardTh>
                                        <StandardTh compact className="w-24 !border-r !border-[#D4E4E3]/80">ปริมาณ</StandardTh>
                                        <StandardTh compact className="w-28 !border-r !border-[#D4E4E3]/80">หน่วย</StandardTh>
                                        <StandardTh compact align="right" className="w-28 !border-r !border-[#D4E4E3]/80">ต้นทุน/หน่วยดิบ</StandardTh>
                                        <StandardTh compact align="center" className="w-11"></StandardTh>
                                      </tr>
                                    </StandardThead>
                                    <StandardTbody>
                                      {item.sourcing.map((source, sIdx) => {
                                        const rawCost = source.qty > 0 ? source.price / source.qty : 0;
                                        return (
                                          <StandardTr
                                            key={source.id}
                                            className={source.is_default ? 'bg-amber-50/70 hover:bg-amber-50/95' : 'bg-white hover:bg-[#F4F9F8]'}
                                          >
                                            {/* Default Radio */}
                                            <StandardTd compact align="center">
                                              <button
                                                type="button"
                                                disabled={isReadOnly}
                                                onClick={() => {
                                                  if (isReadOnly) return;
                                                  const updatedSourcing = item.sourcing.map((s, i) => ({
                                                    ...s,
                                                    is_default: i === sIdx
                                                  }));
                                                  handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                }}
                                                title={isReadOnly ? undefined : (source.is_default ? 'ราคานี้ถูกตั้งเป็นค่าเริ่มต้น' : 'คลิกเพื่อตั้งเป็นราคาเริ่มต้น')}
                                                className={`w-[28px] h-[28px] md:w-[26px] md:h-[26px] inline-flex items-center justify-center rounded-[6px] border transition-all cursor-pointer disabled:cursor-default ${
                                                  source.is_default
                                                    ? 'bg-amber-100/80 border-amber-300 text-amber-500 shadow-2xs'
                                                    : 'bg-white border-[#D4E4E3] text-slate-300 hover:border-amber-300 hover:text-amber-400'
                                                }`}
                                              >
                                                <Star
                                                  size={14}
                                                  className={source.is_default ? 'fill-amber-400 text-amber-500' : 'text-slate-300'}
                                                />
                                              </button>
                                            </StandardTd>

                                            {/* Source Name */}
                                            <StandardTd compact>
                                              <input
                                                type="text"
                                                disabled={isReadOnly}
                                                placeholder="เช่น Makro, Shopee, Tops"
                                                value={source.source_name}
                                                onChange={(e) => {
                                                  if (isReadOnly) return;
                                                  const updatedSourcing = [...item.sourcing];
                                                  updatedSourcing[sIdx].source_name = e.target.value;
                                                  handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                }}
                                                className="w-full h-[26px] md:h-[28px] px-2.5 rounded-[7px] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none focus:border-[#5A8A88] bg-white disabled:bg-[#F0F5F4] disabled:cursor-not-allowed"
                                              />
                                            </StandardTd>

                                            {/* Price */}
                                            <StandardTd compact>
                                              <div className="relative">
                                                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] text-[9.5px] md:text-[10.5px]">฿</span>
                                                <input
                                                  type="number"
                                                  disabled={isReadOnly}
                                                  step="any"
                                                  min="0"
                                                  placeholder="0.00"
                                                  value={source.price || ''}
                                                  onChange={(e) => {
                                                    if (isReadOnly) return;
                                                    const updatedSourcing = [...item.sourcing];
                                                    updatedSourcing[sIdx].price = Number(e.target.value) || 0;
                                                    handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                  }}
                                                  className="w-full h-[26px] md:h-[28px] pl-6 pr-2 rounded-[7px] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#2D4A49] tabular-nums font-bold outline-none focus:border-[#5A8A88] bg-white text-right disabled:bg-[#F0F5F4] disabled:cursor-not-allowed"
                                                />
                                              </div>
                                            </StandardTd>

                                            {/* Qty */}
                                            <StandardTd compact>
                                              <input
                                                type="number"
                                                disabled={isReadOnly}
                                                step="any"
                                                min="0.001"
                                                value={source.qty || 1}
                                                onChange={(e) => {
                                                  if (isReadOnly) return;
                                                  const updatedSourcing = [...item.sourcing];
                                                  updatedSourcing[sIdx].qty = Number(e.target.value) || 1;
                                                  handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                }}
                                                className="w-full h-[26px] md:h-[28px] px-2 rounded-[7px] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#2D4A49] tabular-nums outline-none focus:border-[#5A8A88] bg-white text-center disabled:bg-[#F0F5F4] disabled:cursor-not-allowed"
                                              />
                                            </StandardTd>

                                            {/* Unit */}
                                            <StandardTd compact>
                                              <input
                                                type="text"
                                                disabled={isReadOnly}
                                                value={source.unit}
                                                onChange={(e) => {
                                                  if (isReadOnly) return;
                                                  const updatedSourcing = [...item.sourcing];
                                                  updatedSourcing[sIdx].unit = e.target.value;
                                                  handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                }}
                                                className="w-full h-[26px] md:h-[28px] px-2 rounded-[7px] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none focus:border-[#5A8A88] bg-white text-center disabled:bg-[#F0F5F4] disabled:cursor-not-allowed"
                                              />
                                            </StandardTd>

                                            {/* Raw Cost */}
                                            <StandardTd compact align="right" numeric nowrap>
                                              <span className={`text-[9.5px] md:text-[10.5px] tabular-nums ${source.is_default ? 'font-bold text-[#2D4A49]' : 'font-semibold text-[#6B8F8E]'}`}>
                                                ฿{rawCost.toFixed(2)}
                                              </span>
                                            </StandardTd>

                                            {/* Delete Source */}
                                            <StandardTd compact align="center">
                                              {!isReadOnly && item.sourcing.length > 1 && (
                                                <button
                                                  type="button"
                                                  title="ลบแหล่งซื้อนี้"
                                                  onClick={() => {
                                                    const updatedSourcing = item.sourcing.filter((_, i) => i !== sIdx);
                                                    if (source.is_default && updatedSourcing.length > 0) {
                                                      updatedSourcing[0].is_default = true;
                                                    }
                                                    handleUpdateItem({ ...item, sourcing: updatedSourcing });
                                                  }}
                                                  className="w-[28px] h-[28px] md:w-[26px] md:h-[26px] inline-flex items-center justify-center rounded-[6px] text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                                >
                                                  <X size={13} />
                                                </button>
                                              )}
                                            </StandardTd>
                                          </StandardTr>
                                        );
                                      })}
                                    </StandardTbody>
                                  </StandardTable>
                                </StandardTableCard>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </StandardTbody>
          </StandardTable>
      </StandardTableCard>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* EDIT MODAL */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {!isReadOnly && editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs">
          <div className="bg-white border border-[#D4E4E3] rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-3.5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2.5 border-b border-[#D4E4E3]">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-[8px] bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center">
                  <Edit3 size={14} />
                </div>
                <h3 className="font-bold text-[#2D4A49] text-[14px] md:text-[15px] leading-snug">
                  แก้ไขราคาวัตถุดิบ: {editingItem.ingredient_name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="w-[36px] h-[36px] md:w-[28px] md:h-[28px] flex items-center justify-center text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                title="ปิด"
                aria-label="ปิด"
              >
                <X size={15} />
              </button>
            </div>

            {/* Yield Input */}
            <div className="space-y-1.5">
              <label className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49] flex items-center justify-between">
                <span>Yield % (เปอร์เซ็นต์ที่ใช้งานได้จริงหลังเตรียม)</span>
                <span className="text-[10px] md:text-[11px] font-bold tabular-nums text-[#5A8A88]">
                  {editingItem.yield_pct}%
                </span>
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  type="range"
                  min="1"
                  max="100"
                  value={editingItem.yield_pct}
                  onChange={(e) => { setEditingItem({ ...editingItem, yield_pct: Number(e.target.value) }); markEditDirty(); }}
                  className="flex-1 accent-[#5A8A88] cursor-pointer"
                />
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={editingItem.yield_pct}
                  onChange={(e) => { setEditingItem({ ...editingItem, yield_pct: Math.min(100, Math.max(1, Number(e.target.value) || 100)) }); markEditDirty(); }}
                  className="w-16 h-[38px] md:w-14 md:h-[32px] text-center rounded-[8px] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-bold tabular-nums outline-none focus:border-[#5A8A88]"
                />
              </div>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                เช่น มะม่วง 1 กก. หลังปอกเหลือ 800 กรัม = Yield 80% (ระบบจะปรับต้นทุนขึ้นให้สอดคล้องกับส่วนที่สูญเสีย)
              </p>
            </div>

            {/* Calculation Preview */}
            <div className="bg-[#E8F3F2] border border-[#5A8A88]/60 p-3 rounded-xl space-y-1">
              <div className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#5A8A88]" />
                <span>สรุปต้นทุนจริงหลังคำนวณ Yield</span>
              </div>
              <div className="text-[14px] md:text-[15px] font-black text-[#2D4A49] tabular-nums">
                ฿ {calculateEffectiveCost(editingItem.sourcing, editingItem.yield_pct).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E] ml-1.5">
                  / {editingItem.sourcing.find(s => s.is_default)?.unit || editingItem.ingredient_unit}
                </span>
              </div>
            </div>

            {/* Modal Buttons */}
            <div className="flex items-center justify-end gap-2 pt-1.5">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                disabled={isEditSaving}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] border border-[#D4E4E3] bg-white text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium hover:bg-[#F0F5F4] transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <SaveButton
                label="บันทึก"
                isSaving={isEditSaving}
                isDirty={isEditDirty}
                justSaved={justSavedEdit}
                onClick={async () => {
                  await runEditSave(async () => {
                    handleUpdateItem(editingItem);
                    const effectiveCost = calculateEffectiveCost(editingItem.sourcing, editingItem.yield_pct);
                    const unitLabel = editingItem.sourcing.find(s => s.is_default)?.unit || editingItem.ingredient_unit;
                    sendDiscordNotification(
                      `🧮 **[อัปเดต Yield & ต้นทุน ProdCalc - สาขา ${currentBranch}]**\n` +
                      `📦 วัตถุดิบ: ${editingItem.ingredient_name}\n` +
                      `🧪 Yield: ${editingItem.yield_pct}%\n` +
                      `💰 ต้นทุนสุทธิ: ฿${effectiveCost.toFixed(2)} / ${unitLabel}`,
                      'notifyOnProdCalcIngredients'
                    );
                  });
                  if (closeModalTimerRef.current !== null) {
                    window.clearTimeout(closeModalTimerRef.current);
                  }
                  closeModalTimerRef.current = window.setTimeout(() => {
                    setEditingItem(null);
                  }, 350);
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* EXCEL IMPORT PREVIEW & CONFIRM MODAL */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {!isReadOnly && importPreview && (() => {
        const totalRows = importPreview.rows.length;
        const newRows = importPreview.rows.filter((r) => r.status === 'new');
        const dupExistingRows = importPreview.rows.filter((r) => r.status === 'duplicate_existing');
        const dupFileRows = importPreview.rows.filter((r) => r.status === 'duplicate_file');

        const selectedAddCount = newRows.filter((r) => r.action === 'add').length;
        const selectedUpdateCount = dupExistingRows.filter((r) => r.action === 'update').length;
        const allNewSelected = newRows.length > 0 && selectedAddCount === newRows.length;
        const allDupUpdateSelected = dupExistingRows.length > 0 && selectedUpdateCount === dupExistingRows.length;
        const hasPendingImportAction = selectedAddCount > 0 || selectedUpdateCount > 0;

        const updateDirtyFromRows = (rows: IngredientImportPreviewRow[]) => {
          importSave.setIsDirty(rows.some((r) => r.action === 'add' || r.action === 'update'));
        };

        const toggleSelectAllNew = (checked: boolean) => {
          setImportPreview((prev) => {
            if (!prev) return null;
            const nextRows = prev.rows.map((r) =>
              r.status === 'new' ? { ...r, action: checked ? ('add' as const) : ('skip' as const) } : r
            );
            updateDirtyFromRows(nextRows);
            return { ...prev, rows: nextRows };
          });
        };

        const toggleAllDupUpdate = (updateAll: boolean) => {
          setImportPreview((prev) => {
            if (!prev) return null;
            const nextRows = prev.rows.map((r) =>
              r.status === 'duplicate_existing'
                ? { ...r, action: updateAll ? ('update' as const) : ('skip' as const) }
                : r
            );
            updateDirtyFromRows(nextRows);
            return { ...prev, rows: nextRows };
          });
        };

        const toggleRowAction = (rowIdx: number) => {
          setImportPreview((prev) => {
            if (!prev) return null;
            const nextRows = prev.rows.map((r, i) => {
              if (i !== rowIdx) return r;
              if (r.status === 'new') {
                return { ...r, action: r.action === 'add' ? ('skip' as const) : ('add' as const) };
              }
              if (r.status === 'duplicate_existing') {
                return { ...r, action: r.action === 'update' ? ('skip' as const) : ('update' as const) };
              }
              return r;
            });
            updateDirtyFromRows(nextRows);
            return { ...prev, rows: nextRows };
          });
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="bg-[#2D4A49] text-white p-3.5 px-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet size={18} className="text-[#A8BCBB] shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-[14px] md:text-[15px] font-bold leading-snug truncate">
                      ตรวจสอบและยืนยันการนำเข้าวัตถุดิบจาก Excel
                    </h3>
                    <p className="text-[10px] md:text-[11px] text-white/75 truncate mt-0.5 tabular-nums">
                      ไฟล์: {importPreview.fileName} · เทียบกับรายการเดิมในระบบ ({items.length} รายการ)
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (importSave.isSaving) return;
                    setImportPreview(null);
                    setImportError(null);
                  }}
                  disabled={importSave.isSaving}
                  className="w-[36px] h-[36px] md:w-[28px] md:h-[28px] flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                  title="ปิด"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 space-y-3 overflow-y-auto flex-1 bg-[#F8FCFC]">
                {/* Summary Comparison Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">พบในไฟล์ทั้งหมด</div>
                    <div className="text-[16px] font-bold text-[#2D4A49] tabular-nums mt-0.5">{totalRows}</div>
                  </div>
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-emerald-700">รายการใหม่ (เพิ่ม)</div>
                    <div className="text-[16px] font-bold text-emerald-700 tabular-nums mt-0.5">
                      {selectedAddCount} <span className="text-[10px] md:text-[11px] font-medium">/ {newRows.length}</span>
                    </div>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-amber-700">ซ้ำกับรายการเดิม</div>
                    <div className="text-[16px] font-bold text-amber-700 tabular-nums mt-0.5">
                      {dupExistingRows.length}
                      {selectedUpdateCount > 0 && (
                        <span className="text-[10px] md:text-[11px] font-semibold ml-1 text-[#2D4A49]">
                          (อัปเดต {selectedUpdateCount})
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="bg-slate-100/80 border border-slate-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-slate-600">ซ้ำในไฟล์ (ข้าม)</div>
                    <div className="text-[16px] font-bold text-slate-600 tabular-nums mt-0.5">{dupFileRows.length}</div>
                  </div>
                </div>

                {/* Batch Action Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex flex-wrap items-center gap-3">
                    {newRows.length > 0 && (
                      <label className="inline-flex items-center gap-2 text-[10px] md:text-[11px] font-semibold text-[#2D4A49] cursor-pointer select-none min-h-[32px] md:min-h-0">
                        <input
                          type="checkbox"
                          checked={allNewSelected}
                          onChange={(e) => toggleSelectAllNew(e.target.checked)}
                          className="w-4 h-4 md:w-3.5 md:h-3.5 rounded border-[#D4E4E3] accent-[#2D4A49] cursor-pointer"
                        />
                        <span>เลือกรายการใหม่ทั้งหมด ({newRows.length})</span>
                      </label>
                    )}

                    {dupExistingRows.length > 0 && (
                      <label className="inline-flex items-center gap-2 text-[10px] md:text-[11px] font-semibold text-amber-800 cursor-pointer select-none min-h-[32px] md:min-h-0">
                        <input
                          type="checkbox"
                          checked={allDupUpdateSelected}
                          onChange={(e) => toggleAllDupUpdate(e.target.checked)}
                          className="w-4 h-4 md:w-3.5 md:h-3.5 rounded border-amber-300 accent-amber-600 cursor-pointer"
                        />
                        <span>อัปเดตทับรายการเดิมที่ซ้ำทั้งหมด ({dupExistingRows.length})</span>
                      </label>
                    )}
                  </div>

                  {newRows.length === 0 && dupExistingRows.length > 0 && selectedUpdateCount === 0 && (
                    <div className="w-full p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] md:text-[11px] font-medium flex items-center gap-2">
                      <Info size={14} className="shrink-0 text-amber-600" />
                      <span>ทุกรายการในไฟล์ตรงกับวัตถุดิบที่มีอยู่แล้ว ค่าเริ่มต้นจะข้ามรายการซ้ำทั้งหมด หรือติ๊กเลือก "อัปเดตทับ" หากต้องการอัปเดตราคา/Yield จากไฟล์</span>
                    </div>
                  )}
                </div>

                {/* Comparison Table */}
                <div className="bg-white border border-[#D4E4E3] rounded-xl overflow-hidden shadow-2xs">
                  <div className="max-h-[320px] overflow-auto overscroll-none scrollbar-thin isolate">
                    <table className="w-full text-[9.5px] md:text-[10.5px] text-left min-w-[700px]">
                      <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold sticky top-0 z-10 whitespace-nowrap">
                        <tr>
                          <th className="py-2 px-2.5 w-[52px] text-center border-r border-[#3D6B69]/70">เลือก</th>
                          <th className="py-2 px-2 w-[48px] text-center border-r border-[#3D6B69]/70">แถว</th>
                          <th className="py-2 px-2.5 border-r border-[#3D6B69]/70">ชื่อวัตถุดิบ</th>
                          <th className="py-2 px-2 w-[66px] text-center border-r border-[#3D6B69]/70">แผนก</th>
                          <th className="py-2 px-2.5 border-r border-[#3D6B69]/70">ยี่ห้อ / ขนาด</th>
                          <th className="py-2 px-2.5 border-r border-[#3D6B69]/70">แหล่งซื้อ & ราคา</th>
                          <th className="py-2 px-2 w-[64px] text-center border-r border-[#3D6B69]/70">Yield</th>
                          <th className="py-2 px-2.5 w-[195px]">ผลการเทียบกับรายการเดิม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                        {importPreview.rows.map((row, i) => {
                          const isSelectable = row.status === 'new' || row.status === 'duplicate_existing';
                          const isChecked = row.action === 'add' || row.action === 'update';
                          const matchedDefaultSource = row.matchedItem?.sourcing.find((s) => s.is_default) || row.matchedItem?.sourcing[0];

                          return (
                            <tr
                              key={`${row.rowIndex}-${row.ingredient_name}-${i}`}
                              onClick={() => {
                                if (isSelectable) toggleRowAction(i);
                              }}
                              className={`transition-colors ${
                                row.status === 'duplicate_file'
                                  ? 'bg-slate-50/80 text-[#6B8F8E]'
                                  : isChecked
                                    ? 'bg-emerald-50/25 hover:bg-[#F4F9F8] cursor-pointer'
                                    : 'bg-amber-50/20 hover:bg-[#F4F9F8] cursor-pointer'
                              }`}
                            >
                              <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  disabled={!isSelectable}
                                  onChange={() => toggleRowAction(i)}
                                  className="w-4 h-4 md:w-3.5 md:h-3.5 rounded border-[#D4E4E3] accent-[#2D4A49] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2 px-2 text-center text-[#6B8F8E] tabular-nums">{row.rowIndex}</td>
                              <td className="py-2 px-2.5 font-semibold text-[#2D4A49]">
                                <div>{row.ingredient_name}</div>
                                {row.category && (
                                  <span className="text-[9.5px] md:text-[10.5px] font-normal text-[#6B8F8E]">{row.category}</span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-center">
                                <span
                                  className={`inline-block px-1.5 py-0.5 rounded-[5px] text-[9.5px] md:text-[10.5px] font-bold border whitespace-nowrap ${
                                    row.department === 'Bar'
                                      ? 'bg-sky-50 text-sky-700 border-sky-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                >
                                  {row.department === 'Bar' ? 'บาร์' : 'ครัว'}
                                </span>
                              </td>
                              <td className="py-2 px-2.5 text-[#6B8F8E]">
                                <div className="text-[#2D4A49]">{row.ingredient_brand}</div>
                                <div className="text-[9.5px] md:text-[10.5px]">{row.size_per_unit || row.ingredient_unit}</div>
                              </td>
                              <td className="py-2 px-2.5 tabular-nums">
                                <div className="font-semibold text-[#2D4A49]">{row.source_name}</div>
                                <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">
                                  ฿{row.price.toLocaleString()} / {row.qty} {row.source_unit}
                                </div>
                              </td>
                              <td className="py-2 px-2 text-center font-semibold text-[#2D4A49] tabular-nums">
                                {row.yield_pct}%
                              </td>
                              <td className="py-2 px-2.5">
                                {row.status === 'new' ? (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold border whitespace-nowrap ${
                                      row.action === 'add'
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-slate-100 text-slate-600 border-slate-200'
                                    }`}
                                  >
                                    <CheckCircle2 size={11} />
                                    {row.action === 'add' ? 'รายการใหม่ (นำเข้า)' : 'รายการใหม่ (ไม่เลือก)'}
                                  </span>
                                ) : row.status === 'duplicate_existing' ? (
                                  <div className="space-y-0.5">
                                    <span
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold border whitespace-nowrap ${
                                        row.action === 'update'
                                          ? 'bg-sky-50 text-sky-700 border-sky-200'
                                          : 'bg-amber-50 text-amber-800 border-amber-200'
                                      }`}
                                    >
                                      {row.action === 'update' ? 'ซ้ำเดิม (อัปเดตทับ)' : 'ซ้ำกับรายการเดิม (ข้าม)'}
                                    </span>
                                    {row.matchedItem && (
                                      <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums">
                                        เดิม: {matchedDefaultSource && matchedDefaultSource.price > 0
                                          ? `฿${matchedDefaultSource.price.toLocaleString()} / ${matchedDefaultSource.qty} ${matchedDefaultSource.unit}`
                                          : 'ยังไม่ตั้งราคา'} · Yield {row.matchedItem.yield_pct}%
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                    ซ้ำในไฟล์ Excel (ข้าม)
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {importError && (
                <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5 shrink-0">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{importError}</span>
                </div>
              )}

              {/* Footer */}
              <div className="p-3.5 border-t border-[#D4E4E3] bg-[#F8FAF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                  {hasPendingImportAction
                    ? `ยืนยันนำเข้า: เพิ่มใหม่ ${selectedAddCount} รายการ${selectedUpdateCount > 0 ? `, อัปเดตทับ ${selectedUpdateCount} รายการ` : ''}`
                    : 'ยังไม่มีรายการที่เลือกให้นำเข้าหรืออัปเดต'}
                </span>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (importSave.isSaving) return;
                      setImportPreview(null);
                      setImportError(null);
                    }}
                    disabled={importSave.isSaving}
                    className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] border border-[#D4E4E3] bg-white text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] font-medium hover:bg-[#F0F5F4] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    ปิด
                  </button>
                  <SaveButton
                    label="บันทึก"
                    isSaving={importSave.isSaving}
                    isDirty={hasPendingImportAction}
                    justSaved={importSave.justSaved}
                    onClick={handleConfirmImport}
                    savingLabel="กำลังนำเข้า..."
                    savedLabel="นำเข้าสำเร็จ"
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
