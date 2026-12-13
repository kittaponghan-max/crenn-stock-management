import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { 
  Calendar as CalendarIcon, 
  Save, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Trash2, 
  Settings, 
  X, 
  PlusCircle, 
  Check,
  CheckCircle2,
  AlertCircle,
  Info,
  FolderPlus,
  CalendarDays,
  ChevronDown,
  Search,
  Pencil,
  FileSpreadsheet,
  Download,
  Camera,
  Image as ImageIcon,
  FileText,
  Loader2,
  Eye
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { format, startOfWeek, addWeeks, subWeeks, addDays } from 'date-fns';
import { th } from 'date-fns/locale';
import { BAKERY_PLAN_INITIAL_DATA } from '../bakeryPlanData';
import { supabase } from '../lib/supabase';
import { sendLineNotification } from '../lib/lineNotify';
import { sendDiscordNotification } from '../lib/discordNotify';
import { SaveButton, useSaveState, useUnsavedChangesGuard } from './ui/SaveButton';
import { PagePermission, resolveChildPermission } from '../utils/permissions';

type DropdownOptionKey =
  | 'mixingUnits'
  | 'mixingSizes'
  | 'cuttingTargets'
  | 'cuttingUnits'
  | 'itemMenus';

interface BakeryDropdownOptions {
  mixingUnits: string[];
  mixingSizes: string[];
  cuttingTargets: string[];
  cuttingUnits: string[];
  itemMenus: string[];
  excluded?: Partial<Record<DropdownOptionKey, string[]>>;
}

const EMPTY_DROPDOWN_OPTIONS: BakeryDropdownOptions = {
  mixingUnits: [],
  mixingSizes: [],
  cuttingTargets: [],
  cuttingUnits: [],
  itemMenus: [],
  excluded: {},
};

const dedupeOptions = (items: Array<string | undefined | null>): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];
  items.forEach((raw) => {
    const val = String(raw || '').trim();
    if (!val || seen.has(val)) return;
    seen.add(val);
    result.push(val);
  });
  return result;
};

const normalizeDropdownOptions = (raw: any): BakeryDropdownOptions => {
  const excludedRaw = raw?.excluded && typeof raw.excluded === 'object' ? raw.excluded : {};
  const excluded: Partial<Record<DropdownOptionKey, string[]>> = {};
  (['mixingUnits', 'mixingSizes', 'cuttingTargets', 'cuttingUnits', 'itemMenus'] as DropdownOptionKey[]).forEach((k) => {
    if (Array.isArray(excludedRaw[k]) && excludedRaw[k].length > 0) {
      excluded[k] = dedupeOptions(excludedRaw[k]);
    }
  });
  return {
    mixingUnits: Array.isArray(raw?.mixingUnits) ? dedupeOptions(raw.mixingUnits) : [],
    mixingSizes: Array.isArray(raw?.mixingSizes) ? dedupeOptions(raw.mixingSizes) : [],
    cuttingTargets: Array.isArray(raw?.cuttingTargets) ? dedupeOptions(raw.cuttingTargets) : [],
    cuttingUnits: Array.isArray(raw?.cuttingUnits) ? dedupeOptions(raw.cuttingUnits) : [],
    itemMenus: Array.isArray(raw?.itemMenus) ? dedupeOptions(raw.itemMenus) : [],
    excluded,
  };
};

interface CreatableSelectCellProps {
  value: string;
  options: string[];
  onChange: (value: string) => void;
  onAddOption: (newValue: string) => void;
  onEditOption?: (oldValue: string, newValue: string) => void;
  onDeleteOption?: (optionValue: string) => void;
  placeholder?: string;
  align?: 'left' | 'center';
  addPlaceholder?: string;
}

const CreatableSelectCell: React.FC<CreatableSelectCellProps> = ({
  value,
  options,
  onChange,
  onAddOption,
  onEditOption,
  onDeleteOption,
  placeholder = 'เลือกหรือเพิ่มรายการ...',
  align = 'left',
  addPlaceholder = 'พิมพ์ชื่อรายการใหม่...',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [newItemInput, setNewItemInput] = useState('');
  const [editingOption, setEditingOption] = useState<string | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; openUp: boolean }>({
    top: 0,
    left: 0,
    width: 240,
    openUp: false,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const allOptions = useMemo(
    () => dedupeOptions(options),
    [options]
  );

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allOptions;
    return allOptions.filter((opt) => opt.toLowerCase().includes(q));
  }, [allOptions, searchQuery]);

  const updateMenuPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 240);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 260 && rect.top > spaceBelow;
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - menuWidth - 8));
    setMenuPos({
      top: openUp ? rect.top - 4 : rect.bottom + 4,
      left,
      width: menuWidth,
      openUp,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updateMenuPosition();

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setEditingOption(null);
      setEditingValue('');
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingOption !== null) {
          setEditingOption(null);
          setEditingValue('');
        } else {
          setIsOpen(false);
        }
      }
    };

    const handleReposition = () => updateMenuPosition();

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, editingOption]);

  const handleToggle = () => {
    if (!isOpen) {
      setSearchQuery('');
      setNewItemInput('');
      setEditingOption(null);
      setEditingValue('');
      updateMenuPosition();
    } else {
      setEditingOption(null);
      setEditingValue('');
    }
    setIsOpen((prev) => !prev);
  };

  const handleSelectOption = (opt: string) => {
    onChange(opt);
    setEditingOption(null);
    setEditingValue('');
    setIsOpen(false);
    setSearchQuery('');
    setNewItemInput('');
  };

  const handleCreateOption = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    onAddOption(trimmed);
    onChange(trimmed);
    setEditingOption(null);
    setEditingValue('');
    setIsOpen(false);
    setSearchQuery('');
    setNewItemInput('');
  };

  const handleStartEdit = (opt: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingOption(opt);
    setEditingValue(opt);
  };

  const handleCancelEdit = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setEditingOption(null);
    setEditingValue('');
  };

  const handleConfirmEdit = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!editingOption) return;
    const trimmed = editingValue.trim();
    if (!trimmed) return;
    if (trimmed !== editingOption) {
      onEditOption?.(editingOption, trimmed);
    }
    setEditingOption(null);
    setEditingValue('');
  };

  const handleDeleteOption = (opt: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (editingOption === opt) {
      setEditingOption(null);
      setEditingValue('');
    }
    onDeleteOption?.(opt);
  };

  const trimmedSearch = searchQuery.trim();
  const canCreateFromSearch =
    Boolean(trimmedSearch) && !allOptions.some((opt) => opt === trimmedSearch);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        className={`w-full h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] text-[#2D4A49] border rounded-[7px] py-0.5 px-2 bg-white outline-none flex items-center justify-between gap-1.5 cursor-pointer transition-colors ${
          isOpen
            ? 'border-[#5A8A88] ring-2 ring-[#5A8A88]/15'
            : 'border-[#D4E4E3] hover:border-[#5A8A88]'
        }`}
        title={value || placeholder}
      >
        <span
          className={`truncate flex-1 ${
            align === 'center' ? 'text-center' : 'text-left'
          } ${value ? 'text-[#2D4A49] font-medium' : 'text-slate-400'}`}
        >
          {value || placeholder}
        </span>
        <ChevronDown
          size={13}
          className={`text-[#5A8A88] shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: menuPos.openUp ? undefined : menuPos.top,
              bottom: menuPos.openUp ? window.innerHeight - menuPos.top : undefined,
              left: menuPos.left,
              width: menuPos.width,
              zIndex: 200,
            }}
            className="bg-white border border-[#D4E4E3] rounded-xl shadow-[0_10px_28px_rgba(45,74,73,0.16)] overflow-hidden flex flex-col animate-in fade-in duration-100"
          >
            {/* Search Box */}
            <div className="p-2 border-b border-[#E8F3F2] bg-[#F8FAF9]">
              <div className="relative">
                <Search
                  size={12}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (canCreateFromSearch) {
                        handleCreateOption(trimmedSearch);
                      } else if (filteredOptions.length === 1) {
                        handleSelectOption(filteredOptions[0]);
                      }
                    }
                  }}
                  placeholder="ค้นหาในรายการ..."
                  className="w-full h-[30px] md:h-[28px] pl-6 pr-2 text-[10px] md:text-[11px] text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[7px] outline-none focus:border-[#5A8A88]"
                  autoFocus
                />
              </div>
            </div>

            {/* Option List */}
            <div className="max-h-[180px] overflow-y-auto py-1 divide-y divide-[#F0F5F4]/60">
              {filteredOptions.length > 0 ? (
                filteredOptions.map((opt) => {
                  const isSelected = opt === value;
                  const isEditingThis = editingOption === opt;

                  if (isEditingThis) {
                    return (
                      <div
                        key={opt}
                        className="px-2 py-1.5 bg-[#F4F9F8] flex items-center gap-1"
                      >
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.stopPropagation();
                              handleConfirmEdit();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              handleCancelEdit();
                            }
                          }}
                          className="flex-1 min-w-0 h-[28px] md:h-[26px] px-2 text-[10px] md:text-[11px] text-[#2D4A49] bg-white border border-[#5A8A88] rounded-[7px] outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={(e) => handleConfirmEdit(e)}
                          disabled={!editingValue.trim()}
                          className="p-1 rounded bg-[#2D4A49] hover:bg-[#203635] text-white disabled:opacity-40 cursor-pointer shrink-0"
                          title="บันทึกการแก้ไข"
                        >
                          <Check size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => handleCancelEdit(e)}
                          className="p-1 rounded bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4] cursor-pointer shrink-0"
                          title="ยกเลิก"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={opt}
                      className={`group flex items-center justify-between gap-1 px-2 py-1 transition-colors ${
                        isSelected
                          ? 'bg-[#E8F3F2] text-[#2D4A49] font-bold'
                          : 'text-[#2D4A49] hover:bg-[#F4F9F8]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectOption(opt)}
                        className="flex-1 min-w-0 flex items-center gap-1.5 text-left text-[10px] md:text-[11px] py-0.5 cursor-pointer"
                      >
                        <span className="truncate">{opt}</span>
                        {isSelected && <Check size={12} className="text-[#5A8A88] shrink-0" />}
                      </button>

                      {(onEditOption || onDeleteOption) && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {onEditOption && (
                            <button
                              type="button"
                              onClick={(e) => handleStartEdit(opt, e)}
                              className="p-1 rounded text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] transition-colors cursor-pointer"
                              title={`แก้ไข "${opt}"`}
                            >
                              <Pencil size={11} />
                            </button>
                          )}
                          {onDeleteOption && (
                            <button
                              type="button"
                              onClick={(e) => handleDeleteOption(opt, e)}
                              className="p-1 rounded text-[#6B8F8E] hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title={`ลบ "${opt}"`}
                            >
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="px-2.5 py-2.5 text-center text-[10px] md:text-[11px] text-[#6B8F8E]">
                  ไม่พบรายการที่ค้นหา
                </div>
              )}

              {canCreateFromSearch && (
                <button
                  type="button"
                  onClick={() => handleCreateOption(trimmedSearch)}
                  className="w-full px-2.5 py-2 text-left text-[10px] md:text-[11px] font-bold text-[#2D4A49] bg-[#E8F3F2]/70 hover:bg-[#E8F3F2] flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <PlusCircle size={13} className="text-[#5A8A88] shrink-0" />
                  <span className="truncate">เพิ่ม &ldquo;{trimmedSearch}&rdquo;</span>
                </button>
              )}
            </div>

            {/* Dedicated Add New Item Bar */}
            <div className="p-2 border-t border-[#D4E4E3] bg-[#F8FAF9] space-y-1">
              <div className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] flex items-center gap-1">
                <PlusCircle size={11} />
                <span>เพิ่ม / สร้างรายการใหม่</span>
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={newItemInput}
                  onChange={(e) => setNewItemInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleCreateOption(newItemInput);
                    }
                  }}
                  placeholder={addPlaceholder}
                  className="flex-1 min-w-0 h-[30px] md:h-[28px] px-2 text-[10px] md:text-[11px] text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[7px] outline-none focus:border-[#5A8A88]"
                />
                <button
                  type="button"
                  onClick={() => handleCreateOption(newItemInput)}
                  disabled={!newItemInput.trim()}
                  className="h-[30px] md:h-[28px] px-2.5 rounded-[7px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[9.5px] md:text-[10.5px] font-bold shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  เพิ่ม
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

interface BakeryPlanProps { 
  branch?: string;
  isReadOnly?: boolean;
  subTabPermissions?: {
    production: PagePermission;
    sales: PagePermission;
  };
  historyData?: any;
  historyWeek?: Date;
  onSave?: (weekLabel: string) => void;
}

const DAYS = [
  { key: 'mon', label: 'จันทร์' },
  { key: 'tue', label: 'อังคาร' },
  { key: 'wed', label: 'พุธ' },
  { key: 'thu', label: 'พฤหัสบดี' },
  { key: 'fri', label: 'ศุกร์' },
  { key: 'sat', label: 'เสาร์' },
  { key: 'sun', label: 'อาทิตย์' }
];

export function BakeryPlan({ isReadOnly = false, subTabPermissions, historyData, historyWeek, onSave, branch }: BakeryPlanProps) {
  const basePerm: PagePermission = isReadOnly ? 'read' : 'edit';
  const permProduction = resolveChildPermission(
    basePerm,
    subTabPermissions?.production ?? basePerm
  );
  const permSales = resolveChildPermission(
    basePerm,
    subTabPermissions?.sales ?? basePerm
  );

  const [data, setData] = useState(() => {
    if (historyData) return historyData;
    const saved = localStorage.getItem('bakeryPlanData');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return BAKERY_PLAN_INITIAL_DATA;
  });
  const [activeTab, setActiveTab] = useState<'production' | 'sales'>(() =>
    permProduction !== 'hidden' ? 'production' : 'sales'
  );
  useEffect(() => {
    if (activeTab === 'production' && permProduction === 'hidden' && permSales !== 'hidden') {
      setActiveTab('sales');
    } else if (activeTab === 'sales' && permSales === 'hidden' && permProduction !== 'hidden') {
      setActiveTab('production');
    }
  }, [activeTab, permProduction, permSales]);
  const effectiveReadOnly =
    isReadOnly || (activeTab === 'production' ? permProduction !== 'edit' : permSales !== 'edit');
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);
  const [currentWeek, setCurrentWeek] = useState(() => {
    if (historyWeek) return historyWeek;
    return startOfWeek(new Date(), { weekStartsOn: 1 });
  });
  const [lastSaved, setLastSaved] = useState<{ date: Date; user: string } | null>(() => {
    const saved = localStorage.getItem('bakeryPlanLastSaved');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.date) {
            return { date: new Date(parsed.date), user: parsed.user || 'Admin' };
        }
      } catch(e) {}
    }
    return null;
  });
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [mixingSettings, setMixingSettings] = useState<{ id: string; name: string; unit: string; size: string; }[]>(() => {
    const saved = localStorage.getItem('bakeryMixingSettings');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    const oldSaved = localStorage.getItem('bakeryConversionSettings');
    if (oldSaved) {
       try { 
         const old = JSON.parse(oldSaved);
         // Ensure unique items for mixing based on name/unit/size
         const deduped: any[] = [];
         old.forEach((s: any) => {
           if (!deduped.find(d => d.name === s.name && d.unit === s.source)) {
             deduped.push({ id: s.id + '-m', name: s.name, unit: s.source, size: s.size });
           }
         });
         return deduped.length > 0 ? deduped : [];
       } catch (e) {}
    }
    return [
      { id: '1', name: 'ครัวซองค์', unit: 'Dough', size: '4 kg' },
      { id: '2', name: 'ชีสเค้ก BB', unit: 'ก้อน', size: '2 ปอนด์' },
    ];
  });

  const [cuttingSettings, setCuttingSettings] = useState<{ id: string; sourceDough: string; target: string; ratio: number; unit: string; image?: string; }[]>(() => {
    const saved = localStorage.getItem('bakeryCuttingSettings');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    const oldSaved = localStorage.getItem('bakeryConversionSettings');
    if (oldSaved) {
       try { 
         const old = JSON.parse(oldSaved);
         return old.filter((s: any) => s.target).map((s: any) => ({
           id: s.id + '-c', sourceDough: s.name, target: s.target, ratio: s.ratio, unit: s.unit
         }));
       } catch (e) {}
    }
    return [
      { id: '1', sourceDough: 'ครัวซองค์', target: 'ครัวซองค์เนยสด', ratio: 34, unit: 'ชิ้น' },
      { id: '2', sourceDough: 'ครัวซองค์', target: 'ครัวซองค์ช็อคโกแลต', ratio: 40, unit: 'ชิ้น' },
    ];
  });

  const [itemSettings, setItemSettings] = useState<{ id: string; targetItem: string; menu: string; }[]>(() => {
    const saved = localStorage.getItem('bakeryItemSettings');
    if (saved) {
      try { 
        const parsed = JSON.parse(saved); 
        // Migrate old settings if they have 'unit' instead of 'menu'
        return parsed.map((s: any) => ({
          ...s,
          menu: s.menu || s.unit || ''
        }));
      } catch (e) {}
    }
    return [];
  });

  const effectiveBranch = branch || 'Rayong';

  const [dropdownOptions, setDropdownOptions] = useState<BakeryDropdownOptions>(() => {
    const saved = localStorage.getItem('bakeryDropdownOptions');
    if (saved) {
      try {
        return normalizeDropdownOptions(JSON.parse(saved));
      } catch (e) {}
    }
    return EMPTY_DROPDOWN_OPTIONS;
  });

  const [tempMixingSettings, setTempMixingSettings] = useState(mixingSettings);
  const [tempCuttingSettings, setTempCuttingSettings] = useState(cuttingSettings);
  const [tempItemSettings, setTempItemSettings] = useState(itemSettings);
  const [tempDropdownOptions, setTempDropdownOptions] = useState<BakeryDropdownOptions>(dropdownOptions);

  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  const {
    isDirty: isSettingsDirty,
    setIsDirty: setIsSettingsDirty,
    isSaving: isSavingSettings,
    justSaved: justSavedSettings,
    markDirty: markSettingsDirtyRaw,
    runSave: runSettingsSave,
  } = useSaveState({ enableUnloadGuard: false });

  useUnsavedChangesGuard(!isSettingsOpen && isDirty);
  useUnsavedChangesGuard(isSettingsOpen && isSettingsDirty);

  const {
    isDirty: isSaveTemplateDirty,
    setIsDirty: setIsSaveTemplateDirty,
    isSaving: isSavingTemplate,
    justSaved: justSavedTemplate,
    markDirty: markSaveTemplateDirty,
    runSave: runSaveTemplate,
  } = useSaveState({ enableUnloadGuard: false });

  const {
    isDirty: isCreateTemplateDirty,
    setIsDirty: setIsCreateTemplateDirty,
    isSaving: isCreatingTemplate,
    justSaved: justCreatedTemplate,
    markDirty: markCreateTemplateDirty,
    runSave: runCreateTemplate,
  } = useSaveState({ enableUnloadGuard: false });

  const [saveSettingsError, setSaveSettingsError] = useState<string | null>(null);
  const [saveSettingsSuccess, setSaveSettingsSuccess] = useState<string | null>(null);
  const closeSettingsTimerRef = useRef<number | null>(null);

  // ── Menu Manager Pop-up & Excel Import State (Section 3: Menu Column) ──
  type MenuImportPreviewRow = {
    rowIndex: number;
    name: string;
    status: 'new' | 'duplicate_existing' | 'duplicate_file';
    matchedWith?: string;
    selected: boolean;
  };

  const [isMenuManagerOpen, setIsMenuManagerOpen] = useState(false);
  const [menuDraftList, setMenuDraftList] = useState<string[]>([]);
  const [menuDraftRenames, setMenuDraftRenames] = useState<Record<string, string>>({});
  const [menuNewlyImportedSet, setMenuNewlyImportedSet] = useState<string[]>([]);
  const [menuSearchQuery, setMenuSearchQuery] = useState('');
  const [menuNewInput, setMenuNewInput] = useState('');
  const [editingMenuIdx, setEditingMenuIdx] = useState<number | null>(null);
  const [editingMenuVal, setEditingMenuVal] = useState('');
  const [menuManagerError, setMenuManagerError] = useState<string | null>(null);
  const [menuManagerSuccess, setMenuManagerSuccess] = useState<string | null>(null);
  const [menuImportPreview, setMenuImportPreview] = useState<{
    fileName: string;
    rows: MenuImportPreviewRow[];
  } | null>(null);
  const [menuImportError, setMenuImportError] = useState<string | null>(null);

  const menuExcelInputRef = useRef<HTMLInputElement>(null);
  const menuManagerCloseTimerRef = useRef<number | null>(null);
  const menuImportCloseTimerRef = useRef<number | null>(null);

  const menuManagerSave = useSaveState({ enableUnloadGuard: false });
  const menuImportSave = useSaveState({ enableUnloadGuard: false });

  // ── Cutting Image Upload & Lightbox State (Section 2) ──
  const cuttingImageInputRef = useRef<HTMLInputElement>(null);
  const cuttingImageTargetIdRef = useRef<string | null>(null);
  const [cuttingLightbox, setCuttingLightbox] = useState<{
    id: string;
    title: string;
    subtitle: string;
    image: string;
    canEdit: boolean;
  } | null>(null);

  // ── Unified Settings (Setting รวม: Export / Import Excel & PDF) ──
  type UnifiedMixingImportRow = {
    rowIndex: number;
    name: string;
    unit: string;
    size: string;
    status: 'new' | 'duplicate_existing' | 'duplicate_file';
    matchedWith?: string;
    selected: boolean;
  };
  type UnifiedCuttingImportRow = {
    rowIndex: number;
    sourceDough: string;
    target: string;
    ratio: number;
    unit: string;
    status: 'new' | 'duplicate_existing' | 'duplicate_file';
    matchedWith?: string;
    selected: boolean;
  };
  type UnifiedItemImportRow = {
    rowIndex: number;
    targetItem: string;
    menu: string;
    status: 'new' | 'duplicate_existing' | 'duplicate_file';
    menuExists: boolean;
    matchedWith?: string;
    selected: boolean;
  };

  const [isUnifiedManagerOpen, setIsUnifiedManagerOpen] = useState(false);
  const [isExportingUnifiedPdf, setIsExportingUnifiedPdf] = useState(false);
  const [unifiedManagerError, setUnifiedManagerError] = useState<string | null>(null);
  const [unifiedManagerSuccess, setUnifiedManagerSuccess] = useState<string | null>(null);
  const [unifiedImportPreview, setUnifiedImportPreview] = useState<{
    fileName: string;
    mixing: UnifiedMixingImportRow[];
    cutting: UnifiedCuttingImportRow[];
    items: UnifiedItemImportRow[];
  } | null>(null);
  const [unifiedImportTab, setUnifiedImportTab] = useState<'all' | 'mixing' | 'cutting' | 'items'>('all');
  const [unifiedImportError, setUnifiedImportError] = useState<string | null>(null);

  const unifiedExcelInputRef = useRef<HTMLInputElement>(null);
  const unifiedPdfSheetRef = useRef<HTMLDivElement>(null);
  const unifiedImportCloseTimerRef = useRef<number | null>(null);
  const unifiedImportSave = useSaveState({ enableUnloadGuard: false });

  useEffect(() => {
    return () => {
      if (closeSettingsTimerRef.current !== null) {
        window.clearTimeout(closeSettingsTimerRef.current);
      }
      if (menuManagerCloseTimerRef.current !== null) {
        window.clearTimeout(menuManagerCloseTimerRef.current);
      }
      if (menuImportCloseTimerRef.current !== null) {
        window.clearTimeout(menuImportCloseTimerRef.current);
      }
      if (unifiedImportCloseTimerRef.current !== null) {
        window.clearTimeout(unifiedImportCloseTimerRef.current);
      }
    };
  }, []);

  const markSettingsDirty = () => {
    setSaveSettingsError(null);
    setSaveSettingsSuccess(null);
    markSettingsDirtyRaw();
  };

  const getExcludedSet = (key: DropdownOptionKey) =>
    new Set(tempDropdownOptions.excluded?.[key] || []);

  const mixingUnitOptions = useMemo(() => {
    const excluded = getExcludedSet('mixingUnits');
    return dedupeOptions([
      ...mixingSettings.map((s) => s.unit),
      ...tempMixingSettings.map((s) => s.unit),
      ...tempDropdownOptions.mixingUnits,
    ]).filter((opt) => !excluded.has(opt));
  }, [mixingSettings, tempMixingSettings, tempDropdownOptions.mixingUnits, tempDropdownOptions.excluded]);

  const mixingSizeOptions = useMemo(() => {
    const excluded = getExcludedSet('mixingSizes');
    return dedupeOptions([
      ...mixingSettings.map((s) => s.size),
      ...tempMixingSettings.map((s) => s.size),
      ...tempDropdownOptions.mixingSizes,
    ]).filter((opt) => !excluded.has(opt));
  }, [mixingSettings, tempMixingSettings, tempDropdownOptions.mixingSizes, tempDropdownOptions.excluded]);

  const cuttingTargetOptions = useMemo(() => {
    const excluded = getExcludedSet('cuttingTargets');
    return dedupeOptions([
      ...cuttingSettings.map((s) => s.target),
      ...tempCuttingSettings.map((s) => s.target),
      ...itemSettings.map((s) => s.targetItem),
      ...tempItemSettings.map((s) => s.targetItem),
      ...tempDropdownOptions.cuttingTargets,
    ]).filter((opt) => !excluded.has(opt));
  }, [cuttingSettings, tempCuttingSettings, itemSettings, tempItemSettings, tempDropdownOptions.cuttingTargets, tempDropdownOptions.excluded]);

  const cuttingUnitOptions = useMemo(() => {
    const excluded = getExcludedSet('cuttingUnits');
    return dedupeOptions([
      ...cuttingSettings.map((s) => s.unit),
      ...tempCuttingSettings.map((s) => s.unit),
      ...tempDropdownOptions.cuttingUnits,
    ]).filter((opt) => !excluded.has(opt));
  }, [cuttingSettings, tempCuttingSettings, tempDropdownOptions.cuttingUnits, tempDropdownOptions.excluded]);

  const itemMenuOptions = useMemo(() => {
    const excluded = getExcludedSet('itemMenus');
    return dedupeOptions([
      ...itemSettings.map((s) => s.menu),
      ...tempItemSettings.map((s) => s.menu),
      ...(Array.isArray(data?.sales) ? data.sales.map((s: any) => s?.name) : []),
      ...tempDropdownOptions.itemMenus,
    ]).filter((opt) => !excluded.has(opt));
  }, [itemSettings, tempItemSettings, data?.sales, tempDropdownOptions.itemMenus, tempDropdownOptions.excluded]);

  const addCustomDropdownOption = (key: DropdownOptionKey, newValue: string) => {
    const trimmed = newValue.trim();
    if (!trimmed) return;
    setTempDropdownOptions((prev) => {
      const nextExcluded = { ...(prev.excluded || {}) };
      if (Array.isArray(nextExcluded[key])) {
        nextExcluded[key] = nextExcluded[key]!.filter((item) => item !== trimmed);
      }
      return {
        ...prev,
        [key]: dedupeOptions([...(prev[key] || []), trimmed]),
        excluded: nextExcluded,
      };
    });
    markSettingsDirty();
  };

  const editCustomDropdownOption = (key: DropdownOptionKey, oldValue: string, newValue: string) => {
    const trimmedNew = newValue.trim();
    if (!trimmedNew || trimmedNew === oldValue) return;

    setTempDropdownOptions((prev) => {
      const prevList = prev[key] || [];
      const replacedList = prevList.some((item) => item === oldValue)
        ? prevList.map((item) => (item === oldValue ? trimmedNew : item))
        : [...prevList, trimmedNew];

      const prevExcl = prev.excluded?.[key] || [];
      const nextExclForKey = dedupeOptions([
        ...prevExcl.filter((item) => item !== trimmedNew),
        oldValue,
      ]);

      return {
        ...prev,
        [key]: dedupeOptions(replacedList),
        excluded: {
          ...(prev.excluded || {}),
          [key]: nextExclForKey,
        },
      };
    });

    if (key === 'mixingUnits') {
      setTempMixingSettings((prev) =>
        prev.map((s) => (s.unit === oldValue ? { ...s, unit: trimmedNew } : s))
      );
    } else if (key === 'mixingSizes') {
      setTempMixingSettings((prev) =>
        prev.map((s) => (s.size === oldValue ? { ...s, size: trimmedNew } : s))
      );
    } else if (key === 'cuttingTargets') {
      setTempCuttingSettings((prev) =>
        prev.map((s) => (s.target === oldValue ? { ...s, target: trimmedNew } : s))
      );
      setTempItemSettings((prev) =>
        prev.map((s) => (s.targetItem === oldValue ? { ...s, targetItem: trimmedNew } : s))
      );
    } else if (key === 'cuttingUnits') {
      setTempCuttingSettings((prev) =>
        prev.map((s) => (s.unit === oldValue ? { ...s, unit: trimmedNew } : s))
      );
    } else if (key === 'itemMenus') {
      setTempItemSettings((prev) =>
        prev.map((s) => (s.menu === oldValue ? { ...s, menu: trimmedNew } : s))
      );
    }

    markSettingsDirty();
  };

  const deleteCustomDropdownOption = (key: DropdownOptionKey, optionValue: string) => {
    setTempDropdownOptions((prev) => {
      const prevList = prev[key] || [];
      const prevExcl = prev.excluded?.[key] || [];
      return {
        ...prev,
        [key]: prevList.filter((item) => item !== optionValue),
        excluded: {
          ...(prev.excluded || {}),
          [key]: dedupeOptions([...prevExcl, optionValue]),
        },
      };
    });
    markSettingsDirty();
  };

  const [doughTemplates, setDoughTemplates] = useState<{ id: string, name: string, mixingData: any[] }[]>(() => {
    const saved = localStorage.getItem('bakeryDoughTemplates');
    if (saved) {
      try { return JSON.parse(saved); } catch (e) {}
    }
    return [];
  });
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [showLoadTemplateModal, setShowLoadTemplateModal] = useState(false);
  const [showCreateTemplateModal, setShowCreateTemplateModal] = useState(false);
  const [createTemplateName, setCreateTemplateName] = useState('');
  const [createTemplateItems, setCreateTemplateItems] = useState<any[]>([]);
  const [createTemplateCuttingItems, setCreateTemplateCuttingItems] = useState<any[]>([]);

  const initCreateTemplate = () => {
    setCreateTemplateItems([{
      id: `tmpl-mix-${Date.now()}`,
      name: '',
      unit: '',
      size: '',
      mon: { p: '' }, tue: { p: '' }, wed: { p: '' }, thu: { p: '' },
      fri: { p: '' }, sat: { p: '' }, sun: { p: '' },
    }]);
    setCreateTemplateCuttingItems([{
      id: `tmpl-cut-${Date.now()}`,
      name: '',
      sourceDough: '',
      unit: '',
      mon: { p: '' }, tue: { p: '' }, wed: { p: '' }, thu: { p: '' },
      fri: { p: '' }, sat: { p: '' }, sun: { p: '' },
    }]);
    setCreateTemplateName('');
    setShowCreateTemplateModal(true);
    setShowLoadTemplateModal(false);
  };

  const addCreateTemplateRow = () => {
    setCreateTemplateItems([...createTemplateItems, {
      id: `tmpl-mix-${Date.now()}`,
      name: '',
      unit: '',
      size: '',
      mon: { p: '' }, tue: { p: '' }, wed: { p: '' }, thu: { p: '' },
      fri: { p: '' }, sat: { p: '' }, sun: { p: '' },
    }]);
  };

  const addCreateTemplateCuttingRow = () => {
    setCreateTemplateCuttingItems([...createTemplateCuttingItems, {
      id: `tmpl-cut-${Date.now()}`,
      name: '',
      sourceDough: '',
      unit: '',
      mon: { p: '' }, tue: { p: '' }, wed: { p: '' }, thu: { p: '' },
      fri: { p: '' }, sat: { p: '' }, sun: { p: '' },
    }]);
  };

  const handleSaveCreatedTemplate = async () => {
    if (!createTemplateName.trim() || isCreatingTemplate) return;
    if (doughTemplates.length >= 20) {
      alert('บันทึกแผนงานได้สูงสุด 20 แผนงานเท่านั้น');
      return;
    }

    // Map back to have a, ac, w as ''
    const mixingData = createTemplateItems.map((row: any) => ({
      ...row,
      mon: { ...row.mon, a: '', ac: '', w: '' },
      tue: { ...row.tue, a: '', ac: '', w: '' },
      wed: { ...row.wed, a: '', ac: '', w: '' },
      thu: { ...row.thu, a: '', ac: '', w: '' },
      fri: { ...row.fri, a: '', ac: '', w: '' },
      sat: { ...row.sat, a: '', ac: '', w: '' },
      sun: { ...row.sun, a: '', ac: '', w: '' },
    }));

    const cuttingData = createTemplateCuttingItems.map((row: any) => ({
      ...row,
      mon: { ...row.mon, a: '', ac: '', w: '' },
      tue: { ...row.tue, a: '', ac: '', w: '' },
      wed: { ...row.wed, a: '', ac: '', w: '' },
      thu: { ...row.thu, a: '', ac: '', w: '' },
      fri: { ...row.fri, a: '', ac: '', w: '' },
      sat: { ...row.sat, a: '', ac: '', w: '' },
      sun: { ...row.sun, a: '', ac: '', w: '' },
    }));

    const newTemplate = { id: Date.now().toString(), name: createTemplateName, mixingData, cuttingData };
    await runCreateTemplate(async () => {
      await saveDoughTemplates([...doughTemplates, newTemplate]);
    });
    window.setTimeout(() => {
      setShowCreateTemplateModal(false);
    }, 450);
  };

  // Fetch settings from Supabase on mount
  useEffect(() => {
    const fetchLatestSettings = async () => {
      if (!supabase) return;
      try {
        const { data: dbSettings, error } = await supabase.from('app_settings').select('*').eq('branch', effectiveBranch);
        if (error) throw error;
        if (dbSettings && dbSettings.length > 0) {
          dbSettings.forEach((setting: any) => {
            if (setting.setting_key === 'bakery_mixing_settings') {
              const parsed = setting.setting_value;
              setMixingSettings(parsed);
              setTempMixingSettings(parsed);
              localStorage.setItem('bakeryMixingSettings', JSON.stringify(parsed));
            } else if (setting.setting_key === 'bakery_cutting_settings') {
              const parsed = setting.setting_value;
              setCuttingSettings(parsed);
              setTempCuttingSettings(parsed);
              localStorage.setItem('bakeryCuttingSettings', JSON.stringify(parsed));
            } else if (setting.setting_key === 'bakery_item_settings') {
              const parsed = setting.setting_value;
              setItemSettings(parsed);
              setTempItemSettings(parsed);
              localStorage.setItem('bakeryItemSettings', JSON.stringify(parsed));
            } else if (setting.setting_key === 'bakery_dough_templates') {
              const parsed = setting.setting_value;
              setDoughTemplates(parsed);
              localStorage.setItem('bakeryDoughTemplates', JSON.stringify(parsed));
            } else if (setting.setting_key === 'bakery_dropdown_options') {
              const normalized = normalizeDropdownOptions(setting.setting_value);
              setDropdownOptions(normalized);
              setTempDropdownOptions(normalized);
              localStorage.setItem('bakeryDropdownOptions', JSON.stringify(normalized));
            }
          });
        }
      } catch (err) {
        console.warn("Failed to fetch bakery settings from Supabase:", err);
      }
    };

    fetchLatestSettings();
  }, [effectiveBranch]);

  const saveDoughTemplates = async (newTemplates: { id: string, name: string, mixingData: any[] }[]) => {
    if (newTemplates.length > 20) {
      alert('บันทึกแผนงานได้สูงสุด 20 แผนงานเท่านั้น');
      return;
    }
    setDoughTemplates(newTemplates);
    localStorage.setItem('bakeryDoughTemplates', JSON.stringify(newTemplates));
    if (supabase) {
      await supabase.from('app_settings').upsert([
        { 
          branch: effectiveBranch, setting_key: 'bakery_dough_templates', 
          setting_value: newTemplates,
          updated_at: new Date().toISOString() 
        }
      ], { onConflict: 'branch,setting_key' });
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateNameInput.trim() || isSavingTemplate) return;
    if (doughTemplates.length >= 20) {
      alert('บันทึกแผนงานได้สูงสุด 20 แผนงานเท่านั้น กรุณาลบแผนงานเก่าออกก่อนตกลง');
      return;
    }
    
    // Copy only the planned ('p') values, clear actuals
    const mixingData = data.mixing.map((row: any) => ({
      ...row,
      tue: { ...row.tue, a: '', ac: '', w: '' },
      wed: { ...row.wed, a: '', ac: '', w: '' },
      thu: { ...row.thu, a: '', ac: '', w: '' },
      fri: { ...row.fri, a: '', ac: '', w: '' },
      sat: { ...row.sat, a: '', ac: '', w: '' },
      sun: { ...row.sun, a: '', ac: '', w: '' },
      mon: { ...row.mon, a: '', ac: '', w: '' },
    }));

    const cuttingData = data.cutting.map((row: any) => ({
      ...row,
      tue: { ...row.tue, a: '', ac: '', w: '' },
      wed: { ...row.wed, a: '', ac: '', w: '' },
      thu: { ...row.thu, a: '', ac: '', w: '' },
      fri: { ...row.fri, a: '', ac: '', w: '' },
      sat: { ...row.sat, a: '', ac: '', w: '' },
      sun: { ...row.sun, a: '', ac: '', w: '' },
      mon: { ...row.mon, a: '', ac: '', w: '' },
    }));

    const newTemplate = { id: Date.now().toString(), name: templateNameInput, mixingData, cuttingData };
    await runSaveTemplate(async () => {
      await saveDoughTemplates([...doughTemplates, newTemplate]);
    });
    window.setTimeout(() => {
      setShowSaveTemplateModal(false);
      setTemplateNameInput('');
    }, 450);
  };

  const handleDeleteTemplate = (index: number) => {
    if (window.confirm('คุณต้องการลบแผนงานนี้ใช่หรือไม่?')) {
      const newTemplates = [...doughTemplates];
      newTemplates.splice(index, 1);
      saveDoughTemplates(newTemplates);
    }
  };

  const handleLoadTemplate = (template: any) => {
    const templateMixingData = template.mixingData || [];
    const templateCuttingData = template.cuttingData || [];
    
    // Process Mixing
    const newDataMixing = data.mixing.map((currentRow: any) => {
      // Find matching row by name and unit and size (id might differ if created from scratch)
      const templateRow = templateMixingData.find((r: any) => 
        (r.id === currentRow.id) || (r.name && r.name === currentRow.name && r.unit === currentRow.unit && r.size === currentRow.size)
      );
      if (templateRow) {
        return {
          ...currentRow,
          tue: { ...currentRow.tue, p: templateRow.tue?.p || '' },
          wed: { ...currentRow.wed, p: templateRow.wed?.p || '' },
          thu: { ...currentRow.thu, p: templateRow.thu?.p || '' },
          fri: { ...currentRow.fri, p: templateRow.fri?.p || '' },
          sat: { ...currentRow.sat, p: templateRow.sat?.p || '' },
          sun: { ...currentRow.sun, p: templateRow.sun?.p || '' },
          mon: { ...currentRow.mon, p: templateRow.mon?.p || '' },
        };
      }
      return currentRow;
    });

    // Add rows from template that didn't match existing data
    const newTemplateRows = templateMixingData.filter((r: any) => 
      !newDataMixing.some((c: any) => 
        (r.id === c.id) || (r.name && r.name === c.name && r.unit === c.unit && r.size === c.size)
      )
    ).filter((r:any) => r.name); // only add if name is set

    const rowsToAdd = newTemplateRows.map((r: any) => ({
      id: `tmpl-load-mix-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      name: r.name,
      unit: r.unit,
      size: r.size,
      note: '',
      tue: { p: r.tue?.p || '', a: '', ac: '', w: '' },
      wed: { p: r.wed?.p || '', a: '', ac: '', w: '' },
      thu: { p: r.thu?.p || '', a: '', ac: '', w: '' },
      fri: { p: r.fri?.p || '', a: '', ac: '', w: '' },
      sat: { p: r.sat?.p || '', a: '', ac: '', w: '' },
      sun: { p: r.sun?.p || '', a: '', ac: '', w: '' },
      mon: { p: r.mon?.p || '', a: '', ac: '', w: '' },
    }));

    // Process Cutting
    const newDataCutting = data.cutting.map((currentRow: any) => {
      const templateRow = templateCuttingData.find((r: any) => 
        (r.id === currentRow.id) || (r.name && r.name === currentRow.name && r.sourceDough === currentRow.sourceDough && r.unit === currentRow.unit)
      );
      if (templateRow) {
        return {
          ...currentRow,
          tue: { ...currentRow.tue, p: templateRow.tue?.p || '' },
          wed: { ...currentRow.wed, p: templateRow.wed?.p || '' },
          thu: { ...currentRow.thu, p: templateRow.thu?.p || '' },
          fri: { ...currentRow.fri, p: templateRow.fri?.p || '' },
          sat: { ...currentRow.sat, p: templateRow.sat?.p || '' },
          sun: { ...currentRow.sun, p: templateRow.sun?.p || '' },
          mon: { ...currentRow.mon, p: templateRow.mon?.p || '' },
        };
      }
      return currentRow;
    });

    const newCuttingRows = templateCuttingData.filter((r: any) => 
      !newDataCutting.some((c: any) => 
        (r.id === c.id) || (r.name && r.name === c.name && r.sourceDough === c.sourceDough && r.unit === c.unit)
      )
    ).filter((r:any) => r.name);

    const cuttingRowsToAdd = newCuttingRows.map((r: any) => ({
      id: `tmpl-load-cut-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      name: r.name,
      sourceDough: r.sourceDough,
      unit: r.unit,
      note: '',
      tue: { p: r.tue?.p || '', a: '', ac: '', w: '' },
      wed: { p: r.wed?.p || '', a: '', ac: '', w: '' },
      thu: { p: r.thu?.p || '', a: '', ac: '', w: '' },
      fri: { p: r.fri?.p || '', a: '', ac: '', w: '' },
      sat: { p: r.sat?.p || '', a: '', ac: '', w: '' },
      sun: { p: r.sun?.p || '', a: '', ac: '', w: '' },
      mon: { p: r.mon?.p || '', a: '', ac: '', w: '' },
    }));

    setData({ 
      ...data, 
      mixing: [...newDataMixing, ...rowsToAdd],
      cutting: [...newDataCutting, ...cuttingRowsToAdd]
    });
    setIsDirty(true);
    setShowLoadTemplateModal(false);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveStatus(null);
    try {
      const now = new Date();
      const userData = { date: now.toISOString(), user: 'Admin' };
      localStorage.setItem('bakeryPlanData', JSON.stringify(data));
      localStorage.setItem('bakeryPlanLastSaved', JSON.stringify(userData));
      setLastSaved({ date: now, user: 'Admin' });
      
      const weekKey = format(currentWeek, 'yyyy-MM-dd');
      const weekLabel = `${format(currentWeek, 'd MMM', { locale: th })} - ${format(addDays(currentWeek, 6), 'd MMM yyyy', { locale: th })}`;
      
      const newRecord = {
        weekKey,
        weekLabel,
        savedAt: now.toISOString(),
        user: 'Admin',
        data: data
      };
      
      // Save to history (up to 24 weeks)
      try {
        const historyStr = localStorage.getItem('bakeryPlanHistory');
        let history = historyStr ? JSON.parse(historyStr) : [];
        const existingIndex = history.findIndex((h: any) => h.weekKey === weekKey);
        if (existingIndex >= 0) {
          history[existingIndex] = newRecord;
        } else {
          history.unshift(newRecord);
        }
        history = history.slice(0, 24);
        localStorage.setItem('bakeryPlanHistory', JSON.stringify(history));
      } catch (e) {}

      if (supabase) {
        const { error: upsertError } = await supabase.from('bakery_plan_records').upsert({ 
          branch: effectiveBranch,
          week_key: newRecord.weekKey,
          week_label: newRecord.weekLabel,
          saved_at: newRecord.savedAt,
          user_name: newRecord.user,
          plan_data: newRecord.data
        }, { onConflict: 'week_key,branch' });
        if (upsertError) {
          throw upsertError;
        }
      }

      // LINE Notification
      sendLineNotification(
        `\n🍞 [แผนงานเบเกอรี่ (Bakery Plan) - อัปเดตสัปดาห์ใหม่]\n` +
        `👤 ผู้บันทึก: Admin\n` +
        `📅 ช่วงเวลา: ${newRecord.weekLabel}\n` +
        `✅ สถานะ: บันทึกเข้าสู่ฐานข้อมูลระบบสต็อกและการผลิตเรียบร้อยแล้ว`,
        'notifyOnBakeryPlan'
      );

      // Discord Notification
      sendDiscordNotification(
        `🍞 **[แผนงานเบเกอรี่ (Bakery Plan) - อัปเดตสัปดาห์ใหม่]**\n` +
        `👤 ผู้บันทึก: Admin\n` +
        `📅 ช่วงเวลา: ${newRecord.weekLabel}\n` +
        `✅ สถานะ: บันทึกเข้าสู่ฐานข้อมูลระบบสต็อกและการผลิตเรียบร้อยแล้ว`,
        'notifyOnBakeryPlan'
      );

      if (onSave) {
        onSave(newRecord.weekLabel);
      }

      setIsDirty(false);
      setJustSaved(true);
      setSaveStatus({
        type: 'success',
        message: `บันทึกข้อมูลแผนงาน Bakery สัปดาห์ ${newRecord.weekLabel} เรียบร้อยแล้ว`
      });

      setTimeout(() => {
        setJustSaved(false);
      }, 2500);
      setTimeout(() => setSaveStatus(null), 4000);
    } catch (err: any) {
      console.warn('Failed to save bakery plan:', err);
      setSaveStatus({
        type: 'error',
        message: 'เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง'
      });
      setTimeout(() => setSaveStatus(null), 4000);
    } finally {
      setIsSaving(false);
    }
  };

  const openSettings = () => {
    if (closeSettingsTimerRef.current !== null) {
      window.clearTimeout(closeSettingsTimerRef.current);
      closeSettingsTimerRef.current = null;
    }
    setTempMixingSettings(mixingSettings);
    setTempCuttingSettings(cuttingSettings);
    setTempItemSettings(itemSettings);
    setTempDropdownOptions(dropdownOptions);
    setSaveSettingsError(null);
    setSaveSettingsSuccess(null);
    setIsSettingsDirty(false);
    setIsSettingsOpen(true);
  };

  const closeSettings = () => {
    if (isSavingSettings) return;
    if (closeSettingsTimerRef.current !== null) {
      window.clearTimeout(closeSettingsTimerRef.current);
      closeSettingsTimerRef.current = null;
    }
    setSaveSettingsError(null);
    setSaveSettingsSuccess(null);
    setIsSettingsDirty(false);
    setIsSettingsOpen(false);
  };

  const handleSaveSettings = async () => {
    if (isSavingSettings) return;
    if (closeSettingsTimerRef.current !== null) {
      window.clearTimeout(closeSettingsTimerRef.current);
      closeSettingsTimerRef.current = null;
    }
    setSaveSettingsError(null);
    setSaveSettingsSuccess(null);

    try {
      await runSettingsSave(async () => {
        const excludedMap = tempDropdownOptions.excluded || {};
        const filterExcluded = (key: DropdownOptionKey, items: string[]) => {
          const excludedSet = new Set(excludedMap[key] || []);
          return dedupeOptions(items).filter((opt) => !excludedSet.has(opt));
        };

        const mergedDropdownOptions: BakeryDropdownOptions = {
          mixingUnits: filterExcluded('mixingUnits', [
            ...tempDropdownOptions.mixingUnits,
            ...tempMixingSettings.map((s) => s.unit),
          ]),
          mixingSizes: filterExcluded('mixingSizes', [
            ...tempDropdownOptions.mixingSizes,
            ...tempMixingSettings.map((s) => s.size),
          ]),
          cuttingTargets: filterExcluded('cuttingTargets', [
            ...tempDropdownOptions.cuttingTargets,
            ...tempCuttingSettings.map((s) => s.target),
          ]),
          cuttingUnits: filterExcluded('cuttingUnits', [
            ...tempDropdownOptions.cuttingUnits,
            ...tempCuttingSettings.map((s) => s.unit),
          ]),
          itemMenus: filterExcluded('itemMenus', [
            ...tempDropdownOptions.itemMenus,
            ...tempItemSettings.map((s) => s.menu),
          ]),
          excluded: excludedMap,
        };

        setMixingSettings(tempMixingSettings);
        setCuttingSettings(tempCuttingSettings);
        setItemSettings(tempItemSettings);
        setDropdownOptions(mergedDropdownOptions);
        setTempDropdownOptions(mergedDropdownOptions);

        localStorage.setItem('bakeryMixingSettings', JSON.stringify(tempMixingSettings));
        localStorage.setItem('bakeryCuttingSettings', JSON.stringify(tempCuttingSettings));
        localStorage.setItem('bakeryItemSettings', JSON.stringify(tempItemSettings));
        localStorage.setItem('bakeryDropdownOptions', JSON.stringify(mergedDropdownOptions));

        if (supabase) {
          const nowIso = new Date().toISOString();
          const { error } = await supabase.from('app_settings').upsert([
            {
              branch: effectiveBranch,
              setting_key: 'bakery_mixing_settings',
              setting_value: tempMixingSettings,
              updated_at: nowIso,
            },
            {
              branch: effectiveBranch,
              setting_key: 'bakery_cutting_settings',
              setting_value: tempCuttingSettings,
              updated_at: nowIso,
            },
            {
              branch: effectiveBranch,
              setting_key: 'bakery_item_settings',
              setting_value: tempItemSettings,
              updated_at: nowIso,
            },
            {
              branch: effectiveBranch,
              setting_key: 'bakery_dropdown_options',
              setting_value: mergedDropdownOptions,
              updated_at: nowIso,
            },
          ], { onConflict: 'branch,setting_key' });

          if (error) {
            throw new Error(`บันทึกลงเครื่องแล้ว แต่ไม่สามารถซิงก์ขึ้น Supabase ได้: ${error.message}`);
          }

          try {
            await supabase.from('audit_logs').insert({
              id: (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 15)),
              branch: effectiveBranch,
              timestamp: nowIso,
              user_email: 'Admin',
              user_role: 'Admin',
              action: 'อัปเดตการตั้งค่าสัดส่วนเบเกอรี่',
              details: `แก้ไขสูตรผสมโด และการตั้งค่า Loss ใน Supabase คลาวด์เรียบร้อย`,
            });
          } catch (e) {}
        }
      });

      setSaveSettingsSuccess('บันทึกการตั้งค่าเรียบร้อยแล้ว');
      setSaveStatus({
        type: 'success',
        message: 'บันทึกการตั้งค่าระบบแผนงาน Bakery เรียบร้อยแล้ว',
      });
      window.setTimeout(() => setSaveStatus(null), 3500);

      closeSettingsTimerRef.current = window.setTimeout(() => {
        setIsSettingsOpen(false);
        setSaveSettingsSuccess(null);
        closeSettingsTimerRef.current = null;
      }, 900);
    } catch (err: any) {
      console.warn(err);
      setSaveSettingsError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล');
    }
  };

  // ── Menu Manager & Excel Import Handlers ──
  const normalizeMenuKey = (raw: string) => raw.trim().replace(/\s+/g, ' ').toLowerCase();

  const salesMenuSet = useMemo(
    () => new Set<string>(Array.isArray(data?.sales) ? data.sales.map((s: any) => String(s?.name || '').trim()).filter(Boolean) : []),
    [data?.sales]
  );

  const activeMappingMenuSet = useMemo(
    () => new Set<string>(tempItemSettings.map((s) => s.menu.trim()).filter(Boolean)),
    [tempItemSettings]
  );

  const openMenuManager = () => {
    if (menuManagerCloseTimerRef.current !== null) {
      window.clearTimeout(menuManagerCloseTimerRef.current);
      menuManagerCloseTimerRef.current = null;
    }
    setMenuDraftList(dedupeOptions(itemMenuOptions));
    setMenuDraftRenames({});
    setMenuNewlyImportedSet([]);
    setMenuSearchQuery('');
    setMenuNewInput('');
    setEditingMenuIdx(null);
    setEditingMenuVal('');
    setMenuManagerError(null);
    setMenuManagerSuccess(null);
    setMenuImportError(null);
    setMenuImportPreview(null);
    menuManagerSave.setIsDirty(false);
    setIsMenuManagerOpen(true);
  };

  const closeMenuManager = () => {
    if (menuManagerSave.isSaving || menuImportSave.isSaving) return;
    if (menuManagerCloseTimerRef.current !== null) {
      window.clearTimeout(menuManagerCloseTimerRef.current);
      menuManagerCloseTimerRef.current = null;
    }
    menuManagerSave.setIsDirty(false);
    setEditingMenuIdx(null);
    setEditingMenuVal('');
    setMenuManagerError(null);
    setMenuManagerSuccess(null);
    setIsMenuManagerOpen(false);
  };

  const persistItemMenuList = async (nextMenus: string[], renamesMap: Record<string, string>) => {
    const cleanMenus = dedupeOptions(nextMenus);
    const nextMenuKeySet = new Set(cleanMenus.map(normalizeMenuKey));

    // Any menu coming from data.sales or itemSettings that was removed in the draft must be placed in excluded.itemMenus
    const implicitMenus = dedupeOptions([
      ...itemSettings.map((s) => s.menu),
      ...tempItemSettings.map((s) => s.menu),
      ...(Array.isArray(data?.sales) ? data.sales.map((s: any) => s?.name) : []),
    ]);
    const nextExcludedItemMenus = implicitMenus.filter(
      (opt) => !nextMenuKeySet.has(normalizeMenuKey(opt))
    );

    const renameEntries = Object.entries(renamesMap);
    if (renameEntries.length > 0) {
      const resolveRenamed = (val: string) => {
        let cur = val;
        renameEntries.forEach(([oldName, newName]) => {
          if (cur === oldName) cur = newName;
        });
        return cur;
      };
      setTempItemSettings((prev) => prev.map((s) => ({ ...s, menu: resolveRenamed(s.menu) })));
      setItemSettings((prev) => {
        const updated = prev.map((s) => ({ ...s, menu: resolveRenamed(s.menu) }));
        try { localStorage.setItem('bakeryItemSettings', JSON.stringify(updated)); } catch {}
        return updated;
      });
    }

    const updatedTempDropdown: BakeryDropdownOptions = {
      ...tempDropdownOptions,
      itemMenus: cleanMenus,
      excluded: {
        ...(tempDropdownOptions.excluded || {}),
        itemMenus: nextExcludedItemMenus,
      },
    };
    const updatedPersistedDropdown: BakeryDropdownOptions = {
      ...dropdownOptions,
      itemMenus: cleanMenus,
      excluded: {
        ...(dropdownOptions.excluded || {}),
        itemMenus: nextExcludedItemMenus,
      },
    };

    setTempDropdownOptions(updatedTempDropdown);
    setDropdownOptions(updatedPersistedDropdown);
    try {
      localStorage.setItem('bakeryDropdownOptions', JSON.stringify(updatedPersistedDropdown));
    } catch {}

    if (supabase) {
      const nowIso = new Date().toISOString();
      const upserts: any[] = [
        {
          branch: effectiveBranch,
          setting_key: 'bakery_dropdown_options',
          setting_value: updatedPersistedDropdown,
          updated_at: nowIso,
        },
      ];
      if (renameEntries.length > 0) {
        const resolveRenamed = (val: string) => {
          let cur = val;
          renameEntries.forEach(([oldName, newName]) => {
            if (cur === oldName) cur = newName;
          });
          return cur;
        };
        upserts.push({
          branch: effectiveBranch,
          setting_key: 'bakery_item_settings',
          setting_value: itemSettings.map((s) => ({ ...s, menu: resolveRenamed(s.menu) })),
          updated_at: nowIso,
        });
      }
      const { error } = await supabase
        .from('app_settings')
        .upsert(upserts, { onConflict: 'branch,setting_key' });
      if (error) {
        throw new Error(`บันทึกลงเครื่องแล้ว แต่ไม่สามารถซิงก์ขึ้น Supabase ได้: ${error.message}`);
      }
    }
  };

  const handleAddMenuInManager = () => {
    const clean = menuNewInput.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    setMenuManagerError(null);
    setMenuManagerSuccess(null);
    const key = normalizeMenuKey(clean);
    const existingMatch = menuDraftList.find((m) => normalizeMenuKey(m) === key);
    if (existingMatch) {
      setMenuManagerError(`เมนู "${existingMatch}" มีอยู่ในรายการแล้ว`);
      return;
    }
    setMenuDraftList((prev) => [...prev, clean]);
    setMenuNewInput('');
    menuManagerSave.markDirty();
  };

  const handleConfirmEditMenuInManager = (idx: number) => {
    const clean = editingMenuVal.trim().replace(/\s+/g, ' ');
    if (!clean) return;
    const oldName = menuDraftList[idx];
    if (clean === oldName) {
      setEditingMenuIdx(null);
      setEditingMenuVal('');
      return;
    }
    const key = normalizeMenuKey(clean);
    const dup = menuDraftList.find((m, i) => i !== idx && normalizeMenuKey(m) === key);
    if (dup) {
      setMenuManagerError(`เมนู "${dup}" มีอยู่ในรายการแล้ว`);
      return;
    }
    setMenuManagerError(null);
    setMenuDraftList((prev) => prev.map((m, i) => (i === idx ? clean : m)));
    setMenuDraftRenames((prev) => ({ ...prev, [oldName]: clean }));
    setEditingMenuIdx(null);
    setEditingMenuVal('');
    menuManagerSave.markDirty();
  };

  const handleDeleteMenuInManager = (idx: number) => {
    const target = menuDraftList[idx];
    setMenuManagerError(null);
    setMenuManagerSuccess(null);
    setMenuDraftList((prev) => prev.filter((_, i) => i !== idx));
    setMenuNewlyImportedSet((prev) => prev.filter((m) => m !== target));
    if (editingMenuIdx === idx) {
      setEditingMenuIdx(null);
      setEditingMenuVal('');
    }
    menuManagerSave.markDirty();
  };

  const handleSaveMenuManager = async () => {
    if (menuManagerSave.isSaving) return;
    setMenuManagerError(null);
    setMenuManagerSuccess(null);
    try {
      await menuManagerSave.runSave(async () => {
        await persistItemMenuList(menuDraftList, menuDraftRenames);
      });
      setMenuDraftRenames({});
      setMenuManagerSuccess('บันทึกรายการเมนูเรียบร้อยแล้ว');
      menuManagerCloseTimerRef.current = window.setTimeout(() => {
        setIsMenuManagerOpen(false);
        setMenuManagerSuccess(null);
        menuManagerCloseTimerRef.current = null;
      }, 450);
    } catch (err: any) {
      setMenuManagerError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกรายการเมนู');
    }
  };

  const handleDownloadMenuSampleExcel = () => {
    const sampleData = [
      ['ชื่อเมนู (Menu)'],
      ['ครัวซองค์เนยสด'],
      ['ครัวซองค์ช็อคโกแลต'],
      ['เดนิส บลูเบอรี่'],
      ['เดนิส สตรอว์'],
      ['เดนิส ผักโขม'],
      ['ครัวซองค์ อัลมอนด์'],
      ['ครัวซองค์ แฮมชีส'],
    ];
    const ws = XLSX.utils.aoa_to_sheet(sampleData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Menu_List');
    XLSX.writeFile(wb, 'Bakery_Menu_Template.xlsx');
  };

  const handleMenuExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMenuManagerError(null);
    setMenuImportError(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setMenuManagerError('ไม่พบแผ่นงาน (Sheet) ในไฟล์ Excel ที่เลือก');
        return;
      }

      const worksheet = workbook.Sheets[firstSheetName];
      const sheetRows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
      if (!sheetRows || sheetRows.length === 0) {
        setMenuManagerError('ไม่พบข้อมูลในไฟล์ Excel ที่เลือก');
        return;
      }

      let menuCol = -1;
      let startRow = 0;

      // Scan first 5 rows for a menu header
      for (let r = 0; r < Math.min(sheetRows.length, 5); r++) {
        const row = sheetRows[r];
        if (!Array.isArray(row)) continue;
        row.forEach((cell, colIdx) => {
          if (menuCol !== -1) return;
          const str = String(cell || '').toLowerCase().trim();
          if (
            str.includes('เมนู') ||
            str.includes('menu') ||
            str.includes('รายการขนม') ||
            str === 'รายการ' ||
            str === 'name' ||
            str.includes('ชื่อเมนู') ||
            str.includes('item')
          ) {
            menuCol = colIdx;
            startRow = r + 1;
          }
        });
        if (menuCol !== -1) break;
      }

      if (menuCol === -1) {
        menuCol = 0;
        startRow = 0;
      }

      const headerIgnoreKeys = new Set([
        'เมนู',
        'menu',
        'ชื่อเมนู',
        'ชื่อเมนู (menu)',
        'เมนู (menu)',
        'รายการเมนู',
        'รายการขนม',
        'รายการ',
        'name',
        'item',
      ]);

      const existingMap = new Map<string, string>();
      menuDraftList.forEach((m) => {
        const key = normalizeMenuKey(m);
        if (key && !existingMap.has(key)) existingMap.set(key, m);
      });

      const seenInFile = new Map<string, string>();
      const parsedPreviewRows: MenuImportPreviewRow[] = [];

      for (let r = startRow; r < sheetRows.length; r++) {
        const row = sheetRows[r];
        if (!Array.isArray(row) || row.length === 0) continue;
        const rawCell = row[menuCol];
        const cleanName = String(rawCell ?? '').trim().replace(/\s+/g, ' ');
        if (!cleanName) continue;
        const key = normalizeMenuKey(cleanName);
        if (headerIgnoreKeys.has(key)) continue;

        if (existingMap.has(key)) {
          parsedPreviewRows.push({
            rowIndex: r + 1,
            name: cleanName,
            status: 'duplicate_existing',
            matchedWith: existingMap.get(key),
            selected: false,
          });
        } else if (seenInFile.has(key)) {
          parsedPreviewRows.push({
            rowIndex: r + 1,
            name: cleanName,
            status: 'duplicate_file',
            matchedWith: seenInFile.get(key),
            selected: false,
          });
        } else {
          seenInFile.set(key, cleanName);
          parsedPreviewRows.push({
            rowIndex: r + 1,
            name: cleanName,
            status: 'new',
            selected: true,
          });
        }
      }

      if (parsedPreviewRows.length === 0) {
        setMenuManagerError('ไม่พบรายชื่อเมนูที่สามารถนำเข้าได้ในไฟล์ Excel กรุณาตรวจสอบข้อมูลในคอลัมน์แรก หรือใช้ไฟล์ตัวอย่าง');
        return;
      }

      const hasSelectableNew = parsedPreviewRows.some((r) => r.status === 'new' && r.selected);
      menuImportSave.setIsDirty(hasSelectableNew);
      setMenuImportPreview({
        fileName: file.name,
        rows: parsedPreviewRows,
      });
    } catch (err: any) {
      console.error('Menu Excel import parse error:', err);
      setMenuManagerError(`ไม่สามารถอ่านไฟล์ Excel ได้: ${err?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`);
    } finally {
      if (menuExcelInputRef.current) {
        menuExcelInputRef.current.value = '';
      }
    }
  };

  const handleConfirmMenuImport = async () => {
    if (!menuImportPreview || menuImportSave.isSaving) return;
    const toImport = menuImportPreview.rows
      .filter((r) => r.status === 'new' && r.selected)
      .map((r) => r.name);

    if (toImport.length === 0) {
      setMenuImportError('กรุณาเลือกเมนูใหม่อย่างน้อย 1 รายการก่อนนำเข้า');
      return;
    }

    setMenuImportError(null);
    try {
      const mergedList = dedupeOptions([...menuDraftList, ...toImport]);
      await menuImportSave.runSave(async () => {
        await persistItemMenuList(mergedList, menuDraftRenames);
      });
      setMenuDraftList(mergedList);
      setMenuDraftRenames({});
      setMenuNewlyImportedSet((prev) => dedupeOptions([...prev, ...toImport]));
      menuManagerSave.setIsDirty(false);
      setMenuManagerSuccess(`นำเข้าเมนูใหม่ ${toImport.length} รายการเรียบร้อยแล้ว`);
      menuImportCloseTimerRef.current = window.setTimeout(() => {
        setMenuImportPreview(null);
        menuImportCloseTimerRef.current = null;
      }, 350);
    } catch (err: any) {
      setMenuImportError(err?.message || 'เกิดข้อผิดพลาดในการนำเข้าข้อมูล');
    }
  };

  // ── Cutting Image Upload & Compression (Section 2) ──
  const compressCuttingImage = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
      reader.onloadend = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง'));
        img.onload = () => {
          const MAX_DIM = 640;
          let width = img.width;
          let height = img.height;
          if (width > height) {
            if (width > MAX_DIM) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            }
          } else if (height > MAX_DIM) {
            width = Math.round((width * MAX_DIM) / height);
            height = MAX_DIM;
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('ไม่สามารถประมวลผลรูปภาพได้'));
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL('image/jpeg', 0.68));
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });

  const triggerCuttingImageUpload = (cuttingId: string) => {
    cuttingImageTargetIdRef.current = cuttingId;
    cuttingImageInputRef.current?.click();
  };

  const handleCuttingImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = cuttingImageTargetIdRef.current;
    if (!file || !targetId) return;

    try {
      const dataUrl = await compressCuttingImage(file);
      setTempCuttingSettings((prev) =>
        prev.map((s) => (s.id === targetId ? { ...s, image: dataUrl } : s))
      );
      setCuttingLightbox((prev) =>
        prev && prev.id === targetId ? { ...prev, image: dataUrl } : prev
      );
      markSettingsDirty();
    } catch (err: any) {
      setSaveSettingsError(err?.message || 'เกิดข้อผิดพลาดในการอัปโหลดรูปภาพ');
    } finally {
      if (cuttingImageInputRef.current) {
        cuttingImageInputRef.current.value = '';
      }
      cuttingImageTargetIdRef.current = null;
    }
  };

  const handleRemoveCuttingImage = (cuttingId: string) => {
    setTempCuttingSettings((prev) =>
      prev.map((s) => (s.id === cuttingId ? { ...s, image: undefined } : s))
    );
    setCuttingLightbox((prev) => (prev && prev.id === cuttingId ? null : prev));
    markSettingsDirty();
  };

  // ── Unified Settings Manager (Setting รวม: Export / Import Excel & PDF) ──
  const openUnifiedSettingsManager = () => {
    setUnifiedManagerError(null);
    setUnifiedManagerSuccess(null);
    setUnifiedImportError(null);
    setUnifiedImportPreview(null);
    setUnifiedImportTab('all');
    setIsUnifiedManagerOpen(true);
  };

  const closeUnifiedSettingsManager = () => {
    if (isExportingUnifiedPdf || unifiedImportSave.isSaving) return;
    setUnifiedManagerError(null);
    setUnifiedManagerSuccess(null);
    setIsUnifiedManagerOpen(false);
  };

  const handleExportUnifiedExcel = (mode: 'data' | 'template') => {
    setUnifiedManagerError(null);
    try {
      const mixingRows =
        mode === 'template'
          ? [
              ['ชนิดแป้ง (Type)', 'หน่วยต่อสูตร (Unit)', 'ขนาดต่อสูตร (Size)'],
              ['ครัวซองค์', 'Dough', '4 kg'],
              ['ชีสเค้ก BB', 'ก้อน', '2 ปอนด์'],
            ]
          : [
              ['ชนิดแป้ง (Type)', 'หน่วยต่อสูตร (Unit)', 'ขนาดต่อสูตร (Size)'],
              ...tempMixingSettings.map((m) => [m.name || '', m.unit || '', m.size || '']),
            ];

      const cuttingRows =
        mode === 'template'
          ? [
              ['ตัดจาก (Source Dough)', 'แปลงเป็นรายการ (Target Item)', 'จำนวน (Ratio)', 'หน่วย (Unit)'],
              ['ครัวซองค์', 'ครัวซองค์เนยสด', 34, 'ชิ้น'],
              ['ครัวซองค์', 'ครัวซองค์ช็อคโกแลต', 40, 'ชิ้น'],
            ]
          : [
              ['ตัดจาก (Source Dough)', 'แปลงเป็นรายการ (Target Item)', 'จำนวน (Ratio)', 'หน่วย (Unit)'],
              ...tempCuttingSettings.map((c) => [
                c.sourceDough || '',
                c.target || '',
                Number(c.ratio) || 1,
                c.unit || '',
              ]),
            ];

      const itemRows =
        mode === 'template'
          ? [
              ['จากรายการ (Target Item)', 'เมนู (Menu)'],
              ['ครัวซองค์เนยสด', 'ครัวซองค์เนยสด'],
              ['ครัวซองค์ช็อคโกแลต', 'ครัวซองค์ช็อคโกแลต'],
            ]
          : [
              ['จากรายการ (Target Item)', 'เมนู (Menu)'],
              ...tempItemSettings.map((it) => [it.targetItem || '', it.menu || '']),
            ];

      const wb = XLSX.utils.book_new();

      const wsMixing = XLSX.utils.aoa_to_sheet(mixingRows);
      wsMixing['!cols'] = [{ wch: 28 }, { wch: 20 }, { wch: 20 }];
      XLSX.utils.book_append_sheet(wb, wsMixing, '1_Mixing');

      const wsCutting = XLSX.utils.aoa_to_sheet(cuttingRows);
      wsCutting['!cols'] = [{ wch: 24 }, { wch: 30 }, { wch: 16 }, { wch: 16 }];
      XLSX.utils.book_append_sheet(wb, wsCutting, '2_Cutting');

      const wsItem = XLSX.utils.aoa_to_sheet(itemRows);
      wsItem['!cols'] = [{ wch: 30 }, { wch: 30 }];
      XLSX.utils.book_append_sheet(wb, wsItem, '3_ItemOutput');

      const dateTag = format(new Date(), 'yyyy-MM-dd');
      const fileName =
        mode === 'template'
          ? 'Bakery_Settings_Template.xlsx'
          : `Bakery_Settings_${effectiveBranch}_${dateTag}.xlsx`;
      XLSX.writeFile(wb, fileName);

      setUnifiedManagerSuccess(
        mode === 'template'
          ? 'ดาวน์โหลดไฟล์ Template Excel (ครบทั้ง 3 ส่วน) เรียบร้อยแล้ว'
          : 'Export ข้อมูลตั้งค่าระบบ (ครบทั้ง 3 ส่วน) เป็น Excel เรียบร้อยแล้ว'
      );
    } catch (err: any) {
      setUnifiedManagerError(`ไม่สามารถสร้างไฟล์ Excel ได้: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    }
  };

  const handleExportUnifiedPdf = async () => {
    if (isExportingUnifiedPdf) return;
    setUnifiedManagerError(null);
    setUnifiedManagerSuccess(null);
    setIsExportingUnifiedPdf(true);

    try {
      // Wait for off-screen PDF sheet + images to mount and decode
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const element = unifiedPdfSheetRef.current;
      if (!element) {
        throw new Error('ไม่พบแบบฟอร์มสำหรับส่งออก PDF');
      }

      const imgs = Array.from(element.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map((img: HTMLImageElement) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.onload = () => res();
                img.onerror = () => res();
              })
        )
      );

      const { toCanvas } = await import('html-to-image');
      const { jsPDF } = await import('jspdf');

      const fullCanvas = await toCanvas(element, {
        backgroundColor: '#FFFFFF',
        pixelRatio: 2,
      });

      const canvasWidth = fullCanvas.width;
      const canvasHeight = fullCanvas.height;
      const pdfPageWidthMM = 210;
      const pdfPageHeightMM = 297;
      const marginMM = 10;
      const printWidthMM = pdfPageWidthMM - marginMM * 2;
      const printHeightMM = pdfPageHeightMM - marginMM * 2;

      const scale = printWidthMM / canvasWidth;
      const maxSliceHeightPx = Math.floor(printHeightMM / scale);
      const fullCtx = fullCanvas.getContext('2d');
      const pdf = new jsPDF('p', 'mm', 'a4');

      let startY = 0;
      let pageIndex = 0;

      while (startY < canvasHeight) {
        const remainingHeightPx = canvasHeight - startY;
        let sliceHeightPx = Math.min(maxSliceHeightPx, remainingHeightPx);

        if (remainingHeightPx > maxSliceHeightPx && fullCtx) {
          const searchDistance = Math.floor(maxSliceHeightPx * 0.25);
          const minSearchY = Math.max(startY + 50, startY + maxSliceHeightPx - searchDistance);
          const searchWindowHeight = startY + maxSliceHeightPx - minSearchY;
          if (searchWindowHeight > 0) {
            const imageData = fullCtx.getImageData(0, minSearchY, canvasWidth, searchWindowHeight);
            const dataArr = imageData.data;
            for (let y = searchWindowHeight - 1; y >= 0; y--) {
              let nonWhiteCount = 0;
              const rowOffset = y * canvasWidth * 4;
              let sampled = 0;
              for (let x = 0; x < canvasWidth; x += 4) {
                sampled++;
                const idx = rowOffset + x * 4;
                if (dataArr[idx] < 245 || dataArr[idx + 1] < 245 || dataArr[idx + 2] < 245) {
                  nonWhiteCount++;
                }
              }
              if (nonWhiteCount <= sampled * 0.02) {
                sliceHeightPx = minSearchY + y - startY;
                break;
              }
            }
          }
        }

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvasWidth;
        pageCanvas.height = sliceHeightPx;
        const pageCtx = pageCanvas.getContext('2d');
        if (pageCtx) {
          pageCtx.fillStyle = '#FFFFFF';
          pageCtx.fillRect(0, 0, canvasWidth, sliceHeightPx);
          pageCtx.drawImage(
            fullCanvas,
            0,
            startY,
            canvasWidth,
            sliceHeightPx,
            0,
            0,
            canvasWidth,
            sliceHeightPx
          );
        }

        if (pageIndex > 0) pdf.addPage();
        const pageImgData = pageCanvas.toDataURL('image/jpeg', 0.95);
        const renderHeightMM = sliceHeightPx * scale;
        pdf.addImage(pageImgData, 'JPEG', marginMM, marginMM, printWidthMM, renderHeightMM);

        startY += sliceHeightPx;
        pageIndex++;
      }

      const dateTag = format(new Date(), 'yyyy-MM-dd');
      pdf.save(`Bakery_Settings_${effectiveBranch}_${dateTag}.pdf`);
      setUnifiedManagerSuccess('Export สรุปตั้งค่าระบบ (พร้อมรูป Cutting) เป็นไฟล์ PDF เรียบร้อยแล้ว');
    } catch (err: any) {
      console.error('Unified PDF export error:', err);
      setUnifiedManagerError(`ไม่สามารถส่งออก PDF ได้: ${err?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setIsExportingUnifiedPdf(false);
    }
  };

  const handleUnifiedExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUnifiedManagerError(null);
    setUnifiedManagerSuccess(null);
    setUnifiedImportError(null);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
        setUnifiedManagerError('ไม่พบแผ่นงาน (Sheet) ในไฟล์ Excel ที่เลือก');
        return;
      }

      const rawMixing: { rowIndex: number; name: string; unit: string; size: string }[] = [];
      const rawCutting: { rowIndex: number; sourceDough: string; target: string; ratio: number; unit: string }[] = [];
      const rawItems: { rowIndex: number; targetItem: string; menu: string }[] = [];

      const findHeaderRowAndCols = (rows: any[][], matchers: Record<string, string[]>) => {
        for (let r = 0; r < Math.min(rows.length, 6); r++) {
          const row = rows[r];
          if (!Array.isArray(row)) continue;
          const colMap: Record<string, number> = {};
          row.forEach((cell, colIdx) => {
            const txt = String(cell ?? '').toLowerCase().trim();
            if (!txt) return;
            Object.entries(matchers).forEach(([field, keywords]) => {
              if (colMap[field] !== undefined) return;
              if (keywords.some((kw) => txt.includes(kw))) {
                colMap[field] = colIdx;
              }
            });
          });
          if (Object.keys(colMap).length > 0) {
            return { headerRow: r, colMap };
          }
        }
        return null;
      };

      const parseMixingRows = (rows: any[][]) => {
        const matched = findHeaderRowAndCols(rows, {
          name: ['ชนิดแป้ง', 'type', 'แป้ง', 'dough'],
          unit: ['หน่วย', 'unit'],
          size: ['ขนาด', 'size'],
        });
        const startRow = matched ? matched.headerRow + 1 : 0;
        const colName = matched?.colMap.name ?? 0;
        const colUnit = matched?.colMap.unit ?? 1;
        const colSize = matched?.colMap.size ?? 2;

        for (let r = startRow; r < rows.length; r++) {
          const row = rows[r];
          if (!Array.isArray(row)) continue;
          const name = String(row[colName] ?? '').trim().replace(/\s+/g, ' ');
          const unit = String(row[colUnit] ?? '').trim().replace(/\s+/g, ' ');
          const size = String(row[colSize] ?? '').trim().replace(/\s+/g, ' ');
          if (!name) continue;
          const low = name.toLowerCase();
          if (low.includes('ชนิดแป้ง') || low === 'type') continue;
          rawMixing.push({ rowIndex: r + 1, name, unit, size });
        }
      };

      const parseCuttingRows = (rows: any[][]) => {
        const matched = findHeaderRowAndCols(rows, {
          sourceDough: ['ตัดจาก', 'source dough', 'source'],
          target: ['แปลงเป็น', 'target item', 'target'],
          ratio: ['จำนวน', 'ratio'],
          unit: ['หน่วย', 'unit'],
        });
        const startRow = matched ? matched.headerRow + 1 : 0;
        const colSource = matched?.colMap.sourceDough ?? 0;
        const colTarget = matched?.colMap.target ?? 1;
        const colRatio = matched?.colMap.ratio ?? 2;
        const colUnit = matched?.colMap.unit ?? 3;

        for (let r = startRow; r < rows.length; r++) {
          const row = rows[r];
          if (!Array.isArray(row)) continue;
          const sourceDough = String(row[colSource] ?? '').trim().replace(/\s+/g, ' ');
          const target = String(row[colTarget] ?? '').trim().replace(/\s+/g, ' ');
          const ratioNum = Number(row[colRatio]);
          const ratio = Number.isFinite(ratioNum) && ratioNum > 0 ? ratioNum : 1;
          const unit = String(row[colUnit] ?? '').trim().replace(/\s+/g, ' ') || 'ชิ้น';
          if (!sourceDough && !target) continue;
          const lowSrc = sourceDough.toLowerCase();
          if (lowSrc.includes('ตัดจาก') || lowSrc.includes('source dough')) continue;
          if (!sourceDough || !target) continue;
          rawCutting.push({ rowIndex: r + 1, sourceDough, target, ratio, unit });
        }
      };

      const parseItemOutputRows = (rows: any[][]) => {
        const matched = findHeaderRowAndCols(rows, {
          targetItem: ['จากรายการ', 'target item', 'target'],
          menu: ['เมนู', 'menu'],
        });
        const startRow = matched ? matched.headerRow + 1 : 0;
        const colTarget = matched?.colMap.targetItem ?? 0;
        const colMenu = matched?.colMap.menu ?? 1;

        for (let r = startRow; r < rows.length; r++) {
          const row = rows[r];
          if (!Array.isArray(row)) continue;
          const targetItem = String(row[colTarget] ?? '').trim().replace(/\s+/g, ' ');
          const menu = String(row[colMenu] ?? '').trim().replace(/\s+/g, ' ');
          if (!targetItem && !menu) continue;
          const lowT = targetItem.toLowerCase();
          const lowM = menu.toLowerCase();
          if (lowT.includes('จากรายการ') || lowT === 'target item' || lowM === 'เมนู (menu)' || lowM === 'menu') {
            continue;
          }
          if (!menu && !targetItem) continue;
          rawItems.push({ rowIndex: r + 1, targetItem, menu: menu || targetItem });
        }
      };

      // Route each sheet to Mixing / Cutting / ItemOutput (or single-sheet fallback with Section column)
      const classifySheet = (sheetName: string, rows: any[][], sheetIdx: number): 'mixing' | 'cutting' | 'items' | 'combined' => {
        const sLow = sheetName.toLowerCase();
        if (sLow.includes('mixing') || sLow.includes('ตี') || sLow.startsWith('1_')) return 'mixing';
        if (sLow.includes('cutting') || sLow.includes('ตัด') || sLow.startsWith('2_')) return 'cutting';
        if (sLow.includes('item') || sLow.includes('output') || sLow.includes('เมนู') || sLow.startsWith('3_')) return 'items';

        // Inspect header row inside the sheet
        const headerPreview = rows
          .slice(0, 5)
          .flat()
          .map((c) => String(c ?? '').toLowerCase())
          .join(' ');
        if (headerPreview.includes('ส่วน') || headerPreview.includes('section')) return 'combined';
        if (headerPreview.includes('ชนิดแป้ง') || headerPreview.includes('ขนาดต่อสูตร')) return 'mixing';
        if (headerPreview.includes('ตัดจาก') || headerPreview.includes('ratio') || headerPreview.includes('จำนวน (ratio)')) return 'cutting';
        if (headerPreview.includes('จากรายการ') || headerPreview.includes('เมนู')) return 'items';

        if (workbook.SheetNames.length >= 3) {
          if (sheetIdx === 0) return 'mixing';
          if (sheetIdx === 1) return 'cutting';
          return 'items';
        }
        return 'combined';
      };

      workbook.SheetNames.forEach((sheetName, idx) => {
        const ws = workbook.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
        if (!rows || rows.length === 0) return;
        const kind = classifySheet(sheetName, rows, idx);
        if (kind === 'mixing') {
          parseMixingRows(rows);
        } else if (kind === 'cutting') {
          parseCuttingRows(rows);
        } else if (kind === 'items') {
          parseItemOutputRows(rows);
        } else {
          // Single-sheet combined parser: expects Col 0 = Section marker ("1", "mixing", "2", "cutting", "3", "item", "menu")
          rows.forEach((row, rIdx) => {
            if (!Array.isArray(row) || row.length < 2) return;
            const sec = String(row[0] ?? '').toLowerCase().trim();
            if (!sec || sec.includes('ส่วน') || sec === 'section') return;
            if (sec.startsWith('1') || sec.includes('mix') || sec.includes('ตี')) {
              const name = String(row[1] ?? '').trim().replace(/\s+/g, ' ');
              const unit = String(row[2] ?? '').trim().replace(/\s+/g, ' ');
              const size = String(row[3] ?? '').trim().replace(/\s+/g, ' ');
              if (name) rawMixing.push({ rowIndex: rIdx + 1, name, unit, size });
            } else if (sec.startsWith('2') || sec.includes('cut') || sec.includes('ตัด')) {
              const sourceDough = String(row[1] ?? '').trim().replace(/\s+/g, ' ');
              const target = String(row[2] ?? '').trim().replace(/\s+/g, ' ');
              const ratioNum = Number(row[3]);
              const ratio = Number.isFinite(ratioNum) && ratioNum > 0 ? ratioNum : 1;
              const unit = String(row[4] ?? '').trim().replace(/\s+/g, ' ') || 'ชิ้น';
              if (sourceDough && target) rawCutting.push({ rowIndex: rIdx + 1, sourceDough, target, ratio, unit });
            } else if (sec.startsWith('3') || sec.includes('item') || sec.includes('output') || sec.includes('เมนู')) {
              const targetItem = String(row[1] ?? '').trim().replace(/\s+/g, ' ');
              const menu = String(row[2] ?? '').trim().replace(/\s+/g, ' ');
              if (targetItem || menu) rawItems.push({ rowIndex: rIdx + 1, targetItem, menu: menu || targetItem });
            }
          });
        }
      });

      if (rawMixing.length === 0 && rawCutting.length === 0 && rawItems.length === 0) {
        setUnifiedManagerError(
          'ไม่พบข้อมูลที่สามารถนำเข้าได้ กรุณาตรวจสอบชื่อ Sheet (1_Mixing, 2_Cutting, 3_ItemOutput) หรือดาวน์โหลดไฟล์ Template ตัวอย่าง'
        );
        return;
      }

      // 1. Dedupe & compare Mixing
      const existingMixMap = new Map<string, string>();
      tempMixingSettings.forEach((m) => {
        const k = `${normalizeMenuKey(m.name)}|${normalizeMenuKey(m.unit)}|${normalizeMenuKey(m.size)}`;
        existingMixMap.set(k, `${m.name} (${m.unit || '-'} / ${m.size || '-'})`);
      });
      const seenMix = new Set<string>();
      const mixingPreview: UnifiedMixingImportRow[] = rawMixing.map((r) => {
        const k = `${normalizeMenuKey(r.name)}|${normalizeMenuKey(r.unit)}|${normalizeMenuKey(r.size)}`;
        if (existingMixMap.has(k)) {
          return { ...r, status: 'duplicate_existing', matchedWith: existingMixMap.get(k), selected: false };
        }
        if (seenMix.has(k)) {
          return { ...r, status: 'duplicate_file', selected: false };
        }
        seenMix.add(k);
        return { ...r, status: 'new', selected: true };
      });

      // 2. Dedupe & compare Cutting
      const existingCutMap = new Map<string, string>();
      tempCuttingSettings.forEach((c) => {
        const k = `${normalizeMenuKey(c.sourceDough)}|${normalizeMenuKey(c.target)}`;
        existingCutMap.set(k, `${c.sourceDough} → ${c.target}`);
      });
      const seenCut = new Set<string>();
      const cuttingPreview: UnifiedCuttingImportRow[] = rawCutting.map((r) => {
        const k = `${normalizeMenuKey(r.sourceDough)}|${normalizeMenuKey(r.target)}`;
        if (existingCutMap.has(k)) {
          return { ...r, status: 'duplicate_existing', matchedWith: existingCutMap.get(k), selected: false };
        }
        if (seenCut.has(k)) {
          return { ...r, status: 'duplicate_file', selected: false };
        }
        seenCut.add(k);
        return { ...r, status: 'new', selected: true };
      });

      // 3. Dedupe & compare Item Output & Existing Menus
      const existingMenuMap = new Map<string, string>();
      itemMenuOptions.forEach((m) => {
        const mk = normalizeMenuKey(m);
        if (mk && !existingMenuMap.has(mk)) existingMenuMap.set(mk, m);
      });
      const existingItemPairMap = new Map<string, string>();
      tempItemSettings.forEach((it) => {
        const k = `${normalizeMenuKey(it.targetItem)}|${normalizeMenuKey(it.menu)}`;
        existingItemPairMap.set(k, `${it.targetItem} → ${it.menu}`);
      });
      const seenItemPair = new Set<string>();
      const itemsPreview: UnifiedItemImportRow[] = rawItems.map((r) => {
        const menuKey = normalizeMenuKey(r.menu);
        const menuExists = existingMenuMap.has(menuKey);
        const pairKey = `${normalizeMenuKey(r.targetItem)}|${menuKey}`;

        if (!r.targetItem && menuExists) {
          return {
            ...r,
            status: 'duplicate_existing',
            menuExists: true,
            matchedWith: existingMenuMap.get(menuKey),
            selected: false,
          };
        }
        if (existingItemPairMap.has(pairKey)) {
          return {
            ...r,
            status: 'duplicate_existing',
            menuExists,
            matchedWith: existingItemPairMap.get(pairKey),
            selected: false,
          };
        }
        if (seenItemPair.has(pairKey)) {
          return { ...r, status: 'duplicate_file', menuExists, selected: false };
        }
        seenItemPair.add(pairKey);
        return { ...r, status: 'new', menuExists, selected: true };
      });

      const hasAnyNew =
        mixingPreview.some((r) => r.status === 'new') ||
        cuttingPreview.some((r) => r.status === 'new') ||
        itemsPreview.some((r) => r.status === 'new');

      unifiedImportSave.setIsDirty(hasAnyNew);
      setUnifiedImportTab('all');
      setUnifiedImportPreview({
        fileName: file.name,
        mixing: mixingPreview,
        cutting: cuttingPreview,
        items: itemsPreview,
      });
    } catch (err: any) {
      console.error('Unified Excel import error:', err);
      setUnifiedManagerError(`ไม่สามารถอ่านไฟล์ Excel ได้: ${err?.message || 'รูปแบบไฟล์ไม่ถูกต้อง'}`);
    } finally {
      if (unifiedExcelInputRef.current) {
        unifiedExcelInputRef.current.value = '';
      }
    }
  };

  const handleConfirmUnifiedImport = async () => {
    if (!unifiedImportPreview || unifiedImportSave.isSaving) return;

    const addMixing = unifiedImportPreview.mixing.filter((r) => r.status === 'new' && r.selected);
    const addCutting = unifiedImportPreview.cutting.filter((r) => r.status === 'new' && r.selected);
    const addItems = unifiedImportPreview.items.filter((r) => r.status === 'new' && r.selected);

    if (addMixing.length === 0 && addCutting.length === 0 && addItems.length === 0) {
      setUnifiedImportError('กรุณาเลือกรายการใหม่อย่างน้อย 1 รายการก่อนยืนยันการนำเข้า');
      return;
    }

    setUnifiedImportError(null);
    const baseTs = Date.now();

    const nextMixing = [
      ...tempMixingSettings,
      ...addMixing.map((r, i) => ({
        id: `imp-mix-${baseTs}-${i}`,
        name: r.name,
        unit: r.unit,
        size: r.size,
      })),
    ];

    const nextCutting = [
      ...tempCuttingSettings,
      ...addCutting.map((r, i) => ({
        id: `imp-cut-${baseTs}-${i}`,
        sourceDough: r.sourceDough,
        target: r.target,
        ratio: r.ratio,
        unit: r.unit,
      })),
    ];

    const itemMappingsToAdd = addItems.filter((r) => Boolean(r.targetItem));
    const nextItems = [
      ...tempItemSettings,
      ...itemMappingsToAdd.map((r, i) => ({
        id: `imp-itm-${baseTs}-${i}`,
        targetItem: r.targetItem,
        menu: r.menu,
      })),
    ];

    const addedMenus = addItems.map((r) => r.menu).filter(Boolean);
    const addedTargets = [
      ...addCutting.map((r) => r.target),
      ...addItems.map((r) => r.targetItem),
    ].filter(Boolean);
    const addedMixUnits = addMixing.map((r) => r.unit).filter(Boolean);
    const addedMixSizes = addMixing.map((r) => r.size).filter(Boolean);
    const addedCutUnits = addCutting.map((r) => r.unit).filter(Boolean);

    const removeExcluded = (key: DropdownOptionKey, newlyAdded: string[]) => {
      const addedKeys = new Set(newlyAdded.map(normalizeMenuKey));
      return (tempDropdownOptions.excluded?.[key] || []).filter(
        (x) => !addedKeys.has(normalizeMenuKey(x))
      );
    };

    const nextDropdown: BakeryDropdownOptions = {
      mixingUnits: dedupeOptions([...tempDropdownOptions.mixingUnits, ...nextMixing.map((m) => m.unit), ...addedMixUnits]),
      mixingSizes: dedupeOptions([...tempDropdownOptions.mixingSizes, ...nextMixing.map((m) => m.size), ...addedMixSizes]),
      cuttingTargets: dedupeOptions([...tempDropdownOptions.cuttingTargets, ...nextCutting.map((c) => c.target), ...addedTargets]),
      cuttingUnits: dedupeOptions([...tempDropdownOptions.cuttingUnits, ...nextCutting.map((c) => c.unit), ...addedCutUnits]),
      itemMenus: dedupeOptions([...tempDropdownOptions.itemMenus, ...nextItems.map((it) => it.menu), ...addedMenus]),
      excluded: {
        mixingUnits: removeExcluded('mixingUnits', addedMixUnits),
        mixingSizes: removeExcluded('mixingSizes', addedMixSizes),
        cuttingTargets: removeExcluded('cuttingTargets', addedTargets),
        cuttingUnits: removeExcluded('cuttingUnits', addedCutUnits),
        itemMenus: removeExcluded('itemMenus', addedMenus),
      },
    };

    try {
      await unifiedImportSave.runSave(async () => {
        setTempMixingSettings(nextMixing);
        setTempCuttingSettings(nextCutting);
        setTempItemSettings(nextItems);
        setTempDropdownOptions(nextDropdown);

        setMixingSettings(nextMixing);
        setCuttingSettings(nextCutting);
        setItemSettings(nextItems);
        setDropdownOptions(nextDropdown);

        localStorage.setItem('bakeryMixingSettings', JSON.stringify(nextMixing));
        localStorage.setItem('bakeryCuttingSettings', JSON.stringify(nextCutting));
        localStorage.setItem('bakeryItemSettings', JSON.stringify(nextItems));
        localStorage.setItem('bakeryDropdownOptions', JSON.stringify(nextDropdown));

        if (supabase) {
          const nowIso = new Date().toISOString();
          const { error } = await supabase.from('app_settings').upsert(
            [
              { branch: effectiveBranch, setting_key: 'bakery_mixing_settings', setting_value: nextMixing, updated_at: nowIso },
              { branch: effectiveBranch, setting_key: 'bakery_cutting_settings', setting_value: nextCutting, updated_at: nowIso },
              { branch: effectiveBranch, setting_key: 'bakery_item_settings', setting_value: nextItems, updated_at: nowIso },
              { branch: effectiveBranch, setting_key: 'bakery_dropdown_options', setting_value: nextDropdown, updated_at: nowIso },
            ],
            { onConflict: 'branch,setting_key' }
          );
          if (error) {
            throw new Error(`บันทึกลงเครื่องแล้ว แต่ไม่สามารถซิงก์ขึ้น Supabase ได้: ${error.message}`);
          }
        }
      });

      const totalAdded = addMixing.length + addCutting.length + addItems.length;
      setIsSettingsDirty(false);
      setSaveSettingsSuccess(`นำเข้าข้อมูลจาก Excel สำเร็จ (ตี Dough +${addMixing.length}, ตัด Dough +${addCutting.length}, ชิ้น/unit +${addItems.length})`);
      setUnifiedManagerSuccess(`นำเข้าข้อมูลใหม่ทั้งหมด ${totalAdded} รายการเรียบร้อยแล้ว`);

      unifiedImportCloseTimerRef.current = window.setTimeout(() => {
        setUnifiedImportPreview(null);
        setIsUnifiedManagerOpen(false);
        unifiedImportCloseTimerRef.current = null;
      }, 350);
    } catch (err: any) {
      setUnifiedImportError(err?.message || 'เกิดข้อผิดพลาดในการนำเข้าข้อมูล');
    }
  };

  const handleAddItem = (section: keyof typeof data) => {
    setIsDirty(true);
    const newItem = {
      id: `new-${Date.now()}`,
      name: '',
      unit: '',
    } as any;
    
    if (section === 'sales') {
      newItem.leftoverPlan = '';
      DAYS.forEach(d => {
        newItem[d.key] = { p: '', a: '', t: '', s: '', l: '' };
      });
    } else {
      newItem.note = '';
      DAYS.forEach(d => {
        newItem[d.key] = { p: '', a: '', ac: '', w: '' };
      });
    }

    setData(prev => ({
      ...prev,
      [section]: [...(prev[section] as any[]), newItem]
    }));
  };

  const handleDeleteItem = (section: keyof typeof data, id: string) => {
    setIsDirty(true);
    setData(prev => ({
      ...prev,
      [section]: (prev[section] as any[]).filter((item: any) => item.id !== id)
    }));
  };

  const handleRowFieldChange = (section: keyof typeof data, id: string, field: string, value: string) => {
    setIsDirty(true);
    setData(prev => ({
      ...prev,
      [section]: (prev[section] as any[]).map((item: any) => item.id === id ? { ...item, [field]: value } : item)
    }));
  };

  const handleDataChange = (section: keyof typeof data, id: string, day: string, field: string, value: string) => {
    setIsDirty(true);
    setData(prev => {
      const sectionData = prev[section] as any[];
      return {
        ...prev,
        [section]: sectionData.map(item => {
          if (item.id === id) {
            return {
              ...item,
              [day]: {
                ...item[day],
                [field]: value
              }
            };
          }
          return item;
        })
      };
    });
  };

  const renderStandardTable = (section: 'mixing' | 'cutting' | 'items', title: string) => {
    const list = data[section];
    
    return (
      <div className="shadow-xs rounded-xl border border-[#D4E4E3] border-t-2 border-t-[#5A8A88] bg-white overflow-hidden">
        <div className="overflow-auto overscroll-none scrollbar-thin max-h-[58dvh] md:max-h-[70vh] isolate">
        <table className="min-w-full divide-y divide-[#D4E4E3] relative table-fixed">
          <thead className="bg-[#2D4A49] sticky top-0 z-20">
            <tr className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold tracking-wide">
              <th scope="col" className="py-2 pl-3 pr-2 text-left sticky left-0 z-30 bg-[#2D4A49] border-r border-b border-[#3D6B69] min-w-[140px] md:min-w-[200px] w-[140px] md:w-[200px] max-w-[140px] md:max-w-[200px]">
                รายการ
              </th>
              <th scope="col" className="px-2 py-2 text-center border-r border-b border-[#3D6B69] sticky left-[140px] md:left-[200px] z-30 bg-[#2D4A49] min-w-[90px] md:min-w-[120px] w-[90px] md:w-[120px] max-w-[90px] md:max-w-[120px]">
                {section === 'cutting' ? 'ตัดจาก' : section === 'items' ? 'เมนู' : 'หน่วย'}
              </th>
              {(section === 'mixing' || section === 'cutting') && (
                <th scope="col" className="hidden md:table-cell px-2 py-2 text-center border-r border-b border-[#3D6B69] md:sticky md:left-[320px] min-w-[120px] w-[120px] max-w-[120px] z-30 bg-[#2D4A49]">
                  {section === 'cutting' ? 'หน่วยต่อสูตร (Unit)' : 'ขนาด'}
                </th>
              )}
              {DAYS.map((day, index) => {
                const dayDate = addDays(currentWeek, index);
                return (
                  <th key={day.key} colSpan={4} className="px-2.5 py-2 text-center border-r border-b border-l-2 border-[#3D6B69] border-l-[#5A8A88]">
                    <div className="font-semibold">{day.label}</div>
                    <div className="text-[9.5px] md:text-[10.5px] font-medium text-[#B8D4D2] mt-0.5 tabular-nums">{format(dayDate, 'd MMM', { locale: th })}</div>
                  </th>
                );
              })}
            </tr>
            <tr className="bg-[#3D6B69] text-[9.5px] md:text-[10.5px]">
              <th className="sticky left-0 z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>
              <th className="sticky left-[140px] md:left-[200px] z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>
              {(section === 'mixing' || section === 'cutting') && <th className="hidden md:table-cell md:sticky md:left-[320px] z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>}
              {DAYS.map(day => (
                <React.Fragment key={day.key}>
                  <th className="font-semibold px-1 py-1 text-center border-l-2 border-b border-l-[#5A8A88] border-[#D4E4E3] bg-[#F8FAF9] text-[#2D4A49] min-w-[48px]">วางแผน</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] bg-[#FEF3C7] text-[#B45309] min-w-[48px]">ขอเพิ่ม</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] bg-[#DCFCE7] text-[#15803D] min-w-[48px]">ทำได้</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] bg-[#FEE2E2] text-[#DC2626] min-w-[48px]">ทำเสีย</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D4E4E3] bg-white">
            {list.map((item) => (
              <tr key={item.id} className="hover:bg-[#F4F9F8] transition-colors group">
                <td className="whitespace-nowrap py-1.5 pl-2 pr-3 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] sticky left-0 z-10 bg-white group-hover:bg-[#F8FAF9] border-r border-[#D4E4E3] shadow-[1px_0_0_0_#D4E4E3] min-w-[140px] md:min-w-[200px] w-[140px] md:w-[200px] max-w-[140px] md:max-w-[200px]">
                  <div className="flex items-start gap-1.5">
                    {!effectiveReadOnly && (
                      <button onClick={() => handleDeleteItem(section, item.id)} className="mt-0.5 p-1 text-[#6B8F8E] hover:text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors opacity-100 sm:opacity-0 group-hover:opacity-100 shrink-0 cursor-pointer" title="ลบรายการ">
                        <Trash2 size={13} />
                      </button>
                    )}
                    <div className="flex flex-col gap-1 w-full min-w-[110px]">
                      {section === 'mixing' ? (
                        <select 
                          value={item.name} 
                          disabled={effectiveReadOnly}
                          onChange={(e) => {
                             const newName = e.target.value;
                             const options = mixingSettings.filter(s => s.name === newName);
                             let updates: any = { name: newName };
                             if (options.length > 0) {
                               const firstOpt = options[0];
                               updates.unit = firstOpt.unit;
                               updates.size = firstOpt.size || '';
                             } else {
                               updates.unit = '';
                               updates.size = '';
                             }
                             setData(prev => ({
                               ...prev,
                               mixing: prev.mixing.map((it: any) => it.id === item.id ? { ...it, ...updates } : it)
                             }));
                          }}
                          className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] outline-none"
                        >
                          <option value="">เลือกชนิดแป้ง...</option>
                          {Array.from(new Set(mixingSettings.map(s => s.name).filter(Boolean))).map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : section === 'cutting' ? (
                        <div className="flex items-center gap-1.5 w-full min-w-0">
                          {(() => {
                            const matchedCutImg = cuttingSettings.find((s) => s.target === item.name && s.image)?.image;
                            if (!matchedCutImg) return null;
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  setCuttingLightbox({
                                    id: item.id,
                                    title: item.name || 'ตัวอย่างการตัด Dough',
                                    subtitle: item.sourceDough ? `ตัดจาก: ${item.sourceDough}` : '',
                                    image: matchedCutImg,
                                    canEdit: false,
                                  })
                                }
                                className="w-6 h-6 rounded border border-[#D4E4E3] overflow-hidden shrink-0 cursor-pointer hover:ring-2 hover:ring-[#5A8A88]/40 transition-all"
                                title="คลิกเพื่อดูรูปหน้าตาการตัด"
                              >
                                <img src={matchedCutImg} alt={item.name} className="w-full h-full object-cover" />
                              </button>
                            );
                          })()}
                          <select
                            value={item.name}
                            disabled={effectiveReadOnly}
                            onChange={(e) => {
                               const newName = e.target.value;
                               const options = cuttingSettings.filter(s => s.target === newName);
                               let updates: any = { name: newName };
                               if (options.length > 0) {
                                 const firstOpt = options[0];
                                 updates.sourceDough = firstOpt.sourceDough;
                                 const mix = mixingSettings.find(m => m.name === firstOpt.sourceDough);
                                 updates.unit = mix ? mix.unit : '';
                               } else {
                                 updates.sourceDough = '';
                                 updates.unit = '';
                               }
                               setData(prev => ({
                                 ...prev,
                                 cutting: prev.cutting.map((it: any) => it.id === item.id ? { ...it, ...updates } : it)
                               }));
                            }}
                            className="flex-1 min-w-0 bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] outline-none"
                          >
                            <option value="">เลือกเป้าหมาย...</option>
                            {Array.from(new Set(cuttingSettings.map(s => s.target).filter(Boolean))).map(opt => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        </div>
                      ) : section === 'items' ? (
                        <select
                          value={item.name}
                          disabled={effectiveReadOnly}
                          onChange={(e) => {
                             const newName = e.target.value;
                             const options = itemSettings.filter(s => s.targetItem === newName);
                             let updates: any = { name: newName };
                             if (options.length > 0) {
                               updates.unit = options[0].menu;
                             } else {
                               updates.unit = '';
                             }
                             setData(prev => ({
                               ...prev,
                               items: prev.items.map((it: any) => it.id === item.id ? { ...it, ...updates } : it)
                             }));
                          }}
                          className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] outline-none"
                        >
                          <option value="">เลือกรายการผลผลิต...</option>
                          {Array.from(new Set(itemSettings.map(s => s.targetItem).filter(Boolean))).map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : (
                        <div className="flex flex-col gap-1 w-full">
                          <input 
                            type="text" 
                            value={item.name} 
                            disabled={effectiveReadOnly}
                            placeholder="ชื่อรายการ"
                            onChange={(e) => handleRowFieldChange(section, item.id, 'name', e.target.value)}
                            className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] outline-none"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap py-1.5 px-2 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] border-r border-[#D4E4E3] text-center sticky left-[140px] md:left-[200px] z-10 bg-white group-hover:bg-[#F8FAF9] shadow-[1px_0_0_0_#D4E4E3] min-w-[90px] md:min-w-[120px] w-[90px] md:w-[120px] max-w-[90px] md:max-w-[120px]">
                  {section === 'mixing' ? (
                    <select
                      value={item.unit}
                      disabled={effectiveReadOnly}
                      onChange={(e) => {
                         const newUnit = e.target.value;
                         const option = mixingSettings.find(s => s.name === item.name && s.unit === newUnit);
                         let updates: any = { unit: newUnit };
                         if (option) {
                           updates.size = option.size || '';
                         }
                         setData(prev => ({
                           ...prev,
                           mixing: prev.mixing.map((it: any) => it.id === item.id ? { ...it, ...updates } : it)
                         }));
                      }}
                      className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                    >
                      <option value="">เลือกหน่วย...</option>
                      {Array.from(new Set(mixingSettings.filter(s => s.name === item.name).map(s => s.unit).filter(Boolean))).map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : section === 'cutting' ? (
                    <select
                      value={item.sourceDough || ''}
                      disabled={effectiveReadOnly}
                      onChange={(e) => {
                         const newSource = e.target.value;
                         let updates: any = { sourceDough: newSource };
                         const mix = mixingSettings.find(m => m.name === newSource);
                         if (mix) {
                           updates.unit = mix.unit || '';
                         } else {
                           updates.unit = '';
                         }
                         setData(prev => ({
                           ...prev,
                           cutting: prev.cutting.map((it: any) => it.id === item.id ? { ...it, ...updates } : it)
                         }));
                      }}
                      className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                    >
                      <option value="">เลือก Dough...</option>
                      {Array.from(new Set(cuttingSettings.filter(s => s.target === item.name).map(s => s.sourceDough).filter(Boolean))).map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : section === 'items' ? (
                    <select
                      value={item.unit || ''}
                      disabled={effectiveReadOnly}
                      onChange={(e) => handleRowFieldChange(section, item.id, 'unit', e.target.value)}
                      className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                    >
                      <option value="">เลือกเมนู...</option>
                      {Array.from(new Set(itemSettings.filter(s => s.targetItem === item.name).map(s => s.menu).filter(Boolean))).map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : (
                    <input 
                      type="text" 
                      value={item.unit} 
                      disabled={effectiveReadOnly}
                      placeholder="หน่วย"
                      onChange={(e) => handleRowFieldChange(section, item.id, 'unit', e.target.value)}
                      className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                    />
                  )}
                </td>
                {(section === 'mixing' || section === 'cutting') && (
                  <td className="whitespace-nowrap py-1.5 px-2 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] border-r border-[#D4E4E3] text-center hidden md:table-cell md:sticky md:left-[320px] z-10 bg-white group-hover:bg-[#F8FAF9] shadow-[1px_0_0_0_#D4E4E3]">
                    {section === 'mixing' ? (
                      <select
                        value={item.size || ''}
                        disabled={effectiveReadOnly}
                        onChange={(e) => {
                           const newSize = e.target.value;
                           setData(prev => ({
                             ...prev,
                             mixing: prev.mixing.map((it: any) => it.id === item.id ? { ...it, size: newSize } : it)
                           }));
                        }}
                        className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                      >
                        <option value="">เลือกขนาด...</option>
                        {Array.from(new Set(mixingSettings.filter(s => s.name === item.name && s.unit === item.unit).map(s => s.size).filter(Boolean))).map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : section === 'cutting' ? (
                      <select
                        value={item.unit || ''}
                        disabled={effectiveReadOnly}
                        onChange={(e) => handleRowFieldChange(section, item.id, 'unit', e.target.value)}
                        className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                      >
                        <option value="">เลือกหน่วย...</option>
                        {Array.from(new Set(mixingSettings.filter(s => s.name === item.sourceDough).map(s => s.unit).filter(Boolean))).map(opt => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    ) : null}
                  </td>
                )}
                {DAYS.map(day => {
                  const dData = (item as any)[day.key];
                  return (
                    <React.Fragment key={day.key}>
                      <td className="border-l-2 border-b border-r-0 border-l-[#B8D4D2] border-[#D4E4E3] p-0 text-center relative min-w-[48px]">
                        <input type="text" value={dData?.p || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange(section, item.id, day.key, 'p', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#5A8A88] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent text-[#2D4A49] outline-none font-medium tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#FEF3C7]/20">
                        <input type="text" value={dData?.a || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange(section, item.id, day.key, 'a', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#F59E0B] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent text-[#B45309] font-medium outline-none tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#DCFCE7]/20">
                        <input type="text" value={dData?.ac || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange(section, item.id, day.key, 'ac', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#22C55E] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent font-bold text-[#15803D] outline-none tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#FEE2E2]/20">
                        <input type="text" value={dData?.w || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange(section, item.id, day.key, 'w', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#EF4444] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent font-medium text-[#DC2626] outline-none tabular-nums" />
                      </td>
                    </React.Fragment>
                  );
                })}
              </tr>
            ))}
            {!effectiveReadOnly && (
              <tr className="bg-[#F8FAF9]">
                <td colSpan={2} className="md:hidden py-2 pl-3 sticky left-0 z-10 bg-[#F8FAF9] border-r border-[#D4E4E3] shadow-[1px_0_0_0_#D4E4E3]">
                  <button onClick={() => handleAddItem(section)} className="inline-flex items-center gap-1.5 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] hover:text-[#4A7876] hover:bg-[#E8F3F2] px-2.5 rounded-[7px] border border-[#D4E4E3] transition-colors bg-white shadow-2xs cursor-pointer">
                    <Plus size={13} className="text-[#5A8A88]" />
                    เพิ่มรายการ
                  </button>
                </td>
                <td colSpan={(section === 'mixing' || section === 'cutting') ? 3 : 2} className="hidden md:table-cell py-2 pl-3 sticky left-0 z-10 bg-[#F8FAF9] border-r border-[#D4E4E3] shadow-[1px_0_0_0_#D4E4E3]">
                  <button onClick={() => handleAddItem(section)} className="inline-flex items-center gap-1.5 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] hover:text-[#4A7876] hover:bg-[#E8F3F2] px-2.5 rounded-[7px] border border-[#D4E4E3] transition-colors bg-white shadow-2xs cursor-pointer">
                    <Plus size={13} className="text-[#5A8A88]" />
                    เพิ่มรายการ
                  </button>
                </td>
                <td colSpan={DAYS.length * 4} className="py-2 bg-[#F8FAF9]"></td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
    );
  };

  const renderSalesTable = () => {
    return (
      <div className="shadow-xs rounded-xl border border-[#D4E4E3] border-t-2 border-t-[#5A8A88] bg-white overflow-hidden">
        <div className="overflow-auto overscroll-none scrollbar-thin max-h-[58dvh] md:max-h-[70vh] isolate">
        <table className="min-w-full divide-y divide-[#D4E4E3] relative table-fixed">
          <thead className="bg-[#2D4A49] sticky top-0 z-20">
            <tr className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold tracking-wide">
              <th scope="col" className="py-2 pl-3 pr-2 text-center sticky left-0 z-30 bg-[#2D4A49] border-r border-b border-[#3D6B69] min-w-[70px] w-[70px] max-w-[70px]">
                เหลือจากแผน
              </th>
              <th scope="col" className="py-2 pl-3 pr-2 text-left sticky left-[70px] z-30 bg-[#2D4A49] min-w-[140px] md:min-w-[180px] w-[140px] md:w-[180px] max-w-[140px] md:max-w-[180px] border-r border-b border-[#3D6B69]">
                รายการ
              </th>
              <th scope="col" className="hidden md:table-cell px-2 py-2 text-left border-r border-b border-[#3D6B69] md:sticky md:left-[250px] z-30 bg-[#2D4A49] min-w-[100px] w-[100px] max-w-[100px]">
                หน่วย
              </th>
              {DAYS.map((day, index) => {
                const dayDate = addDays(currentWeek, index);
                return (
                  <th key={day.key} colSpan={5} className="px-2.5 py-2 text-center border-r border-b border-l-2 border-[#3D6B69] border-l-[#5A8A88]">
                    <div className="font-semibold">{day.label}</div>
                    <div className="text-[9.5px] md:text-[10.5px] font-medium text-[#B8D4D2] mt-0.5 tabular-nums">{format(dayDate, 'd MMM', { locale: th })}</div>
                  </th>
                );
              })}
            </tr>
            <tr className="bg-[#3D6B69] text-[9.5px] md:text-[10.5px]">
              <th className="sticky left-0 z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>
              <th className="sticky left-[70px] z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>
              <th className="hidden md:table-cell md:sticky md:left-[250px] z-30 bg-[#3D6B69] border-r border-b border-[#2D4A49]"></th>
              {DAYS.map(day => (
                <React.Fragment key={day.key}>
                  <th className="font-semibold px-1 py-1 text-center border-l-2 border-b border-l-[#5A8A88] border-[#D4E4E3] text-[#2D4A49] bg-[#F8FAF9] min-w-[48px]">วางแผน</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] text-[#B45309] bg-[#FEF3C7] min-w-[48px]">ขอเพิ่ม</th>
                  <th className="font-bold px-1 py-1 text-center border-l border-b border-[#D4E4E3] text-[#2D4A49] bg-[#E8F3F2] min-w-[48px]">รวม</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] text-[#15803D] bg-[#DCFCE7] min-w-[48px]">ขายได้</th>
                  <th className="font-semibold px-1 py-1 text-center border-l border-b border-[#D4E4E3] text-[#DC2626] bg-[#FEE2E2] min-w-[48px]">เหลือ</th>
                </React.Fragment>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D4E4E3] bg-white">
            {data.sales.map((item) => (
              <tr key={item.id} className="hover:bg-[#F4F9F8] transition-colors group">
                <td className="whitespace-nowrap py-1.5 px-2 text-[9.5px] md:text-[10.5px] font-medium text-[#6B8F8E] sticky left-0 z-10 bg-white border-r border-[#D4E4E3] min-w-[70px] w-[70px] max-w-[70px] text-center group-hover:bg-[#F8FAF9] shadow-[1px_0_0_0_#D4E4E3]">
                  <div className="flex items-center gap-1 justify-center">
                    {!effectiveReadOnly && (
                      <button onClick={() => handleDeleteItem('sales', item.id)} className="p-1 text-[#6B8F8E] hover:text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors opacity-100 sm:opacity-0 group-hover:opacity-100 shrink-0 cursor-pointer" title="ลบรายการ">
                        <Trash2 size={13} />
                      </button>
                    )}
                    <input 
                      type="text" 
                      value={item.leftoverPlan || ''} 
                      disabled={effectiveReadOnly}
                      onChange={(e) => handleRowFieldChange('sales', item.id, 'leftoverPlan', e.target.value)}
                      className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none tabular-nums"
                    />
                  </div>
                </td>
                <td className="whitespace-nowrap py-1.5 pl-3 pr-2 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] sticky left-[70px] z-10 bg-white border-r border-[#D4E4E3] group-hover:bg-[#F8FAF9] shadow-[1px_0_0_0_#D4E4E3] min-w-[140px] md:min-w-[180px] w-[140px] md:w-[180px] max-w-[140px] md:max-w-[180px]">
                  <input 
                    type="text" 
                    value={item.name || ''} 
                    disabled={effectiveReadOnly}
                    placeholder="ชื่อรายการ"
                    onChange={(e) => handleRowFieldChange('sales', item.id, 'name', e.target.value)}
                    className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] font-medium text-[#2D4A49] outline-none"
                  />
                </td>
                <td className="hidden md:table-cell whitespace-nowrap px-3 py-1.5 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] border-r border-[#D4E4E3] text-center md:sticky md:left-[250px] z-10 bg-white group-hover:bg-[#F8FAF9] shadow-[1px_0_0_0_#D4E4E3]">
                  <input 
                    type="text" 
                    value={item.unit || ''} 
                    disabled={effectiveReadOnly}
                    placeholder="หน่วย"
                    onChange={(e) => handleRowFieldChange('sales', item.id, 'unit', e.target.value)}
                    className="w-full bg-transparent border-none focus:ring-1 focus:ring-[#5A8A88] p-0 text-[9.5px] md:text-[10.5px] text-center text-[#2D4A49] outline-none"
                  />
                </td>
                {DAYS.map(day => {
                  const dData = (item as any)[day.key];
                  return (
                    <React.Fragment key={day.key}>
                      <td className="border-l-2 border-b border-r-0 border-l-[#B8D4D2] border-[#D4E4E3] p-0 text-center relative min-w-[48px]">
                        <input type="text" value={dData?.p || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange('sales', item.id, day.key, 'p', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#5A8A88] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent text-[#2D4A49] outline-none font-medium tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#FEF3C7]/20">
                        <input type="text" value={dData?.a || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange('sales', item.id, day.key, 'a', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#F59E0B] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent text-[#B45309] font-medium outline-none tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#E8F3F2]/50">
                        <input type="text" value={dData?.t || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange('sales', item.id, day.key, 't', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#5A8A88] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent font-bold text-[#2D4A49] outline-none tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#DCFCE7]/20">
                        <input type="text" value={dData?.s || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange('sales', item.id, day.key, 's', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#22C55E] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent font-bold text-[#15803D] outline-none tabular-nums" />
                      </td>
                      <td className="border-l border-b border-[#D4E4E3] p-0 text-center relative min-w-[48px] bg-[#FEE2E2]/20">
                        <input type="text" value={dData?.l || ''} disabled={effectiveReadOnly} onChange={(e) => handleDataChange('sales', item.id, day.key, 'l', e.target.value)} className="w-full h-full min-h-[26px] md:min-h-[28px] text-center border-none focus:ring-1 focus:ring-inset focus:ring-[#EF4444] p-0 m-0 text-[9.5px] md:text-[10.5px] bg-transparent font-bold text-[#DC2626] outline-none tabular-nums" />
                      </td>
                    </React.Fragment>
                  );
                })}
              </tr>
            ))}
            {!effectiveReadOnly && (
              <tr className="bg-[#F8FAF9]">
                <td colSpan={2} className="md:hidden py-2 pl-3 sticky left-0 z-10 bg-[#F8FAF9] border-r border-[#D4E4E3] shadow-[1px_0_0_0_#D4E4E3]">
                  <button onClick={() => handleAddItem('sales')} className="inline-flex items-center gap-1.5 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] hover:text-[#4A7876] hover:bg-[#E8F3F2] px-2.5 rounded-[7px] border border-[#D4E4E3] transition-colors bg-white shadow-2xs cursor-pointer">
                    <Plus size={13} className="text-[#5A8A88]" />
                    เพิ่มรายการ
                  </button>
                </td>
                <td colSpan={3} className="hidden md:table-cell py-2 pl-3 sticky left-0 z-10 bg-[#F8FAF9] border-r border-[#D4E4E3] shadow-[1px_0_0_0_#D4E4E3]">
                  <button onClick={() => handleAddItem('sales')} className="inline-flex items-center gap-1.5 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] hover:text-[#4A7876] hover:bg-[#E8F3F2] px-2.5 rounded-[7px] border border-[#D4E4E3] transition-colors bg-white shadow-2xs cursor-pointer">
                    <Plus size={13} className="text-[#5A8A88]" />
                    เพิ่มรายการ
                  </button>
                </td>
                <td colSpan={DAYS.length * 5 + 1} className="py-2 bg-[#F8FAF9]"></td>
              </tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      {/* Toast Notification */}
      {saveStatus && (
        <div className={`p-3 rounded-xl border flex items-center justify-between shadow-md transition-all animate-in fade-in duration-200 ${
          saveStatus.type === 'success' 
            ? 'bg-[#E8F3F2] border-[#5A8A88] text-[#2D4A49]' 
            : saveStatus.type === 'error'
            ? 'bg-rose-50 border-rose-300 text-rose-800'
            : 'bg-amber-50 border-amber-300 text-amber-800'
        }`}>
          <div className="flex items-center gap-2 text-[10px] md:text-[11px] font-medium">
            {saveStatus.type === 'success' && <CheckCircle2 size={15} className="text-[#5A8A88] shrink-0" />}
            {saveStatus.type === 'error' && <AlertCircle size={15} className="text-rose-600 shrink-0" />}
            {saveStatus.type === 'info' && <Info size={15} className="text-amber-600 shrink-0" />}
            <span>{saveStatus.message}</span>
          </div>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          PAGE HEADER CARD (Matches DailyBakeryRecord Layout & Style)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)]">
        
        {/* ROW 1: Title block (left) + Period Navigation (right) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 w-full">
          
          {/* LEFT: Title, Badge & Subtitle */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-[#E8F3F2] flex items-center justify-center text-[#5A8A88] border border-[#D4E4E3]/50 shadow-xs shrink-0 p-2">
              <CalendarDays size={18} />
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center flex-wrap gap-1.5">
                <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-snug">
                  แผนงาน Bakery
                </h1>
                <span className="text-[10px] md:text-[11px] font-[600] text-[#5A8A88] bg-[#E8F3F2] px-[7px] py-[2px] rounded-[5px] border border-[#D4E4E3] whitespace-nowrap">
                  สาขา {branch || 'Rayong'}
                </span>
              </div>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 leading-relaxed">
                จัดการแผนการผลิตและการเตรียมงานของเบเกอรี่ ตารางแสดงข้อมูลรายสัปดาห์
              </p>
            </div>
          </div>

          {/* RIGHT: Period Navigation [<] สัปดาห์: ... [>] */}
          <div className="flex items-center gap-1.5 self-start md:self-auto shrink-0">
            <button
              type="button"
              disabled={effectiveReadOnly}
              onClick={() => setCurrentWeek(prev => subWeeks(prev, 1))}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-[#D4E4E3] hover:bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center transition-colors cursor-pointer shadow-2xs disabled:opacity-40 shrink-0"
              title="สัปดาห์ก่อนหน้า"
            >
              <ChevronLeft size={14} />
            </button>

            <span className="h-[36px] md:h-[30px] inline-flex items-center text-[10px] md:text-[11px] font-[600] text-[#2D4A49] bg-[#E8F3F2] px-3 rounded-[8px] border border-[#D4E4E3]/40 whitespace-nowrap shadow-2xs tabular-nums">
              สัปดาห์: {format(currentWeek, 'd MMM', { locale: th })} - {format(addDays(currentWeek, 6), 'd MMM yyyy', { locale: th })}
            </span>

            <button
              type="button"
              disabled={effectiveReadOnly}
              onClick={() => setCurrentWeek(prev => addWeeks(prev, 1))}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-[#D4E4E3] hover:bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center transition-colors cursor-pointer shadow-2xs disabled:opacity-40 shrink-0"
              title="สัปดาห์ถัดไป"
            >
              <ChevronRight size={14} />
            </button>
          </div>

        </div>

        {/* DIVIDER BETWEEN ROW 1 AND ROW 2 */}
        <div className="h-[1px] bg-[#F0F5F4] my-3 w-full" />

        {/* ROW 2: View Mode Dropdown (Left) + Action Buttons (Right) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 w-full pt-0.5">
          
          {/* LEFT: View Mode Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <span className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E] whitespace-nowrap">มุมมอง:</span>
            
            <div className="relative">
              <select
                value={activeTab}
                onChange={(e) => setActiveTab(e.target.value as 'production' | 'sales')}
                className="appearance-none bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] hover:border-[#5A8A88] text-[#2D4A49] text-[10px] md:text-[11px] font-medium rounded-[8px] pl-3 pr-8 py-[6px] h-[38px] md:h-[32px] outline-none focus:ring-1 focus:ring-[#5A8A88] focus:border-[#5A8A88] transition-colors cursor-pointer shadow-2xs"
              >
                {permProduction !== 'hidden' && <option value="production">แผนการผลิต</option>}
                {permSales !== 'hidden' && <option value="sales">แผนการขาย</option>}
              </select>
              <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5A8A88] pointer-events-none" />
            </div>
          </div>

          {/* RIGHT: Action Buttons (เลือกแผนงาน, บันทึกเป็นแผนงาน, ตั้งค่าระบบ, บันทึกข้อมูล) */}
          <div className="flex items-center gap-1.5 w-full md:w-auto md:ml-auto relative flex-wrap justify-start md:justify-end">
            {!effectiveReadOnly && activeTab === 'production' && (
              <>
                <button
                  type="button"
                  onClick={() => setShowLoadTemplateModal(true)}
                  className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap tabular-nums"
                  title="เลือกใช้แผนงานที่บันทึกไว้"
                >
                  <CalendarIcon size={13} className="text-[#5A8A88]" />
                  <span>เลือกแผนงาน ({doughTemplates.length}/20)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSaveTemplateModal(true)}
                  disabled={doughTemplates.length >= 20}
                  className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap disabled:opacity-50"
                  title="บันทึกโครงสร้างเป็นแผนงานแม่แบบ"
                >
                  <FolderPlus size={13} className="text-[#5A8A88]" />
                  <span>บันทึกเป็นแผนงาน</span>
                </button>
              </>
            )}

            {!effectiveReadOnly && (
              <button
                type="button"
                onClick={() => openSettings()}
                className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                title="ตั้งค่าระบบสัดส่วนและเมนู"
              >
                <Settings size={13} className="text-[#5A8A88]" />
                <span>ตั้งค่าระบบ</span>
              </button>
            )}

            {!effectiveReadOnly && (
              <SaveButton
                onClick={handleSave}
                isSaving={isSaving}
                isDirty={isDirty}
                justSaved={justSaved}
                label="บันทึกข้อมูล"
                savingLabel="กำลังบันทึก..."
                savedLabel="บันทึกสำเร็จ"
                dirtyTooltip="มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก"
              />
            )}
          </div>

        </div>

      </div>

      {/* ── TABLE CONTAINER ───────────────────────── */}
      <div className="bg-white rounded-2xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] border border-[#D4E4E3] overflow-hidden">
        <div className="p-0 bg-[#F0F5F4]/40 w-full overflow-hidden">
          {activeTab === 'production' && permProduction !== 'hidden' && (
            <div className="p-3.5 sm:p-5 space-y-8">
              {/* ── SECTION 1: MIXING ───────────────────────── */}
              <section>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-2.5 gap-2">
                  <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] flex items-center gap-2">
                    <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#E8F3F2] text-[#5A8A88] border border-[#B8D4D2] text-[10px] font-bold shadow-2xs tabular-nums">1</span>
                    ตี Dough (Mixing)
                  </h3>
                </div>
                {renderStandardTable('mixing', 'ตารางการตี Dough')}
              </section>

              {/* ── SECTION 2: CUTTING ───────────────────────── */}
              <section>
                <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] mb-2.5 flex items-center gap-2 mt-1">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#E8F3F2] text-[#5A8A88] border border-[#B8D4D2] text-[10px] font-bold shadow-2xs tabular-nums">2</span>
                  ตัด Dough (Cutting)
                </h3>
                {renderStandardTable('cutting', 'ตารางการตัด Dough')}
              </section>

              {/* ── SECTION 3: ITEMS ───────────────────────── */}
              <section>
                <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] mb-2.5 flex items-center gap-2 mt-1">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[#E8F3F2] text-[#5A8A88] border border-[#B8D4D2] text-[10px] font-bold shadow-2xs tabular-nums">3</span>
                  ชิ้น/Unit (Item Output)
                </h3>
                {renderStandardTable('items', 'ตารางผลผลิต (ชิ้น)')}
              </section>
            </div>
          )}
          {activeTab === 'sales' && permSales !== 'hidden' && (
            <div className="p-3.5 sm:p-5">
              {renderSalesTable()}
            </div>
          )}
        </div>
      </div>
      
      <div className="flex flex-col sm:flex-row items-center justify-between gap-1.5 mt-2 mb-4 text-[10px] md:text-[11px] text-[#6B8F8E] px-1">
        <span>* ข้อมูลในตารางจะถูกบันทึกชั่วคราวขณะใช้งาน กดปุ่มบันทึกข้อมูลเพื่ออัปเดตระบบ</span>
        {lastSaved && (
          <span className="font-medium tabular-nums">
            Last saved: {format(lastSaved.date, 'dd MMM yyyy HH:mm')} by {lastSaved.user}
          </span>
        )}
      </div>

      {/* ── SAVE TEMPLATE MODAL ───────────────────────── */}
      {showSaveTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9]">
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">บันทึกเป็นแผนงาน</h3>
              <button
                type="button"
                onClick={() => {
                  setIsSaveTemplateDirty(false);
                  setShowSaveTemplateModal(false);
                }}
                className="text-[#6B8F8E] hover:text-[#2D4A49] transition-colors p-1 rounded-lg hover:bg-[#E8F3F2] cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>
            <div className="p-3.5 space-y-3">
              <div>
                <label className="block text-[10px] md:text-[11px] font-medium text-[#6B8F8E] mb-1">ชื่อแผนงาน</label>
                <input
                  type="text"
                  className="w-full h-[38px] md:h-[32px] px-3 py-1.5 bg-white border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/15 focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] shadow-xs"
                  placeholder="เช่น แผนงานช่วง High Season"
                  value={templateNameInput}
                  onChange={e => {
                    setTemplateNameInput(e.target.value);
                    markSaveTemplateDirty();
                  }}
                  autoFocus
                />
              </div>
            </div>
            <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-end gap-2">
              <button 
                type="button"
                onClick={() => {
                  setIsSaveTemplateDirty(false);
                  setShowSaveTemplateModal(false);
                }}
                disabled={isSavingTemplate}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <SaveButton
                onClick={() => {
                  void handleSaveTemplate();
                }}
                isSaving={isSavingTemplate}
                isDirty={isSaveTemplateDirty}
                justSaved={justSavedTemplate}
                disabled={!templateNameInput.trim()}
                label="บันทึก"
                savingLabel="กำลังบันทึก..."
                savedLabel="บันทึกสำเร็จ"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── LOAD TEMPLATE MODAL ───────────────────────── */}
      {showLoadTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200 max-h-[80vh]">
            <div className="flex items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9]">
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">เลือกใช้แผนงาน</h3>
              <button onClick={() => setShowLoadTemplateModal(false)} className="text-[#6B8F8E] hover:text-[#2D4A49] transition-colors p-1 rounded-lg hover:bg-[#E8F3F2] cursor-pointer">
                <X size={15} />
              </button>
            </div>
            <div className="p-3 overflow-y-auto custom-scrollbar">
              {doughTemplates.length === 0 ? (
                <div className="p-5 text-center text-[#6B8F8E] text-[10px] md:text-[11px] bg-[#F8FAF9] rounded-xl border border-[#D4E4E3]">
                  ยังไม่มีแผนงานที่บันทึกไว้
                </div>
              ) : (
                <div className="space-y-1.5">
                  {doughTemplates.map((template, idx) => (
                    <div key={template.id} className="flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-xl hover:bg-[#F0F5F4] border border-[#D4E4E3] transition-all gap-2">
                      <span className="font-semibold text-[11px] md:text-[12px] text-[#2D4A49]">{template.name}</span>
                      <div className="flex items-center gap-1.5">
                        <button 
                          onClick={() => handleDeleteTemplate(idx)}
                          className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded-lg transition-colors flex-shrink-0 cursor-pointer"
                          title="ลบแผนงาน"
                        >
                          <Trash2 size={13} />
                        </button>
                        <button 
                          onClick={() => handleLoadTemplate(template)}
                          className="flex items-center justify-center w-full sm:w-auto gap-1 h-[32px] md:h-[28px] px-2.5 bg-[#E8F3F2] hover:bg-[#B8D4D2] text-[#5A8A88] text-[10px] md:text-[11px] font-semibold transition-colors border border-[#D4E4E3] rounded-[8px] cursor-pointer"
                        >
                          <Check size={12} />
                          <span>เลือกใช้</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-between gap-2.5">
              <button 
                onClick={initCreateTemplate}
                className="flex items-center gap-1 h-[38px] md:h-[32px] px-3 text-[10px] md:text-[11px] font-semibold text-[#5A8A88] bg-[#E8F3F2] hover:bg-[#B8D4D2] rounded-[8px] transition-colors border border-[#D4E4E3] cursor-pointer"
              >
                <Plus size={13} />
                <span>สร้างแผนงาน</span>
              </button>
              <button 
                onClick={() => setShowLoadTemplateModal(false)}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] transition-colors cursor-pointer"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── CREATE TEMPLATE MODAL ───────────────────────── */}
      {showCreateTemplateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200 max-h-[90vh]"
            onChangeCapture={markCreateTemplateDirty}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9] gap-3">
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2">
                <PlusCircle size={16} className="text-[#5A8A88]" />
                สร้างแผนงาน ตี & ตัด Dough
              </h3>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="ชื่อแผนงาน (เช่น แผนช่วงเทศกาล)"
                  className="h-[38px] md:h-[32px] px-2.5 border border-[#D4E4E3] rounded-[8px] focus:ring-2 focus:ring-[#5A8A88]/15 focus:border-[#5A8A88] outline-none text-[10px] md:text-[11px] text-[#2D4A49] w-56 sm:w-64 bg-white shadow-xs"
                  value={createTemplateName}
                  onChange={e => setCreateTemplateName(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsCreateTemplateDirty(false);
                    setShowCreateTemplateModal(false);
                  }}
                  className="text-[#6B8F8E] hover:text-[#2D4A49] transition-colors p-1 rounded-lg hover:bg-[#E8F3F2] cursor-pointer"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            
            <div className="overflow-y-auto custom-scrollbar flex-1 bg-[#F0F5F4]/40 flex flex-col gap-4 p-3.5 sm:p-4">
              <div className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-xs">
                <div className="px-3 py-2 border-b border-[#D4E4E3] flex items-center gap-2 bg-[#E8F3F2]">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-white text-[#5A8A88] text-[10px] font-bold border border-[#B8D4D2] tabular-nums">1</span>
                  <h4 className="font-bold text-[#2D4A49] text-[11px] md:text-[12px]">รายการ ตี Dough (Mixing)</h4>
                </div>
                <div className="overflow-x-auto scrollbar-thin">
                  <table className="w-full text-left border-collapse min-w-[760px]">
                    <thead className="bg-[#2D4A49] text-white border-b border-[#1E3A39]">
                      <tr className="text-[10px] md:text-[11px] font-semibold">
                        <th className="p-2 min-w-[180px] border-r border-[#3D6B69]">รายการ</th>
                        <th className="p-2 text-center w-24 border-r border-[#3D6B69]">หน่วย</th>
                        <th className="p-2 text-center w-28 border-r border-[#3D6B69]">ขนาด</th>
                        {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (
                          <th key={day} className="p-2 text-center border-l border-[#3D6B69]">
                            {day === 'mon' ? 'จันทร์' : day === 'tue' ? 'อังคาร' : day === 'wed' ? 'พุธ' : day === 'thu' ? 'พฤหัสฯ' : day === 'fri' ? 'ศุกร์' : day === 'sat' ? 'เสาร์' : 'อาทิตย์'}
                          </th>
                        ))}
                        <th className="p-2 text-center w-12 border-l border-[#3D6B69]">ลบ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F5F4]">
                      {createTemplateItems.map((item, index) => (
                        <tr key={item.id} className="hover:bg-[#F8FAF9] transition-colors">
                          <td className="p-1.5">
                            <select
                              value={item.name}
                              onChange={(e) => {
                                const newItems = [...createTemplateItems];
                                newItems[index].name = e.target.value;
                                newItems[index].unit = '';
                                newItems[index].size = '';
                                setCreateTemplateItems(newItems);
                              }}
                              className="w-full h-[26px] md:h-[28px] bg-white border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-1.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none"
                            >
                              <option value="">-- เลือกชนิดแป้ง --</option>
                              {Array.from(new Set(mixingSettings.map((s: any) => s.name).filter(Boolean))).map((opt: string) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <select
                              value={item.unit}
                              onChange={(e) => {
                                const newItems = [...createTemplateItems];
                                newItems[index].unit = e.target.value;
                                newItems[index].size = '';
                                setCreateTemplateItems(newItems);
                              }}
                              disabled={!item.name}
                              className="w-full h-[26px] md:h-[28px] bg-white border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-1.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none disabled:opacity-50"
                            >
                              <option value="">หน่วย</option>
                              {Array.from(new Set(mixingSettings.filter((s:any) => s.name === item.name).map((s:any) => s.unit).filter(Boolean))).map((opt: string) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <select
                              value={item.size}
                              onChange={(e) => {
                                const newItems = [...createTemplateItems];
                                newItems[index].size = e.target.value;
                                setCreateTemplateItems(newItems);
                              }}
                              disabled={!item.unit}
                              className="w-full h-[26px] md:h-[28px] bg-white border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-1.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none disabled:opacity-50"
                            >
                              <option value="">ขนาด</option>
                              {Array.from(new Set(mixingSettings.filter((s:any) => s.name === item.name && s.unit === item.unit).map((s:any) => s.size).filter(Boolean))).map((opt: string) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (
                            <td key={day} className="p-1.5 border-l border-[#D4E4E3]">
                              <input
                                type="number"
                                min="0"
                                className="w-full h-[26px] md:h-[28px] text-center px-1 bg-white border border-[#D4E4E3] rounded-[7px] hover:border-[#5A8A88] focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88] outline-none text-[9.5px] md:text-[10.5px] text-[#2D4A49] transition-all tabular-nums"
                                placeholder="-"
                                value={item[day as keyof typeof item]?.p || ''}
                                onChange={(e) => {
                                  const newItems = [...createTemplateItems];
                                  const dayData = { ...newItems[index][day as keyof typeof item], p: e.target.value };
                                  newItems[index] = { ...newItems[index], [day]: dayData };
                                  setCreateTemplateItems(newItems);
                                }}
                              />
                            </td>
                          ))}
                          <td className="p-1.5 border-l border-[#D4E4E3] text-center">
                            <button
                              onClick={() => {
                                const newItems = [...createTemplateItems];
                                newItems.splice(index, 1);
                                setCreateTemplateItems(newItems);
                              }}
                              className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors inline-flex cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td colSpan={11} className="py-2 px-3 border-t border-[#D4E4E3] bg-[#F8FAF9]">
                          <button 
                            onClick={addCreateTemplateRow} 
                            className="inline-flex items-center gap-1 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] hover:bg-[#B8D4D2] px-2.5 rounded-[7px] transition-colors border border-[#D4E4E3] cursor-pointer"
                          >
                            <Plus size={13} />
                            เพิ่มรายการตี Dough
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-xs">
                <div className="px-3 py-2 border-b border-[#D4E4E3] flex items-center gap-2 bg-[#E8F3F2]">
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-white text-[#5A8A88] text-[10px] font-bold border border-[#B8D4D2] tabular-nums">2</span>
                  <h4 className="font-bold text-[#2D4A49] text-[11px] md:text-[12px]">รายการ ตัด Dough (Cutting)</h4>
                </div>
                <div className="overflow-x-auto scrollbar-thin">
                  <table className="w-full text-left border-collapse min-w-[760px]">
                    <thead className="bg-[#2D4A49] text-white border-b border-[#1E3A39]">
                      <tr className="text-[10px] md:text-[11px] font-semibold">
                        <th className="p-2 min-w-[180px] border-r border-[#3D6B69]">เป้าหมาย</th>
                        <th className="p-2 text-center w-32 border-r border-[#3D6B69]">Dough ต้นทาง</th>
                        <th className="p-2 text-center w-24 border-r border-[#3D6B69]">หน่วย</th>
                        {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (
                          <th key={day} className="p-2 text-center border-l border-[#3D6B69]">
                            {day === 'mon' ? 'จันทร์' : day === 'tue' ? 'อังคาร' : day === 'wed' ? 'พุธ' : day === 'thu' ? 'พฤหัสฯ' : day === 'fri' ? 'ศุกร์' : day === 'sat' ? 'เสาร์' : 'อาทิตย์'}
                          </th>
                        ))}
                        <th className="p-2 text-center w-12 border-l border-[#3D6B69]">ลบ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F5F4]">
                      {createTemplateCuttingItems.map((item, index) => (
                        <tr key={item.id} className="hover:bg-[#F8FAF9] transition-colors">
                          <td className="p-1.5">
                            <select
                              value={item.name}
                              onChange={(e) => {
                                const newName = e.target.value;
                                const options = cuttingSettings.filter(s => s.target === newName);
                                const newItems = [...createTemplateCuttingItems];
                                newItems[index].name = newName;
                                if (options.length > 0) {
                                  const firstOpt = options[0];
                                  newItems[index].sourceDough = firstOpt.sourceDough || '';
                                  const mix = mixingSettings.find(m => m.name === firstOpt.sourceDough);
                                  newItems[index].unit = mix ? mix.unit : '';
                                } else {
                                  newItems[index].sourceDough = '';
                                  newItems[index].unit = '';
                                }
                                setCreateTemplateCuttingItems(newItems);
                              }}
                              className="w-full h-[26px] md:h-[28px] bg-white border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-1.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none"
                            >
                              <option value="">-- เลือกเป้าหมาย --</option>
                              {Array.from(new Set(cuttingSettings.map((s: any) => s.target).filter(Boolean))).map((opt: string) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <select
                              value={item.sourceDough}
                              onChange={(e) => {
                                const newSource = e.target.value;
                                const newItems = [...createTemplateCuttingItems];
                                newItems[index].sourceDough = newSource;
                                const mix = mixingSettings.find(m => m.name === newSource);
                                if (mix) {
                                  newItems[index].unit = mix.unit;
                                } else {
                                  newItems[index].unit = '';
                                }
                                setCreateTemplateCuttingItems(newItems);
                              }}
                              disabled={!item.name}
                              className="w-full h-[26px] md:h-[28px] bg-white border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-1.5 text-[9.5px] md:text-[10.5px] text-[#2D4A49] outline-none disabled:opacity-50"
                            >
                              <option value="">เลือก Dough...</option>
                              {Array.from(new Set(cuttingSettings.filter(s => s.target === item.name).map(s => s.sourceDough).filter(Boolean))).map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="p-1.5">
                            <input
                              type="text"
                              value={item.unit}
                              readOnly
                              placeholder="-"
                              className="w-full h-[26px] md:h-[28px] text-center bg-[#F0F5F4] border border-[#D4E4E3] rounded-[7px] px-1.5 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] outline-none select-none"
                            />
                          </td>
                          {['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((day) => (
                            <td key={day} className="p-1.5 border-l border-[#D4E4E3]">
                              <input
                                type="number"
                                min="0"
                                className="w-full h-[26px] md:h-[28px] text-center px-1 bg-white border border-[#D4E4E3] rounded-[7px] hover:border-[#5A8A88] focus:border-[#5A8A88] focus:ring-1 focus:ring-[#5A8A88] outline-none text-[9.5px] md:text-[10.5px] text-[#2D4A49] transition-all tabular-nums"
                                placeholder="-"
                                value={item[day as keyof typeof item]?.p || ''}
                                onChange={(e) => {
                                  const newItems = [...createTemplateCuttingItems];
                                  const dayData = { ...newItems[index][day as keyof typeof item], p: e.target.value };
                                  newItems[index] = { ...newItems[index], [day]: dayData };
                                  setCreateTemplateCuttingItems(newItems);
                                }}
                              />
                            </td>
                          ))}
                          <td className="p-1.5 border-l border-[#D4E4E3] text-center">
                            <button
                              onClick={() => {
                                const newItems = [...createTemplateCuttingItems];
                                newItems.splice(index, 1);
                                setCreateTemplateCuttingItems(newItems);
                              }}
                              className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors inline-flex cursor-pointer"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td colSpan={11} className="py-2 px-3 border-t border-[#D4E4E3] bg-[#F8FAF9]">
                          <button 
                            onClick={addCreateTemplateCuttingRow} 
                            className="inline-flex items-center gap-1 h-[28px] md:h-[26px] text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] hover:bg-[#B8D4D2] px-2.5 rounded-[7px] transition-colors border border-[#D4E4E3] cursor-pointer"
                          >
                            <Plus size={13} />
                            เพิ่มรายการตัด Dough
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-end gap-2">
              <button 
                type="button"
                onClick={() => {
                  setIsCreateTemplateDirty(false);
                  setShowCreateTemplateModal(false);
                }}
                disabled={isCreatingTemplate}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              <SaveButton
                onClick={() => {
                  void handleSaveCreatedTemplate();
                }}
                isSaving={isCreatingTemplate}
                isDirty={isCreateTemplateDirty}
                justSaved={justCreatedTemplate}
                disabled={!createTemplateName.trim()}
                label="บันทึก"
                savingLabel="กำลังบันทึก..."
                savedLabel="บันทึกสำเร็จ"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── SETTINGS MODAL ───────────────────────── */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between gap-2 p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9]">
              <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2 min-w-0">
                <Settings size={16} className="text-[#5A8A88] shrink-0" />
                <span className="truncate">ตั้งค่าระบบ (Settings)</span>
              </h3>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={openUnifiedSettingsManager}
                  disabled={isSavingSettings}
                  className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border border-[#5A8A88]/40 text-[10px] md:text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors disabled:opacity-50"
                  title="Setting รวม: Export และ Import Template Excel / PDF สำหรับทั้ง 3 ส่วนในไฟล์เดียว"
                >
                  <FileSpreadsheet size={13} className="text-[#5A8A88]" />
                  <span>Setting รวม</span>
                </button>
                <button 
                  type="button"
                  onClick={closeSettings}
                  disabled={isSavingSettings}
                  className="p-1 text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-lg transition-colors cursor-pointer disabled:opacity-40"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            
            <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4 custom-scrollbar bg-[#F0F5F4]/30">
              {/* 1. Mixing Settings */}
              <div className="bg-white p-4 rounded-xl border border-[#D4E4E3] shadow-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">1. รายการ ตี Dough (Mixing)</h4>
                  <button 
                    type="button"
                    onClick={() => {
                      const newId = Date.now().toString();
                      setTempMixingSettings([...tempMixingSettings, { id: newId, name: '', unit: '', size: '' }]);
                      markSettingsDirty();
                    }}
                    className="text-[#5A8A88] hover:text-[#4A7876] text-[10px] md:text-[11px] flex items-center gap-1 font-semibold bg-[#E8F3F2] hover:bg-[#B8D4D2] px-2.5 h-[32px] md:h-[28px] rounded-[7px] border border-[#D4E4E3] cursor-pointer"
                  >
                    <PlusCircle size={13} /> เพิ่มรายการ
                  </button>
                </div>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mb-3 pb-2.5 border-b border-[#D4E4E3]">
                  กำหนดชนิดแป้ง หน่วย และขนาด สำหรับใช้ในแผนงานตี Dough
                </p>
                
                <div className="border border-[#D4E4E3] rounded-lg overflow-hidden">
                  <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                    <thead className="bg-[#2D4A49] text-white font-semibold whitespace-nowrap text-[10px] md:text-[11px]">
                      <tr>
                        <th className="px-2 py-2 border-b border-[#1E3A39] w-[5%] text-center"></th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69]">ชนิดแป้ง (Type)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69]">หน่วยต่อสูตร (Unit)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69]">ขนาดต่อสูตร (Size)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F5F4]">
                      {tempMixingSettings.map((setting) => (
                        <tr key={setting.id} className="hover:bg-[#F4F9F8]">
                          <td className="px-1.5 py-1.5 text-center">
                            <button 
                              type="button"
                              onClick={() => {
                                setTempMixingSettings(prev => prev.filter(s => s.id !== setting.id));
                                markSettingsDirty();
                              }}
                              className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors cursor-pointer"
                              title="ลบ"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                          <td className="px-2 py-1.5">
                            <input 
                              type="text" 
                              value={setting.name}
                              onChange={(e) => {
                                setTempMixingSettings(prev => prev.map(s => s.id === setting.id ? { ...s, name: e.target.value } : s));
                                markSettingsDirty();
                              }}
                              className="w-full h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] text-[#2D4A49] border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-2 bg-white outline-none"
                              placeholder="เช่น ครัวซองค์"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <CreatableSelectCell
                              value={setting.unit}
                              options={mixingUnitOptions}
                              onChange={(val) => {
                                setTempMixingSettings((prev) =>
                                  prev.map((s) => (s.id === setting.id ? { ...s, unit: val } : s))
                                );
                                markSettingsDirty();
                              }}
                              onAddOption={(newVal) => addCustomDropdownOption('mixingUnits', newVal)}
                              onEditOption={(oldVal, newVal) => editCustomDropdownOption('mixingUnits', oldVal, newVal)}
                              onDeleteOption={(opt) => deleteCustomDropdownOption('mixingUnits', opt)}
                              placeholder="เลือกหน่วยต่อสูตร..."
                              addPlaceholder="เช่น Dough, ก้อน, Loaf..."
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <CreatableSelectCell
                              value={setting.size}
                              options={mixingSizeOptions}
                              onChange={(val) => {
                                setTempMixingSettings((prev) =>
                                  prev.map((s) => (s.id === setting.id ? { ...s, size: val } : s))
                                );
                                markSettingsDirty();
                              }}
                              onAddOption={(newVal) => addCustomDropdownOption('mixingSizes', newVal)}
                              onEditOption={(oldVal, newVal) => editCustomDropdownOption('mixingSizes', oldVal, newVal)}
                              onDeleteOption={(opt) => deleteCustomDropdownOption('mixingSizes', opt)}
                              placeholder="เลือกขนาดต่อสูตร..."
                              addPlaceholder="เช่น 4 kg, 2 ปอนด์..."
                            />
                          </td>
                        </tr>
                      ))}
                      {tempMixingSettings.length === 0 && (
                        <tr>
                          <td colSpan={4} className="px-3 py-5 text-center text-[#6B8F8E] text-[10px] md:text-[11px]">
                            ยังไม่มีการตั้งค่า
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 2. Cutting Ratios */}
              <div className="bg-white p-4 rounded-xl border border-[#D4E4E3] shadow-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">2. รายการ ตัด Dough (Cutting Ratios)</h4>
                  <button 
                    type="button"
                    onClick={() => {
                      const newId = Date.now().toString();
                      setTempCuttingSettings([...tempCuttingSettings, { id: newId, sourceDough: '', target: '', ratio: 1, unit: '' }]);
                      markSettingsDirty();
                    }}
                    className="text-[#5A8A88] hover:text-[#4A7876] text-[10px] md:text-[11px] flex items-center gap-1 font-semibold bg-[#E8F3F2] hover:bg-[#B8D4D2] px-2.5 h-[32px] md:h-[28px] rounded-[7px] border border-[#D4E4E3] cursor-pointer"
                  >
                    <PlusCircle size={13} /> เพิ่มรายการ
                  </button>
                </div>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mb-3 pb-2.5 border-b border-[#D4E4E3]">
                  กำหนดค่าสัดส่วนการตัด เช่น 1 Dough ตัดเป็น ครัวซองค์ได้กี่ชิ้น
                </p>
                
                <input
                  ref={cuttingImageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCuttingImageChange}
                  className="hidden"
                />

                <div className="border border-[#D4E4E3] rounded-lg overflow-hidden w-full overflow-x-auto scrollbar-thin">
                  <table className="w-full min-w-[680px] text-[9.5px] md:text-[10.5px] text-left">
                    <thead className="bg-[#2D4A49] text-white font-semibold whitespace-nowrap text-[10px] md:text-[11px]">
                      <tr>
                        <th className="px-2 py-2 border-b border-[#1E3A39] w-[42px] text-center"></th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69] w-[105px] text-center">รูป (Photo)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69]">ตัดจาก (Source Dough)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69]">แปลงเป็นรายการ (Target Item)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69] w-[96px] text-center">จำนวน (Ratio)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69] w-[112px] text-center">หน่วย (Unit)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F5F4]">
                      {tempCuttingSettings.map((setting) => (
                        <tr key={setting.id} className="hover:bg-[#F4F9F8]">
                          <td className="px-1.5 py-1.5 text-center">
                            <button 
                              type="button"
                              onClick={() => {
                                setTempCuttingSettings(prev => prev.filter(s => s.id !== setting.id));
                                markSettingsDirty();
                              }}
                              className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors cursor-pointer"
                              title="ลบ"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                          <td className="px-2 py-1.5">
                            {setting.image ? (
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCuttingLightbox({
                                      id: setting.id,
                                      title: setting.target || 'ตัวอย่างหน้าตา Cutting',
                                      subtitle: setting.sourceDough
                                        ? `ตัดจาก ${setting.sourceDough} • ${setting.ratio} ${setting.unit}`
                                        : `${setting.ratio} ${setting.unit}`,
                                      image: setting.image!,
                                      canEdit: true,
                                    })
                                  }
                                  className="relative group/thumb w-10 h-10 rounded-lg border border-[#D4E4E3] overflow-hidden shrink-0 cursor-pointer hover:ring-2 hover:ring-[#5A8A88]/40 transition-all"
                                  title="คลิกเพื่อดูรูปหน้าตาการตัดขนาดใหญ่"
                                >
                                  <img
                                    src={setting.image}
                                    alt={setting.target || 'Cutting'}
                                    className="w-full h-full object-cover"
                                  />
                                  <span className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/25 flex items-center justify-center text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity">
                                    <Eye size={13} />
                                  </span>
                                </button>
                                <div className="flex flex-col gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => triggerCuttingImageUpload(setting.id)}
                                    className="p-0.5 rounded text-[#5A8A88] hover:text-[#2D4A49] hover:bg-[#E8F3F2] cursor-pointer transition-colors"
                                    title="เปลี่ยนรูป"
                                  >
                                    <Camera size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCuttingImage(setting.id)}
                                    className="p-0.5 rounded text-[#6B8F8E] hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                                    title="ลบรูป"
                                  >
                                    <X size={11} />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex justify-center">
                                <button
                                  type="button"
                                  onClick={() => triggerCuttingImageUpload(setting.id)}
                                  className="w-10 h-10 rounded-lg border border-dashed border-[#5A8A88]/50 bg-[#F8FCFC] hover:bg-[#E8F3F2] text-[#5A8A88] hover:text-[#2D4A49] flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
                                  title="อัปโหลดรูปหน้าตา Cutting"
                                >
                                  <Camera size={13} />
                                  <span className="text-[9px] font-semibold leading-none">ใส่รูป</span>
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-1.5">
                            <select 
                              value={setting.sourceDough}
                              onChange={(e) => {
                                setTempCuttingSettings(prev => prev.map(s => s.id === setting.id ? { ...s, sourceDough: e.target.value } : s));
                                markSettingsDirty();
                              }}
                              className="w-full h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] text-[#2D4A49] border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-2 bg-white outline-none"
                            >
                              <option value="">เลือกจากรายการที่ตี...</option>
                              {Array.from(new Set(tempMixingSettings.map(m => m.name).filter(Boolean))).map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <CreatableSelectCell
                              value={setting.target}
                              options={cuttingTargetOptions}
                              onChange={(val) => {
                                setTempCuttingSettings((prev) =>
                                  prev.map((s) => (s.id === setting.id ? { ...s, target: val } : s))
                                );
                                markSettingsDirty();
                              }}
                              onAddOption={(newVal) => addCustomDropdownOption('cuttingTargets', newVal)}
                              onEditOption={(oldVal, newVal) => editCustomDropdownOption('cuttingTargets', oldVal, newVal)}
                              onDeleteOption={(opt) => deleteCustomDropdownOption('cuttingTargets', opt)}
                              placeholder="เลือกหรือเพิ่มรายการ..."
                              addPlaceholder="เช่น ครัวซองค์เนยสด..."
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input 
                              type="number" 
                              value={setting.ratio}
                              onChange={(e) => {
                                setTempCuttingSettings(prev => prev.map(s => s.id === setting.id ? { ...s, ratio: Number(e.target.value) } : s));
                                markSettingsDirty();
                              }}
                              className="w-full h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] text-[#2D4A49] border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-2 text-center bg-white outline-none tabular-nums"
                              min={1}
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <CreatableSelectCell
                              value={setting.unit}
                              options={cuttingUnitOptions}
                              onChange={(val) => {
                                setTempCuttingSettings((prev) =>
                                  prev.map((s) => (s.id === setting.id ? { ...s, unit: val } : s))
                                );
                                markSettingsDirty();
                              }}
                              onAddOption={(newVal) => addCustomDropdownOption('cuttingUnits', newVal)}
                              onEditOption={(oldVal, newVal) => editCustomDropdownOption('cuttingUnits', oldVal, newVal)}
                              onDeleteOption={(opt) => deleteCustomDropdownOption('cuttingUnits', opt)}
                              placeholder="เลือกหน่วย..."
                              align="center"
                              addPlaceholder="เช่น ชิ้น, ก้อน, ถาด..."
                            />
                          </td>
                        </tr>
                      ))}
                      {tempCuttingSettings.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-3 py-5 text-center text-[#6B8F8E] text-[10px] md:text-[11px]">
                            ยังไม่มีการตั้งค่า
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3. Item Output Settings */}
              <div className="bg-white p-4 rounded-xl border border-[#D4E4E3] shadow-xs">
                <div className="flex items-center justify-between mb-1.5">
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">3. ชิ้น/unit (item output)</h4>
                  <button 
                    type="button"
                    onClick={() => {
                      const newId = Date.now().toString();
                      setTempItemSettings([...tempItemSettings, { id: newId, targetItem: '', menu: '' }]);
                      markSettingsDirty();
                    }}
                    className="text-[#5A8A88] hover:text-[#4A7876] text-[10px] md:text-[11px] flex items-center gap-1 font-semibold bg-[#E8F3F2] hover:bg-[#B8D4D2] px-2.5 h-[32px] md:h-[28px] rounded-[7px] border border-[#D4E4E3] cursor-pointer"
                  >
                    <PlusCircle size={13} /> เพิ่มรายการ
                  </button>
                </div>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mb-3 pb-2.5 border-b border-[#D4E4E3]">
                  กำหนดการแปลงจากรายการที่ตัด (Target Item) ไปเป็นชื่อเมนู (Menu)
                </p>
                
                <div className="border border-[#D4E4E3] rounded-lg overflow-hidden w-full overflow-x-auto scrollbar-thin">
                  <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                    <thead className="bg-[#2D4A49] text-white font-semibold whitespace-nowrap text-[10px] md:text-[11px]">
                      <tr>
                        <th className="px-2 py-2 border-b border-[#1E3A39] w-[5%] min-w-[48px] text-center"></th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69] w-[48%] min-w-[180px]">จากรายการ (Target Item)</th>
                        <th className="px-2.5 py-2 border-b border-l border-[#3D6B69] w-[47%] min-w-[180px]">
                          <div className="flex items-center justify-between gap-2">
                            <span>เมนู (Menu)</span>
                            <button
                              type="button"
                              onClick={openMenuManager}
                              className="h-[26px] md:h-[24px] px-2 rounded-[6px] bg-white/15 hover:bg-white/25 text-white border border-white/25 text-[9.5px] md:text-[10.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                              title="ดูรายการเมนูที่มีให้เลือกและนำเข้าเมนูจาก Excel"
                            >
                              <Settings size={11} />
                              <span>Setting</span>
                            </button>
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0F5F4]">
                      {tempItemSettings.map((setting) => (
                        <tr key={setting.id} className="hover:bg-[#F4F9F8]">
                          <td className="px-1.5 py-1.5 text-center w-[5%] min-w-[48px]">
                            <button 
                              type="button"
                              onClick={() => {
                                setTempItemSettings(prev => prev.filter(s => s.id !== setting.id));
                                markSettingsDirty();
                              }}
                              className="p-1 text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors cursor-pointer"
                              title="ลบ"
                            >
                              <Trash2 size={13} />
                            </button>
                          </td>
                          <td className="px-2 py-1.5">
                            <select 
                              value={setting.targetItem}
                              onChange={(e) => {
                                setTempItemSettings(prev => prev.map(s => s.id === setting.id ? { ...s, targetItem: e.target.value } : s));
                                markSettingsDirty();
                              }}
                              className="w-full h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] text-[#2D4A49] border border-[#D4E4E3] rounded-[7px] focus:border-[#5A8A88] px-2.5 bg-white outline-none"
                            >
                              <option value="">เลือกจากรายการที่ตัด...</option>
                              {Array.from(new Set(tempCuttingSettings.map(m => m.target).filter(Boolean))).map(opt => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <CreatableSelectCell
                              value={setting.menu}
                              options={itemMenuOptions}
                              onChange={(val) => {
                                setTempItemSettings((prev) =>
                                  prev.map((s) => (s.id === setting.id ? { ...s, menu: val } : s))
                                );
                                markSettingsDirty();
                              }}
                              onAddOption={(newVal) => addCustomDropdownOption('itemMenus', newVal)}
                              onEditOption={(oldVal, newVal) => editCustomDropdownOption('itemMenus', oldVal, newVal)}
                              onDeleteOption={(opt) => deleteCustomDropdownOption('itemMenus', opt)}
                              placeholder="เลือกหรือเพิ่มเมนู..."
                              addPlaceholder="เช่น ครัวซองค์เนยสด..."
                            />
                          </td>
                        </tr>
                      ))}
                      {tempItemSettings.length === 0 && (
                        <tr>
                          <td colSpan={3} className="px-3 py-5 text-center text-[#6B8F8E] text-[10px] md:text-[11px]">
                            ยังไม่มีการตั้งค่า
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4. Other Settings Note */}
              <div className="bg-white p-3.5 rounded-xl border border-[#D4E4E3] shadow-xs">
                <h4 className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] mb-0.5">การตั้งค่าอื่นๆ (รอการพัฒนา)</h4>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">ส่วนนี้สำหรับตั้งค่าการแจ้งเตือน หรือสิทธิ์การเข้าถึงในอนาคต</p>
              </div>
            </div>

            {saveSettingsError && (
              <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5">
                <AlertCircle size={14} className="shrink-0" />
                <span>{saveSettingsError}</span>
              </div>
            )}

            {saveSettingsSuccess && !saveSettingsError && (
              <div className="px-4 py-2 bg-[#E8F3F2] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold border-t border-[#D4E4E3] flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                <span>{saveSettingsSuccess}</span>
              </div>
            )}

              <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-end gap-2 items-center">
              <button 
                type="button"
                onClick={closeSettings}
                disabled={isSavingSettings}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors disabled:opacity-50 cursor-pointer"
              >
                ปิด
              </button>
              <SaveButton
                onClick={() => {
                  void handleSaveSettings();
                }}
                isSaving={isSavingSettings}
                isDirty={isSettingsDirty}
                justSaved={justSavedSettings}
                label="บันทึก"
                savingLabel="กำลังบันทึก..."
                savedLabel="บันทึกสำเร็จ"
                dirtyTooltip="มีการแก้ไขการตั้งค่าที่ยังไม่ได้บันทึก"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── MENU LIST MANAGER POP-UP (Section 3: Menu Column Setting) ── */}
      {isMenuManagerOpen && (() => {
        const q = menuSearchQuery.trim().toLowerCase();
        const visibleMenus = menuDraftList
          .map((name, idx) => ({ name, idx }))
          .filter(({ name }) => !q || name.toLowerCase().includes(q));
        const newlyImportedKeySet = new Set(menuNewlyImportedSet.map(normalizeMenuKey));

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="flex items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-[9px] bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center shrink-0 border border-[#D4E4E3]">
                    <Settings size={15} />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] leading-tight">
                        รายการเมนู (Menu List)
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold bg-[#E8F3F2] text-[#5A8A88] border border-[#D4E4E3] tabular-nums">
                        {menuDraftList.length} เมนู
                      </span>
                    </div>
                    <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                      ดู แก้ไข เพิ่มรายการเมนูที่มีให้เลือกใน Column เมนู หรือนำเข้าเพิ่มเติมจากไฟล์ Excel
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeMenuManager}
                  disabled={menuManagerSave.isSaving || menuImportSave.isSaving}
                  className="p-1.5 text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-lg transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                  title="ปิด"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Toolbar: Search + Add + Import Excel */}
              <div className="p-3.5 border-b border-[#E4EFEF] bg-white space-y-2.5 shrink-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Search */}
                  <div className="relative flex-1 min-w-[180px]">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none" />
                    <input
                      type="text"
                      value={menuSearchQuery}
                      onChange={(e) => setMenuSearchQuery(e.target.value)}
                      placeholder="ค้นหารายการเมนูที่บันทึกไว้..."
                      className="w-full h-[38px] md:h-[32px] pl-8 pr-3 text-[10px] md:text-[11px] text-[#2D4A49] bg-[#F8FCFC] border border-[#D4E4E3] rounded-[8px] outline-none focus:border-[#5A8A88] focus:bg-white"
                    />
                  </div>

                  {/* Excel Template & Import Button */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleDownloadMenuSampleExcel}
                      className="h-[38px] md:h-[32px] px-2.5 rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors"
                      title="ดาวน์โหลดไฟล์ตัวอย่าง (.xlsx) สำหรับนำเข้าเมนู"
                    >
                      <Download size={12} className="text-[#5A8A88]" />
                      <span>ไฟล์ตัวอย่าง</span>
                    </button>

                    <input
                      ref={menuExcelInputRef}
                      type="file"
                      accept=".xlsx, .xls, .csv"
                      onChange={handleMenuExcelUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => menuExcelInputRef.current?.click()}
                      className="h-[38px] md:h-[32px] px-3 rounded-[8px] text-[10px] md:text-[11px] font-semibold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] border border-[#5A8A88]/40 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
                      title="นำเข้ารายการเมนูเพิ่มเติมจากไฟล์ Excel (.xlsx, .xls, .csv)"
                    >
                      <FileSpreadsheet size={13} className="text-[#5A8A88]" />
                      <span>Import Excel</span>
                    </button>
                  </div>
                </div>

                {/* Add Single Menu Row */}
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={menuNewInput}
                    onChange={(e) => {
                      setMenuNewInput(e.target.value);
                      if (menuManagerError) setMenuManagerError(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddMenuInManager();
                      }
                    }}
                    placeholder="พิมพ์ชื่อเมนูใหม่เพื่อเพิ่มเข้ารายการตัวเลือก..."
                    className="flex-1 min-w-0 h-[38px] md:h-[32px] px-3 text-[10px] md:text-[11px] text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] outline-none focus:border-[#5A8A88]"
                  />
                  <button
                    type="button"
                    onClick={handleAddMenuInManager}
                    disabled={!menuNewInput.trim()}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <PlusCircle size={13} />
                    <span>เพิ่มเมนู</span>
                  </button>
                </div>
              </div>

              {/* Menu List Table */}
              <div className="p-3.5 overflow-y-auto flex-1 bg-[#F0F5F4]/30 custom-scrollbar">
                <div className="bg-white rounded-xl border border-[#D4E4E3] overflow-hidden shadow-2xs">
                  <div className="overflow-x-auto scrollbar-thin">
                    <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                      <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold whitespace-nowrap">
                        <tr>
                          <th className="py-2 px-3 w-[48px] text-center border-r border-[#3D6B69]/70">#</th>
                          <th className="py-2 px-3 border-r border-[#3D6B69]/70">ชื่อเมนู (Menu)</th>
                          <th className="py-2 px-3 w-[135px] text-center border-r border-[#3D6B69]/70">สถานะ</th>
                          <th className="py-2 px-3 w-[88px] text-right">จัดการ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                        {visibleMenus.length > 0 ? (
                          visibleMenus.map(({ name, idx }, displayIdx) => {
                            const isEditingThis = editingMenuIdx === idx;
                            const isNewlyImported = newlyImportedKeySet.has(normalizeMenuKey(name));
                            const isInMapping = activeMappingMenuSet.has(name);
                            const isInSales = salesMenuSet.has(name);

                            return (
                              <tr key={`${name}-${idx}`} className="hover:bg-[#F4F9F8] transition-colors">
                                <td className="py-2 px-3 text-center text-[#6B8F8E] text-[9.5px] md:text-[10.5px] font-medium tabular-nums">
                                  {displayIdx + 1}
                                </td>
                                <td className="py-2 px-3 text-[#2D4A49] font-medium">
                                  {isEditingThis ? (
                                    <div className="flex items-center gap-1">
                                      <input
                                        type="text"
                                        value={editingMenuVal}
                                        onChange={(e) => setEditingMenuVal(e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter') {
                                            e.preventDefault();
                                            handleConfirmEditMenuInManager(idx);
                                          } else if (e.key === 'Escape') {
                                            e.preventDefault();
                                            setEditingMenuIdx(null);
                                            setEditingMenuVal('');
                                          }
                                        }}
                                        className="flex-1 min-w-0 h-[26px] md:h-[28px] px-2 text-[9.5px] md:text-[10.5px] text-[#2D4A49] bg-white border border-[#5A8A88] rounded-[7px] outline-none"
                                        autoFocus
                                      />
                                      <button
                                        type="button"
                                        onClick={() => handleConfirmEditMenuInManager(idx)}
                                        disabled={!editingMenuVal.trim()}
                                        className="h-[28px] md:h-[26px] w-[28px] md:w-[26px] rounded-[7px] bg-[#2D4A49] hover:bg-[#203635] text-white inline-flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
                                        title="ยืนยันชื่อเมนู"
                                      >
                                        <Check size={12} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingMenuIdx(null);
                                          setEditingMenuVal('');
                                        }}
                                        className="h-[28px] md:h-[26px] w-[28px] md:w-[26px] rounded-[7px] bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] inline-flex items-center justify-center cursor-pointer shrink-0"
                                        title="ยกเลิก"
                                      >
                                        <X size={12} />
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49]">{name}</span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  {isNewlyImported ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                      นำเข้าใหม่
                                    </span>
                                  ) : isInMapping ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-semibold bg-[#E8F3F2] text-[#2D4A49] border border-[#D4E4E3] whitespace-nowrap">
                                      ผูกสูตรแล้ว
                                    </span>
                                  ) : isInSales ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 whitespace-nowrap">
                                      จากยอดขาย
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9px] md:text-[10px] font-medium bg-slate-50 text-[#6B8F8E] border border-slate-200 whitespace-nowrap">
                                      บันทึกไว้
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <div className="inline-flex items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMenuIdx(idx);
                                        setEditingMenuVal(name);
                                        setMenuManagerError(null);
                                      }}
                                      className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] rounded-[7px] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] inline-flex items-center justify-center cursor-pointer transition-colors"
                                      title={`แก้ไข "${name}"`}
                                    >
                                      <Pencil size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMenuInManager(idx)}
                                      className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] rounded-[7px] text-[#6B8F8E] hover:text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer transition-colors"
                                      title={`ลบ "${name}" ออกจากตัวเลือก`}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={4} className="px-4 py-8 text-center text-[#6B8F8E] text-[10px] md:text-[11px]">
                              {menuDraftList.length === 0
                                ? 'ยังไม่มีรายการเมนูที่บันทึกไว้ สามารถพิมพ์เพิ่มด้านบน หรือกด Import Excel'
                                : 'ไม่พบเมนูที่ตรงกับคำค้นหา'}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Status Banner */}
              {menuManagerError && (
                <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5 shrink-0">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{menuManagerError}</span>
                </div>
              )}
              {menuManagerSuccess && !menuManagerError && (
                <div className="px-4 py-2 bg-[#E8F3F2] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold border-t border-[#D4E4E3] flex items-center gap-1.5 shrink-0">
                  <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                  <span>{menuManagerSuccess}</span>
                </div>
              )}

              {/* Footer */}
              <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-end gap-2 items-center shrink-0">
                <button
                  type="button"
                  onClick={closeMenuManager}
                  disabled={menuManagerSave.isSaving || menuImportSave.isSaving}
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors disabled:opacity-50 cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  onClick={() => {
                    void handleSaveMenuManager();
                  }}
                  isSaving={menuManagerSave.isSaving}
                  isDirty={menuManagerSave.isDirty}
                  justSaved={menuManagerSave.justSaved}
                  label="บันทึก"
                  savingLabel="กำลังบันทึก..."
                  savedLabel="บันทึกสำเร็จ"
                  dirtyTooltip="มีการแก้ไขรายการเมนูที่ยังไม่ได้บันทึก"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── MENU EXCEL IMPORT PREVIEW & CONFIRM POP-UP ── */}
      {menuImportPreview && (() => {
        const totalRows = menuImportPreview.rows.length;
        const newRows = menuImportPreview.rows.filter((r) => r.status === 'new');
        const selectedNewCount = newRows.filter((r) => r.selected).length;
        const dupExistingCount = menuImportPreview.rows.filter((r) => r.status === 'duplicate_existing').length;
        const dupFileCount = menuImportPreview.rows.filter((r) => r.status === 'duplicate_file').length;
        const allNewSelected = newRows.length > 0 && selectedNewCount === newRows.length;

        const toggleSelectAllNew = (checked: boolean) => {
          setMenuImportPreview((prev) => {
            if (!prev) return null;
            const nextRows = prev.rows.map((r) =>
              r.status === 'new' ? { ...r, selected: checked } : r
            );
            menuImportSave.setIsDirty(nextRows.some((r) => r.status === 'new' && r.selected));
            return { ...prev, rows: nextRows };
          });
        };

        const toggleRowSelection = (rowIdx: number) => {
          setMenuImportPreview((prev) => {
            if (!prev) return null;
            const nextRows = prev.rows.map((r, i) =>
              i === rowIdx && r.status === 'new' ? { ...r, selected: !r.selected } : r
            );
            menuImportSave.setIsDirty(nextRows.some((r) => r.status === 'new' && r.selected));
            return { ...prev, rows: nextRows };
          });
        };

        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="bg-[#2D4A49] text-white p-3.5 px-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet size={17} className="text-[#A8BCBB] shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-[14px] md:text-[15px] font-bold leading-tight truncate">
                      ตรวจสอบและยืนยันการนำเข้าเมนูจาก Excel
                    </h3>
                    <p className="text-[10px] md:text-[11px] text-white/75 truncate mt-0.5">
                      📄 {menuImportPreview.fileName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (menuImportSave.isSaving) return;
                    setMenuImportPreview(null);
                    setMenuImportError(null);
                  }}
                  disabled={menuImportSave.isSaving}
                  className="p-1 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                  title="ปิด"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Summary Comparison Cards */}
              <div className="p-4 space-y-3 overflow-y-auto flex-1 bg-[#F8FCFC] custom-scrollbar">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">พบในไฟล์ทั้งหมด</div>
                    <div className="text-[16px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                      {totalRows}
                    </div>
                  </div>
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-emerald-700">เมนูใหม่ (พร้อมนำเข้า)</div>
                    <div className="text-[16px] font-bold text-emerald-700 tabular-nums mt-0.5">
                      {selectedNewCount} <span className="text-[10px] md:text-[11px] font-medium">/ {newRows.length}</span>
                    </div>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-amber-700">ซ้ำกับเมนูเดิม / ในไฟล์</div>
                    <div className="text-[16px] font-bold text-amber-700 tabular-nums mt-0.5">
                      {dupExistingCount + dupFileCount}
                    </div>
                  </div>
                </div>

                {newRows.length === 0 ? (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] md:text-[11px] font-semibold flex items-center gap-2">
                    <Info size={15} className="shrink-0 text-amber-600" />
                    <span>รายการเมนูทั้งหมดในไฟล์ซ้ำกับเมนูเดิมที่มีอยู่แล้ว ไม่มีรายการใหม่ให้นำเข้าเพิ่มเติม</span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 px-1">
                    <label className="inline-flex items-center gap-2 text-[10px] md:text-[11px] font-semibold text-[#2D4A49] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={allNewSelected}
                        onChange={(e) => toggleSelectAllNew(e.target.checked)}
                        className="rounded border-[#D4E4E3] text-[#2D4A49] focus:ring-[#5A8A88] cursor-pointer"
                      />
                      <span className="tabular-nums">เลือกนำเข้าเมนูใหม่ทั้งหมด ({newRows.length} รายการ)</span>
                    </label>
                    <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                      รายการที่ซ้ำจะถูกข้ามโดยอัตโนมัติ
                    </span>
                  </div>
                )}

                {/* Comparison Table */}
                <div className="bg-white border border-[#D4E4E3] rounded-xl overflow-hidden shadow-2xs">
                  <div className="max-h-[300px] overflow-auto overscroll-none scrollbar-thin">
                    <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                      <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold sticky top-0 z-10 whitespace-nowrap">
                        <tr>
                          <th className="py-2 px-2.5 w-[38px] text-center border-r border-[#3D6B69]/70">เลือก</th>
                          <th className="py-2 px-2.5 w-[52px] text-center border-r border-[#3D6B69]/70">แถว</th>
                          <th className="py-2 px-3 border-r border-[#3D6B69]/70">ชื่อเมนูจาก Excel</th>
                          <th className="py-2 px-3 w-[195px]">ผลการเทียบกับเมนูเดิม</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                        {menuImportPreview.rows.map((row, i) => {
                          const isNew = row.status === 'new';
                          return (
                            <tr
                              key={`${row.rowIndex}-${row.name}-${i}`}
                              onClick={() => {
                                if (isNew) toggleRowSelection(i);
                              }}
                              className={`transition-colors ${
                                isNew
                                  ? 'hover:bg-[#F4F9F8] cursor-pointer'
                                  : 'bg-slate-50/70 text-[#6B8F8E]'
                              }`}
                            >
                              <td className="py-2 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={isNew ? row.selected : false}
                                  disabled={!isNew}
                                  onChange={() => toggleRowSelection(i)}
                                  className="rounded border-[#D4E4E3] text-[#2D4A49] focus:ring-[#5A8A88] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                />
                              </td>
                              <td className="py-2 px-2.5 text-center text-[#6B8F8E] text-[9.5px] md:text-[10.5px] tabular-nums">
                                {row.rowIndex}
                              </td>
                              <td className="py-2 px-3 text-[9.5px] md:text-[10.5px] font-semibold text-[#2D4A49]">
                                {row.name}
                              </td>
                              <td className="py-2 px-3">
                                {row.status === 'new' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                    <CheckCircle2 size={11} />
                                    เมนูใหม่ (นำเข้า)
                                  </span>
                                ) : row.status === 'duplicate_existing' ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap" title={`ซ้ำกับเมนูเดิม: ${row.matchedWith}`}>
                                    ซ้ำกับเมนูเดิม (ข้าม)
                                  </span>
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

              {menuImportError && (
                <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5 shrink-0">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{menuImportError}</span>
                </div>
              )}

              {/* Footer */}
              <div className="p-3.5 border-t border-[#D4E4E3] bg-[#F8FAF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                  {selectedNewCount > 0
                    ? `ยืนยันนำเข้าเมนูใหม่จำนวน ${selectedNewCount} รายการ`
                    : 'ไม่มีรายการใหม่ที่เลือกนำเข้า'}
                </span>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (menuImportSave.isSaving) return;
                      setMenuImportPreview(null);
                      setMenuImportError(null);
                    }}
                    disabled={menuImportSave.isSaving}
                    className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    ปิด
                  </button>
                  <SaveButton
                    onClick={() => {
                      void handleConfirmMenuImport();
                    }}
                    isSaving={menuImportSave.isSaving}
                    isDirty={selectedNewCount > 0}
                    justSaved={menuImportSave.justSaved}
                    disabled={selectedNewCount === 0}
                    label="บันทึก"
                    savingLabel="กำลังนำเข้า..."
                    savedLabel="นำเข้าสำเร็จ"
                    dirtyTooltip="กดเพื่อยืนยันการนำเข้าเมนูใหม่เข้าสู่ระบบ"
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── CUTTING IMAGE LIGHTBOX MODAL (Section 2 Photo Preview) ── */}
      {cuttingLightbox && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150 flex flex-col">
            <div className="flex items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9]">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-[9px] bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center shrink-0 border border-[#D4E4E3]">
                  <ImageIcon size={15} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] truncate">
                    {cuttingLightbox.title}
                  </h3>
                  {cuttingLightbox.subtitle && (
                    <p className="text-[10px] md:text-[11px] text-[#6B8F8E] truncate mt-0.5 tabular-nums">
                      {cuttingLightbox.subtitle}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCuttingLightbox(null)}
                className="p-1 text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-lg transition-colors cursor-pointer shrink-0"
                title="ปิด"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 bg-[#F0F5F4]/60 flex items-center justify-center">
              <img
                src={cuttingLightbox.image}
                alt={cuttingLightbox.title}
                className="max-h-[65vh] max-w-full rounded-xl border border-[#D4E4E3] shadow-sm object-contain bg-white"
              />
            </div>

            <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex flex-wrap items-center justify-between gap-2">
              {cuttingLightbox.canEdit ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerCuttingImageUpload(cuttingLightbox.id)}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] text-[10px] md:text-[11px] font-semibold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] border border-[#5A8A88]/40 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Camera size={12} className="text-[#5A8A88]" />
                    <span>เปลี่ยนรูป</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveCuttingImage(cuttingLightbox.id)}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] text-[10px] md:text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Trash2 size={12} />
                    <span>ลบรูป</span>
                  </button>
                </div>
              ) : (
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">รูปตัวอย่างหน้าตาการตัด Dough</span>
              )}
              <button
                type="button"
                onClick={() => setCuttingLightbox(null)}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors cursor-pointer ml-auto"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── UNIFIED SETTINGS POP-UP (Setting รวม: Export / Import Template Excel & PDF) ── */}
      {isUnifiedManagerOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="flex items-center justify-between p-3.5 border-b border-[#D4E4E3] bg-[#F8FAF9] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-[9px] bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center shrink-0 border border-[#D4E4E3]">
                  <FileSpreadsheet size={16} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] leading-tight">
                    Setting รวม — Export & Import ทั้ง 3 ส่วน (ไฟล์เดียว)
                  </h3>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                    จัดการข้อมูลส่วนที่ 1 (ตี Dough), ส่วนที่ 2 (ตัด Dough) และส่วนที่ 3 (ชิ้น/unit) ด้วยไฟล์ Excel หรือ PDF
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeUnifiedSettingsManager}
                disabled={isExportingUnifiedPdf || unifiedImportSave.isSaving}
                className="p-1 text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-lg transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                title="ปิด"
              >
                <X size={16} />
              </button>
            </div>

            {/* Body */}
            <div className="p-4 space-y-4 overflow-y-auto flex-1 bg-[#F0F5F4]/30 custom-scrollbar">
              {/* Summary Badges */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                  <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">1. ตี Dough (Mixing)</div>
                  <div className="text-[15px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                    {tempMixingSettings.length} <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">รายการ</span>
                  </div>
                </div>
                <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                  <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">2. ตัด Dough (Cutting)</div>
                  <div className="text-[15px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                    {tempCuttingSettings.length} <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">รายการ</span>
                  </div>
                </div>
                <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                  <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">3. ชิ้น/unit (Output)</div>
                  <div className="text-[15px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                    {tempItemSettings.length} <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">รายการ</span>
                  </div>
                </div>
              </div>

              {/* Card 1: Export & Download Template */}
              <div className="bg-white p-4 rounded-xl border border-[#D4E4E3] shadow-2xs space-y-3">
                <div>
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
                    1. Export ข้อมูลและดาวน์โหลด Template (Excel / PDF)
                  </h4>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                    ดาวน์โหลดไฟล์ Excel ไฟล์เดียว (แยก 3 ชีต: 1_Mixing, 2_Cutting, 3_ItemOutput) เพื่อนำไปกรอกข้อมูลเพิ่มเติม หรือ Export เป็น PDF เพื่อดูและพิมพ์พร้อมรูปหน้าตา Cutting
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => handleExportUnifiedExcel('template')}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] border border-[#D4E4E3] text-[10px] md:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Download size={13} className="text-[#5A8A88] shrink-0" />
                    <span>Template เปล่า (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportUnifiedExcel('data')}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border border-[#5A8A88]/40 text-[10px] md:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <FileSpreadsheet size={13} className="text-[#5A8A88] shrink-0" />
                    <span>Export Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleExportUnifiedPdf();
                    }}
                    disabled={isExportingUnifiedPdf}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60"
                  >
                    {isExportingUnifiedPdf ? (
                      <>
                        <Loader2 size={13} className="animate-spin shrink-0" />
                        <span>กำลังสร้าง PDF...</span>
                      </>
                    ) : (
                      <>
                        <FileText size={13} className="shrink-0" />
                        <span>Export PDF (.pdf)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Card 2: Import Template Excel */}
              <div className="bg-white p-4 rounded-xl border border-[#D4E4E3] shadow-2xs space-y-3">
                <div>
                  <h4 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
                    2. Import Template Excel เข้าทั้ง 3 ส่วน (ด้วยไฟล์เดียว)
                  </h4>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                    อัปโหลดไฟล์ Excel (.xlsx / .xls) ที่มีข้อมูลส่วนที่ 1, 2 และ 3 ระบบจะตรวจสอบเทียบกับข้อมูลและเมนูเดิมที่มีอยู่ว่าซ้ำกันหรือไม่ และให้กดยืนยันก่อนนำเข้าข้อมูล
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#F8FCFC] border border-dashed border-[#5A8A88]/50 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-[10px] md:text-[11px] text-[#2D4A49] space-y-0.5 text-center sm:text-left">
                    <div className="font-semibold">รองรับทั้งไฟล์แบบ 3 ชีต (จาก Template) หรือแบบชีตเดียว</div>
                    <div className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                      รายการที่ซ้ำกับข้อมูลเดิมหรือเมนูเดิมจะถูกแยกไว้ให้ตรวจสอบก่อนกด Confirm
                    </div>
                  </div>
                  <input
                    ref={unifiedExcelInputRef}
                    type="file"
                    accept=".xlsx, .xls, .csv"
                    onChange={handleUnifiedExcelUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => unifiedExcelInputRef.current?.click()}
                    className="w-full sm:w-auto h-[38px] md:h-[32px] px-4 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors shadow-xs"
                  >
                    <FileSpreadsheet size={13} />
                    <span>Import Template Excel</span>
                  </button>
                </div>
              </div>
            </div>

            {unifiedManagerError && (
              <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5 shrink-0">
                <AlertCircle size={14} className="shrink-0" />
                <span>{unifiedManagerError}</span>
              </div>
            )}
            {unifiedManagerSuccess && !unifiedManagerError && (
              <div className="px-4 py-2 bg-[#E8F3F2] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold border-t border-[#D4E4E3] flex items-center gap-1.5 shrink-0">
                <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                <span>{unifiedManagerSuccess}</span>
              </div>
            )}

            <div className="p-3 border-t border-[#D4E4E3] bg-[#F8FAF9] flex justify-end items-center shrink-0">
              <button
                type="button"
                onClick={closeUnifiedSettingsManager}
                disabled={isExportingUnifiedPdf || unifiedImportSave.isSaving}
                className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors disabled:opacity-50 cursor-pointer"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── UNIFIED EXCEL IMPORT PREVIEW & CONFIRM POP-UP ── */}
      {unifiedImportPreview && (() => {
        const newMix = unifiedImportPreview.mixing.filter((r) => r.status === 'new');
        const newCut = unifiedImportPreview.cutting.filter((r) => r.status === 'new');
        const newItm = unifiedImportPreview.items.filter((r) => r.status === 'new');

        const selMix = newMix.filter((r) => r.selected).length;
        const selCut = newCut.filter((r) => r.selected).length;
        const selItm = newItm.filter((r) => r.selected).length;
        const totalSelected = selMix + selCut + selItm;
        const totalNew = newMix.length + newCut.length + newItm.length;
        const totalRows =
          unifiedImportPreview.mixing.length +
          unifiedImportPreview.cutting.length +
          unifiedImportPreview.items.length;
        const totalDup = totalRows - totalNew;

        const toggleUnifiedRow = (sec: 'mixing' | 'cutting' | 'items', idx: number) => {
          setUnifiedImportPreview((prev) => {
            if (!prev) return null;
            const updatedSection = prev[sec].map((r: any, i: number) =>
              i === idx && r.status === 'new' ? { ...r, selected: !r.selected } : r
            );
            const next = { ...prev, [sec]: updatedSection };
            const anySel =
              next.mixing.some((r) => r.status === 'new' && r.selected) ||
              next.cutting.some((r) => r.status === 'new' && r.selected) ||
              next.items.some((r) => r.status === 'new' && r.selected);
            unifiedImportSave.setIsDirty(anySel);
            return next;
          });
        };

        const toggleAllUnifiedNew = (checked: boolean) => {
          setUnifiedImportPreview((prev) => {
            if (!prev) return null;
            const next = {
              ...prev,
              mixing: prev.mixing.map((r) => (r.status === 'new' ? { ...r, selected: checked } : r)),
              cutting: prev.cutting.map((r) => (r.status === 'new' ? { ...r, selected: checked } : r)),
              items: prev.items.map((r) => (r.status === 'new' ? { ...r, selected: checked } : r)),
            };
            unifiedImportSave.setIsDirty(checked && totalNew > 0);
            return next;
          });
        };

        return (
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs animate-in fade-in duration-150">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3] animate-in zoom-in-95 duration-150">
              {/* Header */}
              <div className="bg-[#2D4A49] text-white p-3.5 px-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet size={17} className="text-[#A8BCBB] shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-[14px] md:text-[15px] font-bold leading-tight truncate">
                      ตรวจสอบและยืนยันการนำเข้าข้อมูลตั้งค่าระบบ (ทั้ง 3 ส่วน)
                    </h3>
                    <p className="text-[10px] md:text-[11px] text-white/75 truncate mt-0.5">
                      📄 {unifiedImportPreview.fileName}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (unifiedImportSave.isSaving) return;
                    setUnifiedImportPreview(null);
                    setUnifiedImportError(null);
                  }}
                  disabled={unifiedImportSave.isSaving}
                  className="p-1 text-white/80 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                  title="ปิด"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 space-y-3 overflow-y-auto flex-1 bg-[#F8FCFC] custom-scrollbar">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="bg-white border border-[#D4E4E3] rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">พบข้อมูลในไฟล์ทั้งหมด</div>
                    <div className="text-[16px] font-bold text-[#2D4A49] tabular-nums mt-0.5">{totalRows}</div>
                  </div>
                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-emerald-700">รายการใหม่ (พร้อมนำเข้า)</div>
                    <div className="text-[16px] font-bold text-emerald-700 tabular-nums mt-0.5">
                      {totalSelected} <span className="text-[10px] md:text-[11px] font-medium">/ {totalNew}</span>
                    </div>
                  </div>
                  <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-2.5 text-center">
                    <div className="text-[10px] md:text-[11px] font-semibold text-amber-700">ซ้ำกับข้อมูล/เมนูเดิม (ข้าม)</div>
                    <div className="text-[16px] font-bold text-amber-700 tabular-nums mt-0.5">{totalDup}</div>
                  </div>
                </div>

                {/* Section Filter Tabs + Select All */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1 bg-[#F0F5F4] p-0.5 rounded-[8px] border border-[#D4E4E3]">
                    {[
                      { id: 'all', label: `ทั้งหมด (${totalRows})` },
                      { id: 'mixing', label: `1. ตี Dough (${unifiedImportPreview.mixing.length})` },
                      { id: 'cutting', label: `2. ตัด Dough (${unifiedImportPreview.cutting.length})` },
                      { id: 'items', label: `3. ชิ้น/unit (${unifiedImportPreview.items.length})` },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setUnifiedImportTab(t.id as any)}
                        className={`px-2.5 py-1 min-h-[34px] md:min-h-0 rounded-[7px] text-[10px] md:text-[11px] font-semibold transition-colors cursor-pointer tabular-nums ${
                          unifiedImportTab === t.id
                            ? 'bg-[#5A8A88] text-white shadow-2xs'
                            : 'text-[#2D4A49] hover:bg-white/70'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {totalNew > 0 && (
                    <label className="inline-flex items-center gap-1.5 text-[10px] md:text-[11px] font-semibold text-[#2D4A49] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={totalSelected === totalNew}
                        onChange={(e) => toggleAllUnifiedNew(e.target.checked)}
                        className="rounded border-[#D4E4E3] text-[#2D4A49] focus:ring-[#5A8A88] cursor-pointer"
                      />
                      <span className="tabular-nums">เลือกนำเข้าทั้งหมด ({totalNew})</span>
                    </label>
                  )}
                </div>

                {/* Section 1 Preview Table */}
                {(unifiedImportTab === 'all' || unifiedImportTab === 'mixing') &&
                  unifiedImportPreview.mixing.length > 0 && (
                    <div className="bg-white border border-[#D4E4E3] rounded-xl overflow-hidden shadow-2xs">
                      <div className="px-3 py-2 bg-[#F8FAF9] border-b border-[#D4E4E3] flex items-center justify-between">
                        <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                          1. รายการ ตี Dough (Mixing)
                        </span>
                        <span className="text-[10px] md:text-[11px] font-semibold text-[#5A8A88] tabular-nums">
                          เลือกใหม่ {selMix} / {unifiedImportPreview.mixing.length}
                        </span>
                      </div>
                      <div className="overflow-auto overscroll-none max-h-[200px] scrollbar-thin">
                        <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                          <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold sticky top-0 z-10 whitespace-nowrap">
                            <tr>
                              <th className="py-1.5 px-2.5 w-[38px] text-center border-r border-[#3D6B69]/70">เลือก</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">ชนิดแป้ง (Type)</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">หน่วยต่อสูตร</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">ขนาดต่อสูตร</th>
                              <th className="py-1.5 px-2.5 w-[170px]">ผลการตรวจสอบ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                            {unifiedImportPreview.mixing.map((r, i) => {
                              const isNew = r.status === 'new';
                              return (
                                <tr
                                  key={`mix-${i}-${r.rowIndex}`}
                                  onClick={() => isNew && toggleUnifiedRow('mixing', i)}
                                  className={isNew ? 'hover:bg-[#F4F9F8] cursor-pointer' : 'bg-slate-50/70 text-[#6B8F8E]'}
                                >
                                  <td className="py-1.5 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={isNew ? r.selected : false}
                                      disabled={!isNew}
                                      onChange={() => toggleUnifiedRow('mixing', i)}
                                      className="rounded border-[#D4E4E3] text-[#2D4A49] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2.5 font-semibold text-[#2D4A49]">{r.name}</td>
                                  <td className="py-1.5 px-2.5">{r.unit || '-'}</td>
                                  <td className="py-1.5 px-2.5">{r.size || '-'}</td>
                                  <td className="py-1.5 px-2.5">
                                    {isNew ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                        รายการใหม่
                                      </span>
                                    ) : r.status === 'duplicate_existing' ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                        ซ้ำกับรายการเดิม (ข้าม)
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                        ซ้ำในไฟล์ (ข้าม)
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
                  )}

                {/* Section 2 Preview Table */}
                {(unifiedImportTab === 'all' || unifiedImportTab === 'cutting') &&
                  unifiedImportPreview.cutting.length > 0 && (
                    <div className="bg-white border border-[#D4E4E3] rounded-xl overflow-hidden shadow-2xs">
                      <div className="px-3 py-2 bg-[#F8FAF9] border-b border-[#D4E4E3] flex items-center justify-between">
                        <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                          2. รายการ ตัด Dough (Cutting Ratios)
                        </span>
                        <span className="text-[10px] md:text-[11px] font-semibold text-[#5A8A88] tabular-nums">
                          เลือกใหม่ {selCut} / {unifiedImportPreview.cutting.length}
                        </span>
                      </div>
                      <div className="overflow-auto overscroll-none max-h-[200px] scrollbar-thin">
                        <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                          <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold sticky top-0 z-10 whitespace-nowrap">
                            <tr>
                              <th className="py-1.5 px-2.5 w-[38px] text-center border-r border-[#3D6B69]/70">เลือก</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">ตัดจาก (Source Dough)</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">แปลงเป็นรายการ (Target Item)</th>
                              <th className="py-1.5 px-2.5 text-center border-r border-[#3D6B69]/70">จำนวน</th>
                              <th className="py-1.5 px-2.5 text-center border-r border-[#3D6B69]/70">หน่วย</th>
                              <th className="py-1.5 px-2.5 w-[170px]">ผลการตรวจสอบ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                            {unifiedImportPreview.cutting.map((r, i) => {
                              const isNew = r.status === 'new';
                              return (
                                <tr
                                  key={`cut-${i}-${r.rowIndex}`}
                                  onClick={() => isNew && toggleUnifiedRow('cutting', i)}
                                  className={isNew ? 'hover:bg-[#F4F9F8] cursor-pointer' : 'bg-slate-50/70 text-[#6B8F8E]'}
                                >
                                  <td className="py-1.5 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={isNew ? r.selected : false}
                                      disabled={!isNew}
                                      onChange={() => toggleUnifiedRow('cutting', i)}
                                      className="rounded border-[#D4E4E3] text-[#2D4A49] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2.5">{r.sourceDough}</td>
                                  <td className="py-1.5 px-2.5 font-semibold text-[#2D4A49]">{r.target}</td>
                                  <td className="py-1.5 px-2.5 text-center tabular-nums">{r.ratio}</td>
                                  <td className="py-1.5 px-2.5 text-center">{r.unit}</td>
                                  <td className="py-1.5 px-2.5">
                                    {isNew ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                        รายการใหม่
                                      </span>
                                    ) : r.status === 'duplicate_existing' ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                        ซ้ำกับรายการเดิม (ข้าม)
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                        ซ้ำในไฟล์ (ข้าม)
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
                  )}

                {/* Section 3 Preview Table */}
                {(unifiedImportTab === 'all' || unifiedImportTab === 'items') &&
                  unifiedImportPreview.items.length > 0 && (
                    <div className="bg-white border border-[#D4E4E3] rounded-xl overflow-hidden shadow-2xs">
                      <div className="px-3 py-2 bg-[#F8FAF9] border-b border-[#D4E4E3] flex items-center justify-between">
                        <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                          3. ชิ้น/unit (item output) & เทียบรายการเมนูเดิม
                        </span>
                        <span className="text-[10px] md:text-[11px] font-semibold text-[#5A8A88] tabular-nums">
                          เลือกใหม่ {selItm} / {unifiedImportPreview.items.length}
                        </span>
                      </div>
                      <div className="overflow-auto overscroll-none max-h-[220px] scrollbar-thin">
                        <table className="w-full text-[9.5px] md:text-[10.5px] text-left">
                          <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold sticky top-0 z-10 whitespace-nowrap">
                            <tr>
                              <th className="py-1.5 px-2.5 w-[38px] text-center border-r border-[#3D6B69]/70">เลือก</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">จากรายการ (Target Item)</th>
                              <th className="py-1.5 px-2.5 border-r border-[#3D6B69]/70">เมนู (Menu)</th>
                              <th className="py-1.5 px-2.5 w-[210px]">ผลการเทียบกับเมนูเดิม</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px]">
                            {unifiedImportPreview.items.map((r, i) => {
                              const isNew = r.status === 'new';
                              return (
                                <tr
                                  key={`itm-${i}-${r.rowIndex}`}
                                  onClick={() => isNew && toggleUnifiedRow('items', i)}
                                  className={isNew ? 'hover:bg-[#F4F9F8] cursor-pointer' : 'bg-slate-50/70 text-[#6B8F8E]'}
                                >
                                  <td className="py-1.5 px-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                    <input
                                      type="checkbox"
                                      checked={isNew ? r.selected : false}
                                      disabled={!isNew}
                                      onChange={() => toggleUnifiedRow('items', i)}
                                      className="rounded border-[#D4E4E3] text-[#2D4A49] disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                                    />
                                  </td>
                                  <td className="py-1.5 px-2.5">{r.targetItem || <span className="text-slate-400 italic">(เพิ่มเฉพาะเมนู)</span>}</td>
                                  <td className="py-1.5 px-2.5 font-semibold text-[#2D4A49]">{r.menu}</td>
                                  <td className="py-1.5 px-2.5">
                                    {isNew ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
                                        {r.menuExists ? 'นำเข้าใหม่ (มีเมนูนี้แล้ว)' : 'นำเข้าใหม่ (+เมนูใหม่)'}
                                      </span>
                                    ) : r.status === 'duplicate_existing' ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap" title={r.matchedWith}>
                                        ซ้ำกับรายการ/เมนูเดิม (ข้าม)
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                        ซ้ำในไฟล์ (ข้าม)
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
                  )}

                {totalNew === 0 && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] md:text-[11px] font-semibold flex items-center gap-2">
                    <Info size={15} className="shrink-0 text-amber-600" />
                    <span>ข้อมูลทั้งหมดในไฟล์ซ้ำกับข้อมูลเดิมในระบบแล้ว ไม่มีรายการใหม่ให้นำเข้าเพิ่มเติม</span>
                  </div>
                )}
              </div>

              {unifiedImportError && (
                <div className="px-4 py-2 bg-rose-50 text-rose-700 text-[10px] md:text-[11px] font-semibold border-t border-rose-200 flex items-center gap-1.5 shrink-0">
                  <AlertCircle size={14} className="shrink-0" />
                  <span>{unifiedImportError}</span>
                </div>
              )}

              {/* Footer */}
              <div className="p-3.5 border-t border-[#D4E4E3] bg-[#F8FAF9] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                  {totalSelected > 0
                    ? `ยืนยันนำเข้าข้อมูลใหม่ทั้งหมด ${totalSelected} รายการ`
                    : 'ไม่มีรายการใหม่ที่เลือกนำเข้า'}
                </span>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (unifiedImportSave.isSaving) return;
                      setUnifiedImportPreview(null);
                      setUnifiedImportError(null);
                    }}
                    disabled={unifiedImportSave.isSaving}
                    className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] bg-white border border-[#D4E4E3] rounded-[8px] hover:bg-[#F0F5F4] transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    ปิด
                  </button>
                  <SaveButton
                    onClick={() => {
                      void handleConfirmUnifiedImport();
                    }}
                    isSaving={unifiedImportSave.isSaving}
                    isDirty={totalSelected > 0}
                    justSaved={unifiedImportSave.justSaved}
                    disabled={totalSelected === 0}
                    label="บันทึก"
                    savingLabel="กำลังนำเข้า..."
                    savedLabel="นำเข้าสำเร็จ"
                    dirtyTooltip="กดเพื่อยืนยันการนำเข้าข้อมูลใหม่ทั้งหมดเข้าสู่ระบบ"
                  />
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── OFF-SCREEN PDF EXPORT TEMPLATE (ALL 3 SECTIONS + CUTTING PHOTOS) ── */}
      {isExportingUnifiedPdf && (
        <div className="fixed left-[-99999px] top-0 pointer-events-none select-none z-[-1]">
          <div
            ref={unifiedPdfSheetRef}
            className="w-[800px] bg-white text-[#2D4A49] p-6 space-y-5 font-sans"
          >
            {/* PDF Header */}
            <div className="flex items-center justify-between border-b-2 border-[#2D4A49] pb-3">
              <div>
                <div className="text-[18px] font-black tracking-wider text-[#2D4A49]">
                  CRENN CAFE MANAGEMENT
                </div>
                <div className="text-[13px] font-bold text-[#5A8A88]">
                  สรุปการตั้งค่าระบบแผนงาน Bakery (Mixing / Cutting Ratios / Item Output)
                </div>
              </div>
              <div className="text-right text-[11px] text-[#6B8F8E] tabular-nums">
                <div className="font-bold text-[#2D4A49]">สาขา: {effectiveBranch}</div>
                <div>วันที่พิมพ์: {format(new Date(), 'dd/MM/yyyy HH:mm')}</div>
              </div>
            </div>

            {/* Section 1 PDF */}
            <div className="space-y-1.5">
              <h4 className="text-[13px] font-bold text-[#2D4A49]">
                1. รายการ ตี Dough (Mixing) — {tempMixingSettings.length} รายการ
              </h4>
              <table className="w-full text-[9.5px] md:text-[10.5px] border-collapse border border-[#D4E4E3]">
                <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px]">
                  <tr>
                    <th className="py-1.5 px-2.5 text-center w-[40px] border border-[#3D6B69]">#</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">ชนิดแป้ง (Type)</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">หน่วยต่อสูตร (Unit)</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">ขนาดต่อสูตร (Size)</th>
                  </tr>
                </thead>
                <tbody className="text-[9px] md:text-[10px]">
                  {tempMixingSettings.map((m, idx) => (
                    <tr key={m.id} className={idx % 2 === 1 ? 'bg-[#F8FCFC]' : 'bg-white'}>
                      <td className="py-1.5 px-2.5 text-center border border-[#E4EFEF] tabular-nums">{idx + 1}</td>
                      <td className="py-1.5 px-2.5 font-semibold border border-[#E4EFEF]">{m.name || '-'}</td>
                      <td className="py-1.5 px-2.5 border border-[#E4EFEF]">{m.unit || '-'}</td>
                      <td className="py-1.5 px-2.5 border border-[#E4EFEF]">{m.size || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Section 2 PDF (with Cutting Photo) */}
            <div className="space-y-1.5">
              <h4 className="text-[13px] font-bold text-[#2D4A49]">
                2. รายการ ตัด Dough (Cutting Ratios) — {tempCuttingSettings.length} รายการ
              </h4>
              <table className="w-full text-[9.5px] md:text-[10.5px] border-collapse border border-[#D4E4E3]">
                <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px]">
                  <tr>
                    <th className="py-1.5 px-2 text-center w-[36px] border border-[#3D6B69]">#</th>
                    <th className="py-1.5 px-2 text-center w-[64px] border border-[#3D6B69]">รูป</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">ตัดจาก (Source Dough)</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">แปลงเป็นรายการ (Target Item)</th>
                    <th className="py-1.5 px-2 text-center w-[70px] border border-[#3D6B69]">จำนวน</th>
                    <th className="py-1.5 px-2 text-center w-[70px] border border-[#3D6B69]">หน่วย</th>
                  </tr>
                </thead>
                <tbody className="text-[9px] md:text-[10px]">
                  {tempCuttingSettings.map((c, idx) => (
                    <tr key={c.id} className={idx % 2 === 1 ? 'bg-[#F8FCFC]' : 'bg-white'}>
                      <td className="py-1.5 px-2 text-center border border-[#E4EFEF] tabular-nums">{idx + 1}</td>
                      <td className="py-1 px-2 text-center border border-[#E4EFEF]">
                        {c.image ? (
                          <img
                            src={c.image}
                            alt={c.target}
                            className="w-10 h-10 object-cover rounded border border-[#D4E4E3] mx-auto"
                          />
                        ) : (
                          <span className="text-[9.5px] md:text-[10.5px] text-slate-400">-</span>
                        )}
                      </td>
                      <td className="py-1.5 px-2.5 border border-[#E4EFEF]">{c.sourceDough || '-'}</td>
                      <td className="py-1.5 px-2.5 font-semibold border border-[#E4EFEF]">{c.target || '-'}</td>
                      <td className="py-1.5 px-2 text-center border border-[#E4EFEF] tabular-nums">{c.ratio}</td>
                      <td className="py-1.5 px-2 text-center border border-[#E4EFEF]">{c.unit || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Section 3 PDF */}
            <div className="space-y-1.5">
              <h4 className="text-[13px] font-bold text-[#2D4A49]">
                3. ชิ้น/unit (item output) — {tempItemSettings.length} รายการ
              </h4>
              <table className="w-full text-[9.5px] md:text-[10.5px] border-collapse border border-[#D4E4E3]">
                <thead className="bg-[#2D4A49] text-white text-[10px] md:text-[11px]">
                  <tr>
                    <th className="py-1.5 px-2.5 text-center w-[40px] border border-[#3D6B69]">#</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">จากรายการ (Target Item)</th>
                    <th className="py-1.5 px-2.5 text-left border border-[#3D6B69]">เมนู (Menu)</th>
                  </tr>
                </thead>
                <tbody className="text-[9px] md:text-[10px]">
                  {tempItemSettings.map((it, idx) => (
                    <tr key={it.id} className={idx % 2 === 1 ? 'bg-[#F8FCFC]' : 'bg-white'}>
                      <td className="py-1.5 px-2.5 text-center border border-[#E4EFEF] tabular-nums">{idx + 1}</td>
                      <td className="py-1.5 px-2.5 border border-[#E4EFEF]">{it.targetItem || '-'}</td>
                      <td className="py-1.5 px-2.5 font-semibold border border-[#E4EFEF]">{it.menu || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
