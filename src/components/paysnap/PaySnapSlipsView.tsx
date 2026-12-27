import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Banknote,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Image as ImageIcon,
  Landmark,
  Loader2,
  Lock,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import {
  PaySnapDayKind,
  PaySnapEmployeeProfile,
  PaySnapItem,
  PaySnapPeriodOption,
  PaySnapRule,
  PaySnapRun,
  computeOtherAllowanceForPayroll,
  computePayrollDraft,
  fetchPaySnapItems,
  fetchPaySnapLiveBundle,
  formatTHB,
  formatThaiShortDate,
  generatePaySnapPeriods,
  numberToThaiBahtText,
  safeRound2,
} from '../../utils/paysnap';
import { formatOtHours, getOrderedOtBreakdownEntries } from '../../utils/gpsUtils';
import { exportElementToPng } from '../ui/ExportButton';

interface PaySnapSlipsViewProps {
  branch: string;
  rule: PaySnapRule;
  profiles: PaySnapEmployeeProfile[];
  runs: PaySnapRun[];
  initialPeriodKey?: string | null;
  initialEmployeeName?: string | null;
  onInitialSelectionConsumed?: () => void;
}

const dayKindMeta: Record<PaySnapDayKind, { label: string; cls: string }> = {
  worked: { label: 'มาทำงาน', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  late: { label: 'มาสาย', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  missing_checkout: { label: 'ลืมออกงาน', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  absent: { label: 'ขาดงาน', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  paid_leave: { label: 'ลา (รับค่าจ้าง)', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  unpaid_leave: { label: 'ลา (หักค่าจ้าง)', cls: 'bg-purple-50 text-purple-700 border-purple-200' },
  day_off: { label: 'วันหยุด', cls: 'bg-slate-50 text-slate-500 border-slate-200' },
  holiday_worked: { label: 'ทำวันหยุด', cls: 'bg-teal-50 text-teal-800 border-teal-200' },
  future: { label: 'ยังไม่ถึงวัน', cls: 'bg-slate-50/50 text-slate-400 border-slate-100' },
  before_start: { label: 'ยังไม่เริ่มงาน', cls: 'bg-slate-50/50 text-slate-400 border-slate-100' },
};

const payTypeLabel = (t: PaySnapItem['payType']) =>
  t === 'daily' ? 'รายวัน' : t === 'hourly' ? 'รายชั่วโมง' : 'รายเดือน';

export const PaySnapSlipsView: React.FC<PaySnapSlipsViewProps> = ({
  branch,
  rule,
  profiles,
  runs,
  initialPeriodKey = null,
  initialEmployeeName = null,
  onInitialSelectionConsumed,
}) => {
  const periodOptions = useMemo<PaySnapPeriodOption[]>(() => {
    const generated = generatePaySnapPeriods(rule, 10, 1);
    const seen = new Set(generated.map((p) => p.periodKey));
    const extras: PaySnapPeriodOption[] = runs
      .filter((r) => !seen.has(r.periodKey))
      .map((r) => ({
        periodKey: r.periodKey,
        periodLabel: r.periodLabel,
        periodStart: r.periodStart,
        periodEnd: r.periodEnd,
        payDate: r.payDate || r.periodEnd,
      }));
    return [...extras, ...generated].sort((a, b) =>
      b.periodStart.localeCompare(a.periodStart)
    );
  }, [rule, runs]);

  const defaultPeriodKey = useMemo(() => {
    if (initialPeriodKey && periodOptions.some((p) => p.periodKey === initialPeriodKey)) {
      return initialPeriodKey;
    }
    const today = new Date().toISOString().slice(0, 10);
    const matching = periodOptions.find((p) => p.periodStart <= today && p.periodEnd >= today);
    return matching?.periodKey || runs[0]?.periodKey || periodOptions[0]?.periodKey || '';
  }, [initialPeriodKey, periodOptions, runs]);

  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(defaultPeriodKey);
  const [search, setSearch] = useState<string>('');
  const [items, setItems] = useState<PaySnapItem[]>([]);
  const [sourceMode, setSourceMode] = useState<'saved' | 'live'>('live');
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedUserName, setSelectedUserName] = useState<string | null>(initialEmployeeName);
  const [showDailyLogs, setShowDailyLogs] = useState<boolean>(false);
  const [isExportingPng, setIsExportingPng] = useState<boolean>(false);
  const [lastUpdatedText, setLastUpdatedText] = useState<string>('');

  const slipPaperRef = useRef<HTMLDivElement>(null);

  // Sync incoming navigation jump from PaySnapRunsView
  useEffect(() => {
    if (initialPeriodKey || initialEmployeeName) {
      if (initialPeriodKey) setSelectedPeriodKey(initialPeriodKey);
      if (initialEmployeeName) setSelectedUserName(initialEmployeeName);
      onInitialSelectionConsumed?.();
    }
  }, [initialPeriodKey, initialEmployeeName, onInitialSelectionConsumed]);

  // Keep selectedPeriodKey valid if rule changes
  useEffect(() => {
    if (!selectedPeriodKey && defaultPeriodKey) {
      setSelectedPeriodKey(defaultPeriodKey);
    }
  }, [selectedPeriodKey, defaultPeriodKey]);

  const selectedPeriod = useMemo(
    () => periodOptions.find((p) => p.periodKey === selectedPeriodKey) || periodOptions[0],
    [periodOptions, selectedPeriodKey]
  );

  const savedRunForPeriod = useMemo(
    () => runs.find((r) => r.periodKey === selectedPeriod?.periodKey) || null,
    [runs, selectedPeriod]
  );

  const loadSlipsForPeriod = useCallback(
    async (forceLive = false) => {
      if (!selectedPeriod) return;
      setLoading(true);
      setLoadError(null);

      try {
        if (savedRunForPeriod && !forceLive) {
          const savedItems = await fetchPaySnapItems(branch, savedRunForPeriod.id);
          if (savedItems.length > 0) {
            const sorted = [...savedItems].sort((a, b) =>
              a.userName.localeCompare(b.userName, 'th')
            );
            setItems(sorted);
            setSourceMode('saved');
            setLastUpdatedText(
              savedRunForPeriod.updatedAt
                ? new Date(savedRunForPeriod.updatedAt).toLocaleTimeString('th-TH', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : ''
            );
            setLoading(false);
            return;
          }
        }

        const bundle = await fetchPaySnapLiveBundle(
          branch,
          selectedPeriod.periodStart,
          selectedPeriod.periodEnd
        );
        const draftRunId =
          savedRunForPeriod?.id || `ps_run_${branch}_${selectedPeriod.periodKey}`;
        const computed = computePayrollDraft({
          runId: draftRunId,
          branch,
          period: selectedPeriod,
          rule,
          profiles,
          bundle,
        });
        setItems(computed.items);
        setSourceMode('live');
        setLastUpdatedText(
          new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
        );
      } catch (err: any) {
        setLoadError(err?.message || 'ไม่สามารถโหลดข้อมูลสลิปเงินเดือนได้');
      } finally {
        setLoading(false);
      }
    },
    [branch, selectedPeriod, savedRunForPeriod, rule, profiles]
  );

  useEffect(() => {
    loadSlipsForPeriod(false);
  }, [loadSlipsForPeriod]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.userName.toLowerCase().includes(q) ||
        it.userRole.toLowerCase().includes(q) ||
        (it.employmentStatus || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  // Keep selected employee valid
  useEffect(() => {
    if (items.length === 0) return;
    const match = selectedUserName
      ? items.find(
          (it) => it.userName.trim().toLowerCase() === selectedUserName.trim().toLowerCase()
        )
      : null;
    if (!match) {
      setSelectedUserName(items[0].userName);
    }
  }, [items, selectedUserName]);

  const selectedIndex = useMemo(() => {
    if (!selectedUserName) return -1;
    return filteredItems.findIndex(
      (it) => it.userName.trim().toLowerCase() === selectedUserName.trim().toLowerCase()
    );
  }, [filteredItems, selectedUserName]);

  const activeItem = useMemo(() => {
    if (!selectedUserName) return items[0] || null;
    return (
      items.find(
        (it) => it.userName.trim().toLowerCase() === selectedUserName.trim().toLowerCase()
      ) ||
      items[0] ||
      null
    );
  }, [items, selectedUserName]);

  const profileMap = useMemo(() => {
    const map = new Map<string, PaySnapEmployeeProfile>();
    profiles.forEach((p) => map.set(p.userName.trim().toLowerCase(), p));
    return map;
  }, [profiles]);

  const activeProfile = activeItem
    ? profileMap.get(activeItem.userName.trim().toLowerCase()) || null
    : null;

  // Build itemized allowance lines when profile matches snapshot total cleanly
  const itemizedAllowanceLines = useMemo(() => {
    if (!activeItem || !activeProfile) return null;
    const lines: Array<{ label: string; sub?: string; amount: number }> = [];
    const posAmt = safeRound2(Math.max(0, Number(activeProfile.positionAllowance) || 0));
    if (posAmt > 0) {
      lines.push({ label: 'ค่าตำแหน่ง', amount: posAmt });
    }
    const lunchDaily = Math.max(0, Number(activeProfile.lunchAllowance) || 0);
    const lunchTotal = safeRound2(lunchDaily * Math.max(0, activeItem.workedDays));
    if (lunchTotal > 0) {
      lines.push({
        label: 'ค่าช่วยอาหารกลางวัน',
        sub: `${formatTHB(lunchDaily, true)} ฿/วัน × ${activeItem.workedDays} วัน`,
        amount: lunchTotal,
      });
    }
    const otherItems = Array.isArray(activeProfile.otherAllowanceItems)
      ? activeProfile.otherAllowanceItems
      : [];
    if (otherItems.length > 0) {
      otherItems.forEach((it) => {
        if (it.calcMode === 'daily') {
          const dRate = Math.max(0, Number(it.dailyAmount) || 0);
          const amt = safeRound2(dRate * Math.max(0, activeItem.workedDays));
          if (amt > 0 || (it.label || '').trim()) {
            lines.push({
              label: it.label || 'ค่าอื่นๆ',
              sub: `${formatTHB(dRate, true)} ฿/วัน × ${activeItem.workedDays} วัน`,
              amount: amt,
            });
          }
        } else {
          const amt = safeRound2(Math.max(0, Number(it.amount) || 0));
          if (amt > 0 || (it.label || '').trim()) {
            lines.push({
              label: it.label || 'ค่าอื่นๆ',
              sub: 'เหมาจ่ายรายเดือน',
              amount: amt,
            });
          }
        }
      });
    } else {
      const legacyOther = computeOtherAllowanceForPayroll(
        [],
        activeProfile.otherAllowance,
        activeItem.workedDays
      ).total;
      if (legacyOther > 0) {
        lines.push({ label: 'ค่าอื่นๆ ประจำ', amount: legacyOther });
      }
    }

    const computedSum = safeRound2(lines.reduce((s, l) => s + l.amount, 0));
    if (Math.abs(computedSum - activeItem.allowanceAmount) <= 0.5 && lines.length > 0) {
      return lines;
    }
    return null;
  }, [activeItem, activeProfile]);

  const handleDownloadPng = async () => {
    if (!slipPaperRef.current || !activeItem || !selectedPeriod || isExportingPng) return;
    setIsExportingPng(true);
    try {
      const safeUser = activeItem.userName.replace(/\s+/g, '_');
      await exportElementToPng({
        targetRef: slipPaperRef,
        fileName: `Payslip_${branch}_${safeUser}_${selectedPeriod.periodKey}`,
        backgroundColor: '#FFFFFF',
        pixelRatio: 2,
      });
    } finally {
      setIsExportingPng(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handlePrev = () => {
    if (filteredItems.length === 0) return;
    const prevIdx = selectedIndex <= 0 ? filteredItems.length - 1 : selectedIndex - 1;
    setSelectedUserName(filteredItems[prevIdx].userName);
  };

  const handleNext = () => {
    if (filteredItems.length === 0) return;
    const nextIdx = selectedIndex >= filteredItems.length - 1 ? 0 : selectedIndex + 1;
    setSelectedUserName(filteredItems[nextIdx].userName);
  };

  const branchLabel =
    branch === 'Rayong'
      ? 'สาขาระยอง (Rayong)'
      : branch === 'Bangkok'
        ? 'สาขากรุงเทพฯ (Bangkok)'
        : `สาขา ${branch}`;

  const effectiveStatusLabel = (() => {
    if (sourceMode === 'saved' && savedRunForPeriod) {
      if (savedRunForPeriod.status === 'paid') {
        return {
          text: 'จ่ายแล้ว (Paid)',
          icon: <Banknote size={11} />,
          cls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
          headerCls: 'bg-emerald-500/25 text-emerald-100 border-emerald-300/40',
        };
      }
      if (savedRunForPeriod.status === 'locked') {
        return {
          text: 'ล็อกรอบแล้ว (Locked)',
          icon: <Lock size={11} />,
          cls: 'bg-[#E8F3F2] text-[#2D4A49] border-[#5A8A88]',
          headerCls: 'bg-white/15 text-white border-white/30',
        };
      }
      return {
        text: 'ร่าง (Draft)',
        icon: <Clock size={11} />,
        cls: 'bg-amber-100 text-amber-800 border-amber-300',
        headerCls: 'bg-amber-400/25 text-amber-100 border-amber-300/40',
      };
    }
    return {
      text: 'พรีวิวสด (ยังไม่บันทึก)',
      icon: <Clock size={11} />,
      cls: 'bg-sky-50 text-sky-800 border-sky-200',
      headerCls: 'bg-sky-400/20 text-sky-100 border-sky-200/40',
    };
  })();

  const otEntries = activeItem ? getOrderedOtBreakdownEntries(activeItem.otBreakdown) : [];
  const bankDisplay =
    activeProfile && (activeProfile.bankName || activeProfile.bankAccount)
      ? `${activeProfile.bankName} ${activeProfile.bankAccount}`.trim()
      : 'ยังไม่ระบุบัญชีธนาคาร';

  const slipRefCode =
    activeItem && selectedPeriod
      ? `PS-${selectedPeriod.periodKey.replace(/[^A-Za-z0-9]/g, '')}-${activeItem.userName
          .trim()
          .slice(0, 3)
          .toUpperCase()}`
      : '-';

  return (
    <div className="space-y-4">
      {/* Top Toolbar Card (Hidden on Print) */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E8F3F2] border border-[#D4E4E3] flex items-center justify-center text-[#2D4A49] shrink-0">
              <Receipt size={18} />
            </div>
            <div>
              <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                สลิปเงินเดือนพนักงาน (Payment Slip)
              </h2>
              <p className="text-[10.5px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
                สรุปรายรับ-รายการหัก และเวลาทำงานรายบุคคล พร้อมดาวน์โหลดรูป PNG หรือพิมพ์ PDF
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => loadSlipsForPeriod(true)}
              disabled={loading}
              className="h-9 px-3 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              title="ดึงข้อมูลสดใหม่จาก Hello, Crenn และ Leave Portal"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>ดึงข้อมูลสด</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!activeItem || loading || isExportingPng}
              className="h-9 px-3.5 rounded-lg bg-[#5A8A88] hover:bg-[#497270] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {isExportingPng ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ImageIcon size={13} />
              )}
              <span>{isExportingPng ? 'กำลังสร้างรูป...' : 'ดาวน์โหลด PNG'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              disabled={!activeItem || loading}
              className="h-9 px-3.5 rounded-lg bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer size={13} />
              <span>พิมพ์ / PDF</span>
            </button>
          </div>
        </div>

        {/* Period Selector + Status */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-[#EDF4F3]">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarDays size={16} className="text-[#5A8A88] shrink-0" />
            <select
              value={selectedPeriod?.periodKey || ''}
              onChange={(e) => setSelectedPeriodKey(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11.5px] font-semibold text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
            >
              {periodOptions.map((opt) => {
                const runMatch = runs.find((r) => r.periodKey === opt.periodKey);
                const tag =
                  runMatch?.status === 'paid'
                    ? ' ✓ จ่ายแล้ว'
                    : runMatch?.status === 'locked'
                      ? ' • ล็อกแล้ว'
                      : runMatch?.status === 'draft'
                        ? ' • ร่าง'
                        : '';
                return (
                  <option key={opt.periodKey} value={opt.periodKey}>
                    {opt.periodLabel} ({formatThaiShortDate(opt.periodStart)} –{' '}
                    {formatThaiShortDate(opt.periodEnd)}){tag}
                  </option>
                );
              })}
            </select>

            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10.5px] font-bold ${effectiveStatusLabel.cls}`}
            >
              {effectiveStatusLabel.icon}
              <span>{effectiveStatusLabel.text}</span>
            </span>
          </div>

          <div className="flex items-center gap-2 text-[10.5px] text-[#6B8F8E] tabular-nums">
            {selectedPeriod && (
              <span>
                กำหนดจ่าย:{' '}
                <strong className="text-[#2D4A49]">
                  {formatThaiShortDate(savedRunForPeriod?.payDate || selectedPeriod.payDate)}
                </strong>
              </span>
            )}
            {lastUpdatedText && <span>· อัปเดต {lastUpdatedText} น.</span>}
          </div>
        </div>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11px] text-rose-800 print:hidden">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-[#D4E4E3] py-16 flex flex-col items-center justify-center gap-2 text-[#6B8F8E]">
          <Loader2 size={24} className="animate-spin text-[#5A8A88]" />
          <span className="text-[12px] font-medium">กำลังเตรียมสลิปเงินเดือน...</span>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-10 text-center space-y-2 text-[#6B8F8E]">
          <Users size={28} className="mx-auto text-[#A3B6B5]" />
          <div className="text-[13px] font-bold text-[#2D4A49]">
            ยังไม่มีข้อมูลพนักงานสำหรับรอบจ่ายนี้
          </div>
          <p className="text-[11px]">
            กรุณาตรวจสอบรายชื่อพนักงานใน User Security Settings และตั้งฐานเงินเดือนในแท็บ &ldquo;ฐานเงินเดือน&rdquo;
          </p>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row gap-4 items-start">
          {/* Left Employee Selector Sidebar (Hidden on Print) */}
          <aside className="w-full lg:w-72 shrink-0 bg-white rounded-2xl border border-[#D4E4E3] shadow-xs overflow-hidden print:hidden">
            <div className="p-3 border-b border-[#EDF4F3] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-bold text-[#2D4A49] inline-flex items-center gap-1.5">
                  <Users size={14} className="text-[#5A8A88]" />
                  รายชื่อพนักงาน ({filteredItems.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handlePrev}
                    className="w-7 h-7 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] flex items-center justify-center cursor-pointer"
                    title="พนักงานก่อนหน้า"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="w-7 h-7 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] flex items-center justify-center cursor-pointer"
                    title="พนักงานคนถัดไป"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
              <div className="relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E]"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหาชื่อหรือตำแหน่ง..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11px] focus:outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            <div className="max-h-[300px] lg:max-h-[680px] overflow-y-auto divide-y divide-[#EDF4F3]">
              {filteredItems.map((it) => {
                const isSelected =
                  activeItem?.userName.trim().toLowerCase() === it.userName.trim().toLowerCase();
                return (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => setSelectedUserName(it.userName)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#E8F3F2] border-l-[3px] border-l-[#2D4A49]'
                        : 'hover:bg-[#F8FBFB] border-l-[3px] border-l-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 ${
                          isSelected
                            ? 'bg-[#2D4A49] text-white'
                            : 'bg-[#F0F5F4] text-[#2D4A49] border border-[#D4E4E3]'
                        }`}
                      >
                        {it.userName.trim().charAt(0).toUpperCase() || 'U'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-bold text-[#2D4A49] truncate">
                          {it.userName}
                        </div>
                        <div className="text-[9.5px] text-[#6B8F8E] truncate tabular-nums">
                          {it.userRole} · มา {it.workedDays}ว.
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`text-[11.5px] font-bold tabular-nums ${
                          it.netPay < 0 ? 'text-rose-700' : 'text-[#2D4A49]'
                        }`}
                      >
                        {formatTHB(it.netPay)} ฿
                      </div>
                      {it.lateCount > 0 || it.absentDays > 0 ? (
                        <div className="text-[9px] text-amber-700 tabular-nums">
                          {it.lateCount > 0 ? `สาย ${it.lateCount}` : ''}
                          {it.lateCount > 0 && it.absentDays > 0 ? ' · ' : ''}
                          {it.absentDays > 0 ? `ขาด ${it.absentDays}` : ''}
                        </div>
                      ) : (
                        <div className="text-[9px] text-emerald-700">ปกติ</div>
                      )}
                    </div>
                  </button>
                );
              })}

              {filteredItems.length === 0 && (
                <div className="p-6 text-center text-[11px] text-[#6B8F8E]">
                  ไม่พบพนักงานที่ค้นหา
                </div>
              )}
            </div>
          </aside>

          {/* Right Main Formal Payment Slip */}
          {activeItem && selectedPeriod && (
            <div className="flex-1 min-w-0 w-full space-y-3">
              {/* Printable & Exportable Slip Paper */}
              <div
                ref={slipPaperRef}
                className="bg-white rounded-2xl border border-[#D4E4E3] shadow-sm overflow-hidden print:shadow-none print:border-slate-300 print:rounded-none"
              >
                {/* Slip Header Band */}
                <div className="bg-[#2D4A49] text-white px-5 md:px-7 py-5 flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-[20px] font-bold tracking-[0.2em] leading-none">
                      CRENN
                    </div>
                    <div className="text-[9.5px] tracking-[0.16em] text-[#D4E4E3] uppercase mt-1">
                      PaySnap · Payroll Management
                    </div>
                    <h3 className="text-[16px] md:text-[18px] font-bold mt-3 tracking-wide">
                      ใบแจ้งเงินเดือน / PAYMENT SLIP
                    </h3>
                  </div>

                  <div className="text-left sm:text-right space-y-1">
                    <div className="text-[12px] font-semibold text-white">{branchLabel}</div>
                    <div className="text-[11px] text-[#D4E4E3] tabular-nums">
                      งวดประจำเดือน: <strong className="text-white">{selectedPeriod.periodLabel}</strong>
                    </div>
                    <div className="text-[10px] text-[#D4E4E3] tabular-nums">
                      เลขที่อ้างอิง: {slipRefCode}
                    </div>
                    <div className="pt-1">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[10px] font-semibold ${effectiveStatusLabel.headerCls}`}
                      >
                        {effectiveStatusLabel.icon}
                        <span>{effectiveStatusLabel.text}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Employee & Pay Cycle Metadata */}
                <div className="bg-[#F4F9F8] border-b border-[#DCEAE9] px-5 md:px-7 py-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px]">
                  <div>
                    <div className="text-[9.5px] text-[#6B8F8E]">ชื่อพนักงาน</div>
                    <div className="text-[14px] font-bold text-[#2D4A49] mt-0.5">
                      {activeItem.userName}
                    </div>
                    <div className="text-[10px] text-[#5A8A88]">
                      {activeItem.userRole} · {activeItem.employmentStatus || 'Full Time'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[#6B8F8E]">รูปแบบค่าจ้าง & ฐานอัตรา</div>
                    <div className="font-bold text-[#2D4A49] mt-0.5 tabular-nums">
                      {formatTHB(activeItem.baseRate)} ฿
                    </div>
                    <div className="text-[10px] text-[#5A8A88]">
                      {payTypeLabel(activeItem.payType)}
                      {activeItem.payType === 'daily'
                        ? '/วัน'
                        : activeItem.payType === 'hourly'
                          ? '/ชั่วโมง'
                          : '/เดือน'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[#6B8F8E]">ช่วงเวลาคิดเงิน / กำหนดจ่าย</div>
                    <div className="font-semibold text-[#2D4A49] mt-0.5 tabular-nums">
                      {formatThaiShortDate(selectedPeriod.periodStart)} –{' '}
                      {formatThaiShortDate(selectedPeriod.periodEnd)}
                    </div>
                    <div className="text-[10px] text-[#5A8A88] tabular-nums">
                      จ่ายวันที่{' '}
                      {formatThaiShortDate(savedRunForPeriod?.payDate || selectedPeriod.payDate)}
                    </div>
                  </div>

                  <div>
                    <div className="text-[9.5px] text-[#6B8F8E]">บัญชีธนาคารรับเงิน</div>
                    <div className="font-semibold text-[#2D4A49] mt-0.5 flex items-center gap-1.5 min-w-0">
                      <Landmark size={13} className="text-[#5A8A88] shrink-0" />
                      <span className="truncate tabular-nums">{bankDisplay}</span>
                    </div>
                  </div>
                </div>

                {/* Attendance Summary KPI Strip */}
                <div className="px-5 md:px-7 py-3.5 border-b border-[#EDF4F3]">
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                    <div className="rounded-xl bg-[#F8FCFC] border border-[#E6F0EF] px-2.5 py-2">
                      <div className="text-[9.5px] text-[#6B8F8E]">วันตามตาราง</div>
                      <div className="text-[13px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                        {activeItem.scheduledDays} วัน
                      </div>
                    </div>
                    <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/70 px-2.5 py-2">
                      <div className="text-[9.5px] text-emerald-800/80">มาทำงานจริง</div>
                      <div className="text-[13px] font-bold text-emerald-800 tabular-nums mt-0.5">
                        {activeItem.workedDays} วัน
                      </div>
                      <div className="text-[9px] text-emerald-700/80 tabular-nums">
                        {activeItem.workedHours.toFixed(2)} ชม.
                      </div>
                    </div>
                    <div className="rounded-xl bg-amber-50/60 border border-amber-200/70 px-2.5 py-2">
                      <div className="text-[9.5px] text-amber-800/80">มาสาย</div>
                      <div className="text-[13px] font-bold text-amber-800 tabular-nums mt-0.5">
                        {activeItem.lateCount} ครั้ง
                      </div>
                      <div className="text-[9px] text-amber-700/80 tabular-nums">
                        {activeItem.lateMinutes} นาที
                      </div>
                    </div>
                    <div className="rounded-xl bg-rose-50/50 border border-rose-200/70 px-2.5 py-2">
                      <div className="text-[9.5px] text-rose-800/80">ขาด / ลา</div>
                      <div className="text-[13px] font-bold text-rose-700 tabular-nums mt-0.5">
                        {activeItem.absentDays} ขาด
                      </div>
                      <div className="text-[9px] text-rose-700/80 tabular-nums">
                        ลาได้ {activeItem.paidLeaveDays} · หัก {activeItem.unpaidLeaveDays}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1 rounded-xl bg-[#E8F3F2]/70 border border-[#D4E4E3] px-2.5 py-2">
                      <div className="text-[9.5px] text-[#5A8A88]">โอทีรวม (OT)</div>
                      <div className="text-[13px] font-bold text-[#2D4A49] tabular-nums mt-0.5">
                        {formatOtHours(activeItem.otMinutesTotal)}
                      </div>
                      <div className="text-[9px] text-[#5A8A88] tabular-nums">
                        {activeItem.otMinutesTotal} นาที
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2-Column Earnings vs Deductions Ledger */}
                <div className="px-5 md:px-7 py-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Earnings Column */}
                  <div className="rounded-xl border border-[#DCEAE9] overflow-hidden flex flex-col">
                    <div className="bg-[#E8F3F2] px-4 py-2.5 border-b border-[#DCEAE9] flex items-center justify-between">
                      <span className="text-[12px] font-bold text-[#2D4A49]">รายรับ (EARNINGS)</span>
                      <span className="text-[10px] text-[#5A8A88] font-semibold">จำนวนเงิน (บาท)</span>
                    </div>
                    <div className="p-4 space-y-2.5 flex-1 text-[11px]">
                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">ค่าจ้างฐาน / เงินเดือน</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {payTypeLabel(activeItem.payType)} · ฐาน {formatTHB(activeItem.baseRate)} ฿
                          </div>
                        </div>
                        <span className="font-bold text-[#2D4A49] shrink-0">
                          {formatTHB(activeItem.basePayAmount)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">ค่าล่วงเวลา (OT)</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {otEntries.length > 0
                              ? otEntries.map((e) => `${e.label} ${formatOtHours(e.minutes)}`).join(' · ')
                              : `รวม ${formatOtHours(activeItem.otMinutesTotal)}`}
                          </div>
                        </div>
                        <span className="font-bold text-[#2D4A49] shrink-0">
                          {formatTHB(activeItem.otPayAmount)}
                        </span>
                      </div>

                      {itemizedAllowanceLines ? (
                        itemizedAllowanceLines.map((line, i) => (
                          <div
                            key={`${line.label}-${i}`}
                            className="flex items-start justify-between gap-2 tabular-nums"
                          >
                            <div>
                              <div className="font-semibold text-[#2D4A49]">{line.label}</div>
                              {line.sub && (
                                <div className="text-[9.5px] text-[#6B8F8E]">{line.sub}</div>
                              )}
                            </div>
                            <span className="font-bold text-[#2D4A49] shrink-0">
                              {formatTHB(line.amount)}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="flex items-start justify-between gap-2 tabular-nums">
                          <div>
                            <div className="font-semibold text-[#2D4A49]">
                              ค่าตำแหน่ง / อาหารกลางวัน / ค่าอื่นๆ
                            </div>
                          </div>
                          <span className="font-bold text-[#2D4A49] shrink-0">
                            {formatTHB(activeItem.allowanceAmount)}
                          </span>
                        </div>
                      )}

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">เบี้ยขยัน</div>
                          {activeItem.diligenceLostReason && (
                            <div className="text-[9.5px] text-rose-700">
                              ตัดสิทธิ์เนื่องจาก: {activeItem.diligenceLostReason}
                            </div>
                          )}
                        </div>
                        <span className="font-bold text-[#2D4A49] shrink-0">
                          {formatTHB(activeItem.diligenceBonusAmount)}
                        </span>
                      </div>

                      {activeItem.manualAddition > 0 && (
                        <div className="flex items-start justify-between gap-2 tabular-nums">
                          <div>
                            <div className="font-semibold text-emerald-800">เงินเพิ่มพิเศษ</div>
                            {activeItem.manualAdditionNote && (
                              <div className="text-[9.5px] text-[#6B8F8E]">
                                {activeItem.manualAdditionNote}
                              </div>
                            )}
                          </div>
                          <span className="font-bold text-emerald-800 shrink-0">
                            {formatTHB(activeItem.manualAddition)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="bg-[#F4F9F8] px-4 py-2.5 border-t border-[#DCEAE9] flex items-center justify-between tabular-nums">
                      <span className="text-[11.5px] font-bold text-[#2D4A49]">
                        รวมรายรับ (Total Earnings)
                      </span>
                      <span className="text-[13.5px] font-extrabold text-emerald-800">
                        {formatTHB(activeItem.grossPay)} ฿
                      </span>
                    </div>
                  </div>

                  {/* Deductions Column */}
                  <div className="rounded-xl border border-rose-200/80 overflow-hidden flex flex-col">
                    <div className="bg-rose-50 px-4 py-2.5 border-b border-rose-200/80 flex items-center justify-between">
                      <span className="text-[12px] font-bold text-rose-900">รายการหัก (DEDUCTIONS)</span>
                      <span className="text-[10px] text-rose-700 font-semibold">จำนวนเงิน (บาท)</span>
                    </div>
                    <div className="p-4 space-y-2.5 flex-1 text-[11px]">
                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">หักมาสาย</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {activeItem.lateCount} ครั้ง · {activeItem.lateMinutes} นาที
                          </div>
                        </div>
                        <span className="font-bold text-rose-700 shrink-0">
                          {formatTHB(activeItem.lateDeduction)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">หักขาดงาน</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {activeItem.absentDays} วัน
                          </div>
                        </div>
                        <span className="font-bold text-rose-700 shrink-0">
                          {formatTHB(activeItem.absentDeduction)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">หักลาไม่รับค่าจ้าง</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {activeItem.unpaidLeaveDays} วัน
                          </div>
                        </div>
                        <span className="font-bold text-rose-700 shrink-0">
                          {formatTHB(activeItem.unpaidLeaveDeduction)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div className="font-semibold text-[#2D4A49]">ประกันสังคม (SSO)</div>
                        <span className="font-bold text-rose-700 shrink-0">
                          {formatTHB(activeItem.ssoDeduction)}
                        </span>
                      </div>

                      <div className="flex items-start justify-between gap-2 tabular-nums">
                        <div className="font-semibold text-[#2D4A49]">ภาษีหัก ณ ที่จ่าย</div>
                        <span className="font-bold text-rose-700 shrink-0">
                          {formatTHB(activeItem.taxDeduction)}
                        </span>
                      </div>

                      {activeItem.manualDeduction > 0 && (
                        <div className="flex items-start justify-between gap-2 tabular-nums">
                          <div>
                            <div className="font-semibold text-rose-800">รายการหักพิเศษ</div>
                            {activeItem.manualDeductionNote && (
                              <div className="text-[9.5px] text-[#6B8F8E]">
                                {activeItem.manualDeductionNote}
                              </div>
                            )}
                          </div>
                          <span className="font-bold text-rose-800 shrink-0">
                            {formatTHB(activeItem.manualDeduction)}
                          </span>
                        </div>
                      )}
                    </div>
                    <div className="bg-rose-50/60 px-4 py-2.5 border-t border-rose-200/80 flex items-center justify-between tabular-nums">
                      <span className="text-[11.5px] font-bold text-rose-900">
                        รวมรายการหัก (Total Deductions)
                      </span>
                      <span className="text-[13.5px] font-extrabold text-rose-700">
                        {formatTHB(activeItem.totalDeductions)} ฿
                      </span>
                    </div>
                  </div>
                </div>

                {/* Net Pay Hero Banner */}
                <div className="px-5 md:px-7 pb-5">
                  <div
                    className={`rounded-xl border px-5 py-4 flex flex-wrap items-center justify-between gap-3 ${
                      activeItem.netPay < 0
                        ? 'bg-rose-50 border-rose-300'
                        : 'bg-[#E8F3F2] border-[#5A8A88]/45'
                    }`}
                  >
                    <div>
                      <div className="text-[11px] font-bold text-[#5A8A88] uppercase tracking-wider">
                        เงินได้สุทธิ (NET PAY)
                      </div>
                      <div className="text-[11px] md:text-[12px] font-semibold text-[#2D4A49] mt-0.5">
                        ({numberToThaiBahtText(activeItem.netPay)})
                      </div>
                    </div>
                    <div className="text-right">
                      <span
                        className={`text-[24px] md:text-[28px] font-extrabold tabular-nums leading-none ${
                          activeItem.netPay < 0 ? 'text-rose-700' : 'text-[#2D4A49]'
                        }`}
                      >
                        {formatTHB(activeItem.netPay)}
                      </span>
                      <span className="text-[13px] font-bold text-[#5A8A88] ml-1.5">บาท</span>
                    </div>
                  </div>
                </div>

                {/* Signature & Document Footer */}
                <div className="px-5 md:px-7 pb-6 pt-2 grid grid-cols-2 gap-6 text-[10px] text-[#6B8F8E]">
                  <div className="text-center space-y-6">
                    <div className="border-b border-dashed border-[#B7CBC9] pt-4" />
                    <div>
                      <div className="font-semibold text-[#2D4A49]">ผู้จัดทำ / ฝ่ายบุคคล (Prepared By)</div>
                      <div className="mt-0.5">
                        วันที่ออกเอกสาร: {formatThaiShortDate(new Date().toISOString().slice(0, 10))}
                      </div>
                    </div>
                  </div>
                  <div className="text-center space-y-6">
                    <div className="border-b border-dashed border-[#B7CBC9] pt-4" />
                    <div>
                      <div className="font-semibold text-[#2D4A49]">ผู้รับเงิน / พนักงาน (Received By)</div>
                      <div className="mt-0.5">({activeItem.userName})</div>
                    </div>
                  </div>
                </div>
                <div className="bg-[#F8FBFB] border-t border-[#EDF4F3] px-5 md:px-7 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-[#6B8F8E]">
                  <span>เอกสารออกโดยระบบ CRENN PaySnap · {branchLabel}</span>
                  <span className="tabular-nums">
                    ข้อมูลอ้างอิงเวลาเข้า-ออกจาก Hello, Crenn และวันลาจาก Leave Portal
                  </span>
                </div>
              </div>

              {/* Optional Collapsible Daily Log Verification Table (Hidden on Print by default) */}
              {activeItem.dailyDetails.length > 0 && (
                <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs overflow-hidden print:hidden">
                  <button
                    type="button"
                    onClick={() => setShowDailyLogs((prev) => !prev)}
                    className="w-full px-5 py-3 flex items-center justify-between text-[12px] font-bold text-[#2D4A49] hover:bg-[#F8FBFB] cursor-pointer"
                  >
                    <span className="tabular-nums">
                      รายละเอียดเวลาเข้า-ออกรายวัน ({activeItem.dailyDetails.length} วัน)
                    </span>
                    {showDailyLogs ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {showDailyLogs && (
                    <div className="border-t border-[#EDF4F3] overflow-x-auto">
                      <table className="w-full text-[10.5px]">
                        <thead className="bg-[#F4F9F8] text-[#6B8F8E]">
                          <tr>
                            <th className="px-3 py-2 text-left font-semibold">วันที่</th>
                            <th className="px-3 py-2 text-left font-semibold">สถานะ</th>
                            <th className="px-3 py-2 text-left font-semibold">กะ / ชม.ปกติ</th>
                            <th className="px-3 py-2 text-center font-semibold">เข้า</th>
                            <th className="px-3 py-2 text-center font-semibold">ออก</th>
                            <th className="px-3 py-2 text-right font-semibold">สาย (น.)</th>
                            <th className="px-3 py-2 text-right font-semibold">OT</th>
                            <th className="px-3 py-2 text-left font-semibold">หมายเหตุ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EDF4F3]">
                          {activeItem.dailyDetails.map((d) => {
                            const meta = dayKindMeta[d.kind];
                            return (
                              <tr key={d.date} className="hover:bg-[#F8FBFB]">
                                <td className="px-3 py-1.5 tabular-nums font-medium whitespace-nowrap">
                                  {formatThaiShortDate(d.date)}
                                </td>
                                <td className="px-3 py-1.5 whitespace-nowrap">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-full border text-[9.5px] font-semibold ${meta.cls}`}
                                  >
                                    {meta.label}
                                  </span>
                                </td>
                                <td className="px-3 py-1.5 text-[#5A8A88] tabular-nums whitespace-nowrap">
                                  {d.shiftName || '-'}
                                  {typeof d.normalHours === 'number' && d.normalHours > 0
                                    ? ` (${d.normalHours} ชม.)`
                                    : ''}
                                </td>
                                <td className="px-3 py-1.5 text-center tabular-nums">
                                  {d.checkInTime || '-'}
                                </td>
                                <td className="px-3 py-1.5 text-center tabular-nums">
                                  {d.checkOutTime || '-'}
                                </td>
                                <td
                                  className={`px-3 py-1.5 text-right tabular-nums ${
                                    d.lateMinutes > 0 ? 'font-bold text-amber-700' : 'text-slate-400'
                                  }`}
                                >
                                  {d.lateMinutes > 0 ? d.lateMinutes : '-'}
                                </td>
                                <td
                                  className={`px-3 py-1.5 text-right tabular-nums ${
                                    d.otMinutes > 0 ? 'font-bold text-[#2D4A49]' : 'text-slate-400'
                                  }`}
                                >
                                  {d.otMinutes > 0 ? formatOtHours(d.otMinutes) : '-'}
                                </td>
                                <td className="px-3 py-1.5 text-[#6B8F8E]">
                                  {d.leaveLabel || d.note || '-'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PaySnapSlipsView;
