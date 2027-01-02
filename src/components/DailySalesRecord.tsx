import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { 
  BookOpen, 
  Save, 
  Download, 
  Printer, 
  CheckCircle2, 
  AlertCircle, 
  Loader2, 
  Info, 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  ChevronDown,
  Plus, 
  X, 
  RefreshCw,
  Pencil,
  Check,
  Image as ImageIcon
} from 'lucide-react';
import { format, eachDayOfInterval, parseISO, isAfter, addMonths, subMonths, addDays, subDays } from 'date-fns';
import { th } from 'date-fns/locale';
import { supabase } from '../lib/supabase';
import { sendDiscordNotification } from '../lib/discordNotify';
import { AppPermissions } from '../types';
import { canEditDateRangePerm } from '../utils/permissions';
import { safeLocalStorageGetItem, safeLocalStorageSetItem } from '../utils/safeStorage';
import { exportRowsToXlsx, exportElementToPng, normalizeDateRange } from './ui';

export interface DailySalesRecordProps {
  user?: {
    name: string;
    role?: string;
    branch?: string;
    permissions?: AppPermissions;
  } | null;
  branch?: string;
  onNavigate?: (tab: string) => void;
  onDirtyChange?: (isDirty: boolean) => void;
  registerSaveHandler?: (handler: {
    hasUnsavedChanges: () => boolean;
    handleSave: () => Promise<boolean>;
    handleDiscard: () => void;
  }) => void;
  isReadOnly?: boolean;
}

export interface DailySalesRow {
  date: string; // YYYY-MM-DD
  dayLabel: string;
  openingCash: number | '';
  transfer: number | '';
  cash: number | '';
  creditCard: number | '';
  delivery: number | '';
  totalRevenue: number | '';
  closingCash: number | '';
  notes: string[];
  isAutoCalculated?: boolean;
}

// Day color configurations (soft pastel)
const DAY_COLORS: Record<number, { bg: string; text: string; fontWeight: number }> = {
  0: { bg: '#FEF2F2', text: '#991B1B', fontWeight: 700 }, // Sunday (soft red, bolder)
  1: { bg: '#FFFBEB', text: '#92400E', fontWeight: 600 }, // Monday (soft yellow)
  2: { bg: '#FFF1F2', text: '#9F1239', fontWeight: 600 }, // Tuesday (soft pink)
  3: { bg: '#F0FDF4', text: '#14532D', fontWeight: 600 }, // Wednesday (soft green)
  4: { bg: '#EFF6FF', text: '#1E3A8A', fontWeight: 600 }, // Thursday (soft blue)
  5: { bg: '#F5F3FF', text: '#4C1D95', fontWeight: 600 }, // Friday (soft purple)
  6: { bg: '#FFF7ED', text: '#7C2D12', fontWeight: 600 }, // Saturday (soft orange)
};

// Day name abbreviations in Thai
const DAY_ABBREV: Record<number, string> = {
  0: 'อา.',
  1: 'จ.',
  2: 'อ.',
  3: 'พ.',
  4: 'พฤ.',
  5: 'ศ.',
  6: 'ส.',
};

// Format compact date cell e.g. "จ. 28/09"
const formatDateCell = (d: Date): string => {
  const abbrev = DAY_ABBREV[d.getDay()] || '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${abbrev} ${dd}/${mm}`;
};

// Branch-specific default date range helper
const getDefaultDateRange = (branchName: string) => {
  const today = new Date();
  const currentDay = today.getDate();
  const currentMonth = today.getMonth();
  const currentYear = today.getFullYear();
  const cutoffDay = branchName === 'Bangkok' ? 28 : 25;

  let startMonth = currentMonth;
  let startYear = currentYear;

  if (currentDay < cutoffDay) {
    startMonth = currentMonth - 1;
    if (startMonth < 0) {
      startMonth = 11;
      startYear = currentYear - 1;
    }
  }

  const start = new Date(startYear, startMonth, cutoffDay);
  const end = new Date(
    startMonth === 11 ? startYear + 1 : startYear,
    startMonth === 11 ? 0 : startMonth + 1,
    cutoffDay
  );
  return { start, end };
};

export function DailySalesRecord({ 
  user, 
  branch = 'Rayong', 
  onNavigate,
  onDirtyChange,
  registerSaveHandler,
  isReadOnly = false,
}: DailySalesRecordProps) {
  const currentBranch = branch || user?.branch || 'Rayong';
  const recorderName = user?.name || 'Admin';

  // Admin / Authorized check for custom date range editing
  const canEditDate = useMemo(() => {
    return canEditDateRangePerm(user);
  }, [user]);

  // Initial date range based on branch
  const initialRange = useMemo(() => getDefaultDateRange(currentBranch), [currentBranch]);
  const [startDateStr, setStartDateStr] = useState<string>(() => format(initialRange.start, 'yyyy-MM-dd'));
  const [endDateStr, setEndDateStr] = useState<string>(() => format(initialRange.end, 'yyyy-MM-dd'));
  
  // Applied date range
  const [appliedRange, setAppliedRange] = useState<{ start: string; end: string }>({
    start: format(initialRange.start, 'yyyy-MM-dd'),
    end: format(initialRange.end, 'yyyy-MM-dd'),
  });

  // When branch changes, reset to branch default
  useEffect(() => {
    const range = getDefaultDateRange(currentBranch);
    const s = format(range.start, 'yyyy-MM-dd');
    const e = format(range.end, 'yyyy-MM-dd');
    setStartDateStr(s);
    setEndDateStr(e);
    setAppliedRange({ start: s, end: e });
  }, [currentBranch]);

  const [rows, setRows] = useState<DailySalesRow[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [tableExistsWarning, setTableExistsWarning] = useState<string | null>(null);
  const [saveCounter, setSaveCounter] = useState(0);
  const [justSaved, setJustSaved] = useState(false);

  // Active adding note index and text
  const [activeNoteInputIdx, setActiveNoteInputIdx] = useState<number | null>(null);
  const [newNoteText, setNewNoteText] = useState<string>('');

  // Active editing note state
  const [editingNote, setEditingNote] = useState<{
    rowIndex: number;
    noteIndex: number;
    text: string;
  } | null>(null);

  // Export dropdown state and outside click
  const [isExportOpen, setIsExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const exportAreaRef = useRef<HTMLDivElement>(null);
  const originalRowsRef = useRef<DailySalesRow[]>([]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(event.target as Node)) {
        setIsExportOpen(false);
      }
    };
    if (isExportOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isExportOpen]);

  // Generate displayed days from appliedRange
  const displayedDays = useMemo(() => {
    try {
      const start = parseISO(appliedRange.start);
      const end = parseISO(appliedRange.end);
      
      const effectiveStart = isAfter(start, end) ? end : start;
      const effectiveEnd = isAfter(start, end) ? start : end;
      
      const days = eachDayOfInterval({ start: effectiveStart, end: effectiveEnd });
      return days.map(d => {
        return {
          dateStr: format(d, 'yyyy-MM-dd'),
          displayLabel: formatDateCell(d),
          rawDate: d,
          dayOfWeek: d.getDay(),
        };
      });
    } catch (e) {
      console.error('Error generating days interval', e);
      return [];
    }
  }, [appliedRange]);

  // Load data for the displayed days from Supabase or LocalStorage
  const loadData = useCallback(async () => {
    if (displayedDays.length === 0) return;

    const dates = displayedDays.map(w => w.dateStr);
    const localKey = `daily_sales_${currentBranch}_${dates[0]}`;
    
    // Default empty rows
    const initialRows: DailySalesRow[] = displayedDays.map(w => ({
      date: w.dateStr,
      dayLabel: w.displayLabel,
      openingCash: '',
      transfer: '',
      cash: '',
      creditCard: '',
      delivery: '',
      totalRevenue: '',
      closingCash: '',
      notes: [],
      isAutoCalculated: true,
    }));

    let loadedMap: Record<string, Partial<DailySalesRow>> = {};

    // 1. Try LocalStorage (range cache + per-day cache fallback for Today/Yesterday views)
    try {
      const cached = safeLocalStorageGetItem(localKey);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed)) {
          parsed.forEach((item: any) => {
            if (item.date) {
              let notesArr: string[] = [];
              if (Array.isArray(item.notes)) {
                notesArr = item.notes;
              } else if (typeof item.note === 'string' && item.note.trim()) {
                notesArr = item.note.split('\n').filter(Boolean);
              }
              loadedMap[item.date] = { ...item, notes: notesArr };
            }
          });
        }
      }

      dates.forEach((dStr) => {
        const dayCached = safeLocalStorageGetItem(`daily_sales_day_${currentBranch}_${dStr}`);
        if (dayCached) {
          const item = JSON.parse(dayCached);
          if (item && item.date) {
            let notesArr: string[] = [];
            if (Array.isArray(item.notes)) {
              notesArr = item.notes;
            } else if (typeof item.note === 'string' && item.note.trim()) {
              notesArr = item.note.split('\n').filter(Boolean);
            }
            loadedMap[item.date] = { ...loadedMap[item.date], ...item, notes: notesArr };
          }
        }
      });
    } catch (e) {
      console.error('Failed reading local storage for daily sales', e);
    }

    // 2. Try Supabase
    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('daily_sales_records')
          .select('*')
          .eq('branch', currentBranch)
          .in('date', dates);

        if (error) {
          if (error.code === '42P01' || error.message?.includes('does not exist')) {
            setTableExistsWarning('กรุณาสร้างตาราง daily_sales_records ใน Supabase ก่อนใช้งาน (ระบบกำลังบันทึกข้อมูลไว้ในเครื่องชั่วคราว)');
          } else {
            console.warn('Supabase query daily_sales_records error:', error.message);
          }
        } else if (data && data.length > 0) {
          setTableExistsWarning(null);
          data.forEach((rec: any) => {
            let notesArr: string[] = [];
            if (typeof rec.note === 'string' && rec.note.trim()) {
              notesArr = rec.note.split('\n').map((s: string) => s.trim()).filter(Boolean);
            }
            const existingLocalDelivery = loadedMap[rec.date]?.delivery;
            loadedMap[rec.date] = {
              date: rec.date,
              openingCash: rec.opening_cash === null || rec.opening_cash === undefined ? '' : Math.round(Number(rec.opening_cash)),
              transfer: rec.transfer === null || rec.transfer === undefined ? '' : Math.round(Number(rec.transfer)),
              cash: rec.cash === null || rec.cash === undefined ? '' : Math.round(Number(rec.cash)),
              creditCard: rec.credit_card === null || rec.credit_card === undefined ? '' : Number(rec.credit_card),
              delivery: rec.delivery === undefined ? (existingLocalDelivery ?? '') : rec.delivery === null ? '' : Number(rec.delivery),
              totalRevenue: rec.total_revenue === null || rec.total_revenue === undefined ? '' : Math.round(Number(rec.total_revenue)),
              closingCash: rec.closing_cash === null || rec.closing_cash === undefined ? '' : Math.round(Number(rec.closing_cash)),
              notes: notesArr,
            };
          });
        }
      } catch (err: any) {
        console.warn('Supabase error:', err);
      }
    }

    // Merge into rows
    const merged = initialRows.map(row => {
      const found = loadedMap[row.date];
      if (found) {
        const t = found.transfer === '' || found.transfer === undefined ? 0 : Math.round(Number(found.transfer));
        const c = found.cash === '' || found.cash === undefined ? 0 : Math.round(Number(found.cash));
        const cc = found.creditCard === '' || found.creditCard === undefined ? 0 : Number(found.creditCard);
        const dl = found.delivery === '' || found.delivery === undefined ? 0 : Number(found.delivery);
        const autoTot = (t || c || cc || dl) ? Math.round(t + c + cc + dl) : '';
        const rev = found.totalRevenue !== undefined && found.totalRevenue !== '' ? found.totalRevenue : autoTot;
        
        return {
          ...row,
          ...found,
          totalRevenue: rev,
          notes: found.notes || [],
          isAutoCalculated: found.totalRevenue === undefined || found.totalRevenue === '' || found.totalRevenue === autoTot,
        };
      }
      return row;
    });

    setRows(merged);
    originalRowsRef.current = JSON.parse(JSON.stringify(merged));
    setSaveCounter(c => c + 1);
  }, [currentBranch, displayedDays]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Handle cell value change
  const handleChange = (index: number, field: keyof DailySalesRow, rawValue: string) => {
    if (isReadOnly) return;
    setRows(prev => {
      const updated = [...prev];
      const row = { ...updated[index] };

      if (field === 'creditCard' || field === 'delivery') {
        const numVal = rawValue === '' ? '' : parseFloat(rawValue);
        row[field] = (numVal === '' || isNaN(numVal)) ? '' : numVal;
      } else {
        const numVal = rawValue === '' ? '' : parseInt(rawValue, 10);
        (row as any)[field] = (numVal === '' || isNaN(numVal)) ? '' : numVal;
      }

      // Auto calculate totalRevenue if editing transfer, cash, creditCard, or delivery
      if (field === 'transfer' || field === 'cash' || field === 'creditCard' || field === 'delivery') {
        const t = row.transfer === '' ? 0 : Number(row.transfer);
        const c = row.cash === '' ? 0 : Number(row.cash);
        const cc = row.creditCard === '' ? 0 : Number(row.creditCard);
        const dl = row.delivery === '' ? 0 : Number(row.delivery);

        if (t > 0 || c > 0 || cc > 0 || dl > 0) {
          row.totalRevenue = Math.round(t + c + cc + dl);
          row.isAutoCalculated = true;
        } else {
          row.totalRevenue = '';
        }
      } else if (field === 'totalRevenue') {
        row.isAutoCalculated = false;
      }

      updated[index] = row;
      return updated;
    });
  };

  // Add a note to a row
  const handleAddNote = (rowIndex: number, noteText: string) => {
    if (isReadOnly) return;
    const text = noteText.trim();
    if (!text) {
      setActiveNoteInputIdx(null);
      setNewNoteText('');
      return;
    }

    setRows(prev => {
      const updated = [...prev];
      const currentNotes = updated[rowIndex].notes || [];
      updated[rowIndex] = {
        ...updated[rowIndex],
        notes: [...currentNotes, text],
      };
      return updated;
    });

    setActiveNoteInputIdx(null);
    setNewNoteText('');
  };

  // Delete a note from a row
  const handleDeleteNote = (rowIndex: number, noteIndex: number) => {
    if (isReadOnly) return;
    if (editingNote && editingNote.rowIndex === rowIndex && editingNote.noteIndex === noteIndex) {
      setEditingNote(null);
    }
    setRows(prev => {
      const updated = [...prev];
      const currentNotes = [...(updated[rowIndex].notes || [])];
      currentNotes.splice(noteIndex, 1);
      updated[rowIndex] = {
        ...updated[rowIndex],
        notes: currentNotes,
      };
      return updated;
    });
  };

  // Start editing a note
  const startEditNote = (rowIndex: number, noteIndex: number, currentText: string) => {
    if (isReadOnly) return;
    setActiveNoteInputIdx(null);
    setNewNoteText('');
    setEditingNote({
      rowIndex,
      noteIndex,
      text: currentText,
    });
  };

  // Save edited note
  const saveEditNote = () => {
    if (isReadOnly || !editingNote) return;
    const trimmed = editingNote.text.trim();
    const { rowIndex, noteIndex } = editingNote;

    if (!trimmed) {
      // If emptied out, delete note
      handleDeleteNote(rowIndex, noteIndex);
    } else {
      setRows(prev => {
        const updated = [...prev];
        if (!updated[rowIndex]) return prev;
        const currentNotes = [...(updated[rowIndex].notes || [])];
        if (currentNotes[noteIndex] !== undefined) {
          currentNotes[noteIndex] = trimmed;
          updated[rowIndex] = {
            ...updated[rowIndex],
            notes: currentNotes,
          };
        }
        return updated;
      });
    }
    setEditingNote(null);
  };

  // Cancel editing note
  const cancelEditNote = () => {
    setEditingNote(null);
  };

  // Auto-expand textarea helper
  const autoExpand = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(24, el.scrollHeight)}px`;
  };

  // Period Navigation (< and > buttons — steps by day when viewing single day, by month for ranges)
  const handleNavigatePeriod = (direction: 'prev' | 'next') => {
    try {
      const currentStart = parseISO(appliedRange.start);
      const currentEnd = parseISO(appliedRange.end);
      const isSingleDay = appliedRange.start === appliedRange.end;

      const newStart = isSingleDay
        ? (direction === 'next' ? addDays(currentStart, 1) : subDays(currentStart, 1))
        : (direction === 'next' ? addMonths(currentStart, 1) : subMonths(currentStart, 1));
      const newEnd = isSingleDay
        ? newStart
        : (direction === 'next' ? addMonths(currentEnd, 1) : subMonths(currentEnd, 1));

      const sStr = format(newStart, 'yyyy-MM-dd');
      const eStr = format(newEnd, 'yyyy-MM-dd');

      setStartDateStr(sStr);
      setEndDateStr(eStr);
      setAppliedRange({ start: sStr, end: eStr });
    } catch (e) {
      console.error('Period navigation error', e);
    }
  };

  // Quick Date Filter: Today / Yesterday / Default Period
  const handleQuickFilter = (mode: 'today' | 'yesterday' | 'period') => {
    if (mode === 'period') {
      const range = getDefaultDateRange(currentBranch);
      const s = format(range.start, 'yyyy-MM-dd');
      const e = format(range.end, 'yyyy-MM-dd');
      setStartDateStr(s);
      setEndDateStr(e);
      setAppliedRange({ start: s, end: e });
      return;
    }

    const targetDate = mode === 'today' ? new Date() : subDays(new Date(), 1);
    const dStr = format(targetDate, 'yyyy-MM-dd');
    setStartDateStr(dStr);
    setEndDateStr(dStr);
    setAppliedRange({ start: dStr, end: dStr });
  };

  // Save to Supabase and LocalStorage
  const handleSave = async () => {
    if (isReadOnly) return false;
    setIsSaving(true);
    setSaveStatus(null);

    const dates = displayedDays.map(w => w.dateStr);
    const localKey = `daily_sales_${currentBranch}_${dates[0]}`;

    // 1. Save to LocalStorage (range cache + per-day cache for seamless switching with Today/Yesterday)
    safeLocalStorageSetItem(localKey, JSON.stringify(rows));
    rows.forEach((r) => {
      const hasAnyData =
        r.openingCash !== '' ||
        r.transfer !== '' ||
        r.cash !== '' ||
        r.creditCard !== '' ||
        r.delivery !== '' ||
        r.totalRevenue !== '' ||
        r.closingCash !== '' ||
        (r.notes && r.notes.length > 0);
      if (hasAnyData) {
        safeLocalStorageSetItem(`daily_sales_day_${currentBranch}_${r.date}`, JSON.stringify(r));
      }
    });

    // 2. Compute granular changes for audit log
    const changes: Array<{
      date: string;
      dayLabel: string;
      field: string;
      oldVal: string;
      newVal: string;
      unit?: string;
    }> = [];

    let hasExistingRecord = false;

    rows.forEach((currentRow, idx) => {
      const originalRow = originalRowsRef.current[idx] || {
        date: currentRow.date,
        dayLabel: currentRow.dayLabel,
        openingCash: '',
        transfer: '',
        cash: '',
        creditCard: '',
        delivery: '',
        totalRevenue: '',
        closingCash: '',
        notes: [],
        isAutoCalculated: true,
      };

      const origHasData = 
        originalRow.openingCash !== '' ||
        originalRow.transfer !== '' ||
        originalRow.cash !== '' ||
        originalRow.creditCard !== '' ||
        originalRow.delivery !== '' ||
        originalRow.totalRevenue !== '' ||
        originalRow.closingCash !== '' ||
        (originalRow.notes && originalRow.notes.length > 0);

      if (origHasData) {
        hasExistingRecord = true;
      }

      const compareField = (
        fieldName: string,
        oldV: string | number | undefined,
        newV: string | number | undefined,
        unit = 'บาท'
      ) => {
        const cleanOld = oldV === undefined || oldV === null || oldV === '' ? '' : String(oldV);
        const cleanNew = newV === undefined || newV === null || newV === '' ? '' : String(newV);
        if (cleanOld !== cleanNew) {
          changes.push({
            date: currentRow.date,
            dayLabel: currentRow.dayLabel || currentRow.date,
            field: fieldName,
            oldVal: cleanOld ? Number(cleanOld).toLocaleString('th-TH') : '-',
            newVal: cleanNew ? Number(cleanNew).toLocaleString('th-TH') : '-',
            unit,
          });
        }
      };

      compareField('เงินสดเปิดกะ', originalRow.openingCash, currentRow.openingCash);
      compareField('โอน (Transfer)', originalRow.transfer, currentRow.transfer);
      compareField('เงินสด (Cash)', originalRow.cash, currentRow.cash);
      compareField('บัตร/ช่องทางอื่น', originalRow.creditCard, currentRow.creditCard);
      compareField('Delivery', originalRow.delivery, currentRow.delivery);
      compareField('ยอดขายรวม (POS Total)', originalRow.totalRevenue, currentRow.totalRevenue);
      compareField('นับเงินสดปิดกะ', originalRow.closingCash, currentRow.closingCash);

      // Compare notes
      const oldNotesStr = (originalRow.notes || []).join(', ');
      const newNotesStr = (currentRow.notes || []).join(', ');
      if (oldNotesStr !== newNotesStr) {
        changes.push({
          date: currentRow.date,
          dayLabel: currentRow.dayLabel || currentRow.date,
          field: 'หมายเหตุ',
          oldVal: oldNotesStr || '-',
          newVal: newNotesStr || '-',
        });
      }
    });

    const action = hasExistingRecord && changes.length > 0 
      ? 'แก้ไขข้อมูลยอดขายประจำวัน' 
      : 'บันทึกยอดขายประจำวัน';

    const summaryText = changes.length > 0
      ? `${action} ช่วง ${summaryDateRangeLabel} (${changes.length} รายการเปลี่ยนแปลง - สาขา ${currentBranch})`
      : `${action} ช่วง ${summaryDateRangeLabel} (สาขา ${currentBranch})`;

    const auditPayload = {
      summary: summaryText,
      changes,
      branch: currentBranch,
      dateRange: summaryDateRangeLabel
    };

    const logId = typeof crypto !== 'undefined' && crypto.randomUUID 
      ? crypto.randomUUID() 
      : `log-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const timestamp = new Date().toISOString();
    const details = JSON.stringify(auditPayload);

    const newLog = {
      id: logId,
      timestamp,
      userEmail: recorderName,
      userRole: user?.role || 'Staff',
      action,
      details,
      branch: currentBranch as any
    };

    // Save to LocalStorage audit logs (keep up to 30 logs to avoid bloating quota)
    const branchKey = `cafe-audit-logs-${currentBranch}`;
    try {
      const cachedLogs = JSON.parse(safeLocalStorageGetItem(branchKey) || '[]');
      safeLocalStorageSetItem(branchKey, JSON.stringify([newLog, ...cachedLogs].slice(0, 30)));
    } catch (e) {}

    try {
      const globalLogs = JSON.parse(safeLocalStorageGetItem('cafe-audit-logs') || '[]');
      safeLocalStorageSetItem('cafe-audit-logs', JSON.stringify([newLog, ...globalLogs].slice(0, 30)));
    } catch (e) {}

    // 3. Save to Supabase
    if (supabase) {
      try {
        const recordsToUpsert = rows
          .filter(r => r.openingCash !== '' || r.totalRevenue !== '' || r.transfer !== '' || r.cash !== '' || r.creditCard !== '' || r.delivery !== '' || r.closingCash !== '' || (r.notes && r.notes.length > 0))
          .map(r => ({
            date: r.date,
            branch: currentBranch,
            opening_cash: r.openingCash === '' ? 0 : Math.round(Number(r.openingCash)),
            transfer: r.transfer === '' ? 0 : Math.round(Number(r.transfer)),
            cash: r.cash === '' ? 0 : Math.round(Number(r.cash)),
            credit_card: r.creditCard === '' ? 0 : Number(Number(r.creditCard).toFixed(2)),
            delivery: r.delivery === '' ? 0 : Number(Number(r.delivery).toFixed(2)),
            total_revenue: r.totalRevenue === '' ? 0 : Math.round(Number(r.totalRevenue)),
            closing_cash: r.closingCash === '' ? 0 : Math.round(Number(r.closingCash)),
            note: (r.notes || []).join('\n'),
            recorded_by: recorderName,
            created_at: new Date().toISOString(),
          }));

        if (recordsToUpsert.length > 0) {
          let { error } = await supabase
            .from('daily_sales_records')
            .upsert(recordsToUpsert, { onConflict: 'date,branch' });

          let missingDeliveryColumn = false;
          if (
            error &&
            (error.code === 'PGRST204' || error.code === '42703') &&
            error.message?.toLowerCase().includes('delivery')
          ) {
            missingDeliveryColumn = true;
            const fallbackRecords = recordsToUpsert.map(({ delivery: _d, ...rest }) => rest);
            const retryRes = await supabase
              .from('daily_sales_records')
              .upsert(fallbackRecords, { onConflict: 'date,branch' });
            error = retryRes.error;
          }

          if (error) {
            if (error.code === '42P01' || error.message?.includes('does not exist')) {
              setTableExistsWarning('กรุณาสร้างตาราง daily_sales_records ใน Supabase ก่อนใช้งาน');
              setSaveStatus({
                type: 'info',
                message: 'บันทึกลงในเครื่องเรียบร้อยแล้ว (ยังไม่มีตาราง daily_sales_records ใน Supabase)',
              });
            } else {
              throw error;
            }
          } else {
            if (missingDeliveryColumn) {
              setTableExistsWarning('ยังไม่มีคอลัมน์ delivery ในตาราง daily_sales_records บน Supabase — กรุณารันไฟล์ verify_and_fix_all_supabase.sql เพื่อบันทึกยอด Delivery ขึ้นฐานข้อมูล (ระบบเก็บยอด Delivery ไว้ในเครื่องชั่วคราวแล้ว)');
              setSaveStatus({
                type: 'info',
                message: 'บันทึกยอดหลักขึ้น Supabase แล้ว (ยอด Delivery เก็บไว้ในเครื่องชั่วคราว กรุณารัน SQL อัปเดตตาราง)',
              });
            } else {
              setTableExistsWarning(null);
              setSaveStatus({
                type: 'success',
                message: 'บันทึกข้อมูลสำเร็จ',
              });
            }

            // Record to Supabase audit_logs
            try {
              await supabase.from('audit_logs').insert({
                id: logId,
                branch: currentBranch,
                timestamp,
                user_email: recorderName,
                user_role: user?.role || 'Staff',
                action,
                details,
              });
            } catch (logErr) {
              console.warn('Audit log recording error:', logErr);
            }
          }
        } else {
          setSaveStatus({
            type: 'info',
            message: 'ไม่มีรายการที่ต้องบันทึก (ข้อมูลว่าง)',
          });
        }
      } catch (err: any) {
        console.error('Save error:', err);
        setSaveStatus({
          type: 'error',
          message: `เกิดข้อผิดพลาดในการบันทึก: ${err.message || 'กรุณาลองใหม่อีกครั้ง'}`,
        });
        setIsSaving(false);
        return false;
      }
    } else {
      setSaveStatus({
        type: 'success',
        message: 'บันทึกข้อมูลสำเร็จ (ออฟไลน์โหมด)',
      });
    }

    // Update baseline snapshot after save
    originalRowsRef.current = JSON.parse(JSON.stringify(rows));
    setSaveCounter(c => c + 1);
    setJustSaved(true);
    setTimeout(() => {
      setJustSaved(false);
    }, 2500);

    // Send Discord Notification (non-blocking)
    if (changes.length > 0) {
      const totalSavedDays = rows.filter(r => r.totalRevenue !== '' || r.cash !== '' || r.transfer !== '' || r.creditCard !== '' || r.delivery !== '').length;
      const previewChanges = changes
        .slice(0, 6)
        .map(c => `- ${c.dayLabel} (${c.field}): ${c.oldVal} ➔ ${c.newVal}${c.unit ? ` ${c.unit}` : ''}`)
        .join('\n');
      const moreText = changes.length > 6 ? `\n...และอีก ${changes.length - 6} รายการ` : '';
      sendDiscordNotification(
        `💰 **[บันทึกยอดขายประจำวัน - สาขา ${currentBranch}]**\n` +
        `👤 ผู้บันทึก: ${recorderName}\n` +
        `📅 ช่วงวันที่: ${summaryDateRangeLabel}\n` +
        `📊 บันทึกข้อมูล ${totalSavedDays} วัน (${changes.length} รายการเปลี่ยนแปลง)\n` +
        previewChanges +
        moreText,
        'notifyOnDailySales'
      );
    }

    setIsSaving(false);
    setTimeout(() => {
      setSaveStatus(null);
    }, 4000);
    return true;
  };

  const executeSave = handleSave;

  // ━━━━ UNSAVED CHANGES & DISCARD HANDLERS ━━━━

  // Discard changes and revert to last saved baseline
  const handleDiscard = useCallback(() => {
    if (originalRowsRef.current && originalRowsRef.current.length > 0) {
      setRows(JSON.parse(JSON.stringify(originalRowsRef.current)));
    }
    setSaveCounter(c => c + 1);
    setActiveNoteInputIdx(null);
    setNewNoteText('');
    setEditingNote(null);
  }, []);

  // Check if there are unsaved changes
  const checkHasUnsavedChanges = useCallback(() => {
    const orig = originalRowsRef.current || [];
    if (orig.length === 0 && rows.length === 0) return false;
    if (orig.length !== rows.length) return true;

    for (let i = 0; i < rows.length; i++) {
      const cur = rows[i];
      const o = orig[i];
      if (!o) return true;

      const norm = (v: any) => (v === '' || v === null || v === undefined ? '' : String(v));

      if (norm(cur.openingCash) !== norm(o.openingCash)) return true;
      if (norm(cur.transfer) !== norm(o.transfer)) return true;
      if (norm(cur.cash) !== norm(o.cash)) return true;
      if (norm(cur.creditCard) !== norm(o.creditCard)) return true;
      if (norm(cur.delivery) !== norm(o.delivery)) return true;
      if (norm(cur.totalRevenue) !== norm(o.totalRevenue)) return true;
      if (norm(cur.closingCash) !== norm(o.closingCash)) return true;

      const cNotes = (cur.notes || []).join('\n');
      const oNotes = (o.notes || []).join('\n');
      if (cNotes !== oNotes) return true;
    }

    return false;
  }, [rows, saveCounter]);

  const isDirty = useMemo(() => {
    return checkHasUnsavedChanges();
  }, [checkHasUnsavedChanges, rows, saveCounter]);

  // Notify parent of dirty status changes
  useEffect(() => {
    if (onDirtyChange) {
      onDirtyChange(isDirty);
    }
  }, [isDirty, onDirtyChange]);

  // Register save and discard handlers with parent
  useEffect(() => {
    if (registerSaveHandler) {
      registerSaveHandler({
        hasUnsavedChanges: () => checkHasUnsavedChanges(),
        handleSave: async () => {
          return await executeSave();
        },
        handleDiscard: () => {
          handleDiscard();
        },
      });
    }
  }, [registerSaveHandler, checkHasUnsavedChanges, handleDiscard, rows]);

  // Browser beforeunload protection
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (checkHasUnsavedChanges()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [checkHasUnsavedChanges]);

  // Export to Excel (.xlsx)
  const handleExportExcel = () => {
    const exportRows: Record<string, string | number>[] = rows.map(r => ({
      'วันที่': r.dayLabel,
      'เงินสดตั้งต้น (บาท)': r.openingCash !== '' ? Math.round(Number(r.openingCash)) : 0,
      'เงินโอน (บาท)': r.transfer !== '' ? Math.round(Number(r.transfer)) : 0,
      'เงินสด (บาท)': r.cash !== '' ? Math.round(Number(r.cash)) : 0,
      'บัตรเครดิต (บาท)': r.creditCard !== '' ? Number(Number(r.creditCard).toFixed(2)) : 0,
      'Delivery (บาท)': r.delivery !== '' ? Number(Number(r.delivery).toFixed(2)) : 0,
      'รายรับรวม (บาท)': r.totalRevenue !== '' ? Math.round(Number(r.totalRevenue)) : 0,
      'เงินสดปิดร้าน (บาท)': r.closingCash !== '' ? Math.round(Number(r.closingCash)) : 0,
      'หมายเหตุ': (r.notes || []).join('; '),
    }));

    // Summary row
    const sumOpening = rows.reduce((s, r) => s + (Number(r.openingCash) || 0), 0);
    const sumTransfer = rows.reduce((s, r) => s + (Number(r.transfer) || 0), 0);
    const sumCash = rows.reduce((s, r) => s + (Number(r.cash) || 0), 0);
    const sumCredit = rows.reduce((s, r) => s + (Number(r.creditCard) || 0), 0);
    const sumDelivery = rows.reduce((s, r) => s + (Number(r.delivery) || 0), 0);
    const sumRevenue = rows.reduce((s, r) => s + (Number(r.totalRevenue) || 0), 0);
    const sumClosing = rows.reduce((s, r) => s + (Number(r.closingCash) || 0), 0);

    exportRows.push({
      'วันที่': `รวม ${summaryDateRangeLabel}`,
      'เงินสดตั้งต้น (บาท)': Math.round(sumOpening),
      'เงินโอน (บาท)': Math.round(sumTransfer),
      'เงินสด (บาท)': Math.round(sumCash),
      'บัตรเครดิต (บาท)': Number(sumCredit.toFixed(2)),
      'Delivery (บาท)': Number(sumDelivery.toFixed(2)),
      'รายรับรวม (บาท)': Math.round(sumRevenue),
      'เงินสดปิดร้าน (บาท)': Math.round(sumClosing),
      'หมายเหตุ': '',
    });

    const startStr = displayedDays[0]?.dateStr?.replace(/-/g, '') || 'range';
    exportRowsToXlsx({
      rows: exportRows,
      fileName: `Daily_Sales_${currentBranch}_${startStr}.xlsx`,
      sheetName: 'Daily Sales',
    });
  };

  // Summary calculations based on displayed rows
  const totals = useMemo(() => {
    return rows.reduce(
      (acc, r) => ({
        opening: acc.opening + (r.openingCash !== '' ? Number(r.openingCash) : 0),
        transfer: acc.transfer + (r.transfer !== '' ? Number(r.transfer) : 0),
        cash: acc.cash + (r.cash !== '' ? Number(r.cash) : 0),
        credit: acc.credit + (r.creditCard !== '' ? Number(r.creditCard) : 0),
        delivery: acc.delivery + (r.delivery !== '' ? Number(r.delivery) : 0),
        revenue: acc.revenue + (r.totalRevenue !== '' ? Number(r.totalRevenue) : 0),
        closing: acc.closing + (r.closingCash !== '' ? Number(r.closingCash) : 0),
      }),
      { opening: 0, transfer: 0, cash: 0, credit: 0, delivery: 0, revenue: 0, closing: 0 }
    );
  }, [rows]);

  // Date range label
  const summaryDateRangeLabel = useMemo(() => {
    if (displayedDays.length === 0) return '';
    const first = displayedDays[0].rawDate;
    const last = displayedDays[displayedDays.length - 1].rawDate;
    const firstStr = format(first, 'd MMM yyyy', { locale: th });
    const lastStr = format(last, 'd MMM yyyy', { locale: th });
    return firstStr === lastStr ? firstStr : `${firstStr} – ${lastStr}`;
  }, [displayedDays]);

  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const yesterdayStr = format(subDays(new Date(), 1), 'yyyy-MM-dd');
  const defaultPeriodRange = useMemo(() => {
    const r = getDefaultDateRange(currentBranch);
    return {
      start: format(r.start, 'yyyy-MM-dd'),
      end: format(r.end, 'yyyy-MM-dd'),
    };
  }, [currentBranch]);
  const activeQuickMode: 'today' | 'yesterday' | 'period' | 'custom' =
    appliedRange.start === todayStr && appliedRange.end === todayStr
      ? 'today'
      : appliedRange.start === yesterdayStr && appliedRange.end === yesterdayStr
        ? 'yesterday'
        : appliedRange.start === defaultPeriodRange.start && appliedRange.end === defaultPeriodRange.end
          ? 'period'
          : 'custom';

  // Apply new date range from inputs
  const handleApplyRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!startDateStr || !endDateStr) return;
    setAppliedRange({
      start: startDateStr,
      end: endDateStr,
    });
  };

  return (
    <div className="space-y-3.5">
      {/* Toast Notification */}
      {saveStatus && (
        <div className={`p-3 rounded-xl border flex items-center justify-between shadow-md transition-all ${
          saveStatus.type === 'success' 
            ? 'bg-brand-tint border-brand-accent text-brand-dark' 
            : saveStatus.type === 'error'
            ? 'bg-rose-50 border-rose-300 text-rose-800'
            : 'bg-amber-50 border-amber-300 text-amber-800'
        }`}>
          <div className="flex items-center gap-2 text-[10px] md:text-[11px] font-semibold">
            {saveStatus.type === 'success' && <CheckCircle2 size={15} className="text-brand-accent-text shrink-0" />}
            {saveStatus.type === 'error' && <AlertCircle size={15} className="text-rose-600 shrink-0" />}
            {saveStatus.type === 'info' && <Info size={15} className="text-amber-600 shrink-0" />}
            <span>{saveStatus.message}</span>
          </div>
        </div>
      )}

      {/* Warning banner if Supabase table is missing */}
      {tableExistsWarning && (
        <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[10px] md:text-[11px] flex items-start gap-2">
          <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-bold">{tableExistsWarning}</p>
            <p className="text-[9.5px] md:text-[10.5px] text-amber-700 mt-0.5">
              คอลัมน์ในตาราง daily_sales_records: <code className="bg-amber-100 px-1 py-0.5 rounded text-[9.5px] md:text-[10.5px]">date, branch, opening_cash, transfer, cash, credit_card, delivery, total_revenue, closing_cash, note, recorded_by, created_at</code>
            </p>
          </div>
        </div>
      )}

      <div ref={exportAreaRef} className="space-y-3.5">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          PAGE HEADER CARD (FIX 3: Clean 2-row Layout)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="bg-white rounded-2xl border border-brand-border p-4 sm:p-5 shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.08)]">
        {/* ROW 1: Title block (left) + Period Navigation (right) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 w-full">
          
          {/* LEFT: Title, Badge & Subtitle */}
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-[10px] bg-brand-tint flex items-center justify-center text-brand-accent-text border border-brand-border/50 shadow-xs shrink-0 p-2">
              <BookOpen size={18} />
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center flex-wrap gap-1.5">
                <h1 className="text-[14px] md:text-[15px] font-[700] text-brand-dark tracking-tight leading-snug">
                  บันทึกยอดขายประจำวัน
                </h1>
                <span className="text-[10px] md:text-[11px] font-[600] text-brand-accent-text bg-brand-tint px-[7px] py-[2px] rounded-[5px] border border-brand-border whitespace-nowrap">
                  สาขา {currentBranch}
                </span>
              </div>
              <p className="text-[10px] md:text-[11px] text-brand-muted mt-0.5">
                บันทึกยอดรายรับและเงินสดประจำวัน
              </p>
            </div>
          </div>

          {/* RIGHT: [<] Period label [>] */}
          <div className="flex items-center gap-1.5 self-start md:self-auto shrink-0">
            <button
              type="button"
              onClick={() => handleNavigatePeriod('prev')}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-brand-border hover:bg-brand-tint text-brand-accent-text flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0"
              title="ช่วงเวลาก่อนหน้า"
            >
              <ChevronLeft size={14} />
            </button>

            <span className="h-[36px] md:h-[30px] inline-flex items-center text-[10px] md:text-[11px] font-[600] text-brand-dark bg-brand-tint px-3 rounded-[8px] border border-brand-border/40 whitespace-nowrap shadow-2xs tabular-nums">
              {appliedRange.start === appliedRange.end ? `วันที่: ${summaryDateRangeLabel}` : `ช่วง: ${summaryDateRangeLabel}`}
            </span>

            <button
              type="button"
              onClick={() => handleNavigatePeriod('next')}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] rounded-[8px] bg-white border border-brand-border hover:bg-brand-tint text-brand-accent-text flex items-center justify-center transition-colors cursor-pointer shadow-2xs shrink-0"
              title="ช่วงเวลาถัดไป"
            >
              <ChevronRight size={14} />
            </button>
          </div>

        </div>

        {/* DIVIDER BETWEEN ROW 1 AND ROW 2 */}
        <div className="h-[1px] bg-brand-canvas my-3 w-full" />

        {/* ROW 2: Quick Filter (Today/Yesterday/Period) + Admin Date inputs (left) + Action buttons (right) */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 w-full">
          {/* LEFT: Quick Filter + Admin Date Pickers */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center bg-brand-canvas p-0.5 rounded-[8px] border border-brand-border shrink-0" role="group" aria-label="ตัวกรองวันที่ด่วน">
              <button
                type="button"
                onClick={() => handleQuickFilter('today')}
                className={`px-2.5 min-h-[34px] md:min-h-0 md:h-[26px] rounded-[6px] text-[10px] md:text-[11px] font-[600] transition-colors cursor-pointer whitespace-nowrap ${
                  activeQuickMode === 'today'
                    ? 'bg-brand-accent-text text-white shadow-2xs'
                    : 'text-brand-dark hover:bg-brand-tint/70'
                }`}
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => handleQuickFilter('yesterday')}
                className={`px-2.5 min-h-[34px] md:min-h-0 md:h-[26px] rounded-[6px] text-[10px] md:text-[11px] font-[600] transition-colors cursor-pointer whitespace-nowrap ${
                  activeQuickMode === 'yesterday'
                    ? 'bg-brand-accent-text text-white shadow-2xs'
                    : 'text-brand-dark hover:bg-brand-tint/70'
                }`}
              >
                Yesterday
              </button>
              <button
                type="button"
                onClick={() => handleQuickFilter('period')}
                className={`px-2.5 min-h-[34px] md:min-h-0 md:h-[26px] rounded-[6px] text-[10px] md:text-[11px] font-[600] transition-colors cursor-pointer whitespace-nowrap ${
                  activeQuickMode === 'period'
                    ? 'bg-brand-accent-text text-white shadow-2xs'
                    : 'text-brand-dark hover:bg-brand-tint/70'
                }`}
              >
                รอบนี้
              </button>
            </div>

            {canEditDate && (
              <form onSubmit={handleApplyRange} className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                <span className="text-[10px] md:text-[11px] text-brand-muted whitespace-nowrap">เริ่มต้น:</span>
                <input
                  type="date"
                  value={startDateStr}
                  max={endDateStr || undefined}
                  onChange={(e) => {
                    const next = normalizeDateRange(e.target.value, endDateStr, 'start');
                    setStartDateStr(next.startDate);
                    setEndDateStr(next.endDate);
                  }}
                  className="bg-white border border-brand-border rounded-[8px] px-2.5 py-1 text-[10px] md:text-[11px] text-brand-dark w-[136px] sm:w-[128px] h-[38px] md:h-[32px] focus:outline-none focus:border-brand-accent tabular-nums"
                />

                <span className="text-[10px] md:text-[11px] text-brand-muted whitespace-nowrap ml-0.5 sm:ml-0">สิ้นสุด:</span>
                <input
                  type="date"
                  value={endDateStr}
                  min={startDateStr || undefined}
                  onChange={(e) => {
                    const next = normalizeDateRange(startDateStr, e.target.value, 'end');
                    setStartDateStr(next.startDate);
                    setEndDateStr(next.endDate);
                  }}
                  className="bg-white border border-brand-border rounded-[8px] px-2.5 py-1 text-[10px] md:text-[11px] text-brand-dark w-[136px] sm:w-[128px] h-[38px] md:h-[32px] focus:outline-none focus:border-brand-accent tabular-nums"
                />

                <button
                  type="submit"
                  className="bg-brand-accent-text hover:bg-brand-accent-dark text-white text-[10px] md:text-[11px] font-[600] rounded-[8px] px-3 py-[6px] h-[38px] md:h-[32px] transition-colors cursor-pointer shadow-xs flex items-center gap-1 shrink-0"
                >
                  <RefreshCw size={12} />
                  <span>ดูช่วงนี้</span>
                </button>
              </form>
            )}
          </div>

          {/* RIGHT: Action Buttons (Save + Export Dropdown) */}
          <div className="flex items-center gap-1.5 w-full sm:w-auto sm:ml-auto relative flex-wrap justify-start sm:justify-end" data-export-ignore="true">
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving}
                className={`flex items-center gap-1.5 text-white text-[10px] md:text-[11px] font-[600] rounded-[8px] px-3.5 py-[6px] h-[38px] md:h-[32px] transition-all shadow-xs disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                  justSaved
                    ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-400/50'
                    : isDirty 
                      ? 'bg-brand-dark-hover hover:bg-brand-dark-hover ring-2 ring-amber-400/70' 
                      : 'bg-brand-dark hover:bg-brand-dark-hover'
                }`}
              >
                {isSaving ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>กำลังบันทึก...</span>
                  </>
                ) : justSaved ? (
                  <>
                    <CheckCircle2 size={13} className="text-white" />
                    <span>บันทึกสำเร็จ</span>
                  </>
                ) : (
                  <>
                    <Save size={13} />
                    <span>บันทึกข้อมูล</span>
                    {isDirty && (
                      <span 
                        className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse ml-0.5" 
                        title="มีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก" 
                      />
                    )}
                  </>
                )}
              </button>
            )}

            {/* Export Dropdown (Excel + PNG + PDF) */}
            <div className="relative" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setIsExportOpen(!isExportOpen)}
                className="flex items-center gap-1 bg-white border border-brand-border hover:bg-brand-canvas text-brand-dark text-[10px] md:text-[11px] font-[500] rounded-[8px] px-2.5 py-[6px] h-[38px] md:h-[32px] transition-colors shadow-2xs cursor-pointer whitespace-nowrap"
                title="ส่งออกข้อมูล (Excel, รูปภาพ .png, PDF)"
              >
                <Download size={13} className="text-brand-accent-text" />
                <span>ส่งออก</span>
                <ChevronDown size={11} className={`text-brand-accent-text transition-transform duration-150 ${isExportOpen ? 'rotate-180' : ''}`} />
              </button>

              {isExportOpen && (
                <div className="absolute right-0 mt-1.5 w-44 md:w-40 bg-white rounded-xl shadow-lg border border-brand-border py-1 z-50 animate-in fade-in zoom-in-95 duration-100">
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportOpen(false);
                      handleExportExcel();
                    }}
                    className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download size={13} className="text-brand-accent-text" />
                    <span>Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportOpen(false);
                      exportElementToPng({
                        targetRef: exportAreaRef,
                        fileName: `Daily_Sales_${currentBranch}_${appliedRange.start}_to_${appliedRange.end}`,
                        backgroundColor: '#F7F7F5',
                      });
                    }}
                    className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ImageIcon size={13} className="text-brand-accent-text" />
                    <span>รูปภาพ (.png)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportOpen(false);
                      window.print();
                    }}
                    className="w-full px-3 py-2.5 md:py-2 text-left text-[10px] md:text-[11px] font-medium text-brand-dark hover:bg-brand-tint flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Printer size={13} className="text-brand-accent-text" />
                    <span>PDF / พิมพ์</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          TABLE CARD (Zero horizontal scroll on 768px, Sticky Header & Summary)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div 
        style={{
          position: 'relative',
        }}
        className="max-h-[58dvh] md:max-h-[calc(100vh-280px)] overflow-y-auto overflow-x-auto overscroll-none bg-white rounded-xl border border-brand-border shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.06)] [&::-webkit-scrollbar]:w-[6px] [&::-webkit-scrollbar]:h-[6px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-brand-muted-soft [&::-webkit-scrollbar-thumb]:rounded-[3px] hover:[&::-webkit-scrollbar-thumb]:bg-brand-muted"
      >
        <table 
          style={{ tableLayout: 'fixed', width: '100%' }} 
          className="w-full min-w-[780px] text-left border-collapse"
        >
          <colgroup><col style={{ width: '92px' }} /><col style={{ width: '78px' }} /><col style={{ width: '70px' }} /><col style={{ width: '70px' }} /><col style={{ width: '76px' }} /><col style={{ width: '76px' }} /><col style={{ width: '78px' }} /><col style={{ width: '82px' }} /><col style={{ width: 'auto' }} /></colgroup>

          {/* Frozen Sticky Header (Change 1: Full Visibility & Wrapping) */}
          <thead className="sticky top-0 z-10 bg-brand-dark">
            <tr className="bg-brand-dark text-white text-[10px] md:text-[11px] font-[600] border-b border-brand-dark-hover">
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                วันที่
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                เงินสดตั้งต้น
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                เงินโอน
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                เงินสด
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                บัตรเครดิต
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                Delivery
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                รายรับรวม
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                เงินสดปิดร้าน
              </th>
              <th 
                style={{ height: 'auto', minHeight: '40px', padding: '6px 4px', whiteSpace: 'normal', wordBreak: 'break-word', textAlign: 'center', verticalAlign: 'middle', lineHeight: 1.3 }}
                className="sticky top-0 bg-brand-dark"
              >
                หมายเหตุ
              </th>
            </tr>
          </thead>

          {/* Table Body */}
          <tbody className="divide-y divide-brand-canvas text-[9.5px] md:text-[10.5px]">
            {rows.map((row, index) => {
              const dayOfWeek = displayedDays[index]?.dayOfWeek ?? new Date(row.date).getDay();
              const dayColor = DAY_COLORS[dayOfWeek] || { bg: 'var(--color-brand-canvas)', text: 'var(--color-brand-dark)', fontWeight: 600 };

              return (
                <tr 
                  key={row.date}
                  className={`transition-colors hover:bg-brand-tint/40 align-top ${
                    index % 2 === 0 ? 'bg-white' : 'bg-brand-surface-subtle'
                  }`}
                  style={{ minHeight: '32px' }}
                >
                  {/* 1. วันที่ (Compact Abbreviation "จ. 28/09") */}
                  <td 
                    style={{
                      backgroundColor: dayColor.bg,
                      color: dayColor.text,
                      fontWeight: dayColor.fontWeight,
                    }}
                    className="py-1.5 px-1 text-center border-r border-brand-border whitespace-nowrap align-middle text-[9.5px] md:text-[10.5px] tabular-nums"
                  >
                    {row.dayLabel}
                  </td>

                  {/* 2. เงินในลิ้นชักตั้งต้น (Integer only) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      disabled={isReadOnly}
                      value={row.openingCash === '' ? '' : row.openingCash}
                      onChange={(e) => handleChange(index, 'openingCash', e.target.value)}
                      placeholder="0"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 3. เงินโอน (Integer only) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      disabled={isReadOnly}
                      value={row.transfer === '' ? '' : row.transfer}
                      onChange={(e) => handleChange(index, 'transfer', e.target.value)}
                      placeholder="0"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 4. เงินสด (Integer only) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      disabled={isReadOnly}
                      value={row.cash === '' ? '' : row.cash}
                      onChange={(e) => handleChange(index, 'cash', e.target.value)}
                      placeholder="0"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 5. บัตรเครดิต (2 decimal places) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isReadOnly}
                      value={row.creditCard === '' ? '' : row.creditCard}
                      onChange={(e) => handleChange(index, 'creditCard', e.target.value)}
                      placeholder="0.00"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 6. Delivery (2 decimal places) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      disabled={isReadOnly}
                      value={row.delivery === '' ? '' : row.delivery}
                      onChange={(e) => handleChange(index, 'delivery', e.target.value)}
                      placeholder="0.00"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 7. รายรับรวม (Integer only) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      disabled={isReadOnly}
                      value={row.totalRevenue === '' ? '' : row.totalRevenue}
                      onChange={(e) => handleChange(index, 'totalRevenue', e.target.value)}
                      placeholder="0"
                      style={{ padding: '3px 5px' }}
                      className={`w-full h-[26px] md:h-[28px] border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right placeholder-brand-muted-soft transition-colors focus:outline-none focus:border-brand-accent disabled:opacity-80 disabled:cursor-not-allowed ${
                        row.isAutoCalculated && row.totalRevenue !== ''
                          ? 'bg-brand-tint border-brand-accent text-brand-accent-text font-[600]'
                          : 'bg-white border-brand-border text-brand-dark focus:bg-brand-tint'
                      }`}
                      title={row.isAutoCalculated ? 'คำนวณอัตโนมัติจาก เงินโอน + เงินสด + บัตรเครดิต + Delivery' : 'ยอดที่ระบุเอง'}
                    />
                  </td>

                  {/* 7. เงินในลิ้นชักตอนปิดร้าน (Integer only) */}
                  <td className="py-1 px-1 align-top">
                    <input
                      type="number"
                      step="1"
                      min="0"
                      disabled={isReadOnly}
                      value={row.closingCash === '' ? '' : row.closingCash}
                      onChange={(e) => handleChange(index, 'closingCash', e.target.value)}
                      placeholder="0"
                      style={{ padding: '3px 5px' }}
                      className="w-full h-[26px] md:h-[28px] bg-white border border-brand-border rounded-[4px] font-[400] text-[9.5px] md:text-[10.5px] tabular-nums text-right text-brand-dark placeholder-brand-muted-soft focus:outline-none focus:border-brand-accent focus:bg-brand-tint transition-colors disabled:bg-brand-surface-subtle disabled:opacity-80 disabled:cursor-not-allowed"
                    />
                  </td>

                  {/* 8. หมายเหตุ (Multi-notes system & Auto Word-wrap with Inline Edit) */}
                  <td className="py-1 px-1.5 align-top">
                    <div className="space-y-1">
                      {/* Notes list */}
                      {row.notes && row.notes.length > 0 && (
                        <div className="space-y-0.5">
                          {row.notes.map((noteItem, nIdx) => {
                            const isEditingThisNote = editingNote !== null && editingNote.rowIndex === index && editingNote.noteIndex === nIdx;

                            if (isEditingThisNote) {
                              return (
                                <div 
                                  key={nIdx}
                                  className="flex items-start gap-1 text-[9.5px] md:text-[10.5px] text-brand-dark leading-tight w-full my-0.5"
                                >
                                  <span className="text-brand-accent-text shrink-0 mt-1">•</span>
                                  <textarea
                                    autoFocus
                                    rows={1}
                                    ref={(el) => { if (el) autoExpand(el); }}
                                    value={editingNote.text}
                                    onInput={(e) => autoExpand(e.target as HTMLTextAreaElement)}
                                    onChange={(e) => setEditingNote(prev => prev ? { ...prev, text: e.target.value } : null)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' && !e.shiftKey) {
                                        e.preventDefault();
                                        saveEditNote();
                                      } else if (e.key === 'Escape') {
                                        cancelEditNote();
                                      }
                                    }}
                                    onBlur={() => {
                                      setTimeout(() => {
                                        if (editingNote) saveEditNote();
                                      }, 150);
                                    }}
                                    placeholder="แก้ไขหมายเหตุ..."
                                    style={{
                                      resize: 'none',
                                      overflow: 'hidden',
                                      minHeight: '24px',
                                      lineHeight: '1.4',
                                      padding: '2px 5px',
                                      whiteSpace: 'pre-wrap',
                                      wordBreak: 'break-word',
                                    }}
                                    className="flex-1 bg-white border border-brand-accent rounded-[4px] text-left text-[9.5px] md:text-[10.5px] text-brand-dark focus:outline-none focus:ring-1 focus:ring-brand-accent"
                                  />
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      saveEditNote();
                                    }}
                                    title="บันทึกการแก้ไข"
                                    className="text-status-success bg-status-success-bg hover:bg-[#BBF7D0] p-1 rounded-[3px] cursor-pointer shrink-0 transition-colors mt-0.5"
                                  >
                                    <Check size={10} />
                                  </button>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      cancelEditNote();
                                    }}
                                    title="ยกเลิก"
                                    className="text-status-danger bg-status-danger-bg hover:bg-status-danger-border p-1 rounded-[3px] cursor-pointer shrink-0 transition-colors mt-0.5"
                                  >
                                    <X size={10} />
                                  </button>
                                </div>
                              );
                            }

                            return (
                              <div 
                                key={nIdx}
                                className="flex items-start gap-1 text-[9.5px] md:text-[10.5px] text-brand-dark leading-tight group rounded-[3px] p-0.5 -mx-0.5 transition-colors"
                              >
                                <span className="text-brand-accent-text shrink-0">•</span>
                                <span 
                                  onClick={!isReadOnly ? () => startEditNote(index, nIdx, noteItem) : undefined}
                                  title={!isReadOnly ? "คลิกเพื่อแก้ไขหมายเหตุ" : undefined}
                                  className={`flex-1 break-words whitespace-pre-wrap rounded-[3px] px-0.5 py-[1px] transition-colors ${!isReadOnly ? 'cursor-pointer hover:bg-brand-tint hover:text-brand-accent-text' : ''}`}
                                >
                                  {noteItem}
                                </span>
                                {!isReadOnly && (
                                  <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                                    <button
                                      type="button"
                                      onClick={() => startEditNote(index, nIdx, noteItem)}
                                      className="text-brand-muted-soft hover:text-brand-accent-text hover:bg-brand-tint p-0.5 rounded-[3px] cursor-pointer transition-colors"
                                      title="แก้ไขหมายเหตุ"
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteNote(index, nIdx)}
                                      className="text-brand-muted-soft hover:text-status-danger hover:bg-status-danger-bg p-0.5 rounded-[3px] cursor-pointer transition-colors"
                                      title="ลบหมายเหตุนี้"
                                    >
                                      <X size={10} />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Adding Note Textarea or "+ เพิ่มหมายเหตุ" button */}
                      {!isReadOnly && (activeNoteInputIdx === index ? (
                        <div className="mt-1">
                          <textarea
                            autoFocus
                            rows={1}
                            value={newNoteText}
                            onInput={(e) => autoExpand(e.target as HTMLTextAreaElement)}
                            onChange={(e) => setNewNoteText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleAddNote(index, newNoteText);
                              } else if (e.key === 'Escape') {
                                setActiveNoteInputIdx(null);
                                setNewNoteText('');
                              }
                            }}
                            onBlur={() => {
                              if (newNoteText.trim()) {
                                handleAddNote(index, newNoteText);
                              } else {
                                setActiveNoteInputIdx(null);
                              }
                            }}
                            placeholder="พิมพ์หมายเหตุ (กด Enter เพื่อบันทึก)..."
                            style={{
                              resize: 'none',
                              overflow: 'hidden',
                              minHeight: '24px',
                              lineHeight: '1.4',
                              padding: '3px 5px',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                            }}
                            className="w-full bg-white border border-brand-accent rounded-[4px] text-left text-[9.5px] md:text-[10.5px] text-brand-dark focus:outline-none focus:bg-brand-tint"
                          />
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNote(null);
                            setActiveNoteInputIdx(index);
                            setNewNoteText('');
                          }}
                          className="flex items-center gap-0.5 text-[9.5px] md:text-[10.5px] text-brand-accent-text hover:text-brand-dark cursor-pointer pt-0.5 transition-colors whitespace-nowrap"
                        >
                          <Plus size={10} className="text-brand-accent-text" />
                          <span>เพิ่มหมายเหตุ</span>
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>

          {/* Sticky Frozen Summary Row */}
          <tfoot className="sticky bottom-0 z-10 bg-brand-tint">
            <tr 
              style={{ background: 'var(--color-brand-tint)', borderTop: '2px solid var(--color-brand-accent)' }}
              className="text-brand-dark text-[9.5px] md:text-[10.5px] font-[700] shadow-xs"
            >
              {/* 1. Date range label */}
              <td className="py-2 px-1 text-center border-r border-brand-border font-[700] text-brand-dark whitespace-nowrap sticky bottom-0 bg-brand-tint tabular-nums">
                รวม ({displayedDays.length} วัน)
              </td>

              {/* 2. เงินในลิ้นชักตั้งต้น */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.opening > 0 ? Math.round(totals.opening).toLocaleString('th-TH') : '0'}
              </td>

              {/* 3. เงินโอน */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.transfer > 0 ? Math.round(totals.transfer).toLocaleString('th-TH') : '0'}
              </td>

              {/* 4. เงินสด */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.cash > 0 ? Math.round(totals.cash).toLocaleString('th-TH') : '0'}
              </td>

              {/* 5. บัตรเครดิต */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.credit > 0 
                  ? totals.credit.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) 
                  : '0.00'}
              </td>

              {/* 6. Delivery */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.delivery > 0 
                  ? totals.delivery.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) 
                  : '0.00'}
              </td>

              {/* 7. รายรับรวม */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-dark font-[800] sticky bottom-0 bg-brand-tint">
                {totals.revenue > 0 ? Math.round(totals.revenue).toLocaleString('th-TH') : '0'}
              </td>

              {/* 7. เงินในลิ้นชักตอนปิดร้าน */}
              <td className="py-2 px-1 text-right tabular-nums text-brand-accent-text sticky bottom-0 bg-brand-tint">
                {totals.closing > 0 ? Math.round(totals.closing).toLocaleString('th-TH') : '0'}
              </td>

              {/* 8. หมายเหตุ */}
              <td className="py-2 px-1.5 text-left text-[9.5px] md:text-[10.5px] text-brand-muted font-normal sticky bottom-0 bg-brand-tint">
                ยอดรวมประจำรอบ
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      </div>
    </div>
  );
}

export default DailySalesRecord;
