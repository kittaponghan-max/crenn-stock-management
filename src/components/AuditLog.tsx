import React from 'react';
import {
  LogEntry,
  Ingredient,
  ReceivingRecord,
  StockRecord,
  StockCorrectionRequest,
  StockCorrectionItem,
  StockSubmitChangeItem,
} from '../types';
import { format } from 'date-fns';
import { cn } from '../lib/utils';
import { 
  History, 
  User, 
  Clock, 
  FileText, 
  Search, 
  ClipboardList, 
  ChevronLeft, 
  ChevronRight, 
  CheckCircle2, 
  Circle, 
  Coffee, 
  Calendar, 
  Sparkles, 
  Package, 
  Printer, 
  ChevronDown, 
  FileDown, 
  Trash2, 
  RefreshCw, 
  AlertCircle,
  AlertTriangle,
  RotateCcw,
  Image as ImageIcon,
  Pencil,
  FileEdit,
  X,
  Check,
  XCircle,
  Plus,
  Send,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { canViewPage, isReadOnlyPage, PagePermKey, RoleTemplateMap } from '../utils/permissions';
import {
  inferLogDepartment,
  isStockCorrectionApprover,
  parseStockSubmitLog,
} from '../utils/stockCorrections';
import { normalizeStockDepartment } from '../utils/stockStatus';
import { exportElementToPng } from './ui';

type AuditTabKey = 'logs' | 'checklist' | 'receiving' | 'stockSubmit' | 'stockCorrections';

interface AuditLogProps {
  logs: LogEntry[];
  checklistRecords: any[];
  receivingRecords?: ReceivingRecord[];
  ingredients?: Ingredient[];
  stockRecord?: StockRecord;
  stockCorrectionRequests?: StockCorrectionRequest[];
  initialTab?: AuditTabKey;
  onDeleteReceivingRecord?: (id: string) => void;
  onRollbackStockSubmit?: (payload: {
    log: LogEntry;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    changes: StockSubmitChangeItem[];
    reason: string;
  }) => Promise<boolean>;
  onQuickEditStockSubmit?: (payload: {
    logId?: string;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    updates: Array<{
      ingredientId: string;
      ingredientName: string;
      unit: string;
      oldVal: number | string;
      newVal: number;
    }>;
    reason: string;
  }) => Promise<boolean>;
  onCreateStockCorrectionRequest?: (payload: {
    department: 'Bar' | 'Bakery';
    targetDate: string;
    reason: string;
    items: StockCorrectionItem[];
    sourceLogId?: string;
  }) => Promise<boolean>;
  onApproveStockCorrectionRequest?: (requestId: string, reviewNote?: string) => Promise<boolean>;
  onRejectStockCorrectionRequest?: (requestId: string, reviewNote: string) => Promise<boolean>;
  isReadOnly?: boolean;
  branch?: 'Rayong' | 'Bangkok';
  user?: any;
  roleTemplates?: RoleTemplateMap;
}

export function AuditLog({ 
  logs, 
  checklistRecords, 
  receivingRecords = [], 
  ingredients = [], 
  stockRecord = {},
  stockCorrectionRequests = [],
  initialTab = 'logs', 
  onDeleteReceivingRecord, 
  onRollbackStockSubmit,
  onQuickEditStockSubmit,
  onCreateStockCorrectionRequest,
  onApproveStockCorrectionRequest,
  onRejectStockCorrectionRequest,
  isReadOnly = false,
  branch,
  user,
  roleTemplates = {}
}: AuditLogProps) {
  const currentBranch = branch || (() => {
    try {
      const raw = localStorage.getItem('cafe-user');
      if (raw) {
        const u = JSON.parse(raw);
        if (u.branch) return u.branch;
      }
    } catch (e) {}
    return 'Rayong';
  })();

  const TAB_PERM_MAP: Record<AuditTabKey, PagePermKey> = {
    logs: 'history_edit',
    stockSubmit: 'history_stock',
    stockCorrections: 'history_stock',
    checklist: 'history_checkin',
    receiving: 'history_receiving',
  };

  const canApproveCorrection = React.useMemo(
    () => isStockCorrectionApprover(user, roleTemplates),
    [user, roleTemplates]
  );

  const visibleTabs = React.useMemo(() => {
    const allTabs: AuditTabKey[] = ['logs', 'stockSubmit', 'stockCorrections', 'checklist', 'receiving'];
    if (!user) return allTabs;
    return allTabs.filter((tab) => {
      if (tab === 'stockCorrections') {
        return (
          canViewPage(user, 'history_stock', roleTemplates) ||
          canViewPage(user, 'bar_stockcount', roleTemplates) ||
          canViewPage(user, 'kitchen_stockcount', roleTemplates)
        );
      }
      return canViewPage(user, TAB_PERM_MAP[tab], roleTemplates);
    });
  }, [user, roleTemplates]);

  const [searchTerm, setSearchTerm] = React.useState('');
  const [activeTab, setActiveTab] = React.useState<AuditTabKey>(initialTab);
  const [correctionStatusFilter, setCorrectionStatusFilter] = React.useState<'all' | 'pending' | 'approved' | 'rejected'>('all');

  const [actionFeedback, setActionFeedback] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Admin Rollback modal state
  const [rollbackTarget, setRollbackTarget] = React.useState<{
    log: LogEntry;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    changes: StockSubmitChangeItem[];
  } | null>(null);
  const [rollbackReason, setRollbackReason] = React.useState('');
  const [isProcessingRollback, setIsProcessingRollback] = React.useState(false);

  // Admin Quick Edit modal state
  const [quickEditTarget, setQuickEditTarget] = React.useState<{
    logId?: string;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    rows: Array<{
      ingredientId: string;
      ingredientName: string;
      unit: string;
      oldVal: number | string;
      newVal: string;
      isDirty: boolean;
    }>;
  } | null>(null);
  const [quickEditSearch, setQuickEditSearch] = React.useState('');
  const [quickEditReason, setQuickEditReason] = React.useState('');
  const [isProcessingQuickEdit, setIsProcessingQuickEdit] = React.useState(false);

  // Staff Request Correction modal state (triggered from stockSubmit card or stockCorrections tab)
  const [requestTarget, setRequestTarget] = React.useState<{
    sourceLogId?: string;
    dateKey: string;
    department: 'Bar' | 'Bakery';
    items: StockCorrectionItem[];
  } | null>(null);
  const [requestReason, setRequestReason] = React.useState('');
  const [requestSearch, setRequestSearch] = React.useState('');
  const [isSubmittingRequest, setIsSubmittingRequest] = React.useState(false);

  // Approval / Rejection inline note map
  const [reviewNotes, setReviewNotes] = React.useState<Record<string, string>>({});
  const [processingRequestId, setProcessingRequestId] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [visibleTabs, activeTab]);

  const effectiveReadOnly = isReadOnly || (user ? isReadOnlyPage(user, TAB_PERM_MAP[activeTab], roleTemplates) : false);
  const [expandedLogIds, setExpandedLogIds] = React.useState<Record<string, boolean>>({});
  const [selectedRecord, setSelectedRecord] = React.useState<any | null>(null);
  const [isExportDropdownOpen, setIsExportDropdownOpen] = React.useState(false);

  // Reliable data fetching state & real-time sync
  const [liveLogs, setLiveLogs] = React.useState<LogEntry[]>([]);
  const [liveChecklists, setLiveChecklists] = React.useState<any[]>([]);
  const [liveReceiving, setLiveReceiving] = React.useState<ReceivingRecord[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [lastFetch, setLastFetch] = React.useState<Date>(new Date());

  const fetchData = React.useCallback(async () => {
    if (!supabase) {
      try {
        const savedLogs = localStorage.getItem(`cafe-audit-logs-${currentBranch}`);
        setLiveLogs(savedLogs ? JSON.parse(savedLogs) : []);
        const savedCheck = localStorage.getItem(`cafe-checklist-records-${currentBranch}`);
        setLiveChecklists(savedCheck ? JSON.parse(savedCheck) : []);
        const savedRec = localStorage.getItem(`cafe-receiving-records-${currentBranch}`);
        setLiveReceiving(savedRec ? JSON.parse(savedRec) : []);
      } catch (e) {
        setLiveLogs([]);
        setLiveChecklists([]);
        setLiveReceiving([]);
      }
      setLoading(false);
      return;
    }
    try {
      setLoading(true);

      const [
        { data: logsData },
        { data: checkData },
        { data: recData }
      ] = await Promise.all([
        supabase.from('audit_logs').select('*').eq('branch', currentBranch).order('timestamp', { ascending: false }).limit(150),
        supabase.from('checklist_records').select('*').eq('branch', currentBranch).order('timestamp', { ascending: false }).limit(150),
        supabase.from('receiving_records').select('*').eq('branch', currentBranch).order('receive_date', { ascending: false }).limit(200)
      ]);

      if (logsData) {
        setLiveLogs(logsData.map((l: any) => ({
          id: l.id,
          timestamp: l.timestamp,
          userEmail: l.user_email,
          userRole: l.user_role,
          action: l.action,
          details: l.details
        })));
      } else {
        setLiveLogs([]);
      }

      if (checkData) {
        setLiveChecklists(checkData.map((c: any) => ({
          id: c.id,
          timestamp: c.timestamp,
          type: c.type,
          reportDate: c.report_date,
          reporterName: c.reporter_name,
          ...c.data
        })));
      } else {
        setLiveChecklists([]);
      }

      if (recData) {
        setLiveReceiving(recData.map((r: any) => ({
          id: r.id,
          date: r.receive_date,
          ingredientId: r.ingredient_id,
          supplier: r.supplier,
          quantity: r.quantity,
          expiryDate: r.expiry_date,
          userName: r.user_name || '-'
        })));
      } else {
        setLiveReceiving([]);
      }
    } catch (err: any) {
      console.error('Fetch exception in AuditLog:', err);
      try {
        const savedLogs = localStorage.getItem(`cafe-audit-logs-${currentBranch}`);
        setLiveLogs(savedLogs ? JSON.parse(savedLogs) : []);
        const savedCheck = localStorage.getItem(`cafe-checklist-records-${currentBranch}`);
        setLiveChecklists(savedCheck ? JSON.parse(savedCheck) : []);
        const savedRec = localStorage.getItem(`cafe-receiving-records-${currentBranch}`);
        setLiveReceiving(savedRec ? JSON.parse(savedRec) : []);
      } catch (e) {
        setLiveLogs([]);
        setLiveChecklists([]);
        setLiveReceiving([]);
      }
    } finally {
      setLoading(false);
      setLastFetch(new Date());
    }
  }, [currentBranch]);

  React.useEffect(() => {
    fetchData();
  }, [fetchData, currentBranch]);

  // Real-time Supabase subscriptions
  React.useEffect(() => {
    if (!supabase) return;

    const channel1 = supabase
      .channel(`audit-logs-rt-${currentBranch}-${Math.random().toString(36).substring(2, 7)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_logs' }, () => fetchData())
      .subscribe();

    const channel2 = supabase
      .channel(`checklist-rt-${currentBranch}-${Math.random().toString(36).substring(2, 7)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'checklist_records' }, () => fetchData())
      .subscribe();

    const channel3 = supabase
      .channel(`receiving-rt-${currentBranch}-${Math.random().toString(36).substring(2, 7)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'receiving_records' }, () => fetchData())
      .subscribe();

    return () => {
      supabase.removeChannel(channel1);
      supabase.removeChannel(channel2);
      supabase.removeChannel(channel3);
    };
  }, [fetchData, currentBranch]);

  React.useEffect(() => {
    const handleVis = () => {
      if (document.visibilityState === 'visible') fetchData();
    };
    const handleFoc = () => fetchData();
    document.addEventListener('visibilitychange', handleVis);
    window.addEventListener('focus', handleFoc);
    return () => {
      document.removeEventListener('visibilitychange', handleVis);
      window.removeEventListener('focus', handleFoc);
    };
  }, [fetchData]);

  // Use only records strictly fetched for the active branch
  const effectiveLogs = liveLogs;
  const effectiveChecklists = liveChecklists;
  const effectiveReceiving = liveReceiving;

  // Reset active tab when initialTab changes
  React.useEffect(() => {
    setActiveTab(initialTab);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [initialTab]);

  React.useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeTab]);

  const getIngredientName = (id: string) => {
    const ingredient = ingredients.find(i => i.id === id);
    return ingredient ? ingredient.name : 'ไม่ทราบชื่อ';
  };

  const getIngredientUnit = (id: string) => {
    const ingredient = ingredients.find(i => i.id === id);
    return ingredient ? ingredient.unit : '';
  };

  React.useEffect(() => {
    const handleClickOutside = () => {
      if (isExportDropdownOpen) setIsExportDropdownOpen(false);
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, [isExportDropdownOpen]);

  const exportExcel = async () => {
    if (!selectedRecord) return;
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();

    // Summary Sheet
    const summaryData = [
      ['รายงาน', `Bar ${selectedRecord.type}`],
      ['วันที่', format(new Date(selectedRecord.reportDate || selectedRecord.timestamp), 'dd/MM/yyyy')],
      ['ผู้ทำรายงาน', selectedRecord.reporterName || selectedRecord.userEmail || '-'],
      [],
    ];

    if (selectedRecord.type === 'Check-in' && selectedRecord.cashInDrawer) {
      summaryData.push(['เงินสดเริ่มต้น (บาท)', selectedRecord.cashInDrawer]);
      summaryData.push([]);
    }

    if (selectedRecord.type === 'Check-in' && selectedRecord.machineStatus && (selectedRecord.machineStatus.steamBoiler || selectedRecord.machineStatus.pumpPressure || selectedRecord.machineStatus.temp)) {
      summaryData.push(['ตรวจความพร้อมเครื่องชง', '']);
      summaryData.push(['Steam Boiler (bar)', selectedRecord.machineStatus.steamBoiler || '-']);
      summaryData.push(['Pump Pressure (bar)', selectedRecord.machineStatus.pumpPressure || '-']);
      summaryData.push(['อุณหภูมิ (°C)', selectedRecord.machineStatus.temp || '-']);
      summaryData.push([]);
    }

    if (selectedRecord.type === 'Check-in' && selectedRecord.waterQuality) {
      summaryData.push(['ค่าน้ำ (ppm)', selectedRecord.waterQuality]);
      summaryData.push([]);
    }

    if (selectedRecord.type === 'Check-in' && selectedRecord.fridgeStatus && (selectedRecord.fridgeStatus.chillerStatus || selectedRecord.fridgeStatus.freezerStatus)) {
      summaryData.push(['อุณหภูมิตู้แช่เย็น', '']);
      summaryData.push(['สถานะ', selectedRecord.fridgeStatus.chillerStatus || '-']);
      summaryData.push(['อุณหภูมิ (°C)', selectedRecord.fridgeStatus.chillerTemp || '-']);
      summaryData.push(['อุณหภูมิตู้แช่แข็ง', '']);
      summaryData.push(['สถานะ', selectedRecord.fridgeStatus.freezerStatus || '-']);
      summaryData.push(['อุณหภูมิ (°C)', selectedRecord.fridgeStatus.freezerTemp || '-']);
      summaryData.push([]);
    }

    if (selectedRecord.type === 'Check-out' && selectedRecord.salesSummary?.total) {
      summaryData.push(['สรุปยอดขาย', '']);
      summaryData.push(['ยอดขายทั้งหมด', selectedRecord.salesSummary.total || '0']);
      summaryData.push(['เงินสดภายในลิ้นชักทั้งหมด', selectedRecord.salesSummary.totalCashInDrawer || '0']);
      summaryData.push(['เงินสด (Cash)', selectedRecord.salesSummary.cash || '0']);
      summaryData.push(['เงินโอน (Transfer)', selectedRecord.salesSummary.transfer || '0']);
      summaryData.push(['หมายเหตุ', selectedRecord.salesSummary.notes || '-']);
      summaryData.push([]);
    }

    if (selectedRecord.coffeeWeights && Object.keys(selectedRecord.coffeeWeights).length > 0) {
      summaryData.push(['น้ำหนักเมล็ดกาแฟ', 'ปริมาณ (กรัม)']);
      Object.entries(selectedRecord.coffeeWeights).forEach(([id, weight]) => {
        const ing = ingredients.find(i => i.id === id);
        if (ing) {
          summaryData.push([ing.name, String(weight)]);
        }
      });
      summaryData.push([]);
    }

    const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
    XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

    // Checklist Sheet
    if (selectedRecord.categories && selectedRecord.categories.length > 0) {
      const checklistData = [
        ['หมวดหมู่', 'รายการ', 'สถานะ']
      ];

      selectedRecord.categories.forEach((cat: any) => {
        cat.items.forEach((item: any) => {
          checklistData.push([cat.title, item.label, item.checked ? 'ผ่าน / เรียบร้อย' : 'ยังไม่เรียบร้อย']);
        });
      });

      const wsChecklist = XLSX.utils.aoa_to_sheet(checklistData);
      XLSX.utils.book_append_sheet(wb, wsChecklist, 'Checklist');
    }

    const dateStr = format(new Date(selectedRecord.reportDate || selectedRecord.timestamp), 'yyyyMMdd');
    XLSX.writeFile(wb, `Audit_${selectedRecord.type}_${dateStr}.xlsx`);
  };

  const exportPDF = async () => {
    if (!selectedRecord) return;
    const element = document.getElementById('audit-report');
    if (!element) return;

    try {
      const { toPng } = await import('html-to-image');
      const { jsPDF } = await import('jspdf');

      const imgData = await toPng(element, {
        backgroundColor: '#FFFFFF',
        pixelRatio: 2,
        filter: (node) => {
          if (node instanceof HTMLElement && node.classList?.contains('print:hidden')) {
            return false;
          }
          return true;
        }
      });

      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgProps = pdf.getImageProperties(imgData);
      
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      
      let heightLeft = pdfHeight;
      let position = 0;
      const pageHeight = pdf.internal.pageSize.getHeight();

      pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
      heightLeft -= pageHeight;

      while (heightLeft > 0) {
        position = heightLeft - pdfHeight;
        pdf.addPage();
        pdf.addImage(imgData, 'PNG', 0, position, pdfWidth, pdfHeight);
        heightLeft -= pageHeight;
      }

      const dateStr = format(new Date(selectedRecord.reportDate || selectedRecord.timestamp), 'yyyyMMdd');
      pdf.save(`Audit_${selectedRecord.type}_${dateStr}.pdf`);
    } catch (error) {
      console.warn('Error generating PDF:', error);
      alert('เกิดข้อผิดพลาดในการสร้างไฟล์ PDF โปรดลองอีกครั้ง');
    }
  };

  const stockSubmitLogs = effectiveLogs.filter(
    (log) =>
      log.action.includes('ส่งรายงาน') ||
      log.action.includes('กู้คืนยอดตรวจนับ') ||
      log.action.includes('แก้ยอดตรวจนับ')
  );

  const pendingCorrectionCount = React.useMemo(
    () => stockCorrectionRequests.filter((req) => req.status === 'pending').length,
    [stockCorrectionRequests]
  );

  const filteredCorrectionRequests = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stockCorrectionRequests
      .filter((req) => {
        if (correctionStatusFilter !== 'all' && req.status !== correctionStatusFilter) {
          return false;
        }
        if (!q) return true;
        return (
          req.requestedBy.toLowerCase().includes(q) ||
          req.targetDate.includes(q) ||
          req.reason.toLowerCase().includes(q) ||
          req.department.toLowerCase().includes(q) ||
          req.items.some((item) => item.ingredientName.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
  }, [stockCorrectionRequests, correctionStatusFilter, searchTerm]);

  const filteredLogs = effectiveLogs.filter(log => 
    !log.action.includes('ส่งรายงาน') && (
      log.action.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.details.toLowerCase().includes(searchTerm.toLowerCase()) ||
      log.userEmail.toLowerCase().includes(searchTerm.toLowerCase())
    )
  );

  const filteredStockSubmit = stockSubmitLogs.filter(log =>
    (log.action && log.action.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (log.details && log.details.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (log.userEmail && log.userEmail.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const filteredChecklist = effectiveChecklists.filter(record => 
    (record.type && record.type.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (record.timestamp && record.timestamp.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (record.reporterName && record.reporterName.toLowerCase().includes(searchTerm.toLowerCase())) ||
    (record.userEmail && record.userEmail.toLowerCase().includes(searchTerm.toLowerCase()))
  ).sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  const filteredReceiving = effectiveReceiving.filter(record => {
    const ingName = getIngredientName(record.ingredientId);
    return ingName.toLowerCase().includes(searchTerm.toLowerCase()) ||
           record.supplier.toLowerCase().includes(searchTerm.toLowerCase()) ||
           (record.userName && record.userName.toLowerCase().includes(searchTerm.toLowerCase()));
  }).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const openQuickEditForLog = (log: LogEntry) => {
    const parsed = parseStockSubmitLog(log);
    const dept = inferLogDepartment(log, ingredients);
    const dateKey = parsed.dateKey || format(new Date(log.timestamp), 'yyyy-MM-dd');

    const deptIngredients = ingredients.filter(
      (ing) => normalizeStockDepartment(ing.department) === dept
    );
    const changeMap = new Map<string, StockSubmitChangeItem>();
    parsed.changes.forEach((ch) => changeMap.set(ch.ingredientId, ch));

    const rows = deptIngredients.map((ing) => {
      const ch = changeMap.get(ing.id);
      const liveCell = stockRecord[dateKey]?.[ing.id];
      const liveRemaining =
        typeof liveCell === 'number'
          ? liveCell
          : liveCell && typeof liveCell.remaining === 'number'
          ? liveCell.remaining
          : undefined;

      const currentDisplay =
        liveRemaining !== undefined
          ? liveRemaining
          : ch
          ? ch.newVal
          : '';

      return {
        ingredientId: ing.id,
        ingredientName: ing.name,
        unit: ing.unit,
        oldVal: liveRemaining !== undefined ? liveRemaining : ch ? ch.newVal : '-',
        newVal: currentDisplay !== '' ? String(currentDisplay) : '',
        isDirty: false,
      };
    });

    // Prioritize items changed in this submission first
    rows.sort((a, b) => {
      const aInLog = changeMap.has(a.ingredientId) ? 0 : 1;
      const bInLog = changeMap.has(b.ingredientId) ? 0 : 1;
      return aInLog - bInLog;
    });

    setQuickEditTarget({
      logId: log.id,
      dateKey,
      department: dept,
      rows,
    });
    setQuickEditSearch('');
    setQuickEditReason('');
  };

  const openRequestModalForLog = (log: LogEntry) => {
    const parsed = parseStockSubmitLog(log);
    const dept = inferLogDepartment(log, ingredients);
    const dateKey = parsed.dateKey || format(new Date(log.timestamp), 'yyyy-MM-dd');

    const initialItems: StockCorrectionItem[] = parsed.changes.slice(0, 5).map((ch) => {
      const liveCell = stockRecord[dateKey]?.[ch.ingredientId];
      const liveVal =
        typeof liveCell === 'number'
          ? liveCell
          : liveCell && typeof liveCell.remaining === 'number'
          ? liveCell.remaining
          : Number(ch.newVal);
      return {
        ingredientId: ch.ingredientId,
        ingredientName: ch.ingredientName,
        unit: ch.unit,
        currentVal: Number.isNaN(liveVal) ? null : liveVal,
        requestedVal: Number.isNaN(liveVal) ? 0 : liveVal,
      };
    });

    setRequestTarget({
      sourceLogId: log.id,
      dateKey,
      department: dept,
      items: initialItems,
    });
    setRequestReason('');
    setRequestSearch('');
  };

  // Render Check-in / Check-out Detailed View
  if (selectedRecord) {
    return (
      <div className="w-full bg-white rounded-2xl shadow-[0_2px_8px_rgba(90,138,136,0.08)] border border-[#D4E4E3] overflow-hidden flex flex-col animate-in fade-in duration-200" id="audit-report">
        <div className="p-4 sm:p-5 border-b border-[#D4E4E3] bg-[#F0F5F4]/60 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setSelectedRecord(null)}
              data-export-ignore="true"
              className="w-[38px] h-[38px] md:w-[32px] md:h-[32px] flex items-center justify-center hover:bg-[#E8F3F2] rounded-[8px] transition-colors text-[#5A8A88] border border-[#D4E4E3] bg-white cursor-pointer shrink-0"
              title="ย้อนกลับ"
            >
              <ChevronLeft size={18} />
            </button>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className={`px-2 py-0.5 rounded text-[9.5px] md:text-[10.5px] font-semibold uppercase tracking-wider border ${
                  selectedRecord.type === 'Check-in' 
                    ? 'bg-[#DCFCE7] text-[#16A34A] border-[#BBF7D0]' 
                    : 'bg-[#FEF3C7] text-[#D97706] border-[#FDE68A]'
                }`}>
                  {selectedRecord.type}
                </span>
                <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">รายละเอียดรายงานตรวจสอบ</h2>
              </div>
              <div className="flex items-center gap-3 mt-1 flex-wrap">
                <p className="text-[#6B8F8E] text-[10px] md:text-[11px] flex items-center gap-1 tabular-nums">
                  <Clock size={12} className="text-[#5A8A88]" />
                  บันทึกเมื่อ {format(new Date(selectedRecord.timestamp), 'dd/MM/yyyy HH:mm:ss')}
                </p>
                {selectedRecord.reportDate && (
                  <p className="text-[#5A8A88] text-[10px] md:text-[11px] font-semibold flex items-center gap-1 tabular-nums">
                    <Calendar size={12} />
                    วันที่รายงาน: {format(new Date(selectedRecord.reportDate), 'dd/MM/yyyy')}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 print:hidden z-20">
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsExportDropdownOpen(!isExportDropdownOpen);
                }}
                className="flex items-center gap-1.5 bg-[#5A8A88] hover:bg-[#4A7A78] text-white h-[38px] md:h-[32px] px-3 rounded-[8px] text-[10px] md:text-[11px] font-medium transition-all shadow-xs cursor-pointer"
              >
                <Printer size={13} />
                <span>Export / Print</span>
                <ChevronDown size={12} className={cn("transition-transform", isExportDropdownOpen && "rotate-180")} />
              </button>

              {isExportDropdownOpen && (
                <div className="absolute right-0 mt-2 w-44 bg-white rounded-xl shadow-xl border border-[#D4E4E3] py-1.5 z-50 animate-in fade-in slide-in-from-top-2 duration-150 text-left">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      exportExcel();
                      setIsExportDropdownOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[10px] md:text-[11px] text-[#2D4A49] hover:bg-[#F0F5F4] transition-colors font-medium cursor-pointer"
                  >
                    <FileDown size={14} className="text-[#5A8A88]" />
                    Excel (.xlsx)
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsExportDropdownOpen(false);
                      const dateStr = format(new Date(selectedRecord.reportDate || selectedRecord.timestamp), 'yyyyMMdd');
                      exportElementToPng({
                        elementId: 'audit-report',
                        fileName: `Audit_${selectedRecord.type}_${dateStr}`,
                        backgroundColor: '#FFFFFF',
                      });
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[10px] md:text-[11px] text-[#2D4A49] hover:bg-[#F0F5F4] transition-colors font-medium cursor-pointer"
                  >
                    <ImageIcon size={14} className="text-[#5A8A88]" />
                    รูปภาพ (.png)
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      exportPDF();
                      setIsExportDropdownOpen(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[10px] md:text-[11px] text-[#2D4A49] hover:bg-[#F0F5F4] transition-colors font-medium cursor-pointer"
                  >
                    <Printer size={14} className="text-[#7A9E9C]" />
                    PDF / Print
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Modal / Report Body Content */}
        <div className="p-5 space-y-6 overflow-y-auto max-h-[72vh]">
          {/* Coffee Weights */}
          {selectedRecord.coffeeWeights && Object.keys(selectedRecord.coffeeWeights).length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[12px] md:text-[13px] font-bold text-[#6B8F8E] uppercase tracking-wider flex items-center gap-1.5">
                <Coffee size={13} className="text-[#5A8A88]" />
                น้ำหนักเมล็ดกาแฟก่อนใช้งาน
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                {Object.entries(selectedRecord.coffeeWeights).map(([id, weight]: [string, any]) => {
                  const ing = ingredients.find(i => i.id === id);
                  return (
                    <div key={id} className="bg-[#F0F5F4] p-2.5 rounded-lg border border-[#D4E4E3]">
                      <div className="text-[10px] md:text-[11px] font-medium text-[#6B8F8E] uppercase mb-0.5 truncate">
                        {ing ? ing.name : `ID: ${id}`}
                      </div>
                      <div className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] tabular-nums">
                        {weight} <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">กรัม</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Coffee Dial-in */}
          {selectedRecord.coffeeDialIn && Object.keys(selectedRecord.coffeeDialIn).length > 0 && (
            <div className="space-y-2">
              <h3 className="text-[12px] md:text-[13px] font-bold text-[#6B8F8E] uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#5A8A88]" />
                การตั้งค่ารสชาติ (Dial-in Coffee)
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.entries(selectedRecord.coffeeDialIn).map(([id, dial]: [string, any]) => {
                  const ing = ingredients.find(i => i.id === id);
                  return (
                    <div key={id} className="bg-[#E8F3F2]/50 p-3.5 rounded-xl border border-[#D4E4E3] flex flex-col gap-2.5">
                      <div className="flex items-center gap-2 border-b border-[#D4E4E3]/60 pb-1.5">
                        <div className="p-1 bg-[#E8F3F2] text-[#5A8A88] rounded-md">
                          <Coffee size={13} />
                        </div>
                        <span className="text-[12px] md:text-[13px] font-semibold text-[#2D4A49] truncate">
                          {ing ? ing.name : `ID: ${id}`}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="text-center">
                          <div className="text-[9.5px] md:text-[10.5px] font-semibold text-[#6B8F8E] uppercase">Dose</div>
                          <div className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] tabular-nums">{dial.dose || '-'} <span className="text-[10px] md:text-[11px] font-normal">g</span></div>
                        </div>
                        <div className="text-center border-x border-[#D4E4E3]">
                          <div className="text-[9.5px] md:text-[10.5px] font-semibold text-[#6B8F8E] uppercase">Yield</div>
                          <div className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] tabular-nums">{dial.yield || '-'} <span className="text-[10px] md:text-[11px] font-normal">g</span></div>
                        </div>
                        <div className="text-center">
                          <div className="text-[9.5px] md:text-[10.5px] font-semibold text-[#6B8F8E] uppercase">Time</div>
                          <div className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] tabular-nums">{dial.time || '-'} <span className="text-[10px] md:text-[11px] font-normal">s</span></div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Checklist Items */}
          {selectedRecord.categories && selectedRecord.categories.length > 0 && (
            <div className="space-y-4">
              {selectedRecord.categories.map((cat: any, idx: number) => (
                <div key={idx} className="space-y-2">
                  <h4 className="font-semibold text-[12px] md:text-[13px] text-[#2D4A49] border-b border-[#D4E4E3] pb-1">{cat.title}</h4>
                  <div className="grid gap-1.5">
                    {cat.items?.map((item: any, iidx: number) => (
                      <div key={iidx} className={cn(
                        "flex items-center gap-2.5 p-2 rounded-lg border text-[10px] md:text-[11px]",
                        item.checked 
                          ? "bg-[#E8F3F2] border-[#D4E4E3] text-[#2D4A49]" 
                          : "bg-[#F0F5F4]/50 border-slate-200 text-[#6B8F8E] opacity-60"
                      )}>
                        {item.checked ? <CheckCircle2 size={14} className="text-[#5A8A88] shrink-0" /> : <Circle size={14} className="text-[#A8BCBB] shrink-0" />}
                        <span className={item.checked ? "font-medium" : ""}>{item.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="w-full bg-white rounded-2xl border border-[#D4E4E3] shadow-[0_2px_8px_rgba(90,138,136,0.08)] p-5">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          CARD HEADER (title + search + refresh)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="flex items-center justify-between gap-4 flex-wrap pb-4">
        {/* Left — Title block */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[10px] bg-[#E8F3F2] border border-[#D4E4E3]/50 shadow-xs flex items-center justify-center shrink-0">
            <Clock size={18} className="text-[#5A8A88]" />
          </div>
          <div className="flex flex-col">
            <h1 className="text-[14px] md:text-[15px] font-[700] text-[#2D4A49] tracking-tight leading-tight">
              ประวัติย้อนหลัง
            </h1>
            <span className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
              แสดงรายการล่าสุด 120 รายการ
            </span>
          </div>
        </div>

        {/* Right — Search + Refresh */}
        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <div className="relative w-full sm:w-[240px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A8BCBB]" />
            <input
              type="text"
              placeholder={
                activeTab === 'logs' 
                  ? "ค้นหาประวัติการแก้ไข..." 
                  : activeTab === 'receiving' 
                    ? "ค้นหาประวัติการรับวัตถุดิบ..." 
                    : activeTab === 'stockSubmit' 
                      ? "ค้นหาประวัติส่งนับสต็อก..." 
                      : activeTab === 'stockCorrections'
                        ? "ค้นหาคำขอแก้ยอดสต็อก..."
                        : "ค้นหาประวัติ Check-in/out..."
              }
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full h-[38px] md:h-[32px] bg-white border border-[#D4E4E3] rounded-[8px] pl-9 pr-3 py-1 text-[10px] md:text-[11px] text-[#2D4A49] placeholder:text-[#6B8F8E] focus:outline-none focus:border-[#5A8A88] transition-colors"
            />
          </div>
          <button
            type="button"
            onClick={() => fetchData()}
            disabled={loading}
            title="รีเฟรชข้อมูลล่าสุด (Sync with Supabase)"
            className="w-[38px] h-[38px] md:w-[32px] md:h-[32px] bg-white border border-[#D4E4E3] rounded-[8px] text-[#5A8A88] hover:bg-[#E8F3F2] flex items-center justify-center transition-colors disabled:opacity-50 cursor-pointer shadow-2xs shrink-0"
          >
            <RefreshCw size={14} className={cn(loading && "animate-spin")} />
          </button>
        </div>
      </div>

      {actionFeedback && (
        <div
          className={cn(
            "mb-3 px-3.5 py-2.5 rounded-xl border text-[11px] font-medium flex items-center justify-between gap-2",
            actionFeedback.type === 'success'
              ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
              : "bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]"
          )}
        >
          <span className="flex items-center gap-2">
            {actionFeedback.type === 'success' ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
            {actionFeedback.message}
          </span>
          <button type="button" onClick={() => setActionFeedback(null)} className="cursor-pointer hover:opacity-70">
            <X size={13} />
          </button>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          TAB FILTERS (Teal-themed)
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="flex gap-2 my-4 overflow-x-auto scrollbar-none flex-nowrap sm:flex-wrap border-b border-[#D4E4E3] pb-0">
        {visibleTabs.includes('logs') && (
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={cn(
              "text-[10px] md:text-[11px] px-3.5 py-2 min-h-[34px] md:min-h-0 whitespace-nowrap shrink-0 transition-all cursor-pointer",
              activeTab === 'logs'
                ? "bg-transparent border-b-2 border-[#5A8A88] text-[#5A8A88] font-semibold -mb-[1px]"
                : "bg-transparent border-b-2 border-transparent text-[#6B8F8E] font-normal hover:text-[#2D4A49] hover:border-[#D4E4E3]"
            )}
          >
            ประวัติการแก้ไขข้อมูล
          </button>
        )}

        {visibleTabs.includes('stockSubmit') && (
          <button
            type="button"
            onClick={() => setActiveTab('stockSubmit')}
            className={cn(
              "text-[10px] md:text-[11px] px-3.5 py-2 min-h-[34px] md:min-h-0 whitespace-nowrap shrink-0 transition-all cursor-pointer",
              activeTab === 'stockSubmit'
                ? "bg-transparent border-b-2 border-[#5A8A88] text-[#5A8A88] font-semibold -mb-[1px]"
                : "bg-transparent border-b-2 border-transparent text-[#6B8F8E] font-normal hover:text-[#2D4A49] hover:border-[#D4E4E3]"
            )}
          >
            ประวัติส่งนับสต็อก
          </button>
        )}

        {visibleTabs.includes('stockCorrections') && (
          <button
            type="button"
            onClick={() => setActiveTab('stockCorrections')}
            className={cn(
              "text-[10px] md:text-[11px] px-3.5 py-2 min-h-[34px] md:min-h-0 whitespace-nowrap shrink-0 transition-all cursor-pointer inline-flex items-center gap-1.5",
              activeTab === 'stockCorrections'
                ? "bg-transparent border-b-2 border-[#5A8A88] text-[#5A8A88] font-semibold -mb-[1px]"
                : "bg-transparent border-b-2 border-transparent text-[#6B8F8E] font-normal hover:text-[#2D4A49] hover:border-[#D4E4E3]"
            )}
          >
            <span>คำขอแก้ยอดสต็อก</span>
            {pendingCorrectionCount > 0 && (
              <span className="font-bold text-[#D97706] tabular-nums">
                ({pendingCorrectionCount})
              </span>
            )}
          </button>
        )}

        {visibleTabs.includes('checklist') && (
          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className={cn(
              "text-[10px] md:text-[11px] px-3.5 py-2 min-h-[34px] md:min-h-0 whitespace-nowrap shrink-0 transition-all cursor-pointer",
              activeTab === 'checklist'
                ? "bg-transparent border-b-2 border-[#5A8A88] text-[#5A8A88] font-semibold -mb-[1px]"
                : "bg-transparent border-b-2 border-transparent text-[#6B8F8E] font-normal hover:text-[#2D4A49] hover:border-[#D4E4E3]"
            )}
          >
            ประวัติ Check-in & Check-out
          </button>
        )}

        {visibleTabs.includes('receiving') && (
          <button
            type="button"
            onClick={() => setActiveTab('receiving')}
            className={cn(
              "text-[10px] md:text-[11px] px-3.5 py-2 min-h-[34px] md:min-h-0 whitespace-nowrap shrink-0 transition-all cursor-pointer",
              activeTab === 'receiving'
                ? "bg-transparent border-b-2 border-[#5A8A88] text-[#5A8A88] font-semibold -mb-[1px]"
                : "bg-transparent border-b-2 border-transparent text-[#6B8F8E] font-normal hover:text-[#2D4A49] hover:border-[#D4E4E3]"
            )}
          >
            ประวัติการรับวัตถุดิบ
          </button>
        )}
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
          TAB CONTENT / HISTORY LIST ITEMS
          ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <div className="divide-y divide-[#F0F5F4] max-h-[600px] overflow-y-auto pr-1">
        {/* TAB 1: ประวัติการแก้ไขข้อมูล */}
        {activeTab === 'logs' && (
          filteredLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#6B8F8E]">
              <History size={40} strokeWidth={1.5} className="mb-2.5 opacity-30 text-[#5A8A88]" />
              <p className="text-[10px] md:text-[11px]">ไม่พบประวัติการแก้ไข</p>
            </div>
          ) : (
            filteredLogs.map((log) => {
              let summaryText = log.action === 'System Backup' ? '[ข้อมูลสำรองระบบอัตโนมัติซ่อนอยู่]' : log.details;
              let changesList: any[] = [];
              let isJsonData = false;
              try {
                const parsed = JSON.parse(log.details);
                if (parsed && typeof parsed === 'object' && parsed.summary) {
                  summaryText = parsed.summary;
                  if (Array.isArray(parsed.changes)) {
                    changesList = parsed.changes;
                    isJsonData = true;
                  }
                }
              } catch (e) {}

              const hasChanges = isJsonData && changesList.length > 0;
              const isExpanded = !!expandedLogIds[log.id];

              return (
                <div 
                  key={log.id} 
                  onClick={() => {
                    if (hasChanges) {
                      setExpandedLogIds(prev => ({
                        ...prev,
                        [log.id]: !prev[log.id]
                      }));
                    }
                  }}
                  className={cn(
                    "flex items-start gap-3 py-3.5 border-b border-[#F0F5F4] last:border-0 hover:bg-[#FAFCFC] rounded-lg hover:px-2 transition-all",
                    hasChanges && "cursor-pointer",
                    isExpanded && "bg-[#FAFCFC]"
                  )}
                >
                  {/* LEFT — Icon circle (ประวัติการแก้ไขข้อมูล: bg #E8F3F2, icon #5A8A88) */}
                  <div className="w-8 h-8 rounded-full bg-[#E8F3F2] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock size={14} className="text-[#5A8A88]" />
                  </div>

                  {/* MIDDLE — Content block */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-[11px] md:text-[12px] font-semibold text-[#2D4A49]">
                        {log.action}
                      </span>
                      {hasChanges && (
                        <span className="text-[9.5px] md:text-[10.5px] font-medium text-[#5A8A88] bg-[#E8F3F2] border border-[#D4E4E3] rounded-full px-2 py-0.2 tabular-nums">
                          มีการแก้ไข ({changesList.length} รายการ)
                        </span>
                      )}
                    </div>

                    <p className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E] leading-[1.4] mb-1.5 break-words">
                      {summaryText}
                    </p>

                    {/* Collapsible Changes List */}
                    {isExpanded && hasChanges && (
                      <div 
                        className="my-2.5 pl-3 border-l-2 border-[#5A8A88] space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {changesList.map((ch, idx) => (
                            <div key={idx} className="p-2 bg-[#F0F5F4] border border-[#D4E4E3] rounded-lg text-[10px] md:text-[11px] flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-1 flex-wrap">
                                {ch.itemName && (
                                  <span className="font-bold text-[#2D4A49] bg-white px-1.5 py-0.5 rounded border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] truncate max-w-[130px]">
                                    {ch.itemName}
                                  </span>
                                )}
                                {(ch.dayLabel || ch.date) && (
                                  <span className="text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-medium bg-[#E8F3F2] px-1.5 py-0.2 rounded tabular-nums">
                                    {ch.dayLabel || ch.date}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1.5 mt-0.5">
                                <span className="font-medium text-[#4A6B6A] truncate max-w-[140px]">
                                  {ch.field || ch.ingredientName || 'รายการ'}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[#A8BCBB] line-through text-[9.5px] md:text-[10.5px] tabular-nums">({ch.oldVal})</span>
                                  <span className="text-[#6B8F8E]">➜</span>
                                  <span className="bg-[#E8F3F2] text-[#5A8A88] px-1.5 py-0.5 rounded font-bold text-[9.5px] md:text-[10.5px] border border-[#D4E4E3] tabular-nums">
                                    {ch.newVal} {ch.unit || ''}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <User size={11} className="text-[#A8BCBB]" />
                        <span className="text-[10px] md:text-[11px] font-medium text-[#5A8A88]">
                          {log.userEmail}
                        </span>
                        <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] border border-[#D4E4E3] rounded px-1.5 py-0.5 tracking-[0.05em] uppercase whitespace-nowrap shrink-0">
                          {log.userRole || 'USER'}
                        </span>
                      </div>

                      {hasChanges && (
                        <div className="flex items-center gap-1 text-[10px] md:text-[11px] font-medium text-[#5A8A88]">
                          <span>{isExpanded ? 'ย่อข้อมูล' : 'ดูรายละเอียดการแก้ไข'}</span>
                          <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* RIGHT — Timestamp */}
                  <span className="text-[10px] md:text-[11px] font-normal text-[#A8BCBB] whitespace-nowrap shrink-0 ml-3 self-start mt-0.5 tabular-nums">
                    {format(new Date(log.timestamp), 'dd/MM/yyyy HH:mm:ss')}
                  </span>
                </div>
              );
            })
          )
        )}

        {/* TAB 2: ประวัติส่งนับสต็อก */}
        {activeTab === 'stockSubmit' && (
          filteredStockSubmit.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#6B8F8E]">
              <ClipboardList size={40} strokeWidth={1.5} className="mb-2.5 opacity-30 text-[#F59E0B]" />
              <p className="text-[10px] md:text-[11px]">ไม่พบประวัติการส่งรายงานตรวจนับสต็อก</p>
            </div>
          ) : (
            filteredStockSubmit.map((log) => {
              const parsed = parseStockSubmitLog(log);
              const summaryText = parsed.summary;
              const changesList = parsed.changes;
              const hasChanges = parsed.isJsonData && changesList.length > 0;
              const isExpanded = !!expandedLogIds[log.id];
              const targetDateKey = parsed.dateKey || format(new Date(log.timestamp), 'yyyy-MM-dd');
              const inferredDept = inferLogDepartment(log, ingredients);

              return (
                <div 
                  key={log.id} 
                  onClick={() => {
                    setExpandedLogIds(prev => ({
                      ...prev,
                      [log.id]: !prev[log.id]
                    }));
                  }}
                  className={cn(
                    "flex items-start gap-3 py-3.5 border-b border-[#F0F5F4] last:border-0 hover:bg-[#FAFCFC] rounded-lg hover:px-2 transition-all cursor-pointer",
                    isExpanded && "bg-[#FAFCFC]"
                  )}
                >
                  {/* LEFT — Icon circle */}
                  <div className="w-8 h-8 rounded-full bg-[#FEF3C7] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock size={14} className="text-[#F59E0B]" />
                  </div>

                  {/* MIDDLE — Content block */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] md:text-[12px] font-semibold text-[#2D4A49]">
                          {log.action}
                        </span>
                        {hasChanges && (
                          <span className="text-[10.5px] font-medium text-[#5A8A88] tabular-nums">
                            · เปลี่ยนแปลง {changesList.length} รายการ
                          </span>
                        )}
                        <span className="text-[10.5px] text-[#6B8F8E] tabular-nums">
                          · วันที่สต็อก {targetDateKey}
                        </span>
                      </div>

                      {/* Recovery / Edit / Request Correction actions */}
                      <div
                        className="flex items-center gap-1.5 flex-wrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {canApproveCorrection && onRollbackStockSubmit && hasChanges && (
                          <button
                            type="button"
                            onClick={() => {
                              setRollbackTarget({
                                log,
                                dateKey: targetDateKey,
                                department: inferredDept,
                                changes: changesList,
                              });
                              setRollbackReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[10.5px] font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] transition-colors cursor-pointer"
                            title="ย้อนกลับตัวเลขทั้งหมดของรอบนี้เป็นค่าก่อนหน้า"
                          >
                            <RotateCcw size={11} />
                            กู้คืนยอดเดิม
                          </button>
                        )}
                        {canApproveCorrection && onQuickEditStockSubmit && (
                          <button
                            type="button"
                            onClick={() => openQuickEditForLog(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[10.5px] font-semibold text-[#2D4A49] bg-[#E8F3F2] hover:bg-[#D4E4E3] border border-[#B8D4D2] transition-colors cursor-pointer"
                            title="แก้ตัวเลขเฉพาะรายการที่ผิดในรอบนี้"
                          >
                            <Pencil size={11} />
                            แก้ยอดรอบนี้
                          </button>
                        )}
                        {onCreateStockCorrectionRequest && (
                          <button
                            type="button"
                            onClick={() => openRequestModalForLog(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[10.5px] font-semibold text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] transition-colors cursor-pointer"
                            title="ส่งคำขอแก้ไขยอดให้ผู้จัดการอนุมัติ"
                          >
                            <FileEdit size={11} />
                            ขอแก้ยอด
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E] leading-[1.4] mb-1.5 break-words">
                      {summaryText}
                    </p>

                    {/* Collapsible Changes List */}
                    {isExpanded && (
                      <div 
                        className="my-2.5 pl-3 border-l-2 border-[#5A8A88] space-y-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {hasChanges ? (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {changesList.map((ch, idx) => (
                              <div key={idx} className="flex items-center justify-between p-2 bg-[#F0F5F4] border border-[#D4E4E3] rounded-lg text-[10px] md:text-[11px]">
                                <span className="font-medium text-[#2D4A49] truncate max-w-[140px]">
                                  {ch.ingredientName}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="text-[#A8BCBB] line-through text-[9.5px] md:text-[10.5px] tabular-nums">({ch.oldVal})</span>
                                  <span className="text-[#6B8F8E]">➜</span>
                                  <span className="bg-[#E8F3F2] text-[#5A8A88] px-1.5 py-0.5 rounded font-bold text-[9.5px] md:text-[10.5px] border border-[#D4E4E3] tabular-nums">
                                    {ch.newVal} {ch.unit}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-2 bg-[#F0F5F4] border border-[#D4E4E3] rounded-lg text-[10px] md:text-[11px] text-[#6B8F8E]">
                            บันทึกรายงานสต็อกเรียบร้อยแล้ว
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2 text-[10px] md:text-[11px]">
                        <User size={11} className="text-[#A8BCBB]" />
                        <span className="font-medium text-[#5A8A88]">
                          {log.userEmail}
                        </span>
                        <span className="text-[#A8BCBB]">·</span>
                        <span className="font-semibold text-[#5A8A88] uppercase">
                          {log.userRole || 'USER'}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 text-[10px] md:text-[11px] font-medium text-[#5A8A88]">
                        <span>{isExpanded ? 'ย่อข้อมูล' : 'ดูรายละเอียด'}</span>
                        <ChevronDown size={12} className={cn("transition-transform duration-200", isExpanded && "rotate-180")} />
                      </div>
                    </div>
                  </div>

                  {/* RIGHT — Timestamp */}
                  <span className="text-[10px] md:text-[11px] font-normal text-[#A8BCBB] whitespace-nowrap shrink-0 ml-3 self-start mt-0.5 tabular-nums">
                    {format(new Date(log.timestamp), 'dd/MM/yyyy HH:mm:ss')}
                  </span>
                </div>
              );
            })
          )
        )}

        {/* TAB 2.5: คำขอแก้ยอดสต็อก (Stock Correction Requests & Approvals) */}
        {activeTab === 'stockCorrections' && (
          <div className="py-3 space-y-3">
            {/* Filter & New Request Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-[#F0F5F4]">
              <div className="flex items-center gap-1 p-1 bg-[#F0F5F4] rounded-lg border border-[#D4E4E3]/70 w-fit flex-wrap">
                {(
                  [
                    { key: 'all', label: `ทั้งหมด (${stockCorrectionRequests.length})` },
                    { key: 'pending', label: `รออนุมัติ (${pendingCorrectionCount})` },
                    {
                      key: 'approved',
                      label: `อนุมัติแล้ว (${stockCorrectionRequests.filter((r) => r.status === 'approved').length})`,
                    },
                    {
                      key: 'rejected',
                      label: `ปฏิเสธ (${stockCorrectionRequests.filter((r) => r.status === 'rejected').length})`,
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setCorrectionStatusFilter(item.key)}
                    className={cn(
                      "px-2.5 py-1 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap tabular-nums",
                      correctionStatusFilter === item.key
                        ? "bg-white text-[#2D4A49] shadow-2xs font-semibold"
                        : "text-[#6B8F8E] hover:text-[#2D4A49]"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {onCreateStockCorrectionRequest && (
                <button
                  type="button"
                  onClick={() => {
                    setRequestTarget({
                      dateKey: format(new Date(), 'yyyy-MM-dd'),
                      department: 'Bar',
                      items: [],
                    });
                    setRequestReason('');
                    setRequestSearch('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 h-[34px] md:h-[30px] rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap w-fit"
                >
                  <Plus size={13} />
                  สร้างคำขอแก้ยอดสต็อก
                </button>
              )}
            </div>

            {filteredCorrectionRequests.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-[#6B8F8E]">
                <FileEdit size={36} strokeWidth={1.5} className="mb-2 opacity-30 text-[#5A8A88]" />
                <p className="text-[11px]">ยังไม่มีคำขอแก้ไขยอดสต็อก</p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCorrectionRequests.map((req) => {
                  const isPending = req.status === 'pending';
                  const isBusy = processingRequestId === req.id;

                  return (
                    <div
                      key={req.id}
                      className="p-4 rounded-xl border border-[#D4E4E3] bg-white space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3 flex-wrap">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[12px] font-bold text-[#2D4A49]">
                              ขอแก้ยอดสต็อก ({req.department})
                            </span>
                            <span className="text-[11px] text-[#6B8F8E] tabular-nums">
                              · วันที่สต็อก {req.targetDate}
                            </span>
                            <span
                              className={cn(
                                "text-[11px] font-bold inline-flex items-center gap-1",
                                req.status === 'pending' && "text-[#D97706]",
                                req.status === 'approved' && "text-[#16A34A]",
                                req.status === 'rejected' && "text-[#DC2626]"
                              )}
                            >
                              ·
                              {req.status === 'pending' && <Clock size={12} />}
                              {req.status === 'approved' && <CheckCircle2 size={12} />}
                              {req.status === 'rejected' && <XCircle size={12} />}
                              {req.status === 'pending'
                                ? 'รออนุมัติ'
                                : req.status === 'approved'
                                ? 'อนุมัติแล้ว'
                                : 'ปฏิเสธแล้ว'}
                            </span>
                          </div>

                          <div className="text-[10.5px] text-[#6B8F8E] flex items-center gap-2 flex-wrap tabular-nums">
                            <span>ผู้ขอ: <strong className="text-[#2D4A49]">{req.requestedBy}</strong></span>
                            {req.requestedByRole && <span>({req.requestedByRole})</span>}
                            <span>· ส่งคำขอเมื่อ {format(new Date(req.requestedAt), 'dd/MM/yyyy HH:mm')}</span>
                          </div>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-[#F8FAFA] border border-[#E2ECEB] text-[11px] text-[#4A6B6A]">
                        <span className="font-semibold text-[#2D4A49]">เหตุผล: </span>
                        {req.reason}
                      </div>

                      {/* Item Diff List */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {req.items.map((item) => (
                          <div
                            key={item.ingredientId}
                            className="flex items-center justify-between p-2 rounded-lg bg-[#F0F5F4] border border-[#D4E4E3] text-[11px]"
                          >
                            <span className="font-medium text-[#2D4A49] truncate max-w-[160px]">
                              {item.ingredientName}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                              <span className="text-[#94A3B8] line-through">
                                {item.currentVal !== null ? item.currentVal : '-'}
                              </span>
                              <span className="text-[#6B8F8E]">➔</span>
                              <span className="font-bold text-[#2D4A49]">
                                {item.requestedVal} {item.unit}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Review Info or Approve/Reject Controls */}
                      {isPending && canApproveCorrection && (onApproveStockCorrectionRequest || onRejectStockCorrectionRequest) ? (
                        <div className="pt-2 border-t border-[#F0F5F4] flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <input
                            type="text"
                            value={reviewNotes[req.id] || ''}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="หมายเหตุผู้อนุมัติ (เช่น ตรวจนับซ้ำตรงแล้ว / ระบุเหตุผลเมื่อปฏิเสธ)..."
                            className="flex-1 h-[34px] px-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                          />
                          <div className="flex items-center gap-2 shrink-0">
                            {onRejectStockCorrectionRequest && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  const note = (reviewNotes[req.id] || '').trim();
                                  if (!note) {
                                    setActionFeedback({
                                      type: 'error',
                                      message: 'กรุณาระบุหมายเหตุ/เหตุผลก่อนกดปฏิเสธคำขอ',
                                    });
                                    return;
                                  }
                                  setProcessingRequestId(req.id);
                                  const ok = await onRejectStockCorrectionRequest(req.id, note);
                                  setProcessingRequestId(null);
                                  if (ok) {
                                    setActionFeedback({
                                      type: 'success',
                                      message: `ปฏิเสธคำขอแก้ยอดของ ${req.requestedBy} แล้ว`,
                                    });
                                  }
                                }}
                                className="h-[34px] px-3 rounded-[8px] bg-[#FEF2F2] hover:bg-[#FEE2E2] text-[#B91C1C] border border-[#FECACA] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle size={13} />
                                ปฏิเสธ
                              </button>
                            )}
                            {onApproveStockCorrectionRequest && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  setProcessingRequestId(req.id);
                                  const ok = await onApproveStockCorrectionRequest(
                                    req.id,
                                    (reviewNotes[req.id] || '').trim() || undefined
                                  );
                                  setProcessingRequestId(null);
                                  if (ok) {
                                    setActionFeedback({
                                      type: 'success',
                                      message: `อนุมัติแก้ยอดสต็อกวันที่ ${req.targetDate} และอัปเดตตารางหลักเรียบร้อยแล้ว`,
                                    });
                                  }
                                }}
                                className="h-[34px] px-3.5 rounded-[8px] bg-[#16A34A] hover:bg-[#15803D] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <Check size={13} />
                                อนุมัติและอัปเดตยอด
                              </button>
                            )}
                          </div>
                        </div>
                      ) : req.status !== 'pending' ? (
                        <div className="pt-2 border-t border-[#F0F5F4] text-[10.5px] text-[#6B8F8E] flex items-center justify-between flex-wrap gap-2 tabular-nums">
                          <span>
                            ดำเนินการโดย: <strong className="text-[#2D4A49]">{req.reviewedBy || '-'}</strong>
                            {req.reviewNote ? ` · หมายเหตุ: ${req.reviewNote}` : ''}
                          </span>
                          {req.reviewedAt && (
                            <span>{format(new Date(req.reviewedAt), 'dd/MM/yyyy HH:mm')}</span>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: ประวัติ Check-in & Check-out */}
        {activeTab === 'checklist' && (
          filteredChecklist.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#6B8F8E]">
              <FileText size={40} strokeWidth={1.5} className="mb-2.5 opacity-30 text-[#22C55E]" />
              <p className="text-[10px] md:text-[11px]">ไม่พบประวัติ Check-in & Check-out</p>
            </div>
          ) : (
            filteredChecklist.map((record, idx) => (
              <button 
                key={record.id || idx}
                type="button"
                onClick={() => setSelectedRecord(record)}
                className="w-full flex items-start gap-3 py-3.5 border-b border-[#F0F5F4] last:border-0 hover:bg-[#FAFCFC] rounded-lg hover:px-2 transition-all text-left cursor-pointer group"
              >
                {/* LEFT — Icon circle (ประวัติ Check-in & Check-out: bg #DCFCE7, icon #22C55E) */}
                <div className="w-8 h-8 rounded-full bg-[#DCFCE7] flex items-center justify-center shrink-0 mt-0.5">
                  <Clock size={14} className="text-[#22C55E]" />
                </div>

                {/* MIDDLE — Content block */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-[11px] md:text-[12px] font-semibold text-[#2D4A49]">
                      รายการตรวจสอบบาร์ ({record.type})
                    </span>
                    <span className={cn(
                      "text-[9.5px] md:text-[10.5px] font-bold px-1.5 py-0.5 rounded border uppercase",
                      record.type === 'Check-in'
                        ? "bg-[#DCFCE7] text-[#16A34A] border-[#BBF7D0]"
                        : "bg-[#FEF3C7] text-[#D97706] border-[#FDE68A]"
                    )}>
                      {record.type}
                    </span>
                  </div>

                  <p className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E] leading-[1.4] mb-1.5 truncate">
                    {record.reporterName ? `ผู้ทำรายงาน: ${record.reporterName}` : `ผู้ส่งบันทึก: ${record.userEmail || 'ไม่ทราบชื่อ'}`}
                    {record.reportDate ? ` · วันที่ตรวจ: ${format(new Date(record.reportDate), 'dd/MM/yyyy')}` : ''}
                  </p>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <User size={11} className="text-[#A8BCBB]" />
                      <span className="text-[10px] md:text-[11px] font-medium text-[#5A8A88]">
                        {record.reporterName || record.userEmail || 'Staff'}
                      </span>
                      <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] border border-[#D4E4E3] rounded px-1.5 py-0.5 tracking-[0.05em] uppercase whitespace-nowrap shrink-0">
                        BAR
                      </span>
                    </div>

                    <div className="flex items-center gap-1 text-[10px] md:text-[11px] text-[#5A8A88] font-medium group-hover:underline">
                      <span>เปิดดูรายงาน</span>
                      <ChevronRight size={12} />
                    </div>
                  </div>
                </div>

                {/* RIGHT — Timestamp */}
                <span className="text-[10px] md:text-[11px] font-normal text-[#A8BCBB] whitespace-nowrap shrink-0 ml-3 self-start mt-0.5 tabular-nums">
                  {format(new Date(record.timestamp), 'dd/MM/yyyy HH:mm:ss')}
                </span>
              </button>
            ))
          )
        )}

        {/* TAB 4: ประวัติการรับวัตถุดิบ */}
        {activeTab === 'receiving' && (
          filteredReceiving.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-[#6B8F8E]">
              <Package size={40} strokeWidth={1.5} className="mb-2.5 opacity-30 text-[#7C3AED]" />
              <p className="text-[10px] md:text-[11px]">ไม่พบประวัติการรับวัตถุดิบ</p>
            </div>
          ) : (
            filteredReceiving.map((record) => (
              <div 
                key={record.id} 
                className="flex items-start gap-3 py-3.5 border-b border-[#F0F5F4] last:border-0 hover:bg-[#FAFCFC] rounded-lg hover:px-2 transition-all"
              >
                {/* LEFT — Icon circle (ประวัติการรับวัตถุดิบ: bg #EDE9FE, icon #7C3AED) */}
                <div className="w-8 h-8 rounded-full bg-[#EDE9FE] flex items-center justify-center shrink-0 mt-0.5">
                  <Clock size={14} className="text-[#7C3AED]" />
                </div>

                {/* MIDDLE — Content block */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <span className="text-[11px] md:text-[12px] font-semibold text-[#2D4A49]">
                      {getIngredientName(record.ingredientId)}
                    </span>
                    <span className="text-[9.5px] md:text-[10.5px] font-bold text-[#5A8A88] bg-[#E8F3F2] border border-[#D4E4E3] rounded px-1.5 py-0.5 tabular-nums">
                      {record.quantity} {getIngredientUnit(record.ingredientId)}
                    </span>
                  </div>

                  <p className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E] leading-[1.4] mb-1.5">
                    ผู้จัดจำหน่าย: <span className="text-[#2D4A49] font-medium">{record.supplier}</span>
                    {record.expiryDate ? (
                      <> · วันหมดอายุ: <span className="text-[#2D4A49]">{format(new Date(record.expiryDate), 'dd/MM/yyyy')}</span></>
                    ) : null}
                  </p>

                  <div className="flex items-center gap-2 flex-wrap">
                    <User size={11} className="text-[#A8BCBB]" />
                    <span className="text-[10px] md:text-[11px] font-medium text-[#5A8A88]">
                      {record.userName || '-'}
                    </span>
                    <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-[#E8F3F2] border border-[#D4E4E3] rounded px-1.5 py-0.5 tracking-[0.05em] uppercase whitespace-nowrap shrink-0">
                      RECEIVING
                    </span>
                  </div>
                </div>

                {/* RIGHT — Timestamp & Delete Action */}
                <div className="flex items-center gap-2 shrink-0 ml-3 self-start mt-0.5">
                  <span className="text-[10px] md:text-[11px] font-normal text-[#A8BCBB] whitespace-nowrap tabular-nums">
                    {format(new Date(record.date), 'dd/MM/yyyy')}
                  </span>
                  {!effectiveReadOnly && onDeleteReceivingRecord && (
                    <button
                      type="button"
                      onClick={() => {
                        if (effectiveReadOnly) return;
                        if (window.confirm('คุณแน่ใจหรือไม่ที่จะลบรายการรับวัตถุดิบนี้?')) {
                          onDeleteReceivingRecord(record.id);
                        }
                      }}
                      className="p-2 md:p-1 text-[#A8BCBB] hover:text-[#EF4444] hover:bg-[#FEE2E2] rounded transition-colors cursor-pointer"
                      title="ลบรายการ"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )
        )}
      </div>

      {/* MODAL 1: Admin Rollback Confirmation */}
      {rollbackTarget && onRollbackStockSubmit && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden border border-[#D4E4E3]">
            <div className="px-5 py-4 border-b border-[#D4E4E3] bg-[#FEF2F2] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-white border border-[#FECACA] text-[#DC2626] flex items-center justify-center shrink-0">
                  <RotateCcw size={18} />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-[#991B1B]">
                    ยืนยันการกู้คืนยอดสต็อกกลับค่าเดิม ({rollbackTarget.department})
                  </h3>
                  <p className="text-[11px] text-[#B91C1C] tabular-nums">
                    วันที่สต็อก: {rollbackTarget.dateKey} · จำนวน {rollbackTarget.changes.length} รายการ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRollbackTarget(null)}
                className="p-1.5 rounded-lg text-[#991B1B] hover:bg-white/70 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              <p className="text-[11.5px] text-[#4A6B6A] leading-relaxed">
                ระบบจะย้อนค่าคงเหลือของรายการด้านล่างกลับเป็นค่าก่อนส่งรายงานรอบนี้ (หากเดิมเป็น &quot;-&quot; ระบบจะล้างค่าคงเหลือของวันนั้นออกและคำนวณยอดเบิกใหม่อัตโนมัติ)
              </p>

              <div className="max-h-[220px] overflow-y-auto border border-[#D4E4E3] rounded-xl divide-y divide-[#F0F5F4]">
                {rollbackTarget.changes.map((ch, idx) => (
                  <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-[#2D4A49] truncate">{ch.ingredientName}</span>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="text-[#DC2626] line-through">{ch.newVal} {ch.unit}</span>
                      <span className="text-[#6B8F8E]">➔</span>
                      <span className="font-bold text-[#16A34A]">
                        {ch.oldVal === '-' ? 'ลบยอดวันนั้น (-)' : `${ch.oldVal} ${ch.unit}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[#2D4A49] block">
                  เหตุผลในการกู้คืน
                </label>
                <input
                  type="text"
                  value={rollbackReason}
                  onChange={(e) => setRollbackReason(e.target.value)}
                  placeholder="เช่น พนักงานกดส่งผิดวัน หรือคีย์ผิดทั้งชุด..."
                  className="w-full h-[36px] px-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4E4E3] bg-[#F8FAFA] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRollbackTarget(null)}
                disabled={isProcessingRollback}
                className="h-[34px] px-4 rounded-[8px] border border-[#D4E4E3] bg-white text-[11px] font-medium text-[#6B8F8E] hover:bg-[#F0F5F4] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isProcessingRollback}
                onClick={async () => {
                  setIsProcessingRollback(true);
                  const ok = await onRollbackStockSubmit({
                    log: rollbackTarget.log,
                    dateKey: rollbackTarget.dateKey,
                    department: rollbackTarget.department,
                    changes: rollbackTarget.changes,
                    reason: rollbackReason.trim() || 'Admin กู้คืนยอดกลับค่าก่อนหน้า',
                  });
                  setIsProcessingRollback(false);
                  if (ok) {
                    setActionFeedback({
                      type: 'success',
                      message: `กู้คืนยอดสต็อกวันที่ ${rollbackTarget.dateKey} (${rollbackTarget.changes.length} รายการ) เรียบร้อยแล้ว`,
                    });
                    setRollbackTarget(null);
                    fetchData();
                  }
                }}
                className="h-[34px] px-4 rounded-[8px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RotateCcw size={13} />
                {isProcessingRollback ? 'กำลังกู้คืน...' : 'ยืนยันกู้คืนยอดเดิม'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Admin Quick Edit from Submission History */}
      {quickEditTarget && onQuickEditStockSubmit && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3]">
            <div className="px-5 py-4 border-b border-[#D4E4E3] bg-[#F0F5F4]/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E8F3F2] border border-[#B8D4D2] text-[#2D4A49] flex items-center justify-center shrink-0">
                  <Pencil size={17} />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-[#2D4A49]">
                    แก้ยอดตรวจนับจากรอบนี้ ({quickEditTarget.department})
                  </h3>
                  <p className="text-[11px] text-[#6B8F8E] tabular-nums">
                    วันที่สต็อก: {quickEditTarget.dateKey} · แก้เฉพาะตัวเลขที่ผิด ระบบจะคำนวณยอดเบิกใหม่ให้อัตโนมัติ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickEditTarget(null)}
                className="p-1.5 rounded-lg text-[#6B8F8E] hover:bg-[#E8F3F2] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3 flex-1">
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A8BCBB]" />
                <input
                  type="text"
                  value={quickEditSearch}
                  onChange={(e) => setQuickEditSearch(e.target.value)}
                  placeholder="ค้นหาวัตถุดิบในรอบนี้..."
                  className="w-full h-[34px] pl-8 pr-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>

              <div className="max-h-[280px] overflow-y-auto border border-[#D4E4E3] rounded-xl divide-y divide-[#F0F5F4]">
                {quickEditTarget.rows
                  .filter(
                    (r) =>
                      !quickEditSearch.trim() ||
                      r.ingredientName.toLowerCase().includes(quickEditSearch.trim().toLowerCase())
                  )
                  .map((row) => (
                    <div
                      key={row.ingredientId}
                      className={cn(
                        "px-3 py-2 flex items-center justify-between gap-3 text-[11px]",
                        row.isDirty && "bg-[#FFFBEB]"
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-medium text-[#2D4A49] truncate">{row.ingredientName}</div>
                        <div className="text-[10px] text-[#6B8F8E] tabular-nums">
                          ค่าปัจจุบัน: {row.oldVal} {row.oldVal !== '-' ? row.unit : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={row.newVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setQuickEditTarget((prev) => {
                              if (!prev) return prev;
                              return {
                                ...prev,
                                rows: prev.rows.map((r) =>
                                  r.ingredientId === row.ingredientId
                                    ? {
                                        ...r,
                                        newVal: val,
                                        isDirty: val !== '' && String(r.oldVal) !== val,
                                      }
                                    : r
                                ),
                              };
                            });
                          }}
                          className="w-[88px] h-[32px] text-center rounded-lg border border-[#D4E4E3] focus:border-[#5A8A88] bg-white text-[11.5px] font-bold text-[#2D4A49] tabular-nums focus:outline-none"
                        />
                        <span className="text-[10.5px] text-[#6B8F8E] w-[36px] truncate">{row.unit}</span>
                      </div>
                    </div>
                  ))}
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[#2D4A49] block">
                  หมายเหตุการแก้ไข
                </label>
                <input
                  type="text"
                  value={quickEditReason}
                  onChange={(e) => setQuickEditReason(e.target.value)}
                  placeholder="เช่น แก้ยอดนับนมโอ๊ตตามจำนวนจริงในตู้..."
                  className="w-full h-[34px] px-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4E4E3] bg-[#F8FAFA] flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#6B8F8E] tabular-nums">
                แก้ไขทั้งหมด{' '}
                <strong className="text-[#2D4A49]">
                  {quickEditTarget.rows.filter((r) => r.isDirty).length}
                </strong>{' '}
                รายการ
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQuickEditTarget(null)}
                  disabled={isProcessingQuickEdit}
                  className="h-[34px] px-4 rounded-[8px] border border-[#D4E4E3] bg-white text-[11px] font-medium text-[#6B8F8E] hover:bg-[#F0F5F4] cursor-pointer"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={
                    isProcessingQuickEdit ||
                    quickEditTarget.rows.filter((r) => r.isDirty).length === 0
                  }
                  onClick={async () => {
                    const dirtyRows = quickEditTarget.rows.filter((r) => r.isDirty);
                    if (dirtyRows.length === 0) return;
                    setIsProcessingQuickEdit(true);
                    const ok = await onQuickEditStockSubmit({
                      logId: quickEditTarget.logId,
                      dateKey: quickEditTarget.dateKey,
                      department: quickEditTarget.department,
                      updates: dirtyRows.map((r) => ({
                        ingredientId: r.ingredientId,
                        ingredientName: r.ingredientName,
                        unit: r.unit,
                        oldVal: r.oldVal,
                        newVal: Math.max(0, Number(r.newVal) || 0),
                      })),
                      reason: quickEditReason.trim() || 'Admin แก้ไขยอดจากประวัติส่งนับสต็อก',
                    });
                    setIsProcessingQuickEdit(false);
                    if (ok) {
                      setActionFeedback({
                        type: 'success',
                        message: `บันทึกการแก้ไขยอดสต็อกวันที่ ${quickEditTarget.dateKey} (${dirtyRows.length} รายการ) เรียบร้อยแล้ว`,
                      });
                      setQuickEditTarget(null);
                      fetchData();
                    }
                  }}
                  className="h-[34px] px-4 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Check size={13} />
                  {isProcessingQuickEdit ? 'กำลังบันทึก...' : 'บันทึกยอดใหม่'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: Create Stock Correction Request */}
      {requestTarget && onCreateStockCorrectionRequest && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-[#D4E4E3]">
            <div className="px-5 py-4 border-b border-[#D4E4E3] bg-[#F0F5F4]/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#D97706] flex items-center justify-center shrink-0">
                  <FileEdit size={18} />
                </div>
                <div>
                  <h3 className="text-[14px] font-bold text-[#2D4A49]">
                    ส่งคำขอแก้ไขยอดสต็อก ({requestTarget.department})
                  </h3>
                  <p className="text-[11px] text-[#6B8F8E] tabular-nums">
                    คำขอจะส่งให้ Admin / ผู้จัดการอนุมัติก่อนอัปเดตตารางหลัก
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="p-1.5 rounded-lg text-[#6B8F8E] hover:bg-[#E8F3F2] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] font-semibold text-[#2D4A49] block mb-1">
                    วันที่สต็อกที่ต้องการแก้
                  </label>
                  <input
                    type="date"
                    value={requestTarget.dateKey}
                    onChange={(e) =>
                      setRequestTarget((prev) =>
                        prev ? { ...prev, dateKey: e.target.value } : prev
                      )
                    }
                    className="w-full h-[34px] px-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] tabular-nums focus:outline-none focus:border-[#5A8A88]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[#2D4A49] block mb-1">
                    แผนก
                  </label>
                  <select
                    value={requestTarget.department}
                    onChange={(e) =>
                      setRequestTarget((prev) =>
                        prev
                          ? {
                              ...prev,
                              department: e.target.value as 'Bar' | 'Bakery',
                              items: [],
                            }
                          : prev
                      )
                    }
                    className="w-full h-[34px] px-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] bg-white focus:outline-none focus:border-[#5A8A88]"
                  >
                    <option value="Bar">Bar</option>
                    <option value="Bakery">Bakery</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[#2D4A49] block">
                  เลือกเพิ่มวัตถุดิบที่ต้องการแก้ไข
                </label>
                <div className="relative">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#A8BCBB]" />
                  <input
                    type="text"
                    value={requestSearch}
                    onChange={(e) => setRequestSearch(e.target.value)}
                    placeholder="พิมพ์ชื่อวัตถุดิบ..."
                    className="w-full h-[34px] pl-8 pr-3 rounded-[8px] border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-[86px] overflow-y-auto pt-1">
                  {ingredients
                    .filter((ing) => normalizeStockDepartment(ing.department) === requestTarget.department)
                    .filter((ing) => !requestTarget.items.some((it) => it.ingredientId === ing.id))
                    .filter(
                      (ing) =>
                        !requestSearch.trim() ||
                        ing.name.toLowerCase().includes(requestSearch.trim().toLowerCase())
                    )
                    .slice(0, 10)
                    .map((ing) => {
                      const liveCell = stockRecord[requestTarget.dateKey]?.[ing.id];
                      const cur =
                        typeof liveCell === 'number'
                          ? liveCell
                          : liveCell && typeof liveCell.remaining === 'number'
                          ? liveCell.remaining
                          : null;
                      return (
                        <button
                          key={ing.id}
                          type="button"
                          onClick={() =>
                            setRequestTarget((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: [
                                      ...prev.items,
                                      {
                                        ingredientId: ing.id,
                                        ingredientName: ing.name,
                                        unit: ing.unit,
                                        currentVal: cur,
                                        requestedVal: cur ?? 0,
                                      },
                                    ],
                                  }
                                : prev
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[10.5px] font-medium text-[#2D4A49] cursor-pointer"
                        >
                          <Plus size={11} className="text-[#5A8A88]" />
                          <span>{ing.name}</span>
                        </button>
                      );
                    })}
                </div>
              </div>

              <div className="border border-[#D4E4E3] rounded-xl divide-y divide-[#F0F5F4]">
                {requestTarget.items.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-[#6B8F8E]">
                    เลือกวัตถุดิบด้านบนเพื่อเพิ่มรายการขอแก้ไข
                  </div>
                ) : (
                  requestTarget.items.map((item) => (
                    <div key={item.ingredientId} className="p-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-[#2D4A49] truncate">
                          {item.ingredientName}
                        </div>
                        <div className="text-[10px] text-[#6B8F8E] tabular-nums">
                          ยอดเดิม: {item.currentVal !== null ? `${item.currentVal} ${item.unit}` : '-'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.requestedVal}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setRequestTarget((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.map((it) =>
                                      it.ingredientId === item.ingredientId
                                        ? { ...it, requestedVal: val }
                                        : it
                                    ),
                                  }
                                : prev
                            );
                          }}
                          className="w-[82px] h-[32px] text-center rounded-lg border border-[#5A8A88] text-[11.5px] font-bold text-[#2D4A49] tabular-nums focus:outline-none"
                        />
                        <span className="text-[10.5px] text-[#6B8F8E] w-[34px] truncate">{item.unit}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setRequestTarget((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    items: prev.items.filter(
                                      (it) => it.ingredientId !== item.ingredientId
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="p-1 text-[#A8BCBB] hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div>
                <label className="text-[11px] font-semibold text-[#2D4A49] block mb-1">
                  เหตุผลในการขอแก้ไข <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={2}
                  value={requestReason}
                  onChange={(e) => setRequestReason(e.target.value)}
                  placeholder="ระบุเหตุผลที่นับผิดหรือต้องแก้ยอด..."
                  className="w-full p-2.5 rounded-xl border border-[#D4E4E3] text-[11px] text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[#D4E4E3] bg-[#F8FAFA] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="h-[34px] px-4 rounded-[8px] border border-[#D4E4E3] bg-white text-[11px] font-medium text-[#6B8F8E] cursor-pointer"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={isSubmittingRequest || requestTarget.items.length === 0 || !requestReason.trim()}
                onClick={async () => {
                  setIsSubmittingRequest(true);
                  const ok = await onCreateStockCorrectionRequest({
                    department: requestTarget.department,
                    targetDate: requestTarget.dateKey,
                    reason: requestReason.trim(),
                    items: requestTarget.items,
                    sourceLogId: requestTarget.sourceLogId,
                  });
                  setIsSubmittingRequest(false);
                  if (ok) {
                    setActionFeedback({
                      type: 'success',
                      message: `ส่งคำขอแก้ไขยอดสต็อกวันที่ ${requestTarget.dateKey} เรียบร้อยแล้ว`,
                    });
                    setRequestTarget(null);
                    setActiveTab('stockCorrections');
                  }
                }}
                className="h-[34px] px-4 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send size={13} />
                {isSubmittingRequest ? 'กำลังส่ง...' : 'ส่งคำขอแก้ยอด'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
