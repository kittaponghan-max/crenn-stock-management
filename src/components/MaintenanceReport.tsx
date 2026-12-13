import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { 
  Wrench, 
  Plus, 
  Search, 
  Filter, 
  Calendar, 
  ChevronLeft, 
  ChevronDown, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Trash2, 
  Edit3, 
  Eye, 
  Camera, 
  Upload, 
  X, 
  Download, 
  Printer, 
  FileSpreadsheet, 
  Building, 
  Coffee, 
  Cake, 
  Layers, 
  Phone, 
  User, 
  DollarSign, 
  Sparkles, 
  Database, 
  Copy, 
  Check, 
  RefreshCw, 
  Loader2,
  AlertCircle,
  Tag,
  Image as ImageIcon
} from 'lucide-react';
import { format, isAfter, isBefore, addDays, parseISO, isToday, startOfMonth, endOfMonth, subDays } from 'date-fns';
import { th } from 'date-fns/locale';
import * as XLSX from 'xlsx';
import { 
  MaintenanceRecord, 
  MaintenanceType, 
  MaintenanceStatus, 
  Branch, 
  MaintenanceEquipmentMaster, 
  MaintenanceCategoryMaster, 
  MaintenanceVendorMaster,
  MaintenancePartItem,
  MaintenanceEquipmentItem
} from '../types';
import { supabase } from '../lib/supabase';
import { sendDiscordNotification } from '../lib/discordNotify';
import { generateUUID } from '../lib/utils';
import { normalizeDateRange, exportElementToPng, SaveButton, useSaveState } from './ui';

const DEFAULT_VENDORS: MaintenanceVendorMaster[] = [
  { id: 'v-1', branch: 'Rayong', name: 'ทีมงานภายในร้าน (Internal)', serviceDetails: 'ดูแลรักษาและซ่อมบำรุงทั่วไป', phone: '-' },
  { id: 'v-2', branch: 'Rayong', name: 'ช่างเอก (บจก. พีเอส คอฟฟี่)', serviceDetails: 'เครื่องชงกาแฟ / เครื่องบด / เครื่องทำน้ำแข็ง', phone: '081-234-5678' },
  { id: 'v-3', branch: 'Rayong', name: 'ศูนย์บริการ Hoshizaki', serviceDetails: 'ล้างและซ่อมเครื่องทำน้ำแข็ง', phone: '02-789-0123' },
  { id: 'v-4', branch: 'Bangkok', name: 'ทีมงานภายในร้าน (Internal)', serviceDetails: 'ดูแลรักษาและซ่อมบำรุงทั่วไป', phone: '-' },
  { id: 'v-5', branch: 'Bangkok', name: 'ศูนย์ซ่อมเครื่องครัว Unox & Sveba', serviceDetails: 'เตาอบ / เครื่องนวดแป้ง / เครื่องรีดแป้ง', phone: '089-999-8877' }
];

const DEFAULT_CATEGORIES = [
  'Air Conditioner',
  'Air Conditioning',
  'HVAC / AC',
  'Coffee Machine',
  'Coffee Grinder',
  'Water Filtration',
  'Ice Maker',
  'Refrigeration',
  'Blender',
  'Water Boiler',
  'Dishwasher',
  'Oven',
  'Mixer',
  'Sheeter',
  'Proofer',
  'Slicer',
  'Ventilation',
  'Water Pump',
  'Drainage',
  'POS & Network',
  'Safety',
  'General'
];

interface MaintenanceReportProps {
  currentUser?: string;
  onBack: () => void;
  branch?: Branch;
  isReadOnly?: boolean;
}

// Preset equipment lists for rapid entry
const PRESET_EQUIPMENT: {
  department: 'Bar' | 'Bakery' | 'General';
  category: string;
  name: string;
  codePrefix: string;
}[] = [
  // Bar
  { department: 'Bar', category: 'Coffee Machine', name: 'เครื่องชงกาแฟ Espresso (La Marzocco Linea PB)', codePrefix: 'BAR-ESP-01' },
  { department: 'Bar', category: 'Coffee Grinder', name: 'เครื่องบดกาแฟหลัก Main Grinder (Mazzer Robur S)', codePrefix: 'BAR-GRD-01' },
  { department: 'Bar', category: 'Coffee Grinder', name: 'เครื่องบดกาแฟ Single Origin (Mahlkönig EK43)', codePrefix: 'BAR-GRD-02' },
  { department: 'Bar', category: 'Water Filtration', name: 'เครื่องกรองน้ำระบบ RO (RO Water Filtration)', codePrefix: 'BAR-RO-01' },
  { department: 'Bar', category: 'Ice Maker', name: 'เครื่องทำน้ำแข็ง (Hoshizaki Ice Maker)', codePrefix: 'BAR-ICE-01' },
  { department: 'Bar', category: 'Refrigeration', name: 'ตู้เย็นใต้เคาน์เตอร์บาร์ (Under-counter Chiller)', codePrefix: 'BAR-REF-01' },
  { department: 'Bar', category: 'Refrigeration', name: 'ตู้แช่แข็งบาร์ (Bar Deep Freezer)', codePrefix: 'BAR-FRZ-01' },
  { department: 'Bar', category: 'Blender', name: 'เครื่องปั่นสมูทตี้ (Vitamix The Quiet One)', codePrefix: 'BAR-BLN-01' },
  { department: 'Bar', category: 'Water Boiler', name: 'เครื่องต้มน้ำร้อน / ดริปกาแฟ (Hot Water Boiler)', codePrefix: 'BAR-BOIL-01' },
  { department: 'Bar', category: 'Dishwasher', name: 'เครื่องล้างแก้วอัตโนมัติ (Glass Washer)', codePrefix: 'BAR-WSH-01' },

  // Bakery
  { department: 'Bakery', category: 'Oven', name: 'เตาอบไฟฟ้าหลัก Deck Oven (Sveba Dahlen / Salva)', codePrefix: 'BAK-OVN-01' },
  { department: 'Bakery', category: 'Oven', name: 'เตาอบลมร้อน Convection Oven (Unox Bakerlux)', codePrefix: 'BAK-OVN-02' },
  { department: 'Bakery', category: 'Mixer', name: 'เครื่องตีแป้ง Planetary Mixer 20L (Hobart / Spar)', codePrefix: 'BAK-MIX-01' },
  { department: 'Bakery', category: 'Mixer', name: 'เครื่องนวดแป้งเกลียว Spiral Mixer (Sinmag)', codePrefix: 'BAK-MIX-02' },
  { department: 'Bakery', category: 'Sheeter', name: 'เครื่องรีดแป้งพาย / ครัวซองต์ (Dough Sheeter)', codePrefix: 'BAK-SHT-01' },
  { department: 'Bakery', category: 'Proofer', name: 'ตู้หมักแป้งควบคุมอุณหภูมิ (Proofer Cabinet)', codePrefix: 'BAK-PRF-01' },
  { department: 'Bakery', category: 'Refrigeration', name: 'ตู้แช่แข็งวัตถุดิบครัว Deep Freezer (-20°C)', codePrefix: 'BAK-FRZ-01' },
  { department: 'Bakery', category: 'Refrigeration', name: 'ตู้แช่เย็น 4 ประตู Chiller (0°C - 4°C)', codePrefix: 'BAK-REF-01' },
  { department: 'Bakery', category: 'Slicer', name: 'เครื่องหั่นขนมปัง (Bread Slicer Machine)', codePrefix: 'BAK-SLC-01' },
  { department: 'Bakery', category: 'Ventilation', name: 'ระบบฮูดดูดควันและระบายอากาศ (Exhaust Hood)', codePrefix: 'BAK-EXH-01' },

  // General / Facility
  { department: 'General', category: 'Air Conditioning', name: 'เครื่องปรับอากาศ', codePrefix: 'FAC-AC' },
  { department: 'General', category: 'Air Conditioning', name: 'เครื่องปรับอากาศ (Air Conditioner)', codePrefix: 'FAC-AC' },
  { department: 'General', category: 'HVAC / AC', name: 'เครื่องปรับอากาศโซนบาร์และลูกค้า (AC 36,000 BTU)', codePrefix: 'FAC-AC-01' },
  { department: 'General', category: 'HVAC / AC', name: 'เครื่องปรับอากาศห้องเบเกอรี่ (AC 24,000 BTU)', codePrefix: 'FAC-AC-02' },
  { department: 'General', category: 'Water Pump', name: 'ปั๊มน้ำอัตโนมัติแรงดันคงที่ (Water Booster Pump)', codePrefix: 'FAC-PMP-01' },
  { department: 'General', category: 'Drainage', name: 'ถังดักไขมันสเตนเลสและท่อน้ำทิ้ง (Grease Trap)', codePrefix: 'FAC-GRS-01' },
  { department: 'General', category: 'POS & Network', name: 'ระบบ POS เครื่องพิมพ์ใบเสร็จและอินเทอร์เน็ต', codePrefix: 'FAC-POS-01' },
  { department: 'General', category: 'Safety', name: 'ถังดับเพลิงและระบบไฟฉุกเฉิน (Fire Safety)', codePrefix: 'FAC-SEC-01' }
];

const MAINTENANCE_TYPE_CONFIG: Record<MaintenanceType, { label: string; sub: string; bg: string; text: string; border: string }> = {
  Preventive: { label: 'PM บำรุงรักษาเชิงป้องกัน', sub: 'Preventive', bg: 'bg-[#E8F3F2]', text: 'text-[#2D4A49]', border: 'border-[#5A8A88]' },
  Repair: { label: 'ซ่อมแซมแก้ไข', sub: 'Corrective', bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-300' },
  Inspection: { label: 'ตรวจเช็คสภาพ', sub: 'Inspection', bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-300' },
  Calibration: { label: 'ปรับเทียบ / ตั้งค่า', sub: 'Calibration', bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-300' },
  PartReplacement: { label: 'เปลี่ยนอะไหล่ตามรอบ', sub: 'Replacement', bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-300' }
};

const STATUS_CONFIG: Record<MaintenanceStatus, { label: string; badgeClass: string; dotColor: string }> = {
  Completed: { label: 'เสร็จสิ้นเรียบร้อย', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200', dotColor: 'bg-emerald-500' },
  Pending: { label: 'รอดำเนินการ / อะไหล่', badgeClass: 'bg-amber-50 text-amber-800 border-amber-300', dotColor: 'bg-amber-500' },
  Scheduled: { label: 'มีนัดหมายล่วงหน้า', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200', dotColor: 'bg-blue-500' }
};

// Helper to safely parse combined equipment names without severing numbers with commas (e.g. "32,000 BTU")
// and self-healing previously chopped items
export const parseEquipmentNames = (raw?: string): string[] => {
  if (!raw || !raw.trim()) return [];
  const text = raw.trim();

  // 1. Split on commas that are delimiters and not thousands separators
  // Delimiter comma: preceded by non-digit OR followed by space OR not followed by 3 digits
  const parts = text
    .split(/(?<!\d),\s*|,\s+(?!\d{3}(?:\D|$))|,(?!\d{3}(?:\D|$))|[\n;]/)
    .map(s => s.trim())
    .filter(Boolean);

  // 2. Self-healing pass: Recombine items if previously severed at thousands comma
  // e.g. ["เครื่องปรับอากาศ 32", "000 BTU ด้านหน้าฝั่งขวา"] -> "เครื่องปรับอากาศ 32,000 BTU ด้านหน้าฝั่งขวา"
  const merged: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    const cur = parts[i];
    const next = parts[i + 1];

    if (next && /\d+$/.test(cur) && /^\d{3}\b/.test(next)) {
      merged.push(`${cur},${next}`);
      i++; // skip next as it was merged
    } else {
      merged.push(cur);
    }
  }

  return merged;
};

export const MaintenanceReport: React.FC<MaintenanceReportProps> = ({
  currentUser = 'Admin',
  onBack,
  branch,
  isReadOnly = false
}) => {
  const currentBranch: Branch = branch || (() => {
    try {
      const savedUser = localStorage.getItem('cafe-user');
      if (savedUser) {
        const parsed = JSON.parse(savedUser);
        if (parsed.branch) return parsed.branch;
      }
    } catch {}
    return 'Rayong';
  })();

  // Core Data State
  const [records, setRecords] = useState<MaintenanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [isUsingLocalStorage, setIsUsingLocalStorage] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());
  const [showSqlModal, setShowSqlModal] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  // Filters
  const [selectedBranch, setSelectedBranch] = useState<Branch | 'All'>(currentBranch);
  const [departmentFilter, setDepartmentFilter] = useState<'All' | 'Bar' | 'Bakery' | 'General'>('All');
  const [typeFilter, setTypeFilter] = useState<MaintenanceType | 'All'>('All');
  const [statusFilter, setStatusFilter] = useState<MaintenanceStatus | 'All'>('All');
  const [dateFilter, setDateFilter] = useState<'All' | 'Today' | '7Days' | 'ThisMonth' | 'Custom'>('All');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal States
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<MaintenanceRecord | null>(null);
  const [viewingRecord, setViewingRecord] = useState<MaintenanceRecord | null>(null);
  const [recordToDelete, setRecordToDelete] = useState<MaintenanceRecord | null>(null);
  const [lightboxImage, setLightboxImage] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Export dropdown state (matches DailyBakeryRecord)
  const [isExportOpen, setIsExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportAreaRef = useRef<HTMLDivElement>(null);

  // Close export dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Form Fields State (Each equipment item has independent maintenance fields)
  const [formData, setFormData] = useState<{
    date: string;
    time: string;
    branch: Branch;
    department: 'Bar' | 'Bakery' | 'General';
    equipments: MaintenanceEquipmentItem[];
  }>({
    date: format(new Date(), 'yyyy-MM-dd'),
    time: format(new Date(), 'HH:mm'),
    branch: currentBranch,
    department: 'Bar',
    equipments: [
      {
        id: generateUUID(),
        equipmentName: '',
        equipmentCode: '',
        category: 'Coffee Machine',
        department: 'Bar',
        maintenanceType: 'Preventive',
        status: 'Completed',
        details: '',
        partsItems: [{ id: generateUUID(), name: '', cost: '' }],
        performedBy: 'Internal',
        technicianName: '',
        contactNumber: '',
        nextServiceDate: '',
        notes: '',
        imageUrls: []
      }
    ]
  });

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Master lists state (for +, dropdowns, and branch database storage)
  const [equipmentMasters, setEquipmentMasters] = useState<MaintenanceEquipmentMaster[]>([]);
  const [hiddenEquipmentsByBranch, setHiddenEquipmentsByBranch] = useState<Record<string, string[]>>({});
  const [categoryMasters, setCategoryMasters] = useState<MaintenanceCategoryMaster[]>([]);
  const [vendorMasters, setVendorMasters] = useState<MaintenanceVendorMaster[]>([]);

  // Modals for "+", "Edit" buttons & tracking active equipment index
  const [showAddEquipmentModal, setShowAddEquipmentModal] = useState(false);
  const [showManageEquipmentModal, setShowManageEquipmentModal] = useState(false);
  const [manageEquipmentSearch, setManageEquipmentSearch] = useState('');
  const [editingEquipmentMaster, setEditingEquipmentMaster] = useState<
    (MaintenanceEquipmentMaster & {
      originalName?: string;
      sourceType?: 'master' | 'historical' | 'preset';
    }) | null
  >(null);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [showAddVendorModal, setShowAddVendorModal] = useState(false);
  const [activeEquipmentModalIndex, setActiveEquipmentModalIndex] = useState<number>(0);
  const [activeCategoryModalIndex, setActiveCategoryModalIndex] = useState<number>(0);
  const [activeVendorModalIndex, setActiveVendorModalIndex] = useState<number>(0);

  // Standard 4-state Save controllers & form refs for Maintenance modals
  const mainFormSave = useSaveState({ enableUnloadGuard: false });
  const equipMasterSave = useSaveState({ enableUnloadGuard: false });
  const catMasterSave = useSaveState({ enableUnloadGuard: false });
  const vendorMasterSave = useSaveState({ enableUnloadGuard: false });
  const editEquipMasterSave = useSaveState({ enableUnloadGuard: false });

  const mainFormRef = useRef<HTMLFormElement>(null);
  const equipMasterFormRef = useRef<HTMLFormElement>(null);
  const catMasterFormRef = useRef<HTMLFormElement>(null);
  const vendorMasterFormRef = useRef<HTMLFormElement>(null);
  const editEquipMasterFormRef = useRef<HTMLFormElement>(null);
  const modalCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (modalCloseTimerRef.current !== null) {
        window.clearTimeout(modalCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (showAddEquipmentModal) equipMasterSave.setIsDirty(false);
  }, [showAddEquipmentModal]);

  useEffect(() => {
    if (showAddCategoryModal) catMasterSave.setIsDirty(false);
  }, [showAddCategoryModal]);

  useEffect(() => {
    if (showAddVendorModal) vendorMasterSave.setIsDirty(false);
  }, [showAddVendorModal]);

  useEffect(() => {
    if (editingEquipmentMaster) editEquipMasterSave.setIsDirty(false);
  }, [editingEquipmentMaster?.id]);

  const scheduleModalClose = useCallback((closeFn: () => void) => {
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
    }
    modalCloseTimerRef.current = window.setTimeout(() => {
      closeFn();
      modalCloseTimerRef.current = null;
    }, 300);
  }, []);

  // Equipment names collected from existing records in this branch (for rapid selection & preserving old names)
  const branchHistoricalEquipments = useMemo(() => {
    const set = new Set<string>();
    records.forEach(r => {
      if (r.branch === formData.branch && r.equipmentName) {
        parseEquipmentNames(r.equipmentName).forEach(trimmed => {
          if (trimmed) set.add(trimmed);
        });
      }
    });
    return Array.from(set);
  }, [records, formData.branch]);

  const hiddenEquipmentSet = useMemo(
    () => new Set((hiddenEquipmentsByBranch[formData.branch] || []).map(s => s.trim())),
    [hiddenEquipmentsByBranch, formData.branch]
  );

  // Unified equipment list matching everything available in the dropdown for the active branch
  const manageEquipmentList = useMemo(() => {
    const list: (MaintenanceEquipmentMaster & {
      sourceType: 'master' | 'historical' | 'preset';
    })[] = [];
    const seenNames = new Set<string>();

    // 1. Custom / Master equipment in this branch
    equipmentMasters
      .filter(m => m.branch === formData.branch && m.name?.trim() && !hiddenEquipmentSet.has(m.name.trim()))
      .forEach(m => {
        const trimmed = m.name.trim();
        if (seenNames.has(trimmed)) return;
        seenNames.add(trimmed);
        list.push({ ...m, name: trimmed, sourceType: 'master' });
      });

    // 2. Currently selected items in the open form (if not already in master/preset)
    formData.equipments.forEach(eq => {
      const trimmed = (eq.equipmentName || '').trim();
      if (!trimmed || seenNames.has(trimmed) || hiddenEquipmentSet.has(trimmed)) return;
      if (PRESET_EQUIPMENT.some(p => p.name.trim() === trimmed)) return;
      seenNames.add(trimmed);
      list.push({
        id: `current-${trimmed}`,
        branch: formData.branch,
        name: trimmed,
        code: eq.equipmentCode || '',
        category: eq.category || 'General',
        department: eq.department || formData.department || 'Bar',
        sourceType: 'historical',
      });
    });

    // 3. Historical equipment names from saved records in this branch
    branchHistoricalEquipments.forEach(rawName => {
      const trimmed = rawName.trim();
      if (!trimmed || seenNames.has(trimmed) || hiddenEquipmentSet.has(trimmed)) return;
      if (PRESET_EQUIPMENT.some(p => p.name.trim() === trimmed)) return;
      seenNames.add(trimmed);
      list.push({
        id: `hist-${trimmed}`,
        branch: formData.branch,
        name: trimmed,
        code: '',
        category: 'General',
        department: formData.department || 'Bar',
        sourceType: 'historical',
      });
    });

    // 4. Built-in preset equipment items
    PRESET_EQUIPMENT.forEach((p, idx) => {
      const trimmed = p.name.trim();
      if (!trimmed || seenNames.has(trimmed) || hiddenEquipmentSet.has(trimmed)) return;
      seenNames.add(trimmed);
      list.push({
        id: `preset-${idx}-${trimmed}`,
        branch: formData.branch,
        name: trimmed,
        code: p.codePrefix,
        category: p.category,
        department: p.department,
        sourceType: 'preset',
      });
    });

    return list;
  }, [equipmentMasters, formData.branch, formData.equipments, formData.department, branchHistoricalEquipments, hiddenEquipmentSet]);

  // Equipment Row Handlers for Form
  const handleAddEquipmentRow = () => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const prevFirst = prev.equipments[0];
      return {
        ...prev,
        equipments: [
          ...prev.equipments,
          {
            id: generateUUID(),
            equipmentName: '',
            equipmentCode: '',
            category: 'Coffee Machine',
            department: prev.department,
            maintenanceType: prevFirst?.maintenanceType || 'Preventive',
            status: 'Completed',
            details: '',
            partsItems: [{ id: generateUUID(), name: '', cost: '' }],
            performedBy: prevFirst?.performedBy || 'Internal',
            technicianName: prevFirst?.technicianName || '',
            contactNumber: prevFirst?.contactNumber || '',
            nextServiceDate: '',
            notes: '',
            imageUrls: []
          }
        ]
      };
    });
  };

  const handleRemoveEquipmentRow = (index: number) => {
    if (formData.equipments.length <= 1) return;
    mainFormSave.markDirty();
    setFormData(prev => ({
      ...prev,
      equipments: prev.equipments.filter((_, i) => i !== index)
    }));
  };

  const handleCopyFromFirstEquipment = (targetIndex: number) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const first = prev.equipments[0];
      if (!first || targetIndex === 0) return prev;
      const updated = [...prev.equipments];
      updated[targetIndex] = {
        ...updated[targetIndex],
        performedBy: first.performedBy || 'Internal',
        technicianName: first.technicianName || '',
        contactNumber: first.contactNumber || '',
        maintenanceType: first.maintenanceType || 'Preventive',
        nextServiceDate: first.nextServiceDate || updated[targetIndex].nextServiceDate || ''
      };
      return { ...prev, equipments: updated };
    });
  };

  const handleEquipmentChange = (index: number, field: keyof MaintenanceEquipmentItem, value: any) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const updated = [...prev.equipments];
      const target = { ...updated[index], [field]: value };

      if (field === 'equipmentName') {
        const customEquip = equipmentMasters.find(m => m.name === value && m.branch === prev.branch);
        const presetEquip = PRESET_EQUIPMENT.find(p => p.name === value);

        if (customEquip) {
          target.equipmentName = customEquip.name;
          if (customEquip.code) target.equipmentCode = customEquip.code;
          if (customEquip.category) target.category = customEquip.category;
          if (customEquip.department) target.department = customEquip.department;
        } else if (presetEquip) {
          target.equipmentName = presetEquip.name;
          if (presetEquip.codePrefix) target.equipmentCode = presetEquip.codePrefix;
          if (presetEquip.category) target.category = presetEquip.category;
          if (presetEquip.department) target.department = presetEquip.department;
        }
      }

      updated[index] = target;
      return { ...prev, equipments: updated };
    });
  };

  // Part / Cost Row Handlers for Form (per equipment)
  const handleAddPartRow = (eqIndex: number) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const updated = [...prev.equipments];
      const parts = updated[eqIndex]?.partsItems || [];
      updated[eqIndex] = {
        ...updated[eqIndex],
        partsItems: [
          ...parts,
          { id: generateUUID(), name: '', cost: '' }
        ]
      };
      return { ...prev, equipments: updated };
    });
  };

  const handleRemovePartRow = (eqIndex: number, partIndex: number) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const updated = [...prev.equipments];
      const parts = updated[eqIndex]?.partsItems || [];
      if (parts.length <= 1) return prev;
      updated[eqIndex] = {
        ...updated[eqIndex],
        partsItems: parts.filter((_, i) => i !== partIndex)
      };
      return { ...prev, equipments: updated };
    });
  };

  const handlePartChange = (eqIndex: number, partIndex: number, field: keyof MaintenancePartItem, value: any) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const updated = [...prev.equipments];
      const parts = [...(updated[eqIndex]?.partsItems || [])];
      parts[partIndex] = { ...parts[partIndex], [field]: value };
      updated[eqIndex] = { ...updated[eqIndex], partsItems: parts };
      return { ...prev, equipments: updated };
    });
  };

  // Calculate cost per equipment
  const computeEquipmentCost = (eq: MaintenanceEquipmentItem): number => {
    return (eq.partsItems || []).reduce((sum, item) => {
      const val = typeof item.cost === 'number' ? item.cost : parseFloat(String(item.cost)) || 0;
      return sum + val;
    }, 0);
  };

  // Compute total cost across all equipments
  const computedTotalCost = useMemo(() => {
    return formData.equipments.reduce((sum, eq) => sum + computeEquipmentCost(eq), 0);
  }, [formData.equipments]);

  // Image upload and removal per equipment
  const handleImageUploadForEquipment = (eqIdx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach((file: File) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 900;
          const MAX_HEIGHT = 900;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height = Math.round((height * MAX_WIDTH) / width);
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width = Math.round((width * MAX_HEIGHT) / height);
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);

          const compressed = canvas.toDataURL('image/jpeg', 0.65);
          setFormData(prev => {
            const updated = [...prev.equipments];
            const currentUrls = updated[eqIdx]?.imageUrls || [];
            updated[eqIdx] = {
              ...updated[eqIdx],
              imageUrls: [...currentUrls, compressed]
            };
            return { ...prev, equipments: updated };
          });
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });

    e.target.value = '';
  };

  const removeEquipmentImage = (eqIdx: number, imgIdx: number) => {
    setFormData(prev => {
      const updated = [...prev.equipments];
      const currentUrls = updated[eqIdx]?.imageUrls || [];
      updated[eqIdx] = {
        ...updated[eqIdx],
        imageUrls: currentUrls.filter((_, i) => i !== imgIdx)
      };
      return { ...prev, equipments: updated };
    });
  };

  // New Equipment Form State
  const [newEquipment, setNewEquipment] = useState<{
    name: string;
    code: string;
    category: string;
    department: 'Bar' | 'Bakery' | 'General';
  }>({
    name: '',
    code: '',
    category: 'Coffee Machine',
    department: 'Bar'
  });

  // New Category Form State
  const [newCategoryName, setNewCategoryName] = useState('');

  // New Vendor Form State
  const [newVendor, setNewVendor] = useState<{
    name: string;
    serviceDetails: string;
    phone: string;
  }>({
    name: '',
    serviceDetails: '',
    phone: ''
  });

  const persistHiddenEquipments = async (targetBranch: Branch, nextList: string[]) => {
    const deduped = Array.from(new Set(nextList.map(s => s.trim()).filter(Boolean)));
    setHiddenEquipmentsByBranch(prev => ({ ...prev, [targetBranch]: deduped }));
    try {
      localStorage.setItem(`cafe-maintenance-hidden-equipment-${targetBranch}`, JSON.stringify(deduped));
    } catch {}
    if (supabase) {
      try {
        await supabase.from('app_settings').upsert({
          branch: targetBranch,
          setting_key: `maint_equip_hidden_${targetBranch}`,
          setting_value: deduped,
          updated_at: new Date().toISOString()
        }, { onConflict: 'branch,setting_key' });
      } catch (err) {
        console.warn('Save hidden equipment list error:', err);
      }
    }
  };

  // Fetch Master Data (Equipment, Categories, Vendors) for active branch
  const fetchMasterData = useCallback(async (targetBranchArg?: Branch) => {
    const targetBranch: Branch = targetBranchArg || currentBranch;

    // LocalStorage fallbacks
    let localEquip: MaintenanceEquipmentMaster[] = [];
    try {
      const saved = localStorage.getItem(`cafe-maintenance-equipment-${targetBranch}`);
      if (saved) localEquip = JSON.parse(saved);
    } catch {}

    let localHiddenEquip: string[] = [];
    try {
      const saved = localStorage.getItem(`cafe-maintenance-hidden-equipment-${targetBranch}`);
      if (saved) localHiddenEquip = JSON.parse(saved);
    } catch {}

    let localCat: MaintenanceCategoryMaster[] = [];
    try {
      const saved = localStorage.getItem(`cafe-maintenance-categories-${targetBranch}`);
      if (saved) localCat = JSON.parse(saved);
    } catch {}

    let localVen: MaintenanceVendorMaster[] = [];
    try {
      const saved = localStorage.getItem(`cafe-maintenance-vendors-${targetBranch}`);
      if (saved) localVen = JSON.parse(saved);
    } catch {}

    if (localVen.length === 0) {
      localVen = DEFAULT_VENDORS.filter(v => v.branch === targetBranch);
    }

    if (supabase) {
      try {
        // Equipment master fetch
        const { data: equipData } = await supabase.from('maintenance_equipment').select('*').eq('branch', targetBranch);
        if (equipData && equipData.length > 0) {
          localEquip = equipData.map((e: any) => ({
            id: e.id,
            branch: e.branch,
            name: e.name,
            code: e.code || '',
            category: e.category || 'General',
            department: e.department || 'Bar'
          }));
        } else {
          const { data: settingEquip } = await supabase
            .from('app_settings')
            .select('setting_value')
            .eq('setting_key', `maint_equip_${targetBranch}`)
            .limit(1)
            .maybeSingle();
          if (settingEquip?.setting_value && Array.isArray(settingEquip.setting_value)) {
            localEquip = settingEquip.setting_value;
          }
        }

        // Hidden equipment list fetch
        const { data: settingHidden } = await supabase
          .from('app_settings')
          .select('setting_value')
          .eq('setting_key', `maint_equip_hidden_${targetBranch}`)
          .limit(1)
          .maybeSingle();
        if (settingHidden?.setting_value && Array.isArray(settingHidden.setting_value)) {
          localHiddenEquip = settingHidden.setting_value;
        }

        // Category master fetch
        const { data: catData } = await supabase.from('maintenance_categories').select('*').eq('branch', targetBranch);
        if (catData && catData.length > 0) {
          localCat = catData.map((c: any) => ({
            id: c.id,
            branch: c.branch,
            name: c.name
          }));
        } else {
          const { data: settingCat } = await supabase
            .from('app_settings')
            .select('setting_value')
            .eq('setting_key', `maint_cat_${targetBranch}`)
            .limit(1)
            .maybeSingle();
          if (settingCat?.setting_value && Array.isArray(settingCat.setting_value)) {
            localCat = settingCat.setting_value;
          }
        }

        // Vendor master fetch
        const { data: venData } = await supabase.from('maintenance_vendors').select('*').eq('branch', targetBranch);
        if (venData && venData.length > 0) {
          localVen = venData.map((v: any) => ({
            id: v.id,
            branch: v.branch,
            name: v.name,
            serviceDetails: v.service_details || v.serviceDetails || '',
            phone: v.phone || ''
          }));
        } else {
          const { data: settingVen } = await supabase
            .from('app_settings')
            .select('setting_value')
            .eq('setting_key', `maint_vendor_${targetBranch}`)
            .limit(1)
            .maybeSingle();
          if (settingVen?.setting_value && Array.isArray(settingVen.setting_value)) {
            localVen = settingVen.setting_value;
          }
        }
      } catch (err) {
        console.warn('Supabase fetch master data error, using local state:', err);
      }
    }

    setEquipmentMasters(prev => [
      ...prev.filter(x => x.branch !== targetBranch),
      ...localEquip
    ]);
    setHiddenEquipmentsByBranch(prev => ({
      ...prev,
      [targetBranch]: Array.isArray(localHiddenEquip) ? localHiddenEquip : []
    }));
    setCategoryMasters(prev => [
      ...prev.filter(x => x.branch !== targetBranch),
      ...localCat
    ]);
    setVendorMasters(prev => [
      ...prev.filter(x => x.branch !== targetBranch),
      ...localVen
    ]);
  }, [currentBranch]);

  // Save Handlers for Masters
  const handleSaveEquipmentMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEquipment.name.trim()) return;

    await equipMasterSave.runSave(async () => {
      const targetBranch = formData.branch;
      const newItem: MaintenanceEquipmentMaster = {
        id: generateUUID(),
        branch: targetBranch,
        name: newEquipment.name.trim(),
        code: newEquipment.code.trim(),
        category: newEquipment.category.trim() || 'General',
        department: newEquipment.department
      };

      // If re-creating a previously hidden item name, unhide it
      const currentHidden = hiddenEquipmentsByBranch[targetBranch] || [];
      if (currentHidden.includes(newItem.name)) {
        void persistHiddenEquipments(
          targetBranch,
          currentHidden.filter(n => n !== newItem.name)
        );
      }

      const updated = [newItem, ...equipmentMasters];
      setEquipmentMasters(updated);
      try {
        localStorage.setItem(`cafe-maintenance-equipment-${targetBranch}`, JSON.stringify(updated.filter(x => x.branch === targetBranch)));
      } catch {}

      if (supabase) {
        try {
          await supabase.from('maintenance_equipment').upsert({
            id: newItem.id,
            branch: newItem.branch,
            name: newItem.name,
            code: newItem.code,
            category: newItem.category,
            department: newItem.department
          });
          await supabase.from('app_settings').upsert({
            branch: targetBranch,
            setting_key: `maint_equip_${targetBranch}`,
            setting_value: updated.filter(x => x.branch === targetBranch),
            updated_at: new Date().toISOString()
          }, { onConflict: 'branch,setting_key' });
        } catch (err) {
          console.warn('Save equipment master to Supabase error:', err);
        }
      }

      setFormData(prev => {
        const updatedEquips = [...prev.equipments];
        const targetIdx = activeEquipmentModalIndex >= 0 && activeEquipmentModalIndex < updatedEquips.length ? activeEquipmentModalIndex : 0;
        updatedEquips[targetIdx] = {
          ...updatedEquips[targetIdx],
          equipmentName: newItem.name,
          equipmentCode: newItem.code || updatedEquips[targetIdx].equipmentCode,
          category: newItem.category || updatedEquips[targetIdx].category,
          department: newItem.department || updatedEquips[targetIdx].department
        };
        return { ...prev, equipments: updatedEquips };
      });
    });

    scheduleModalClose(() => {
      setNewEquipment({ name: '', code: '', category: 'Coffee Machine', department: 'Bar' });
      setShowAddEquipmentModal(false);
    });
  };

  const handleDeleteEquipmentMaster = async (
    item: MaintenanceEquipmentMaster & { sourceType?: 'master' | 'historical' | 'preset' }
  ) => {
    const targetBranch = formData.branch;
    const trimmedName = item.name.trim();

    if (item.sourceType === 'master' || equipmentMasters.some(m => m.id === item.id)) {
      const updated = equipmentMasters.filter(m => m.id !== item.id);
      setEquipmentMasters(updated);
      try {
        localStorage.setItem(`cafe-maintenance-equipment-${targetBranch}`, JSON.stringify(updated.filter(x => x.branch === targetBranch)));
      } catch {}

      if (supabase) {
        try {
          await supabase.from('maintenance_equipment').delete().eq('id', item.id);
          await supabase.from('app_settings').upsert({
            branch: targetBranch,
            setting_key: `maint_equip_${targetBranch}`,
            setting_value: updated.filter(x => x.branch === targetBranch),
            updated_at: new Date().toISOString()
          }, { onConflict: 'branch,setting_key' });
        } catch (err) {
          console.warn('Delete equipment master error:', err);
        }
      }
    }

    // Ensure preset / historical / previously-saved items stay hidden from the dropdown list
    const needsHide =
      item.sourceType === 'preset' ||
      item.sourceType === 'historical' ||
      PRESET_EQUIPMENT.some(p => p.name.trim() === trimmedName) ||
      branchHistoricalEquipments.some(n => n.trim() === trimmedName);

    if (needsHide && trimmedName) {
      const currentHidden = hiddenEquipmentsByBranch[targetBranch] || [];
      if (!currentHidden.includes(trimmedName)) {
        await persistHiddenEquipments(targetBranch, [...currentHidden, trimmedName]);
      }
    }

    // Clear selection on open form cards if it was pointing to the deleted dropdown item
    setFormData(prev => ({
      ...prev,
      equipments: prev.equipments.map(eq =>
        eq.equipmentName.trim() === trimmedName
          ? { ...eq, equipmentName: '' }
          : eq
      )
    }));
  };

  const handleSaveEditEquipmentMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEquipmentMaster || !editingEquipmentMaster.name.trim()) return;

    await editEquipMasterSave.runSave(async () => {
      const targetBranch = formData.branch;
      const trimmedName = editingEquipmentMaster.name.trim();
      const originalName = (editingEquipmentMaster.originalName || editingEquipmentMaster.name).trim();
      const isExistingMaster =
        editingEquipmentMaster.sourceType === 'master' ||
        equipmentMasters.some(m => m.id === editingEquipmentMaster.id);

      const savedItem: MaintenanceEquipmentMaster = {
        id: isExistingMaster ? editingEquipmentMaster.id : generateUUID(),
        branch: targetBranch,
        name: trimmedName,
        code: (editingEquipmentMaster.code || '').trim(),
        category: (editingEquipmentMaster.category || '').trim() || 'General',
        department: editingEquipmentMaster.department || 'Bar',
      };

      const updated = isExistingMaster
        ? equipmentMasters.map(m => (m.id === savedItem.id ? savedItem : m))
        : [savedItem, ...equipmentMasters];

      setEquipmentMasters(updated);

      try {
        localStorage.setItem(`cafe-maintenance-equipment-${targetBranch}`, JSON.stringify(updated.filter(x => x.branch === targetBranch)));
      } catch {}

      // Manage hidden names when renaming an item that also exists in presets or historical records
      const currentHidden = hiddenEquipmentsByBranch[targetBranch] || [];
      let nextHidden = currentHidden.filter(n => n !== trimmedName);
      if (
        originalName &&
        originalName !== trimmedName &&
        (PRESET_EQUIPMENT.some(p => p.name.trim() === originalName) ||
          branchHistoricalEquipments.some(n => n.trim() === originalName))
      ) {
        if (!nextHidden.includes(originalName)) {
          nextHidden = [...nextHidden, originalName];
        }
      }
      if (nextHidden.length !== currentHidden.length || nextHidden.some((v, i) => v !== currentHidden[i])) {
        await persistHiddenEquipments(targetBranch, nextHidden);
      }

      if (supabase) {
        try {
          await supabase.from('maintenance_equipment').upsert({
            id: savedItem.id,
            branch: savedItem.branch,
            name: savedItem.name,
            code: savedItem.code,
            category: savedItem.category,
            department: savedItem.department
          });
          await supabase.from('app_settings').upsert({
            branch: targetBranch,
            setting_key: `maint_equip_${targetBranch}`,
            setting_value: updated.filter(x => x.branch === targetBranch),
            updated_at: new Date().toISOString()
          }, { onConflict: 'branch,setting_key' });
        } catch (err) {
          console.warn('Update equipment master error:', err);
        }
      }

      setFormData(prev => ({
        ...prev,
        equipments: prev.equipments.map(eq => {
          if (eq.equipmentName.trim() === originalName) {
            return {
              ...eq,
              equipmentName: savedItem.name,
              equipmentCode: savedItem.code || eq.equipmentCode,
              category: savedItem.category || eq.category,
              department: savedItem.department || eq.department
            };
          }
          return eq;
        })
      }));
    });

    scheduleModalClose(() => {
      setEditingEquipmentMaster(null);
    });
  };

  const handleSaveCategoryMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim()) return;

    await catMasterSave.runSave(async () => {
      const targetBranch = formData.branch;
      const newItem: MaintenanceCategoryMaster = {
        id: generateUUID(),
        branch: targetBranch,
        name: newCategoryName.trim()
      };

      const updated = [newItem, ...categoryMasters];
      setCategoryMasters(updated);
      try {
        localStorage.setItem(`cafe-maintenance-categories-${targetBranch}`, JSON.stringify(updated.filter(x => x.branch === targetBranch)));
      } catch {}

      if (supabase) {
        try {
          await supabase.from('maintenance_categories').upsert({
            id: newItem.id,
            branch: newItem.branch,
            name: newItem.name
          });
          await supabase.from('app_settings').upsert({
            branch: targetBranch,
            setting_key: `maint_cat_${targetBranch}`,
            setting_value: updated.filter(x => x.branch === targetBranch),
            updated_at: new Date().toISOString()
          }, { onConflict: 'branch,setting_key' });
        } catch (err) {
          console.warn('Save category master to Supabase error:', err);
        }
      }

      setFormData(prev => {
        const updatedEquips = [...prev.equipments];
        const targetIdx = activeCategoryModalIndex >= 0 && activeCategoryModalIndex < updatedEquips.length ? activeCategoryModalIndex : 0;
        updatedEquips[targetIdx] = {
          ...updatedEquips[targetIdx],
          category: newItem.name
        };
        return { ...prev, equipments: updatedEquips };
      });
    });

    scheduleModalClose(() => {
      setNewCategoryName('');
      setShowAddCategoryModal(false);
    });
  };

  const handleSaveVendorMaster = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newVendor.name.trim()) return;

    await vendorMasterSave.runSave(async () => {
      const targetBranch = formData.branch;
      const newItem: MaintenanceVendorMaster = {
        id: generateUUID(),
        branch: targetBranch,
        name: newVendor.name.trim(),
        serviceDetails: newVendor.serviceDetails.trim(),
        phone: newVendor.phone.trim()
      };

      const updated = [newItem, ...vendorMasters];
      setVendorMasters(updated);
      try {
        localStorage.setItem(`cafe-maintenance-vendors-${targetBranch}`, JSON.stringify(updated.filter(x => x.branch === targetBranch)));
      } catch {}

      if (supabase) {
        try {
          await supabase.from('maintenance_vendors').upsert({
            id: newItem.id,
            branch: newItem.branch,
            name: newItem.name,
            service_details: newItem.serviceDetails,
            phone: newItem.phone
          });
          await supabase.from('app_settings').upsert({
            branch: targetBranch,
            setting_key: `maint_vendor_${targetBranch}`,
            setting_value: updated.filter(x => x.branch === targetBranch),
            updated_at: new Date().toISOString()
          }, { onConflict: 'branch,setting_key' });
        } catch (err) {
          console.warn('Save vendor master to Supabase error:', err);
        }
      }

      // Set technicianName and auto-fill contactNumber for active equipment card
      setFormData(prev => {
        const updatedEquips = [...prev.equipments];
        const targetIdx = activeVendorModalIndex >= 0 && activeVendorModalIndex < updatedEquips.length ? activeVendorModalIndex : 0;
        updatedEquips[targetIdx] = {
          ...updatedEquips[targetIdx],
          performedBy: 'Vendor',
          technicianName: newItem.name,
          contactNumber: newItem.phone || updatedEquips[targetIdx].contactNumber || '-'
        };
        return { ...prev, equipments: updatedEquips };
      });
    });

    scheduleModalClose(() => {
      setNewVendor({ name: '', serviceDetails: '', phone: '' });
      setShowAddVendorModal(false);
    });
  };

  // Helper to sync to LocalStorage
  const saveToLocalStorage = useCallback((data: MaintenanceRecord[]) => {
    try {
      localStorage.setItem(`cafe-maintenance-records-${currentBranch}`, JSON.stringify(data));
      localStorage.setItem('cafe-maintenance-records-all', JSON.stringify(data));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }, [currentBranch]);

  // Load from LocalStorage
  const loadFromLocalStorage = useCallback((): MaintenanceRecord[] => {
    try {
      const branchKey = `cafe-maintenance-records-${currentBranch}`;
      const saved = localStorage.getItem(branchKey) || localStorage.getItem('cafe-maintenance-records-all');
      if (saved) {
        return JSON.parse(saved);
      }
    } catch (e) {
      console.warn('LocalStorage load error:', e);
    }
    return [];
  }, [currentBranch]);

  // Fetch from Supabase with LocalStorage fallback
  const fetchRecords = useCallback(async () => {
    setLoading(true);
    let supabaseSuccess = false;

    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('maintenance_records')
          .select('*')
          .order('date', { ascending: false })
          .order('timestamp', { ascending: false });

        if (!error && data) {
          const mapped: MaintenanceRecord[] = data.map((r: any) => ({
            id: r.id,
            timestamp: r.timestamp || r.created_at || new Date().toISOString(),
            date: r.date || format(new Date(), 'yyyy-MM-dd'),
            time: r.time || '',
            branch: r.branch || currentBranch,
            department: r.department || 'Bar',
            equipmentName: r.equipment_name || r.equipmentName || '',
            equipmentCode: r.equipment_code || r.equipmentCode || '',
            category: r.category || 'General',
            maintenanceType: r.maintenance_type || r.maintenanceType || 'Preventive',
            status: r.status || 'Completed',
            details: r.details || '',
            partsReplaced: r.parts_replaced || r.partsReplaced || '',
            cost: typeof r.cost === 'number' ? r.cost : parseFloat(r.cost) || 0,
            performedBy: r.performed_by || r.performedBy || 'Internal',
            technicianName: r.technician_name || r.technicianName || '',
            contactNumber: r.contact_number || r.contactNumber || '',
            nextServiceDate: r.next_service_date || r.nextServiceDate || '',
            imageUrl: r.image_url || r.imageUrl || '',
            imageUrls: Array.isArray(r.image_urls) ? r.image_urls : (r.image_url ? [r.image_url] : []),
            recorderName: r.recorder_name || r.recorderName || 'Unknown',
            notes: r.notes || ''
          }));

          setRecords(mapped);
          saveToLocalStorage(mapped);
          setIsUsingLocalStorage(false);
          supabaseSuccess = true;
        } else {
          console.warn('Supabase query error for maintenance_records, using localStorage:', error?.message);
        }
      } catch (err) {
        console.warn('Supabase fetch exception for maintenance_records:', err);
      }
    }

    if (!supabaseSuccess) {
      const local = loadFromLocalStorage();
      setRecords(local);
      setIsUsingLocalStorage(true);
    }

    setLoading(false);
    setLastRefreshed(new Date());
  }, [currentBranch, saveToLocalStorage, loadFromLocalStorage]);

  useEffect(() => {
    fetchRecords();
    fetchMasterData();
  }, [fetchRecords, fetchMasterData]);

  useEffect(() => {
    if (isFormOpen) {
      fetchMasterData(formData.branch);
    }
  }, [isFormOpen, formData.branch, fetchMasterData]);

  // Handle Photo compression & upload
  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach((file: File) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 900;
          const MAX_HEIGHT = 900;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height = Math.round((height * MAX_WIDTH) / width);
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width = Math.round((width * MAX_HEIGHT) / height);
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);

          const compressed = canvas.toDataURL('image/jpeg', 0.65);
          setFormData(prev => ({
            ...prev,
            imageUrls: [...prev.imageUrls, compressed]
          }));
        };
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const removeImage = (idx: number) => {
    setFormData(prev => ({
      ...prev,
      imageUrls: prev.imageUrls.filter((_, i) => i !== idx)
    }));
  };

  // Open Form for Adding New Record
  const openNewForm = () => {
    setEditingRecord(null);
    mainFormSave.setIsDirty(false);
    setFormData({
      date: format(new Date(), 'yyyy-MM-dd'),
      time: format(new Date(), 'HH:mm'),
      branch: currentBranch,
      department: 'Bar',
      equipments: [
        {
          id: generateUUID(),
          equipmentName: '',
          equipmentCode: '',
          category: 'Coffee Machine',
          department: 'Bar',
          maintenanceType: 'Preventive',
          status: 'Completed',
          details: '',
          partsItems: [{ id: generateUUID(), name: '', cost: '' }],
          performedBy: 'Internal',
          technicianName: '',
          contactNumber: '',
          nextServiceDate: '',
          notes: '',
          imageUrls: []
        }
      ]
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  // Open Form for Editing Record
  const openEditForm = (rec: MaintenanceRecord) => {
    setEditingRecord(rec);
    mainFormSave.setIsDirty(false);

    // Build partsItems array from rec
    let loadedPartItems: MaintenancePartItem[] = [];
    if (rec.partsItems && rec.partsItems.length > 0) {
      loadedPartItems = rec.partsItems;
    } else if (rec.partsReplaced) {
      // Split on newline, semicolon, or delimiter comma (avoiding numbers like 2,400)
      const rawParts = rec.partsReplaced
        .split(/(?<!\d),\s*|,\s+(?!\d{3}(?:\D|$))|[\n;]/)
        .map(s => s.trim())
        .filter(Boolean);
      if (rawParts.length > 0) {
        loadedPartItems = rawParts.map(pStr => {
          const costMatch = pStr.match(/\([฿B]?\s*([\d,.]+)\s*(?:บาท)?\)/);
          let extractedCost: number | '' = '';
          if (costMatch) {
            extractedCost = parseFloat(costMatch[1].replace(/,/g, '')) || '';
          }
          const cleanName = pStr.replace(/\s*\([฿B]?\s*[\d,.]+\s*(?:บาท)?\)/, '').trim();
          return {
            id: generateUUID(),
            name: cleanName,
            cost: extractedCost !== '' ? extractedCost : (rawParts.length === 1 && rec.cost !== undefined ? rec.cost : '')
          };
        });
      }
    }

    if (loadedPartItems.length === 0) {
      if (rec.cost !== undefined && rec.cost > 0) {
        loadedPartItems = [{ id: generateUUID(), name: '', cost: rec.cost }];
      } else {
        loadedPartItems = [{ id: generateUUID(), name: '', cost: '' }];
      }
    }

    const singleEquipment: MaintenanceEquipmentItem = {
      id: rec.id,
      equipmentName: rec.equipmentName || '',
      equipmentCode: rec.equipmentCode || '',
      category: rec.category || 'General',
      department: rec.department || 'Bar',
      maintenanceType: rec.maintenanceType || 'Preventive',
      status: rec.status || 'Completed',
      details: rec.details || '',
      partsItems: loadedPartItems,
      performedBy: rec.performedBy || 'Internal',
      technicianName: rec.technicianName || '',
      contactNumber: rec.contactNumber || '',
      nextServiceDate: rec.nextServiceDate || '',
      notes: rec.notes || '',
      imageUrls: rec.imageUrls && rec.imageUrls.length > 0 ? rec.imageUrls : (rec.imageUrl ? [rec.imageUrl] : [])
    };

    // If an existing legacy record contained comma-separated equipment names, split them into cards
    const parsedNames = parseEquipmentNames(rec.equipmentName);
    let loadedEquipments: MaintenanceEquipmentItem[] = [];
    if (parsedNames.length > 1) {
      loadedEquipments = parsedNames.map((name, idx) => ({
        id: idx === 0 ? rec.id : generateUUID(),
        equipmentName: name,
        equipmentCode: rec.equipmentCode || '',
        category: rec.category || 'General',
        department: rec.department || 'Bar',
        maintenanceType: rec.maintenanceType || 'Preventive',
        status: rec.status || 'Completed',
        details: rec.details || '',
        partsItems: idx === 0 ? loadedPartItems : [{ id: generateUUID(), name: '', cost: '' }],
        performedBy: rec.performedBy || 'Internal',
        technicianName: rec.technicianName || '',
        contactNumber: rec.contactNumber || '',
        nextServiceDate: rec.nextServiceDate || '',
        notes: rec.notes || '',
        imageUrls: idx === 0 ? (rec.imageUrls && rec.imageUrls.length > 0 ? rec.imageUrls : (rec.imageUrl ? [rec.imageUrl] : [])) : []
      }));
    } else {
      loadedEquipments = [singleEquipment];
    }

    setFormData({
      date: rec.date,
      time: rec.time || format(new Date(), 'HH:mm'),
      branch: rec.branch,
      department: rec.department,
      equipments: loadedEquipments
    });
    setFormError(null);
    setIsFormOpen(true);
  };

  // Handle Preset Select
  const handleSelectPreset = (preset: typeof PRESET_EQUIPMENT[0]) => {
    mainFormSave.markDirty();
    setFormData(prev => {
      const updated = [...prev.equipments];
      if (updated.length === 1 && !updated[0].equipmentName.trim()) {
        updated[0] = {
          ...updated[0],
          equipmentName: preset.name,
          equipmentCode: preset.codePrefix,
          category: preset.category,
          department: preset.department
        };
        return {
          ...prev,
          department: preset.department,
          equipments: updated
        };
      }

      const prevFirst = updated[0];
      updated.push({
        id: generateUUID(),
        equipmentName: preset.name,
        equipmentCode: preset.codePrefix,
        category: preset.category,
        department: preset.department,
        maintenanceType: prevFirst?.maintenanceType || 'Preventive',
        status: 'Completed',
        details: '',
        partsItems: [{ id: generateUUID(), name: '', cost: '' }],
        performedBy: prevFirst?.performedBy || 'Internal',
        technicianName: prevFirst?.technicianName || '',
        contactNumber: prevFirst?.contactNumber || '',
        nextServiceDate: '',
        notes: '',
        imageUrls: []
      });

      return { ...prev, equipments: updated };
    });
  };

  // Save Record (Insert / Update) - Saves each equipment as an independent record in database & localStorage
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Validate all equipment entries
    const equipments = formData.equipments;
    if (equipments.length === 0) {
      setFormError('กรุณาระบุเครื่องมือหรืออุปกรณ์อย่างน้อย 1 รายการ');
      return;
    }

    for (let i = 0; i < equipments.length; i++) {
      const eq = equipments[i];
      if (!eq.equipmentName.trim()) {
        setFormError(`กรุณาระบุชื่อเครื่องมือ / อุปกรณ์ ในรายการที่ ${i + 1}`);
        return;
      }
      if (!eq.details || !eq.details.trim()) {
        setFormError(`กรุณาระบุรายละเอียดการบำรุงรักษา ในรายการที่ ${i + 1} (${eq.equipmentName})`);
        return;
      }
    }

    setIsSaving(true);
    setFormError(null);

    await mainFormSave.runSave(async () => {
      const now = new Date();
      const recordsToSave: MaintenanceRecord[] = equipments.map((eq, eqIdx) => {
        const validParts = (eq.partsItems || []).filter(p => p.name.trim() || (typeof p.cost === 'number' && p.cost > 0));
        const combinedParts = validParts.map(p => {
          const c = typeof p.cost === 'number' ? p.cost : parseFloat(String(p.cost)) || 0;
          return c > 0 ? `${p.name.trim()} (฿${c.toLocaleString('th-TH')})` : p.name.trim();
        }).filter(Boolean).join(', ');

        const totalCost = validParts.reduce((sum, item) => {
          const c = typeof item.cost === 'number' ? item.cost : parseFloat(String(item.cost)) || 0;
          return sum + c;
        }, 0);

        const recordId = (editingRecord && eqIdx === 0) ? editingRecord.id : generateUUID();
        const timestamp = (editingRecord && eqIdx === 0) 
          ? editingRecord.timestamp 
          : new Date(now.getTime() + eqIdx * 1000).toISOString();

        return {
          id: recordId,
          timestamp,
          date: formData.date || format(new Date(), 'yyyy-MM-dd'),
          time: formData.time,
          branch: formData.branch,
          department: eq.department || formData.department,
          equipmentName: eq.equipmentName.trim(),
          equipmentCode: eq.equipmentCode.trim(),
          category: eq.category.trim() || 'General',
          maintenanceType: eq.maintenanceType || 'Preventive',
          status: eq.status || 'Completed',
          details: eq.details.trim(),
          partsReplaced: combinedParts,
          cost: totalCost,
          performedBy: eq.performedBy || 'Internal',
          technicianName: (eq.technicianName || '').trim(),
          contactNumber: (eq.contactNumber || '').trim(),
          nextServiceDate: eq.nextServiceDate || undefined,
          imageUrl: (eq.imageUrls && eq.imageUrls[0]) || '',
          imageUrls: eq.imageUrls || [],
          recorderName: (editingRecord && eqIdx === 0) ? editingRecord.recorderName : (currentUser || 'Unknown'),
          notes: (eq.notes || '').trim(),
          partsItems: validParts
        };
      });

      // Try Supabase upsert for each independent equipment record
      if (supabase) {
        try {
          const payloads = recordsToSave.map(recordToSave => ({
            id: recordToSave.id,
            date: recordToSave.date,
            time: recordToSave.time,
            branch: recordToSave.branch,
            department: recordToSave.department,
            equipment_name: recordToSave.equipmentName,
            equipment_code: recordToSave.equipmentCode,
            category: recordToSave.category,
            maintenance_type: recordToSave.maintenanceType,
            status: recordToSave.status,
            details: recordToSave.details,
            parts_replaced: recordToSave.partsReplaced,
            cost: recordToSave.cost,
            performed_by: recordToSave.performedBy,
            technician_name: recordToSave.technicianName,
            contact_number: recordToSave.contactNumber,
            next_service_date: recordToSave.nextServiceDate || null,
            image_url: recordToSave.imageUrl,
            image_urls: recordToSave.imageUrls,
            recorder_name: recordToSave.recorderName,
            notes: recordToSave.notes,
            timestamp: recordToSave.timestamp
          }));

          const { error } = await supabase
            .from('maintenance_records')
            .upsert(payloads);

          if (error) {
            console.warn('Supabase upsert failed, saving locally:', error.message);
            setIsUsingLocalStorage(true);
          } else {
            setIsUsingLocalStorage(false);
          }
        } catch (err) {
          console.warn('Supabase upsert exception, saving locally:', err);
          setIsUsingLocalStorage(true);
        }
      }

      let updatedList: MaintenanceRecord[] = [];
      if (editingRecord) {
        const primaryRecord = recordsToSave[0];
        const additionalRecords = recordsToSave.slice(1);
        updatedList = records.map(r => r.id === editingRecord.id ? primaryRecord : r);
        if (additionalRecords.length > 0) {
          updatedList = [...additionalRecords, ...updatedList];
        }
      } else {
        updatedList = [...recordsToSave, ...records];
      }

      setRecords(updatedList);
      saveToLocalStorage(updatedList);

      if (viewingRecord) {
        const updatedView = recordsToSave.find(r => r.id === viewingRecord.id);
        if (updatedView) {
          setViewingRecord(updatedView);
        }
      }

      // Send Discord Notification (non-blocking)
      const eqSummary = recordsToSave
        .slice(0, 5)
        .map(r => `- ${r.equipmentName} (${MAINTENANCE_TYPE_CONFIG[r.maintenanceType]?.sub || r.maintenanceType} · ${STATUS_CONFIG[r.status]?.label || r.status}${r.cost > 0 ? ` · ฿${r.cost.toLocaleString('th-TH')}` : ''})`)
        .join('\n');
      const eqMore = recordsToSave.length > 5 ? `\n...และอีก ${recordsToSave.length - 5} รายการ` : '';
      sendDiscordNotification(
        `🔧 **[${editingRecord ? 'อัปเดตรายงานบำรุงรักษา' : 'รายงานบำรุงรักษาเครื่องมือ'} - สาขา ${formData.branch}]**\n` +
        `👤 ผู้บันทึก: ${currentUser || 'Admin'}\n` +
        `📅 วันที่/เวลา: ${formData.date} ${formData.time || ''}\n` +
        `🏷️ แผนก: ${formData.department}\n` +
        eqSummary +
        eqMore,
        'notifyOnMaintenance'
      );
    });

    setIsSaving(false);
    scheduleModalClose(() => {
      setIsFormOpen(false);
      setEditingRecord(null);
    });
  };

  // Delete Record
  const confirmDelete = async () => {
    if (!recordToDelete) return;

    const id = recordToDelete.id;
    const updated = records.filter(r => r.id !== id);

    if (supabase) {
      try {
        await supabase.from('maintenance_records').delete().eq('id', id);
      } catch (err) {
        console.warn('Supabase delete error:', err);
      }
    }

    setRecords(updated);
    saveToLocalStorage(updated);

    if (viewingRecord && viewingRecord.id === id) {
      setViewingRecord(null);
    }
    setRecordToDelete(null);
  };

  // Filtered Records Calculation
  const filteredRecords = useMemo(() => {
    const list = records.filter(rec => {
      // Branch
      if (selectedBranch !== 'All' && rec.branch !== selectedBranch) return false;
      // Department
      if (departmentFilter !== 'All' && rec.department !== departmentFilter) return false;
      // Type
      if (typeFilter !== 'All' && rec.maintenanceType !== typeFilter) return false;
      // Status
      if (statusFilter !== 'All' && rec.status !== statusFilter) return false;

      // Date Filter
      if (dateFilter === 'Today') {
        const todayStr = format(new Date(), 'yyyy-MM-dd');
        if (rec.date !== todayStr) return false;
      } else if (dateFilter === '7Days') {
        const sevenDaysAgo = format(subDays(new Date(), 7), 'yyyy-MM-dd');
        if (rec.date < sevenDaysAgo) return false;
      } else if (dateFilter === 'ThisMonth') {
        const startMonthStr = format(startOfMonth(new Date()), 'yyyy-MM-dd');
        const endMonthStr = format(endOfMonth(new Date()), 'yyyy-MM-dd');
        if (rec.date < startMonthStr || rec.date > endMonthStr) return false;
      } else if (dateFilter === 'Custom') {
        if (customStartDate && rec.date < customStartDate) return false;
        if (customEndDate && rec.date > customEndDate) return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = rec.equipmentName.toLowerCase().includes(q);
        const matchCode = (rec.equipmentCode || '').toLowerCase().includes(q);
        const matchTech = (rec.technicianName || '').toLowerCase().includes(q);
        const matchDetails = rec.details.toLowerCase().includes(q);
        const matchCategory = rec.category.toLowerCase().includes(q);
        const matchParts = (rec.partsReplaced || '').toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchTech && !matchDetails && !matchCategory && !matchParts) {
          return false;
        }
      }

      return true;
    });

    // เรียงลำดับวัน จากวันที่ล่าสุด เรียงลงไปหาวันที่เก่าที่สุด แบบอัตโนมัติ เสมอ (Always auto-sorted descending)
    return list.sort((a, b) => {
      const dateA = a.date || '';
      const dateB = b.date || '';
      if (dateA !== dateB) {
        return dateB.localeCompare(dateA); // วันที่ล่าสุดขึ้นก่อน
      }
      const timeA = a.time || '';
      const timeB = b.time || '';
      if (timeA !== timeB) {
        return timeB.localeCompare(timeA); // เวลาล่าสุดขึ้นก่อน
      }
      const tsA = a.timestamp || '';
      const tsB = b.timestamp || '';
      return tsB.localeCompare(tsA);
    });
  }, [records, selectedBranch, departmentFilter, typeFilter, statusFilter, dateFilter, customStartDate, customEndDate, searchQuery]);

  // Statistics KPI
  const stats = useMemo(() => {
    const totalCount = filteredRecords.length;
    const completedCount = filteredRecords.filter(r => r.status === 'Completed').length;
    const pendingCount = filteredRecords.filter(r => r.status === 'Pending').length;
    const scheduledCount = filteredRecords.filter(r => r.status === 'Scheduled').length;
    const totalCost = filteredRecords.reduce((sum, r) => sum + (r.cost || 0), 0);

    // Upcoming next service within 30 days
    const today = new Date();
    const thirtyDaysLater = addDays(today, 30);
    const todayStr = format(today, 'yyyy-MM-dd');
    const thirtyDaysStr = format(thirtyDaysLater, 'yyyy-MM-dd');

    const upcomingDueList = records.filter(r => {
      if (!r.nextServiceDate) return false;
      return r.nextServiceDate >= todayStr && r.nextServiceDate <= thirtyDaysStr;
    });

    const overdueList = records.filter(r => {
      if (!r.nextServiceDate) return false;
      return r.nextServiceDate < todayStr && r.status !== 'Completed';
    });

    return {
      totalCount,
      completedCount,
      pendingCount,
      scheduledCount,
      totalCost,
      upcomingDueCount: upcomingDueList.length,
      overdueCount: overdueList.length,
      upcomingDueList,
      overdueList
    };
  }, [filteredRecords, records]);

  // Export to Excel
  const handleExportExcel = () => {
    if (filteredRecords.length === 0) return;

    const exportRows = filteredRecords.map((r, i) => ({
      'ลำดับ': i + 1,
      'วันที่': r.date,
      'เวลา': r.time || '-',
      'สาขา': r.branch,
      'แผนก': r.department === 'Bar' ? 'บาร์' : r.department === 'Bakery' ? 'ครัว' : 'ส่วนกลาง',
      'ชื่ออุปกรณ์/เครื่องมือ': r.equipmentName,
      'รหัสอุปกรณ์': r.equipmentCode || '-',
      'หมวดหมู่': r.category,
      'ประเภทงาน': MAINTENANCE_TYPE_CONFIG[r.maintenanceType]?.label || r.maintenanceType,
      'สถานะ': STATUS_CONFIG[r.status]?.label || r.status,
      'รายละเอียดการทำงาน': r.details,
      'อะไหล่ที่เปลี่ยน': r.partsReplaced || '-',
      'ค่าใช้จ่าย (บาท)': r.cost || 0,
      'ผู้ดำเนินงาน': r.performedBy === 'Internal' ? 'ทีมงานภายใน' : 'ช่างบริการภายนอก',
      'ชื่อช่าง / บริษัท': r.technicianName || '-',
      'เบอร์ติดต่อ': r.contactNumber || '-',
      'กำหนดรอบถัดไป': r.nextServiceDate || '-',
      'ผู้บันทึก': r.recorderName,
      'หมายเหตุ': r.notes || '-'
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Maintenance');

    const fileName = `CRENN_Maintenance_${selectedBranch}_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`;
    XLSX.writeFile(workbook, fileName);
  };

  // SQL schema definition for user copy-paste
  const sqlSchemaScript = `-- Run this in Supabase SQL Editor to enable Cloud Sync for Maintenance Records:
CREATE TABLE IF NOT EXISTS public.maintenance_records (
    id TEXT PRIMARY KEY,
    date DATE NOT NULL,
    time TEXT,
    branch TEXT NOT NULL DEFAULT 'Rayong',
    department TEXT NOT NULL DEFAULT 'Bar',
    equipment_name TEXT NOT NULL,
    equipment_code TEXT,
    category TEXT NOT NULL DEFAULT 'General',
    maintenance_type TEXT NOT NULL DEFAULT 'Preventive',
    status TEXT NOT NULL DEFAULT 'Completed',
    details TEXT NOT NULL,
    parts_replaced TEXT,
    cost NUMERIC DEFAULT 0,
    performed_by TEXT DEFAULT 'Internal',
    technician_name TEXT,
    contact_number TEXT,
    next_service_date DATE,
    image_url TEXT,
    image_urls JSONB DEFAULT '[]'::jsonb,
    recorder_name TEXT,
    notes TEXT,
    timestamp TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE public.maintenance_records ENABLE ROW LEVEL SECURITY;

-- Allow public access for anon key
CREATE POLICY "Allow public all access on maintenance_records" 
ON public.maintenance_records 
FOR ALL 
USING (true) 
WITH CHECK (true);`;

  const copySqlToClipboard = () => {
    navigator.clipboard.writeText(sqlSchemaScript);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div className="min-h-screen bg-[#F4F8F7] text-slate-800 pb-28 font-sans">
      <div ref={exportAreaRef} className="w-full max-w-md md:max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-6 lg:px-8 pt-5 space-y-4">
        
        {/* ── 1. HEADER CARD (Matches DailyBakeryRecord Layout, Design & Typography) ── */}
        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 shadow-[0_2px_8px_rgba(90,138,136,0.08)]">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 w-full">
            
            {/* LEFT: Back Button + Title Block */}
            <div className="flex items-start sm:items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={onBack}
                title="ย้อนกลับ"
                className="w-[38px] h-[38px] md:w-[32px] md:h-[32px] rounded-[8px] bg-white border border-[#D4E4E3] flex items-center justify-center text-[#5A8A88] hover:bg-[#E8F3F2] transition-colors cursor-pointer shrink-0 shadow-2xs"
              >
                <ChevronLeft size={16} strokeWidth={2} />
              </button>

              <div className="w-9 h-9 rounded-[10px] bg-[#E8F3F2] flex items-center justify-center text-[#5A8A88] border border-[#D4E4E3]/50 shadow-xs shrink-0">
                <Wrench size={18} />
              </div>

              <div className="flex flex-col min-w-0">
                <div className="flex items-center flex-wrap gap-1.5">
                  <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-snug">
                    รายงานการบำรุงรักษาเครื่องมือและอุปกรณ์
                  </h1>
                  <span className="text-[10px] md:text-[11px] font-[600] text-[#5A8A88] bg-[#E8F3F2] px-[7px] py-[2px] rounded-[5px] border border-[#D4E4E3] whitespace-nowrap">
                    สาขา {selectedBranch === 'All' ? 'ทุกสาขา' : selectedBranch}
                  </span>
                </div>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 leading-relaxed">
                  บันทึกประวัติการตรวจเช็ค, ซ่อมแซม, PM และเปลี่ยนอะไหล่เครื่องมือในร้าน
                </p>
              </div>
            </div>

            {/* RIGHT: Action Buttons (Matches DailyBakeryRecord Layout & Function) */}
            <div className="flex items-center gap-1.5 self-start md:self-auto shrink-0 flex-wrap w-full md:w-auto" data-export-ignore="true">
              {/* Refresh Button */}
              <button
                type="button"
                onClick={fetchRecords}
                disabled={loading}
                className="w-[38px] h-[38px] md:w-[32px] md:h-[32px] rounded-[8px] bg-white border border-[#D4E4E3] hover:bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0 disabled:opacity-50"
                title="รีเฟรชข้อมูลล่าสุด"
              >
                <RefreshCw size={13} className={loading ? 'animate-spin text-[#5A8A88]' : ''} />
              </button>

              {/* Export Dropdown (Matches DailyBakeryRecord) */}
              <div className="relative" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsExportOpen(!isExportOpen)}
                  disabled={filteredRecords.length === 0}
                  className="flex items-center gap-1 bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] text-[#2D4A49] text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
                  title="ส่งออกข้อมูล (Excel, รูปภาพ .png, PDF / พิมพ์)"
                >
                  <Download size={13} className="text-[#5A8A88]" />
                  <span>ส่งออก</span>
                  <ChevronDown size={11} className={`text-[#5A8A88] transition-transform duration-150 ${isExportOpen ? 'rotate-180' : ''}`} />
                </button>

                {isExportOpen && (
                  <div className="absolute right-0 mt-1.5 w-44 md:w-40 bg-white rounded-xl shadow-lg border border-[#D4E4E3] py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                    <button
                      type="button"
                      onClick={() => {
                        setIsExportOpen(false);
                        handleExportExcel();
                      }}
                      className="w-full px-3 py-2 text-left text-[10px] md:text-[11px] font-medium text-[#2D4A49] hover:bg-[#E8F3F2] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Download size={13} className="text-[#5A8A88]" />
                      <span>Excel (.xlsx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsExportOpen(false);
                        exportElementToPng({
                          targetRef: exportAreaRef,
                          fileName: `CRENN_Maintenance_${selectedBranch}_${format(new Date(), 'yyyyMMdd_HHmm')}`,
                          backgroundColor: '#F4F8F7',
                        });
                      }}
                      className="w-full px-3 py-2 text-left text-[10px] md:text-[11px] font-medium text-[#2D4A49] hover:bg-[#E8F3F2] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <ImageIcon size={13} className="text-[#5A8A88]" />
                      <span>รูปภาพ (.png)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsExportOpen(false);
                        window.print();
                      }}
                      className="w-full px-3 py-2 text-left text-[10px] md:text-[11px] font-medium text-[#2D4A49] hover:bg-[#E8F3F2] flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <Printer size={13} className="text-[#5A8A88]" />
                      <span>PDF / พิมพ์</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Add Record (Primary Button) */}
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={openNewForm}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 text-white text-[12px] md:text-[11px] font-[600] rounded-[8px] px-3.5 min-h-[44px] md:min-h-0 md:h-[32px] bg-[#2D4A49] hover:bg-[#203635] transition-colors shadow-xs cursor-pointer whitespace-nowrap"
                >
                  <Plus size={14} />
                  <span>บันทึกซ่อมบำรุง</span>
                </button>
              )}
            </div>

          </div>
        </div>

        {/* ── 2. UPCOMING / OVERDUE ALERT BANNER ── */}
        {(stats.overdueCount > 0 || stats.upcomingDueCount > 0) && (
          <div className="bg-white border border-[#D4E4E3] rounded-xl p-3.5 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={18} />
              </span>
              <div>
                <p className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                  การแจ้งเตือนรอบการบำรุงรักษาอุปกรณ์ (Maintenance Schedule)
                </p>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                  {stats.overdueCount > 0 && (
                    <span className="text-rose-600 font-semibold mr-2">
                      ⚠️ เกินกำหนดซ่อมบำรุง {stats.overdueCount} รายการ
                    </span>
                  )}
                  {stats.upcomingDueCount > 0 && (
                    <span className="text-amber-700">
                      ⏰ ครบกำหนดใน 30 วันข้างหน้า {stats.upcomingDueCount} รายการ
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-end sm:self-center">
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('Pending');
                  setDateFilter('All');
                }}
                className="text-[10px] md:text-[11px] font-bold text-[#5A8A88] hover:text-[#2D4A49] underline cursor-pointer whitespace-nowrap"
              >
                ดูรายการค้าง
              </button>
            </div>
          </div>
        )}

        {/* ── 3. KPI OVERVIEW CARDS ── */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
          {/* Card 1: Total */}
          <div className="bg-white rounded-xl p-3.5 border border-[#D4E4E3] shadow-2xs">
            <div className="flex items-center justify-between text-[#6B8F8E]">
              <span className="text-[10px] md:text-[11px] font-semibold">งานซ่อมบำรุงทั้งหมด</span>
              <Wrench size={15} className="text-[#5A8A88]" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-[#2D4A49] leading-none tabular-nums">
                {stats.totalCount}
              </span>
              <span className="text-[9.5px] md:text-[10.5px] text-slate-400">ครั้ง</span>
            </div>
          </div>

          {/* Card 2: Completed */}
          <div className="bg-white rounded-xl p-3.5 border border-[#D4E4E3] shadow-2xs">
            <div className="flex items-center justify-between text-[#6B8F8E]">
              <span className="text-[10px] md:text-[11px] font-semibold">เสร็จสิ้นเรียบร้อย</span>
              <CheckCircle2 size={15} className="text-emerald-500" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-emerald-600 leading-none tabular-nums">
                {stats.completedCount}
              </span>
              <span className="text-[9.5px] md:text-[10.5px] text-slate-400">รายการ</span>
            </div>
          </div>

          {/* Card 3: Pending */}
          <div className="bg-white rounded-xl p-3.5 border border-[#D4E4E3] shadow-2xs">
            <div className="flex items-center justify-between text-[#6B8F8E]">
              <span className="text-[10px] md:text-[11px] font-semibold">รอดำเนินการ / อะไหล่</span>
              <Clock size={15} className="text-amber-500" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-amber-600 leading-none tabular-nums">
                {stats.pendingCount}
              </span>
              <span className="text-[9.5px] md:text-[10.5px] text-slate-400">รายการ</span>
            </div>
          </div>

          {/* Card 4: Total Expense */}
          <div className="bg-white rounded-xl p-3.5 border border-[#D4E4E3] shadow-2xs">
            <div className="flex items-center justify-between text-[#6B8F8E]">
              <span className="text-[10px] md:text-[11px] font-semibold">รวมค่าใช้จ่ายรอบนี้</span>
              <DollarSign size={15} className="text-[#5A8A88]" />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-xl sm:text-2xl font-black text-[#2D4A49] leading-none tabular-nums">
                ฿{stats.totalCost.toLocaleString('th-TH')}
              </span>
              <span className="text-[9.5px] md:text-[10.5px] text-slate-400">บาท</span>
            </div>
          </div>
        </div>

        {/* ── 4. FILTER CONTROLS BAR ── */}
        <div className="bg-white rounded-xl p-3 sm:p-4 border border-[#D4E4E3] shadow-2xs space-y-3">
          
          {/* Top Filter Row: Search & Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5">
            
            {/* Search Box */}
            <div className="lg:col-span-4 relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B8F8E]" />
              <input
                type="text"
                placeholder="ค้นหาชื่ออุปกรณ์, รหัส, ช่าง, รายละเอียด..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="w-full h-[38px] md:h-[32px] pl-9 pr-8 py-1 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] hover:text-[#2D4A49]"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {/* Branch Selector */}
            <div className="lg:col-span-2">
              <select
                value={selectedBranch}
                onChange={e => setSelectedBranch(e.target.value as any)}
                className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] font-medium focus:outline-none focus:border-[#5A8A88] cursor-pointer"
              >
                <option value="All">ทุกสาขา (All Branches)</option>
                <option value="Rayong">สาขา Rayong</option>
                <option value="Bangkok">สาขา Bangkok</option>
              </select>
            </div>

            {/* Department Filter */}
            <div className="lg:col-span-2">
              <select
                value={departmentFilter}
                onChange={e => setDepartmentFilter(e.target.value as any)}
                className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] font-medium focus:outline-none focus:border-[#5A8A88] cursor-pointer"
              >
                <option value="All">ทุกแผนก (All Depts)</option>
                <option value="Bar">☕ บาร์ (Bar)</option>
                <option value="Bakery">🍳 ครัว (Bakery)</option>
                <option value="General">🏢 ส่วนกลาง / อาคาร (Facility)</option>
              </select>
            </div>

            {/* Maintenance Type Filter */}
            <div className="lg:col-span-2">
              <select
                value={typeFilter}
                onChange={e => setTypeFilter(e.target.value as any)}
                className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] font-medium focus:outline-none focus:border-[#5A8A88] cursor-pointer"
              >
                <option value="All">ทุกประเภทงาน (All Types)</option>
                <option value="Preventive">PM บำรุงรักษาเชิงป้องกัน</option>
                <option value="Repair">ซ่อมแซมแก้ไข</option>
                <option value="Inspection">ตรวจเช็คสภาพ</option>
                <option value="Calibration">ปรับเทียบ / ตั้งค่า</option>
                <option value="PartReplacement">เปลี่ยนอะไหล่ตามรอบ</option>
              </select>
            </div>

            {/* Status Filter */}
            <div className="lg:col-span-2">
              <select
                value={statusFilter}
                onChange={e => setStatusFilter(e.target.value as any)}
                className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] font-medium focus:outline-none focus:border-[#5A8A88] cursor-pointer"
              >
                <option value="All">ทุกสถานะ (All Status)</option>
                <option value="Completed">เสร็จสิ้นเรียบร้อย</option>
                <option value="Pending">รอดำเนินการ / อะไหล่</option>
                <option value="Scheduled">มีนัดหมายล่วงหน้า</option>
              </select>
            </div>

          </div>

          {/* Quick Date Range Buttons */}
          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-[#F0F5F4] text-[10px] md:text-[11px]">
            <span className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E]">ช่วงเวลา:</span>
            <div className="inline-flex flex-wrap items-center gap-0.5 bg-[#F0F5F4] p-0.5 rounded-[8px] border border-[#D4E4E3] max-w-full">
              {[
                { id: 'All', label: 'ทั้งหมด' },
                { id: 'Today', label: 'วันนี้' },
                { id: '7Days', label: '7 วันล่าสุด' },
                { id: 'ThisMonth', label: 'เดือนนี้' },
                { id: 'Custom', label: 'กำหนดเอง' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setDateFilter(tab.id as any)}
                  className={`px-2.5 min-h-[34px] md:min-h-0 md:py-1 rounded-[6px] text-[10px] md:text-[11px] font-[600] transition-colors cursor-pointer whitespace-nowrap ${
                    dateFilter === tab.id
                      ? 'bg-[#5A8A88] text-white shadow-xs'
                      : 'text-[#2D4A49] hover:bg-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {dateFilter === 'Custom' && (
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto">
                <input
                  type="date"
                  value={customStartDate}
                  max={customEndDate || undefined}
                  onChange={e => {
                    const next = normalizeDateRange(e.target.value, customEndDate, 'start');
                    setCustomStartDate(next.startDate);
                    setCustomEndDate(next.endDate);
                  }}
                  className="flex-1 sm:flex-initial h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] tabular-nums"
                />
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">-</span>
                <input
                  type="date"
                  value={customEndDate}
                  min={customStartDate || undefined}
                  onChange={e => {
                    const next = normalizeDateRange(customStartDate, e.target.value, 'end');
                    setCustomStartDate(next.startDate);
                    setCustomEndDate(next.endDate);
                  }}
                  className="flex-1 sm:flex-initial h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] tabular-nums"
                />
              </div>
            )}

            {(searchQuery || selectedBranch !== currentBranch || departmentFilter !== 'All' || typeFilter !== 'All' || statusFilter !== 'All' || dateFilter !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedBranch(currentBranch);
                  setDepartmentFilter('All');
                  setTypeFilter('All');
                  setStatusFilter('All');
                  setDateFilter('All');
                  setCustomStartDate('');
                  setCustomEndDate('');
                }}
                className="text-[10px] md:text-[11px] font-semibold text-rose-500 hover:text-rose-700 ml-auto cursor-pointer"
              >
                ล้างตัวกรองทั้งหมด
              </button>
            )}
          </div>

        </div>

        {/* ── 5. RECORDS TABLE / CARDS ── */}
        <div className="bg-white rounded-xl border border-[#D4E4E3] shadow-2xs overflow-hidden">
          
          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-[#6B8F8E] gap-2">
              <Loader2 size={28} className="animate-spin text-[#5A8A88]" />
              <p className="text-[10px] md:text-[11px]">กำลังโหลดข้อมูลการบำรุงรักษา...</p>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-16 text-center space-y-2 px-4">
              <div className="w-12 h-12 rounded-full bg-[#E8F3F2] text-[#5A8A88] flex items-center justify-center mx-auto">
                <Wrench size={24} />
              </div>
              <p className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">ไม่พบบันทึกการซ่อมบำรุงตามเงื่อนไขที่เลือก</p>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                กดปุ่ม "+ บันทึกซ่อมบำรุง" เพื่อเริ่มต้นบันทึกข้อมูลเครื่องมือหรืออุปกรณ์
              </p>
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={openNewForm}
                  className="mt-3 inline-flex items-center gap-1.5 text-[12px] md:text-[11px] font-[600] text-white bg-[#2D4A49] hover:bg-[#203635] px-3.5 min-h-[44px] md:min-h-0 md:h-[32px] rounded-[8px] shadow-xs cursor-pointer"
                >
                  <Plus size={14} />
                  <span>เพิ่มรายการแรก</span>
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto overscroll-x-none scrollbar-thin">
              <table className="w-full min-w-[920px] text-left border-collapse">
                <thead>
                  <tr className="bg-[#2D4A49] text-white text-[10px] md:text-[11px] font-semibold tracking-wide border-b border-[#1E3A39]">
                    <th className="py-2.5 px-3 w-28 whitespace-nowrap border-r border-[#3D6B69]/70">
                      <div className="flex items-center gap-1">
                        <span>วันที่ / เวลา</span>
                        <span className="text-[9.5px] md:text-[10.5px] text-[#B8D4D2] font-bold" title="เรียงลำดับจากล่าสุดไปหาเก่าที่สุดอัตโนมัติ">↓</span>
                      </div>
                    </th>
                    <th className="py-2.5 px-3 w-24 whitespace-nowrap border-r border-[#3D6B69]/70">สาขา / แผนก</th>
                    <th className="py-2.5 px-3 min-w-[200px] whitespace-nowrap border-r border-[#3D6B69]/70">อุปกรณ์ / รหัสเครื่อง</th>
                    <th className="py-2.5 px-3 w-36 whitespace-nowrap border-r border-[#3D6B69]/70">ประเภทงาน</th>
                    <th className="py-2.5 px-3 min-w-[220px] whitespace-nowrap border-r border-[#3D6B69]/70">รายละเอียดการซ่อมบำรุง</th>
                    <th className="py-2.5 px-3 w-28 text-right whitespace-nowrap border-r border-[#3D6B69]/70">ค่าใช้จ่าย</th>
                    <th className="py-2.5 px-3 w-32 whitespace-nowrap border-r border-[#3D6B69]/70">ผู้ดูแล / ช่าง</th>
                    <th className="py-2.5 px-3 w-28 text-center whitespace-nowrap border-r border-[#3D6B69]/70">สถานะ</th>
                    <th className="py-2.5 px-3 w-24 text-right whitespace-nowrap">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EFEF] text-[9px] md:text-[10px] text-[#2D4A49]">
                  {filteredRecords.map(rec => {
                    const typeCfg = MAINTENANCE_TYPE_CONFIG[rec.maintenanceType] || MAINTENANCE_TYPE_CONFIG.Preventive;
                    const statusCfg = STATUS_CONFIG[rec.status] || STATUS_CONFIG.Completed;
                    const hasPhotos = rec.imageUrls && rec.imageUrls.length > 0;

                    return (
                      <tr 
                        key={rec.id}
                        className="hover:bg-[#F4F9F8] transition-colors"
                      >
                        {/* Date & Time */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <p className="font-bold text-[#2D4A49] text-[9.5px] md:text-[10.5px] leading-tight tabular-nums">{rec.date}</p>
                          <p className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] mt-0.5 tabular-nums">{rec.time || 'ไม่ระบุเวลา'}</p>
                          {rec.nextServiceDate && (
                            <div className="mt-1 flex items-center gap-1 text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-medium tabular-nums" title="รอบถัดไป">
                              <Calendar size={10} />
                              <span>ถัดไป: {rec.nextServiceDate}</span>
                            </div>
                          )}
                        </td>

                        {/* Branch / Department */}
                        <td className="py-2.5 px-3 align-middle whitespace-nowrap">
                          <span className="inline-block text-[9.5px] md:text-[10.5px] font-bold text-[#5A8A88] bg-[#E8F3F2] px-1.5 py-0.5 rounded border border-[#D4E4E3]">
                            {rec.branch}
                          </span>
                          <p className="text-[9.5px] md:text-[10.5px] font-semibold text-slate-600 mt-1 flex items-center gap-1">
                            {rec.department === 'Bar' ? <Coffee size={11} className="text-amber-700" /> : rec.department === 'Bakery' ? <Cake size={11} className="text-rose-600" /> : <Building size={11} className="text-slate-600" />}
                            <span>{rec.department === 'Bar' ? 'บาร์' : rec.department === 'Bakery' ? 'ครัว' : 'ส่วนกลาง'}</span>
                          </p>
                        </td>

                        {/* Equipment Name & Code */}
                        <td className="py-2.5 px-3 align-middle">
                          <p className="font-bold text-[#2D4A49] leading-snug text-[9.5px] md:text-[10.5px]">
                            {rec.equipmentName}
                          </p>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] flex-wrap">
                            {rec.equipmentCode && (
                              <span className="tabular-nums bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-[9.5px] md:text-[10.5px]">
                                {rec.equipmentCode}
                              </span>
                            )}
                            <span className="text-[9.5px] md:text-[10.5px]">{rec.category}</span>
                          </div>
                        </td>

                        {/* Type of Maintenance */}
                        <td className="py-2.5 px-3 align-middle">
                          <span className={`inline-flex items-center gap-1 text-[9.5px] md:text-[10.5px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${typeCfg.bg} ${typeCfg.text} ${typeCfg.border}`}>
                            <span>{typeCfg.label}</span>
                          </span>
                        </td>

                        {/* Details & Parts */}
                        <td className="py-2.5 px-3 align-middle">
                          <p className="text-[#2D4A49] line-clamp-2 leading-relaxed text-[9.5px] md:text-[10.5px]">
                            {rec.details}
                          </p>
                          {rec.partsReplaced && (
                            <p className="text-[9.5px] md:text-[10.5px] text-amber-700 mt-0.5 flex items-center gap-1">
                              <Tag size={10} />
                              <span className="font-semibold">อะไหล่:</span> {rec.partsReplaced}
                            </p>
                          )}
                          {hasPhotos && (
                            <button
                              type="button"
                              onClick={() => setViewingRecord(rec)}
                              className="mt-1 inline-flex items-center gap-1 text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-bold hover:underline cursor-pointer"
                            >
                              <Camera size={11} />
                              <span className="tabular-nums">ดูรูปถ่าย ({rec.imageUrls?.length})</span>
                            </button>
                          )}
                        </td>

                        {/* Cost */}
                        <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap tabular-nums">
                          {rec.cost && rec.cost > 0 ? (
                            <span className="font-bold text-[#2D4A49] text-[9.5px] md:text-[10.5px]">
                              ฿{rec.cost.toLocaleString('th-TH')}
                            </span>
                          ) : (
                            <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">-</span>
                          )}
                        </td>

                        {/* Technician */}
                        <td className="py-2.5 px-3 align-middle">
                          <p className="font-semibold text-[#2D4A49] truncate text-[9.5px] md:text-[10.5px]">
                            {rec.technicianName || (rec.performedBy === 'Internal' ? 'ทีมงานภายใน' : 'ช่างบริการ')}
                          </p>
                          {rec.contactNumber && (
                            <p className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] flex items-center gap-1 mt-0.5 tabular-nums">
                              <Phone size={10} />
                              <span>{rec.contactNumber}</span>
                            </p>
                          )}
                          <p className="text-[9.5px] md:text-[10.5px] text-slate-400 mt-0.5">
                            บันทึกโดย: {rec.recorderName}
                          </p>
                        </td>

                        {/* Status */}
                        <td className="py-2.5 px-3 align-middle text-center whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1 text-[9.5px] md:text-[10.5px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${statusCfg.badgeClass}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dotColor}`} />
                            <span>{statusCfg.label}</span>
                          </span>
                        </td>

                        {/* Actions */}
                        <td className="py-2.5 px-3 align-middle text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingRecord(rec)}
                              className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] inline-flex items-center justify-center text-slate-500 hover:text-[#2D4A49] hover:bg-slate-100 rounded-md transition-colors cursor-pointer"
                              title="ดูรายละเอียดฉบับเต็ม"
                            >
                              <Eye size={13} />
                            </button>

                            {!isReadOnly && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openEditForm(rec)}
                                  className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] inline-flex items-center justify-center text-[#5A8A88] hover:text-[#2D4A49] hover:bg-[#E8F3F2] rounded-md transition-colors cursor-pointer"
                                  title="แก้ไขข้อมูล"
                                >
                                  <Edit3 size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRecordToDelete(rec)}
                                  className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] inline-flex items-center justify-center text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                  title="ลบรายการ"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Table Footer info */}
          <div className="bg-[#F8FAF9] px-4 py-2 border-t border-slate-100 flex items-center justify-between text-[10px] md:text-[11px] text-[#6B8F8E] flex-wrap gap-2 tabular-nums">
            <span>แสดง {filteredRecords.length} จากทั้งหมด {records.length} รายการ</span>
            <span>อัปเดตล่าสุด: {format(lastRefreshed, 'd MMM yyyy HH:mm น.', { locale: th })}</span>
          </div>

        </div>

      </div>

      {/* ── 6. FORM MODAL (ADD / EDIT) ── */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-2xl my-6 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            {/* Modal Header */}
            <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench size={18} className="text-[#8FB3B1]" />
                <h3 className="font-bold text-[14px] md:text-[15px]">
                  {editingRecord ? 'แก้ไขบันทึกการบำรุงรักษา' : 'บันทึกการซ่อมบำรุงรักษาเครื่องมือ / อุปกรณ์'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFormOpen(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body Form */}
            <form ref={mainFormRef} onSubmit={handleSave} onChangeCapture={() => mainFormSave.markDirty()} className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
              
              {formError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[10px] md:text-[11px] flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Quick Preset Selector for New Records */}
              {!editingRecord && (
                <div className="bg-[#F4F8F7] border border-[#D4E4E3] rounded-xl p-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] flex items-center gap-1">
                      <Sparkles size={12} className="text-amber-500" />
                      เลือกอุปกรณ์ด่วน (Quick Preset) หรือพิมพ์เองด้านล่าง:
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pr-1">
                    {PRESET_EQUIPMENT.map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectPreset(preset)}
                        className={`text-[9.5px] md:text-[10.5px] px-2 py-1 rounded-md border text-left transition-colors cursor-pointer ${
                          formData.equipments.some(e => e.equipmentName === preset.name)
                            ? 'bg-[#2D4A49] text-white border-[#2D4A49] font-bold'
                            : 'bg-white hover:bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                        }`}
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Row 1: Date, Time, Branch, Dept */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">วันที่ทำรายการ *</label>
                  <input
                    type="date"
                    required
                    value={formData.date}
                    onChange={e => setFormData({ ...formData, date: e.target.value })}
                    className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">เวลา</label>
                  <input
                    type="time"
                    value={formData.time}
                    onChange={e => setFormData({ ...formData, time: e.target.value })}
                    className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">สาขา *</label>
                  <select
                    value={formData.branch}
                    onChange={e => setFormData({ ...formData, branch: e.target.value as any })}
                    className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] font-medium border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] cursor-pointer"
                  >
                    <option value="Rayong">Rayong</option>
                    <option value="Bangkok">Bangkok</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">แผนก *</label>
                  <select
                    value={formData.department}
                    onChange={e => setFormData({ ...formData, department: e.target.value as any })}
                    className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] font-medium border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88] cursor-pointer"
                  >
                    <option value="Bar">☕ บาร์ (Bar)</option>
                    <option value="Bakery">🍳 ครัว (Bakery)</option>
                    <option value="General">🏢 ส่วนกลาง (Facility)</option>
                  </select>
                </div>
              </div>

              {/* ── PER-EQUIPMENT MAINTENANCE CARDS (Independent Details & Tracking) ── */}
              <div className="space-y-4 pt-1">
                <div className="flex items-center justify-between border-b border-[#D4E4E3] pb-2">
                  <div>
                    <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                      <Wrench size={15} className="text-[#5A8A88]" />
                      <span>รายการเครื่องมือ / อุปกรณ์ ที่ทำการบำรุงรักษา (กรอกข้อมูลแยกแต่ละเครื่อง)</span>
                    </span>
                    <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                      สามารถเพิ่มหลายเครื่องมือในรายงานเดียว โดยข้อมูลการซ่อม ช่าง และค่าใช้จ่ายจะถูกแยกบันทึกอิสระ
                    </p>
                  </div>
                </div>

                {formData.equipments.map((eqItem, eqIdx) => (
                  <div key={eqItem.id || eqIdx} className="bg-white p-3.5 sm:p-4 rounded-2xl border-2 border-[#D4E4E3] shadow-xs space-y-3 relative">
                    {/* Card Header */}
                    <div className="flex items-center justify-between pb-2 border-b border-[#E2ECEB]">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-[#E8F3F2] text-[#2D4A49] font-black text-[10px] md:text-[11px] flex items-center justify-center border border-[#D4E4E3] tabular-nums">
                          {eqIdx + 1}
                        </span>
                        <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                          อุปกรณ์เครื่องที่ <span className="tabular-nums">{eqIdx + 1}</span>
                          {eqItem.equipmentName ? `: ${eqItem.equipmentName}` : ''}
                        </span>
                      </div>
                      
                      <div className="flex items-center gap-1.5">
                        {eqIdx > 0 && (
                          <button
                            type="button"
                            onClick={() => handleCopyFromFirstEquipment(eqIdx)}
                            className="px-2 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] border border-[#D4E4E3] rounded flex items-center gap-1 transition-colors cursor-pointer"
                            title="คัดลอกข้อมูลช่าง ผู้ดำเนินงาน และกำหนดรอบจากเครื่องที่ 1"
                          >
                            <Copy size={11} className="text-[#5A8A88]" />
                            <span>คัดลอกข้อมูลช่างจากเครื่อง 1</span>
                          </button>
                        )}
                        {formData.equipments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveEquipmentRow(eqIdx)}
                            className="text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded text-[9.5px] md:text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors border border-rose-200"
                            title="ลบเครื่องนี้"
                          >
                            <Trash2 size={12} />
                            <span>ลบรายการนี้</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Equipment Name, Code, Category */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-6">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">
                            ชื่อเครื่องมือ / อุปกรณ์ *
                          </label>
                          <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveEquipmentModalIndex(eqIdx);
                                  setManageEquipmentSearch('');
                                  setEditingEquipmentMaster(null);
                                  setShowManageEquipmentModal(true);
                                }}
                                className="px-1.5 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] border border-[#D4E4E3] rounded flex items-center gap-0.5 transition-colors cursor-pointer"
                                title="แก้ไขชื่อเดิม"
                              >
                                <Edit3 size={10} className="text-[#5A8A88]" />
                                <span>แก้ไขชื่อเดิม</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveEquipmentModalIndex(eqIdx);
                                  setNewEquipment({ name: '', code: '', category: eqItem.category || 'Coffee Machine', department: eqItem.department || formData.department || 'Bar' });
                                  setShowAddEquipmentModal(true);
                                }}
                                className="px-1.5 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded flex items-center gap-0.5 transition-colors cursor-pointer"
                                title="สร้างชื่อใหม่"
                              >
                                <Plus size={10} />
                                <span>สร้างใหม่</span>
                              </button>
                            </div>
                          </div>
                          <select
                            required
                            value={eqItem.equipmentName}
                            onChange={e => {
                              const val = e.target.value;
                              if (val === '__CREATE_NEW_EQUIPMENT__') {
                                setActiveEquipmentModalIndex(eqIdx);
                                setNewEquipment({ name: '', code: '', category: eqItem.category || 'Coffee Machine', department: eqItem.department || formData.department || 'Bar' });
                                setShowAddEquipmentModal(true);
                                return;
                              }
                              handleEquipmentChange(eqIdx, 'equipmentName', val);
                            }}
                            className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] focus:outline-none focus:border-[#5A8A88] bg-white text-[#2D4A49] font-medium cursor-pointer"
                          >
                            <option value="">-- เลือกชื่อเครื่องมือ / อุปกรณ์ --</option>
                            {eqItem.equipmentName && 
                              !hiddenEquipmentSet.has(eqItem.equipmentName.trim()) &&
                              !equipmentMasters.some(m => m.name === eqItem.equipmentName && m.branch === formData.branch) &&
                              !PRESET_EQUIPMENT.some(p => p.name === eqItem.equipmentName) && (
                                <optgroup label="📌 รายการปัจจุบัน">
                                  <option value={eqItem.equipmentName}>{eqItem.equipmentName}</option>
                                </optgroup>
                            )}
                            {equipmentMasters.filter(m => m.branch === formData.branch && !hiddenEquipmentSet.has(m.name.trim())).length > 0 && (
                              <optgroup label={`⭐ อุปกรณ์เพิ่มพิเศษ (สาขา ${formData.branch})`}>
                                {equipmentMasters
                                  .filter(m => m.branch === formData.branch && !hiddenEquipmentSet.has(m.name.trim()))
                                  .map(m => (
                                    <option key={m.id} value={m.name}>{m.name} {m.code ? `[${m.code}]` : ''}</option>
                                  ))}
                              </optgroup>
                            )}
                            {branchHistoricalEquipments.filter(name => 
                              name !== eqItem.equipmentName &&
                              !hiddenEquipmentSet.has(name.trim()) &&
                              !equipmentMasters.some(m => m.name === name && m.branch === formData.branch) &&
                              !PRESET_EQUIPMENT.some(p => p.name === name)
                            ).length > 0 && (
                              <optgroup label="📋 อุปกรณ์จากประวัติการบันทึก">
                                {branchHistoricalEquipments
                                  .filter(name => 
                                    name !== eqItem.equipmentName &&
                                    !hiddenEquipmentSet.has(name.trim()) &&
                                    !equipmentMasters.some(m => m.name === name && m.branch === formData.branch) &&
                                    !PRESET_EQUIPMENT.some(p => p.name === name)
                                  )
                                  .map((name, idx) => (
                                    <option key={`hist-${idx}`} value={name}>{name}</option>
                                  ))}
                              </optgroup>
                            )}
                            {PRESET_EQUIPMENT.filter(p =>
                              p.department === 'Bar' &&
                              !hiddenEquipmentSet.has(p.name.trim()) &&
                              !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                            ).length > 0 && (
                              <optgroup label="☕ อุปกรณ์โซนบาร์ (Bar)">
                                {PRESET_EQUIPMENT.filter(p =>
                                  p.department === 'Bar' &&
                                  !hiddenEquipmentSet.has(p.name.trim()) &&
                                  !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                                ).map((p, idx) => (
                                  <option key={`bar-${idx}`} value={p.name}>{p.name}</option>
                                ))}
                              </optgroup>
                            )}
                            {PRESET_EQUIPMENT.filter(p =>
                              p.department === 'Bakery' &&
                              !hiddenEquipmentSet.has(p.name.trim()) &&
                              !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                            ).length > 0 && (
                              <optgroup label="🍳 อุปกรณ์โซนครัว (Bakery)">
                                {PRESET_EQUIPMENT.filter(p =>
                                  p.department === 'Bakery' &&
                                  !hiddenEquipmentSet.has(p.name.trim()) &&
                                  !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                                ).map((p, idx) => (
                                  <option key={`bakery-${idx}`} value={p.name}>{p.name}</option>
                                ))}
                              </optgroup>
                            )}
                            {PRESET_EQUIPMENT.filter(p =>
                              p.department === 'General' &&
                              !hiddenEquipmentSet.has(p.name.trim()) &&
                              !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                            ).length > 0 && (
                              <optgroup label="🏢 อุปกรณ์ส่วนกลาง / อาคาร (Facility)">
                                {PRESET_EQUIPMENT.filter(p =>
                                  p.department === 'General' &&
                                  !hiddenEquipmentSet.has(p.name.trim()) &&
                                  !equipmentMasters.some(m => m.branch === formData.branch && m.name.trim() === p.name.trim())
                                ).map((p, idx) => (
                                  <option key={`gen-${idx}`} value={p.name}>{p.name}</option>
                                ))}
                              </optgroup>
                            )}
                            <option value="__CREATE_NEW_EQUIPMENT__">➕ สร้างชื่อเครื่องมือ / อุปกรณ์ใหม่...</option>
                          </select>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                          รหัสเครื่อง / Serial
                        </label>
                        <input
                          type="text"
                          placeholder="เช่น BAR-ESP-01"
                          value={eqItem.equipmentCode}
                          onChange={e => handleEquipmentChange(eqIdx, 'equipmentCode', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white tabular-nums"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">
                            หมวดหมู่
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveCategoryModalIndex(eqIdx);
                              setNewCategoryName('');
                              setShowAddCategoryModal(true);
                            }}
                            className="px-1.5 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded cursor-pointer"
                            title="สร้างหมวดหมู่ใหม่"
                          >
                            + หมวดหมู่
                          </button>
                        </div>
                        <select
                          value={eqItem.category}
                          onChange={e => {
                            const val = e.target.value;
                            if (val === '__CREATE_NEW_CATEGORY__') {
                              setActiveCategoryModalIndex(eqIdx);
                              setNewCategoryName('');
                              setShowAddCategoryModal(true);
                              return;
                            }
                            handleEquipmentChange(eqIdx, 'category', val);
                          }}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] focus:outline-none focus:border-[#5A8A88] bg-white text-[#2D4A49] font-medium cursor-pointer"
                        >
                          <option value="">-- เลือกหมวดหมู่ --</option>
                          {eqItem.category &&
                            !categoryMasters.some(c => c.name === eqItem.category && c.branch === formData.branch) &&
                            !DEFAULT_CATEGORIES.includes(eqItem.category) && (
                              <optgroup label="📌 หมวดหมู่ปัจจุบัน">
                                <option value={eqItem.category}>{eqItem.category}</option>
                              </optgroup>
                          )}
                          {categoryMasters.filter(c => c.branch === formData.branch).length > 0 && (
                            <optgroup label={`⭐ หมวดหมู่พิเศษ (สาขา ${formData.branch})`}>
                              {categoryMasters.filter(c => c.branch === formData.branch).map(c => (
                                <option key={c.id} value={c.name}>{c.name}</option>
                              ))}
                            </optgroup>
                          )}
                          <optgroup label="📋 หมวดหมู่มาตรฐาน">
                            {DEFAULT_CATEGORIES.map((cat, idx) => (
                              <option key={idx} value={cat}>{cat}</option>
                            ))}
                          </optgroup>
                          <option value="__CREATE_NEW_CATEGORY__">➕ + สร้างหมวดหมู่ใหม่...</option>
                        </select>
                      </div>
                    </div>

                    {/* Maintenance Type & Status */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                          ประเภทการบำรุงรักษา *
                        </label>
                        <select
                          value={eqItem.maintenanceType || 'Preventive'}
                          onChange={e => handleEquipmentChange(eqIdx, 'maintenanceType', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white cursor-pointer"
                        >
                          <option value="Preventive">PM บำรุงรักษาเชิงป้องกัน (Preventive)</option>
                          <option value="Repair">ซ่อมแซมแก้ไขเมื่อชำรุด (Corrective Repair)</option>
                          <option value="Inspection">ตรวจเช็คสภาพประจำรอบ (Routine Inspection)</option>
                          <option value="Calibration">ปรับเทียบมาตรฐาน / ตั้งค่า (Calibration)</option>
                          <option value="PartReplacement">เปลี่ยนอะไหล่ตามรอบ (Part Replacement)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                          สถานะการทำงาน *
                        </label>
                        <select
                          value={eqItem.status || 'Completed'}
                          onChange={e => handleEquipmentChange(eqIdx, 'status', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white cursor-pointer"
                        >
                          <option value="Completed">เสร็จสิ้นเรียบร้อย (Completed)</option>
                          <option value="Pending">รอดำเนินการ / รออะไหล่ (Pending)</option>
                          <option value="Scheduled">มีนัดหมายล่วงหน้า (Scheduled)</option>
                        </select>
                      </div>
                    </div>

                    {/* Work Details */}
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                        รายละเอียดการบำรุงรักษา / อาการที่พบและวิธีแก้ไข (เครื่องนี้) *
                      </label>
                      <textarea
                        required
                        rows={2}
                        placeholder="เช่น ล้างแอร์ เช็คแรงดันน้ำยา, ล้างฟิลเตอร์คอยล์เย็น, ตรวจสอบกระแสไฟฟ้า..."
                        value={eqItem.details || ''}
                        onChange={e => handleEquipmentChange(eqIdx, 'details', e.target.value)}
                        className="w-full py-2 px-2.5 text-[11px] md:text-[12px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white"
                      />
                    </div>

                    {/* Services / Parts Replaced & Dynamic Costs */}
                    <div className="space-y-2 bg-[#F9FBFA] p-2.5 rounded-xl border border-[#D4E4E3]">
                      <div className="flex items-center justify-between border-b border-[#E2ECEB] pb-1">
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] flex items-center gap-1">
                          <Tag size={13} className="text-[#5A8A88]" />
                          <span>การบริการ/อะไหล่ หรือชิ้นส่วนที่เปลี่ยน (และค่าใช้จ่ายของเครื่องนี้)</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleAddPartRow(eqIdx)}
                          className="px-2 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded flex items-center gap-1 transition-colors shadow-2xs cursor-pointer shrink-0"
                        >
                          <Plus size={11} />
                          <span>+ เพิ่มรายการ</span>
                        </button>
                      </div>

                      {(eqItem.partsItems || []).map((partItem, partIdx) => (
                        <div key={partItem.id || partIdx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                          <div className="sm:col-span-7">
                            <label className="block text-[9.5px] md:text-[10.5px] font-semibold text-[#6B8F8E] mb-0.5 tabular-nums">
                              รายการที่ {partIdx + 1}: รายละเอียดบริการ / อะไหล่
                            </label>
                            <input
                              type="text"
                              placeholder="เช่น ค่าซ่อมเชื่อมแผงรังผึ้งรั่ว, เติมน้ำยาแอร์..."
                              value={partItem.name}
                              onChange={e => handlePartChange(eqIdx, partIdx, 'name', e.target.value)}
                              className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white"
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <label className="block text-[9.5px] md:text-[10.5px] font-semibold text-[#6B8F8E] mb-0.5">
                              ค่าใช้จ่าย (บาท)
                            </label>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="0.00"
                              value={partItem.cost}
                              onChange={e => handlePartChange(eqIdx, partIdx, 'cost', e.target.value === '' ? '' : parseFloat(e.target.value))}
                              className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-1 flex items-end justify-center pt-1 sm:pt-4">
                            {(eqItem.partsItems || []).length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleRemovePartRow(eqIdx, partIdx)}
                                className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                title="ลบรายการนี้"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}

                      <div className="flex items-center justify-between pt-1 border-t border-[#E2ECEB]">
                        <span className="font-semibold text-[#5A8A88] text-[10px] md:text-[11px]">
                          รวมค่าใช้จ่ายเครื่องนี้:
                        </span>
                        <span className="text-[11px] md:text-[12px] font-black text-[#2D4A49] tabular-nums">
                          ฿ {computeEquipmentCost(eqItem).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท
                        </span>
                      </div>
                    </div>

                    {/* Performed By, Tech Name, Contact */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">ผู้ดำเนินงาน</label>
                        <select
                          value={eqItem.performedBy || 'Internal'}
                          onChange={e => handleEquipmentChange(eqIdx, 'performedBy', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white cursor-pointer"
                        >
                          <option value="Internal">ทีมงานภายในร้าน (Internal)</option>
                          <option value="Vendor">ช่างผู้ให้บริการภายนอก (Vendor)</option>
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] md:text-[11px] font-bold text-[#2D4A49]">
                            ชื่อช่าง / บริษัทบริการ
                          </label>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveVendorModalIndex(eqIdx);
                              setNewVendor({ name: '', serviceDetails: '', phone: '' });
                              setShowAddVendorModal(true);
                            }}
                            className="px-1.5 py-0.5 text-[9.5px] md:text-[10.5px] font-bold text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded flex items-center gap-0.5 transition-colors shadow-2xs cursor-pointer"
                            title="สร้างชื่อช่าง / บริษัทบริการใหม่ของสาขานี้"
                          >
                            <Plus size={10} />
                            <span>สร้างใหม่</span>
                          </button>
                        </div>
                        <select
                          value={eqItem.technicianName || ''}
                          onChange={e => {
                            const val = e.target.value;
                            if (val === '__CREATE_NEW_VENDOR__') {
                              setActiveVendorModalIndex(eqIdx);
                              setNewVendor({ name: '', serviceDetails: '', phone: '' });
                              setShowAddVendorModal(true);
                              return;
                            }

                            const vendorObj = vendorMasters.find(v => v.name === val && (v.branch === formData.branch || !v.branch)) ||
                              DEFAULT_VENDORS.find(v => v.name === val && (v.branch === formData.branch || !v.branch));

                            if (vendorObj) {
                              handleEquipmentChange(eqIdx, 'performedBy', vendorObj.name.includes('ทีมงานภายใน') ? 'Internal' : 'Vendor');
                              handleEquipmentChange(eqIdx, 'technicianName', vendorObj.name);
                              handleEquipmentChange(eqIdx, 'contactNumber', vendorObj.phone || '-');
                            } else {
                              handleEquipmentChange(eqIdx, 'technicianName', val);
                              handleEquipmentChange(eqIdx, 'contactNumber', '-');
                            }
                          }}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] focus:outline-none focus:border-[#5A8A88] bg-white text-[#2D4A49] font-medium cursor-pointer"
                        >
                          <option value="">-- เลือกชื่อช่าง / บริษัทบริการ --</option>
                          {eqItem.technicianName &&
                            !vendorMasters.some(v => v.name === eqItem.technicianName && (v.branch === formData.branch || !v.branch)) &&
                            !DEFAULT_VENDORS.some(v => v.name === eqItem.technicianName) && (
                              <optgroup label="📌 รายชื่อช่างปัจจุบัน">
                                <option value={eqItem.technicianName}>{eqItem.technicianName}</option>
                              </optgroup>
                          )}
                          <optgroup label={`🔧 รายชื่อช่าง/บริษัท (สาขา ${formData.branch})`}>
                            {vendorMasters
                              .filter(v => v.branch === formData.branch || !v.branch)
                              .map(v => (
                                <option key={v.id} value={v.name}>
                                  {v.name} {v.serviceDetails ? `(${v.serviceDetails})` : ''}
                                </option>
                              ))}
                          </optgroup>
                          <option value="__CREATE_NEW_VENDOR__">➕ + สร้างชื่อช่าง / บริษัทบริการใหม่...</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                          เบอร์ติดต่อช่าง
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={eqItem.contactNumber || '-'}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] bg-[#F4F8F7] border border-[#D4E4E3] rounded-[8px] text-slate-700 font-semibold focus:outline-none cursor-not-allowed select-none tabular-nums"
                          title="ข้อมูลเบอร์ติดต่อจะขึ้นให้อัตโนมัติตามช่างที่เลือก"
                        />
                      </div>
                    </div>

                    {/* Next Due Date & Notes */}
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-5">
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                          วันที่กำหนดบำรุงรักษาครั้งถัดไป (เครื่องนี้)
                        </label>
                        <input
                          type="date"
                          value={eqItem.nextServiceDate || ''}
                          onChange={e => handleEquipmentChange(eqIdx, 'nextServiceDate', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white tabular-nums"
                        />
                      </div>
                      <div className="sm:col-span-7">
                        <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">หมายเหตุเพิ่มเติม</label>
                        <input
                          type="text"
                          placeholder="เช่น นัดตรวจเช็ครอบถัดไปอีก 3 เดือน"
                          value={eqItem.notes || ''}
                          onChange={e => handleEquipmentChange(eqIdx, 'notes', e.target.value)}
                          className="w-full h-[38px] md:h-[32px] py-1 px-2.5 text-[10px] md:text-[11px] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] bg-white"
                        />
                      </div>
                    </div>

                    {/* Photos for this Equipment */}
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1">
                        รูปถ่ายก่อน-หลังการซ่อม / ใบเสร็จ (เครื่องนี้)
                      </label>
                      <div className="flex items-center gap-2 flex-wrap mb-1.5">
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          id={`equip-file-input-${eqIdx}`}
                          onChange={e => handleImageUploadForEquipment(eqIdx, e)}
                          className="hidden"
                        />
                        <label
                          htmlFor={`equip-file-input-${eqIdx}`}
                          className="h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-bold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] px-3 rounded-[8px] border border-[#D4E4E3] flex items-center gap-1.5 cursor-pointer shadow-2xs"
                        >
                          <Camera size={14} className="text-[#5A8A88]" />
                          <span>แนบรูปภาพ / ถ่ายภาพ</span>
                        </label>
                        <span className="text-[9.5px] md:text-[10.5px] text-slate-400">
                          แนบได้หลายภาพสำหรับเครื่องนี้
                        </span>
                      </div>

                      {(eqItem.imageUrls || []).length > 0 && (
                        <div className="flex items-center gap-2 flex-wrap p-2 bg-[#F4F8F7] rounded-xl border border-[#D4E4E3]">
                          {(eqItem.imageUrls || []).map((url, imgIdx) => (
                            <div key={imgIdx} className="relative group w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shadow-2xs">
                              <img src={url} alt="preview" className="w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={() => removeEquipmentImage(eqIdx, imgIdx)}
                                className="absolute top-0.5 right-0.5 w-4 h-4 bg-rose-500 text-white rounded-full flex items-center justify-center opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {/* Button to add another equipment */}
                <button
                  type="button"
                  onClick={handleAddEquipmentRow}
                  className="w-full py-2.5 border-2 border-dashed border-[#5A8A88] hover:border-[#476E6C] bg-[#F4F8F7] hover:bg-[#E8F3F2] text-[#2D4A49] font-bold text-[10px] md:text-[11px] rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-2xs"
                >
                  <Plus size={15} className="text-[#5A8A88]" />
                  <span>+ เพิ่มเครื่องมือ / อุปกรณ์ อีก 1 เครื่อง (กรอกข้อมูลและบันทึกแยกรายการในรายงานเดียว)</span>
                </button>

                {/* Summary Footer */}
                <div className="bg-[#E8F3F2] p-3 rounded-2xl border border-[#D4E4E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] md:text-[11px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-[#2D4A49]">สรุปรายงานรอบนี้:</span>
                    <span className="bg-white px-2 py-0.5 rounded-md font-extrabold text-[#5A8A88] border border-[#D4E4E3] tabular-nums">
                      {formData.equipments.length} เครื่องมือ/อุปกรณ์
                    </span>
                    <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                      (ระบบจะแยกบันทึกเป็น {formData.equipments.length} รายการอิสระในฐานข้อมูลและหน้า Dashboard)
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    <span className="font-bold text-[#2D4A49]">รวมค่าใช้จ่ายทั้งหมด:</span>
                    <span className="text-[14px] md:text-[15px] font-black text-[#2D4A49] tabular-nums">
                      ฿ {computedTotalCost.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} บาท
                    </span>
                  </div>
                </div>
              </div>

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-3.5 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white hover:bg-[#F0F5F4] rounded-[8px] border border-[#D4E4E3] cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={mainFormSave.isSaving}
                  isDirty={mainFormSave.isDirty}
                  justSaved={mainFormSave.justSaved}
                  onClick={() => mainFormRef.current?.requestSubmit()}
                />
              </div>

            </form>

          </div>
        </div>
      )}

      {/* ── 7. VIEW DETAIL MODAL ── */}
      {viewingRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-xl my-6 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wrench size={17} className="text-[#8FB3B1]" />
                <h3 className="font-bold text-[14px] md:text-[15px]">รายละเอียดการบำรุงรักษา</h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingRecord(null)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto text-[11px] md:text-[12px]">
              
              {/* Header Box */}
              <div className="bg-[#F4F8F7] rounded-xl p-3.5 border border-[#D4E4E3]">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[9.5px] md:text-[10.5px] font-bold text-[#5A8A88] bg-[#E8F3F2] px-1.5 py-0.5 rounded border border-[#D4E4E3] mr-1.5">
                      สาขา {viewingRecord.branch}
                    </span>
                    <span className="text-[10px] md:text-[11px] font-semibold text-[#6B8F8E]">
                      แผนก: {viewingRecord.department === 'Bar' ? 'บาร์' : viewingRecord.department === 'Bakery' ? 'ครัว' : 'ส่วนกลาง'}
                    </span>
                    <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] mt-1">
                      {viewingRecord.equipmentName}
                    </h2>
                    {viewingRecord.equipmentCode && (
                      <p className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                        รหัสเครื่อง: {viewingRecord.equipmentCode}
                      </p>
                    )}
                  </div>
                  <span className={`text-[9.5px] md:text-[10.5px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${STATUS_CONFIG[viewingRecord.status]?.badgeClass}`}>
                    {STATUS_CONFIG[viewingRecord.status]?.label}
                  </span>
                </div>
              </div>

              {/* Grid detail */}
              <div className="grid grid-cols-2 gap-3 bg-white">
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block">วันที่ดำเนินการ:</span>
                  <p className="font-bold text-[#2D4A49] tabular-nums">{viewingRecord.date} {viewingRecord.time && `(${viewingRecord.time} น.)`}</p>
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block">ประเภทงาน:</span>
                  <p className="font-bold text-[#2D4A49]">{MAINTENANCE_TYPE_CONFIG[viewingRecord.maintenanceType]?.label}</p>
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block">ผู้ปฏิบัติงาน / ช่าง:</span>
                  <p className="font-bold text-[#2D4A49]">
                    {viewingRecord.technicianName || (viewingRecord.performedBy === 'Internal' ? 'ทีมงานภายใน' : 'ช่างภายนอก')}
                  </p>
                  {viewingRecord.contactNumber && (
                    <p className="text-[10px] md:text-[11px] text-[#5A8A88] font-medium tabular-nums">โทร: {viewingRecord.contactNumber}</p>
                  )}
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block">ค่าใช้จ่ายรวม:</span>
                  <p className="font-bold text-emerald-700 text-[12px] md:text-[13px] tabular-nums">
                    {viewingRecord.cost && viewingRecord.cost > 0 ? `฿${viewingRecord.cost.toLocaleString('th-TH')} บาท` : 'ไม่มีค่าใช้จ่าย'}
                  </p>
                </div>
              </div>

              {/* Details Content */}
              <div>
                <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block mb-1">รายละเอียดงานบำรุงรักษา:</span>
                <div className="bg-[#F8FAF9] p-3 rounded-lg border border-slate-100 text-[#2D4A49] leading-relaxed whitespace-pre-wrap">
                  {viewingRecord.details}
                </div>
              </div>

              {/* Parts Replaced */}
              {viewingRecord.partsReplaced && (
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block mb-1">อะไหล่ที่เปลี่ยน:</span>
                  <p className="text-amber-800 font-medium bg-amber-50 p-2.5 rounded-lg border border-amber-200">
                    {viewingRecord.partsReplaced}
                  </p>
                </div>
              )}

              {/* Next Due Date & Notes */}
              {(viewingRecord.nextServiceDate || viewingRecord.notes) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {viewingRecord.nextServiceDate && (
                    <div className="bg-[#E8F3F2] p-2.5 rounded-lg border border-[#D4E4E3]">
                      <span className="text-[10px] md:text-[11px] text-[#5A8A88] font-semibold block">กำหนดรอบถัดไป:</span>
                      <p className="font-bold text-[#2D4A49] tabular-nums">{viewingRecord.nextServiceDate}</p>
                    </div>
                  )}
                  {viewingRecord.notes && (
                    <div className="bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block">หมายเหตุ:</span>
                      <p className="text-slate-700">{viewingRecord.notes}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Images */}
              {viewingRecord.imageUrls && viewingRecord.imageUrls.length > 0 && (
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] font-semibold block mb-1.5">รูปภาพประกอบ:</span>
                  <div className="grid grid-cols-3 gap-2">
                    {viewingRecord.imageUrls.map((url, i) => (
                      <img
                        key={i}
                        src={url}
                        alt="maintenance"
                        onClick={() => setLightboxImage(url)}
                        className="w-full h-24 object-cover rounded-lg border border-slate-200 shadow-2xs hover:opacity-90 cursor-pointer"
                      />
                    ))}
                  </div>
                </div>
              )}

              <p className="text-[10px] md:text-[11px] text-slate-400 text-right pt-2 border-t border-slate-100">
                ผู้บันทึก: {viewingRecord.recorderName}
              </p>

              {/* Modal footer buttons */}
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-semibold text-[#2D4A49] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] flex items-center gap-1 cursor-pointer"
                >
                  <Printer size={13} />
                  <span>พิมพ์ใบงานนี้</span>
                </button>

                <div className="flex items-center gap-2">
                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => {
                        const rec = viewingRecord;
                        setViewingRecord(null);
                        openEditForm(rec);
                      }}
                      className="px-3.5 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-bold text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded-[8px] flex items-center gap-1 cursor-pointer shadow-2xs"
                    >
                      <Edit3 size={13} />
                      <span>แก้ไข</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingRecord(null)}
                    className="px-3.5 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                  >
                    ปิด
                  </button>
                </div>
              </div>

            </div>

          </div>
        </div>
      )}

      {/* ── 8. LIGHTBOX IMAGE MODAL ── */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-60 bg-black/85 flex items-center justify-center p-4"
        >
          <div className="relative max-w-3xl max-h-[90vh]">
            <img
              src={lightboxImage}
              alt="zoom"
              className="max-w-full max-h-[85vh] rounded-xl object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-lg font-bold"
            >
              <X size={18} />
            </button>
          </div>
        </div>
      )}

      {/* ── 9. DELETE CONFIRMATION MODAL ── */}
      {recordToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-xl border border-rose-200 w-full max-w-sm p-5 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mx-auto">
              <Trash2 size={20} />
            </div>
            <div className="text-center">
              <h4 className="font-bold text-[#2D4A49] text-[14px] md:text-[15px]">ยืนยันการลบรายการซ่อมบำรุงนี้?</h4>
              <p className="text-[11px] md:text-[12px] text-[#6B8F8E] mt-1 tabular-nums">
                {recordToDelete.equipmentName} ({recordToDelete.date})
              </p>
            </div>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRecordToDelete(null)}
                className="px-3.5 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={confirmDelete}
                className="px-4 min-h-[44px] md:min-h-0 md:h-[32px] text-[12px] md:text-[11px] font-[600] text-white bg-rose-600 hover:bg-rose-700 rounded-[8px] shadow-2xs cursor-pointer"
              >
                ลบรายการ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── 10. SUPABASE SQL SETUP HELPER MODAL ── */}
      {showSqlModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 overflow-y-auto">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-xl my-6 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            
            <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Database size={17} className="text-[#8FB3B1]" />
                <h3 className="font-bold text-[14px] md:text-[15px]">การตั้งค่าฐานข้อมูล Supabase (Cloud Sync)</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSqlModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-[11px] md:text-[12px]">
              <div className="bg-[#E8F3F2] p-3 rounded-xl border border-[#D4E4E3] text-[#2D4A49] leading-relaxed">
                <p className="font-bold mb-1">💡 ระบบทำงานได้ทันทีด้วย Dual-Storage:</p>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                  ปัจจุบันข้อมูลบันทึกได้อย่างสมบูรณ์แบบทั้งในเบราว์เซอร์ (LocalStorage) และเตรียมพร้อมสำหรับ Supabase หากต้องการให้ข้อมูลเชื่อมต่อ Cloud ทุกเครื่องพร้อมกัน เพียงนำคำสั่ง SQL ด้านล่างไปวางที่ <strong>Supabase Dashboard &gt; SQL Editor</strong> แล้วกด Run:
                </p>
              </div>

              <div className="relative">
                <pre className="bg-slate-900 text-slate-100 p-3.5 rounded-xl text-[9.5px] md:text-[10.5px] leading-relaxed overflow-x-auto max-h-56">
                  {sqlSchemaScript}
                </pre>
                <button
                  type="button"
                  onClick={copySqlToClipboard}
                  className="absolute top-2 right-2 px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-[9.5px] md:text-[10.5px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  {copiedSql ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
                  <span>{copiedSql ? 'คัดลอกแล้ว!' : 'คัดลอก SQL'}</span>
                </button>
              </div>

              <div className="pt-2 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setShowSqlModal(false)}
                  className="px-4 h-[38px] md:h-[32px] text-[10px] md:text-[11px] font-[600] text-white bg-[#5A8A88] hover:bg-[#476E6C] rounded-[8px] cursor-pointer"
                >
                  เข้าใจแล้ว
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ── 11. ADD MASTER EQUIPMENT MODAL ("+") ── */}
      {showAddEquipmentModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus size={16} className="text-[#8FB3B1]" />
                <h4 className="font-bold text-[14px] md:text-[15px]">สร้างชื่อเครื่องมือ / อุปกรณ์ใหม่ (สาขา {formData.branch})</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowAddEquipmentModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form ref={equipMasterFormRef} onSubmit={handleSaveEquipmentMaster} onChangeCapture={() => equipMasterSave.markDirty()} className="p-4 space-y-3 text-[10px] md:text-[11px]">
              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">ชื่อเครื่องมือ / อุปกรณ์ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น เครื่องปั่นสมูทตี้ Vitamix, เตาอบ Convection..."
                  value={newEquipment.name}
                  onChange={e => setNewEquipment({ ...newEquipment, name: e.target.value })}
                  className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-[#2D4A49] mb-1">รหัสเครื่อง / Serial (ถ้ามี)</label>
                  <input
                    type="text"
                    placeholder="เช่น BAR-BLN-02"
                    value={newEquipment.code}
                    onChange={e => setNewEquipment({ ...newEquipment, code: e.target.value })}
                    className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#2D4A49] mb-1">แผนก</label>
                  <select
                    value={newEquipment.department}
                    onChange={e => setNewEquipment({ ...newEquipment, department: e.target.value as any })}
                    className="w-full h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] cursor-pointer"
                  >
                    <option value="Bar">บาร์ (Bar)</option>
                    <option value="Bakery">ครัว (Bakery)</option>
                    <option value="General">ส่วนกลาง (Facility)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">หมวดหมู่</label>
                <input
                  type="text"
                  placeholder="เช่น Blender, Coffee Machine..."
                  value={newEquipment.category}
                  onChange={e => setNewEquipment({ ...newEquipment, category: e.target.value })}
                  className="w-full h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddEquipmentModal(false)}
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={equipMasterSave.isSaving}
                  isDirty={equipMasterSave.isDirty}
                  justSaved={equipMasterSave.justSaved}
                  onClick={() => equipMasterFormRef.current?.requestSubmit()}
                />
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── 12. ADD MASTER CATEGORY MODAL ("+") ── */}
      {showAddCategoryModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-sm overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus size={16} className="text-[#8FB3B1]" />
                <h4 className="font-bold text-[14px] md:text-[15px]">สร้างหมวดหมู่ใหม่ (สาขา {formData.branch})</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowAddCategoryModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form ref={catMasterFormRef} onSubmit={handleSaveCategoryMaster} onChangeCapture={() => catMasterSave.markDirty()} className="p-4 space-y-3 text-[10px] md:text-[11px]">
              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">ชื่อหมวดหมู่ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ระบบปรับอากาศ, อุปกรณ์ทำความสะอาด..."
                  value={newCategoryName}
                  onChange={e => setNewCategoryName(e.target.value)}
                  className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCategoryModal(false)}
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={catMasterSave.isSaving}
                  isDirty={catMasterSave.isDirty}
                  justSaved={catMasterSave.justSaved}
                  onClick={() => catMasterFormRef.current?.requestSubmit()}
                />
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── 13. ADD MASTER VENDOR MODAL ("+") ── */}
      {showAddVendorModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-md overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plus size={16} className="text-[#8FB3B1]" />
                <h4 className="font-bold text-[14px] md:text-[15px]">สร้างชื่อช่าง / บริษัทบริการใหม่ (สาขา {formData.branch})</h4>
              </div>
              <button
                type="button"
                onClick={() => setShowAddVendorModal(false)}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <form ref={vendorMasterFormRef} onSubmit={handleSaveVendorMaster} onChangeCapture={() => vendorMasterSave.markDirty()} className="p-4 space-y-3 text-[10px] md:text-[11px]">
              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">ชื่อช่าง / บริษัทบริการ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ช่างสมชาย / บจก. สยามคูลลิ่ง"
                  value={newVendor.name}
                  onChange={e => setNewVendor({ ...newVendor, name: e.target.value })}
                  className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">สิ่งที่ให้บริการ (รายละเอียดงานช่าง/บริษัท)</label>
                <input
                  type="text"
                  placeholder="เช่น ล้างและซ่อมเครื่องปรับอากาศ, ซ่อมระบบไฟฟ้า..."
                  value={newVendor.serviceDetails}
                  onChange={e => setNewVendor({ ...newVendor, serviceDetails: e.target.value })}
                  className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div>
                <label className="block font-bold text-[#2D4A49] mb-1">เบอร์โทรศัพท์ติดต่อ *</label>
                <input
                  type="text"
                  required
                  placeholder="เช่น 081-999-8888"
                  value={newVendor.phone}
                  onChange={e => setNewVendor({ ...newVendor, phone: e.target.value })}
                  className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] tabular-nums"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddVendorModal(false)}
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                >
                  ปิด
                </button>
                <SaveButton
                  label="บันทึก"
                  isSaving={vendorMasterSave.isSaving}
                  isDirty={vendorMasterSave.isDirty}
                  justSaved={vendorMasterSave.justSaved}
                  onClick={() => vendorMasterFormRef.current?.requestSubmit()}
                />
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── 14. MANAGE / EDIT EXISTING EQUIPMENT MASTER MODAL ── */}
      {showManageEquipmentModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-xs p-3">
          <div className="bg-white rounded-2xl shadow-2xl border border-[#D4E4E3] w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Edit3 size={16} className="text-[#8FB3B1]" />
                <h4 className="font-bold text-[14px] md:text-[15px]">จัดการและแก้ไขรายการเครื่องมือ / อุปกรณ์ (สาขา {formData.branch})</h4>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowManageEquipmentModal(false);
                  setEditingEquipmentMaster(null);
                  setManageEquipmentSearch('');
                }}
                className="text-slate-300 hover:text-white p-1 rounded-md cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3 text-[10px] md:text-[11px] max-h-[75vh] overflow-y-auto">
              {editingEquipmentMaster ? (
                <form ref={editEquipMasterFormRef} onSubmit={handleSaveEditEquipmentMaster} onChangeCapture={() => editEquipMasterSave.markDirty()} className="bg-[#F4F8F7] p-3.5 rounded-xl border border-[#D4E4E3] space-y-3">
                  <div className="flex items-center justify-between font-bold text-[#2D4A49] text-[11px] md:text-[12px]">
                    <span>แก้ไขอุปกรณ์: {editingEquipmentMaster.originalName || editingEquipmentMaster.name}</span>
                    <button
                      type="button"
                      onClick={() => setEditingEquipmentMaster(null)}
                      className="text-[#6B8F8E] hover:text-[#2D4A49] text-[10px] md:text-[11px] cursor-pointer"
                    >
                      ปิด
                    </button>
                  </div>

                  <div>
                    <label className="block font-bold text-[#2D4A49] mb-1">ชื่อเครื่องมือ / อุปกรณ์ *</label>
                    <input
                      type="text"
                      required
                      value={editingEquipmentMaster.name}
                      onChange={e => setEditingEquipmentMaster({ ...editingEquipmentMaster, name: e.target.value })}
                      className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-bold text-[#2D4A49] mb-1">รหัสเครื่อง / Serial</label>
                      <input
                        type="text"
                        value={editingEquipmentMaster.code || ''}
                        onChange={e => setEditingEquipmentMaster({ ...editingEquipmentMaster, code: e.target.value })}
                        className="w-full h-[38px] md:h-[32px] px-2.5 text-[10px] md:text-[11px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-[#2D4A49] mb-1">แผนก</label>
                      <select
                        value={editingEquipmentMaster.department || 'Bar'}
                        onChange={e => setEditingEquipmentMaster({ ...editingEquipmentMaster, department: e.target.value as any })}
                        className="w-full h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] font-medium text-[#2D4A49] focus:outline-none focus:border-[#5A8A88] cursor-pointer"
                      >
                        <option value="Bar">บาร์ (Bar)</option>
                        <option value="Bakery">ครัว (Bakery)</option>
                        <option value="General">ส่วนกลาง (Facility)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-[#2D4A49] mb-1">หมวดหมู่</label>
                    <input
                      type="text"
                      value={editingEquipmentMaster.category || ''}
                      onChange={e => setEditingEquipmentMaster({ ...editingEquipmentMaster, category: e.target.value })}
                      className="w-full h-[38px] md:h-[32px] px-2.5 bg-white border border-[#D4E4E3] rounded-[8px] text-[10px] md:text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                    />
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingEquipmentMaster(null)}
                      className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                    >
                      ปิด
                    </button>
                    <SaveButton
                      label="บันทึก"
                      isSaving={editEquipMasterSave.isSaving}
                      isDirty={editEquipMasterSave.isDirty}
                      justSaved={editEquipMasterSave.justSaved}
                      onClick={() => editEquipMasterFormRef.current?.requestSubmit()}
                    />
                  </div>
                </form>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-[#6B8F8E] font-medium text-[10px] md:text-[11px]">
                    รายการเครื่องมือ / อุปกรณ์ที่มีอยู่ใน Dropdown ของสาขา {formData.branch} (สามารถแก้ไขชื่อ รหัส หมวดหมู่ หรือลบออกจากรายการได้):
                  </p>

                  <div className="relative">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none" />
                    <input
                      type="text"
                      value={manageEquipmentSearch}
                      onChange={e => setManageEquipmentSearch(e.target.value)}
                      placeholder="ค้นหาชื่อเครื่องมือ, รหัส หรือหมวดหมู่..."
                      className="w-full h-[38px] md:h-[32px] pl-8 pr-3 text-[10px] md:text-[11px] bg-[#F8FCFC] border border-[#D4E4E3] rounded-[8px] text-[#2D4A49] outline-none focus:border-[#5A8A88]"
                    />
                  </div>

                  {(() => {
                    const q = manageEquipmentSearch.trim().toLowerCase();
                    const filteredItems = manageEquipmentList.filter(item =>
                      !q ||
                      item.name.toLowerCase().includes(q) ||
                      (item.code || '').toLowerCase().includes(q) ||
                      (item.category || '').toLowerCase().includes(q)
                    );

                    if (filteredItems.length === 0) {
                      return (
                        <p className="text-center py-6 text-[#6B8F8E] text-[10px] md:text-[11px]">
                          {manageEquipmentList.length === 0
                            ? 'ยังไม่มีรายการเครื่องมือในสาขานี้'
                            : 'ไม่พบรายการอุปกรณ์ที่ตรงกับคำค้นหา'}
                        </p>
                      );
                    }

                    return (
                      <div className="divide-y divide-slate-100 max-h-[45vh] overflow-y-auto pr-1">
                        {filteredItems.map(m => {
                          const badgeLabel =
                            m.sourceType === 'master'
                              ? 'กำหนดเอง'
                              : m.sourceType === 'historical'
                                ? 'จากประวัติ'
                                : 'มาตรฐาน';
                          const badgeClass =
                            m.sourceType === 'master'
                              ? 'bg-[#E8F3F2] text-[#2D4A49] border-[#B8D4D2]'
                              : m.sourceType === 'historical'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-50 text-slate-600 border-slate-200';

                          return (
                            <div key={m.id} className="py-2 flex items-center justify-between gap-2 hover:bg-[#F4F9F8] px-2 rounded-lg transition-colors">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <p className="font-bold text-[#2D4A49] text-[11px] md:text-[12px] break-words">{m.name}</p>
                                  <span className={`text-[9.5px] md:text-[10.5px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap shrink-0 ${badgeClass}`}>
                                    {badgeLabel}
                                  </span>
                                </div>
                                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
                                  {m.code ? `รหัส: ${m.code}` : 'ไม่ระบุรหัส'}{m.category ? ` | หมวดหมู่: ${m.category}` : ''}{m.department ? ` | แผนก: ${m.department}` : ''}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingEquipmentMaster({
                                      ...m,
                                      originalName: m.name,
                                      sourceType: m.sourceType,
                                    })
                                  }
                                  className="px-2 py-1 text-[10px] md:text-[11px] font-bold text-[#5A8A88] bg-[#E8F3F2] hover:bg-[#D4E4E3] rounded-md flex items-center gap-1 cursor-pointer"
                                >
                                  <Edit3 size={12} />
                                  <span>แก้ไข</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteEquipmentMaster(m)}
                                  className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer"
                                  title="ลบรายการออกจาก Dropdown"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}

              <div className="pt-2 flex items-center justify-end border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowManageEquipmentModal(false);
                    setEditingEquipmentMaster(null);
                    setManageEquipmentSearch('');
                  }}
                  className="h-[38px] md:h-[32px] px-3.5 text-[10px] md:text-[11px] font-medium text-[#6B8F8E] bg-white border border-[#D4E4E3] hover:bg-[#F0F5F4] rounded-[8px] cursor-pointer"
                >
                  ปิด
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
