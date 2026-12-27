import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  History,
  Loader2,
  Lock,
  Receipt,
  RefreshCw,
  Unlock,
  Users,
  X,
  TrendingDown,
  Clock,
} from 'lucide-react';
import {
  PaySnapDayKind,
  PaySnapEmployeeProfile,
  PaySnapItem,
  PaySnapPeriodOption,
  PaySnapPreCheckIssue,
  PaySnapRule,
  PaySnapRun,
  computePayrollDraft,
  exportPaySnapRunCsv,
  fetchPaySnapItems,
  fetchPaySnapLiveBundle,
  formatTHB,
  formatThaiShortDate,
  generatePaySnapPeriods,
  recalcPaySnapItemTotals,
} from '../../utils/paysnap';
import { formatOtHours, getOrderedOtBreakdownEntries } from '../../utils/gpsUtils';
import { SaveButton, useSaveState } from '../ui/SaveButton';

interface PaySnapRunsViewProps {
  branch: string;
  currentUserName: string;
  currentUserRole: string;
  rule: PaySnapRule;
  profiles: PaySnapEmployeeProfile[];
  runs: PaySnapRun[];
  isReadOnly?: boolean;
  onSaveRun: (
    run: PaySnapRun,
    items: PaySnapItem[],
    notifyEvent?: 'locked' | 'paid'
  ) => Promise<{
    run: PaySnapRun;
    items: PaySnapItem[];
    savedToDb: boolean;
    sqlMissing?: boolean;
    error?: string;
  }>;
  onDirtyChange?: (dirty: boolean) => void;
  onOpenSlip?: (periodKey: string, employeeName: string) => void;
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

const statusBadge = (status: PaySnapRun['status']) => {
  if (status === 'paid') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 text-[10.5px] font-bold">
        <Banknote size={12} /> จ่ายแล้ว (Paid)
      </span>
    );
  }
  if (status === 'locked') {
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E8F3F2] text-[#2D4A49] border border-[#5A8A88] text-[10.5px] font-bold">
        <Lock size={12} /> ล็อกรอบแล้ว (Locked)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10.5px] font-bold">
      <Clock size={12} /> ร่าง (Draft)
    </span>
  );
};

export const PaySnapRunsView: React.FC<PaySnapRunsViewProps> = ({
  branch,
  currentUserName,
  currentUserRole,
  rule,
  profiles,
  runs,
  isReadOnly = false,
  onSaveRun,
  onDirtyChange,
  onOpenSlip,
}) => {
  const periodOptions = useMemo(
    () => generatePaySnapPeriods(rule, 8, 1),
    [rule]
  );

  // Pick the most appropriate default period (latest period that covers today or first)
  const defaultPeriodKey = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const matching = periodOptions.find((p) => p.periodStart <= today && p.periodEnd >= today);
    return matching?.periodKey || periodOptions[0]?.periodKey || '';
  }, [periodOptions]);

  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(defaultPeriodKey);
  const [activeRun, setActiveRun] = useState<PaySnapRun | null>(null);
  const [items, setItems] = useState<PaySnapItem[]>([]);
  const [preCheckIssues, setPreCheckIssues] = useState<PaySnapPreCheckIssue[]>([]);
  const [showPreCheck, setShowPreCheck] = useState(true);
  const [loadingLive, setLoadingLive] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const [detailModalItem, setDetailModalItem] = useState<PaySnapItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<'lock' | 'unlock' | 'paid' | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const { isDirty, isSaving, justSaved, markDirty, setIsDirty, runSave } = useSaveState({
    enableUnloadGuard: true,
  });

  useEffect(() => {
    if (!periodOptions.some((p) => p.periodKey === selectedPeriodKey) && defaultPeriodKey) {
      setSelectedPeriodKey(defaultPeriodKey);
    }
  }, [periodOptions, selectedPeriodKey, defaultPeriodKey]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const selectedPeriod: PaySnapPeriodOption | undefined = useMemo(
    () => periodOptions.find((p) => p.periodKey === selectedPeriodKey) || periodOptions[0],
    [periodOptions, selectedPeriodKey]
  );

  const existingRunForPeriod = useMemo(
    () => runs.find((r) => r.periodKey === selectedPeriod?.periodKey) || null,
    [runs, selectedPeriod]
  );

  const isLockedOrPaid = activeRun?.status === 'locked' || activeRun?.status === 'paid';
  const canUnlock = ['ADMIN', 'OWNER', 'CO-FOUNDER', 'COFOUNDER'].includes(
    (currentUserRole || '').toUpperCase().trim()
  );

  const loadLiveDraft = async (
    period: PaySnapPeriodOption,
    baseRun?: PaySnapRun | null,
    keepManualFromItems?: PaySnapItem[]
  ) => {
    setLoadingLive(true);
    setFeedback(null);
    try {
      const bundle = await fetchPaySnapLiveBundle(branch, period.periodStart, period.periodEnd);
      const runId = baseRun?.id || `ps_run_${branch}_${period.periodKey}`;
      const { items: computed, preCheckIssues: issues } = computePayrollDraft({
        branch,
        runId,
        period,
        rule,
        profiles,
        bundle,
        existingItems: keepManualFromItems,
      });

      const draftRun: PaySnapRun = {
        id: runId,
        branch,
        periodKey: period.periodKey,
        periodLabel: period.periodLabel,
        periodStart: period.periodStart,
        periodEnd: period.periodEnd,
        payDate: period.payDate,
        status: baseRun?.status || 'draft',
        totalEmployees: computed.length,
        totalGross: computed.reduce((s, i) => s + i.grossPay, 0),
        totalDeductions: computed.reduce((s, i) => s + i.totalDeductions, 0),
        totalNet: computed.reduce((s, i) => s + i.netPay, 0),
        rulesSnapshot: rule,
        summaryMeta: {
          preCheckCount: issues.length,
          missingCheckoutCount: issues.filter((i) => i.category === 'missing_checkout').length,
          pendingLeaveCount: issues.filter((i) => i.category === 'pending_leave').length,
          pendingCorrectionCount: issues.filter((i) => i.category === 'pending_correction').length,
        },
        createdBy: baseRun?.createdBy || currentUserName,
        createdAt: baseRun?.createdAt,
        lockedBy: baseRun?.lockedBy,
        lockedAt: baseRun?.lockedAt,
        paidBy: baseRun?.paidBy,
        paidAt: baseRun?.paidAt,
      };

      setActiveRun(draftRun);
      setItems(computed);
      setPreCheckIssues(issues);
      setLastSyncedAt(new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' }));
      if (keepManualFromItems) {
        markDirty();
      } else {
        setIsDirty(false);
      }
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: `ดึงข้อมูลสดไม่สำเร็จ: ${err?.message || 'Unknown error'}`,
      });
    } finally {
      setLoadingLive(false);
    }
  };

  // Load saved snapshot if period has a saved run, otherwise compute live draft preview
  useEffect(() => {
    if (!selectedPeriod) return;
    let cancelled = false;

    const loadPeriod = async () => {
      if (existingRunForPeriod) {
        setLoadingLive(true);
        const savedItems = await fetchPaySnapItems(branch, existingRunForPeriod.id);
        if (cancelled) return;
        if (existingRunForPeriod.status === 'locked' || existingRunForPeriod.status === 'paid') {
          setActiveRun(existingRunForPeriod);
          setItems(savedItems);
          setPreCheckIssues([]);
          setIsDirty(false);
          setLoadingLive(false);
          return;
        }
        // Draft run: display saved items immediately (keeps manual adjustments & saved numbers)
        setActiveRun(existingRunForPeriod);
        setItems(savedItems);
        setIsDirty(false);
        if (savedItems.length === 0) {
          await loadLiveDraft(selectedPeriod, existingRunForPeriod);
        } else {
          // Run quick live pre-check silently so warnings remain visible
          const bundle = await fetchPaySnapLiveBundle(
            branch,
            selectedPeriod.periodStart,
            selectedPeriod.periodEnd
          );
          if (!cancelled) {
            const { preCheckIssues: issues } = computePayrollDraft({
              branch,
              runId: existingRunForPeriod.id,
              period: selectedPeriod,
              rule,
              profiles,
              bundle,
              existingItems: savedItems,
            });
            setPreCheckIssues(issues);
            setLastSyncedAt(
              new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })
            );
          }
          setLoadingLive(false);
        }
      } else {
        await loadLiveDraft(selectedPeriod, null);
      }
    };

    loadPeriod();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branch, selectedPeriodKey, existingRunForPeriod?.id, existingRunForPeriod?.status]);

  const totals = useMemo(() => {
    return {
      employees: items.length,
      gross: items.reduce((s, i) => s + i.grossPay, 0),
      ot: items.reduce((s, i) => s + i.otPayAmount, 0),
      otHours: items.reduce((s, i) => s + i.otMinutesTotal, 0) / 60,
      deductions: items.reduce((s, i) => s + i.totalDeductions, 0),
      net: items.reduce((s, i) => s + i.netPay, 0),
      lateCount: items.reduce((s, i) => s + i.lateCount, 0),
      absentDays: items.reduce((s, i) => s + i.absentDays, 0),
    };
  }, [items]);

  const handleSaveDraft = async () => {
    if (!activeRun || isReadOnly || isLockedOrPaid) return;
    setFeedback(null);
    await runSave(async () => {
      const res = await onSaveRun({ ...activeRun, status: 'draft' }, items);
      setActiveRun(res.run);
      setItems(res.items);
      if (res.sqlMissing) {
        setFeedback({
          type: 'warn',
          text: 'บันทึกร่างในเครื่องแล้ว (ยังไม่ได้รัน setup_paysnap.sql บน Supabase)',
        });
      } else if (res.error) {
        setFeedback({ type: 'err', text: `บันทึกไม่สำเร็จ: ${res.error}` });
        throw new Error(res.error);
      } else {
        setFeedback({
          type: 'ok',
          text: res.savedToDb
            ? 'บันทึกร่างรอบจ่าย (Draft) ขึ้น Supabase สำเร็จ'
            : 'บันทึกร่างในเครื่องเรียบร้อย (Offline Mode)',
        });
      }
    });
  };

  const handleTransitionStatus = async (action: 'lock' | 'unlock' | 'paid') => {
    if (!activeRun || isReadOnly) return;
    setConfirmAction(null);
    setFeedback(null);
    const nowIso = new Date().toISOString();
    let nextRun: PaySnapRun = { ...activeRun };
    let notifyEvent: 'locked' | 'paid' | undefined;

    if (action === 'lock') {
      nextRun = {
        ...nextRun,
        status: 'locked',
        lockedBy: currentUserName,
        lockedAt: nowIso,
        rulesSnapshot: rule,
      };
      notifyEvent = 'locked';
    } else if (action === 'unlock') {
      nextRun = {
        ...nextRun,
        status: 'draft',
        lockedBy: undefined,
        lockedAt: undefined,
      };
    } else if (action === 'paid') {
      nextRun = {
        ...nextRun,
        status: 'paid',
        paidBy: currentUserName,
        paidAt: nowIso,
      };
      notifyEvent = 'paid';
    }

    await runSave(async () => {
      const res = await onSaveRun(nextRun, items, notifyEvent);
      setActiveRun(res.run);
      setItems(res.items);
      if (res.sqlMissing) {
        setFeedback({
          type: 'warn',
          text: 'เปลี่ยนสถานะในเครื่องแล้ว (ยังไม่ได้รัน setup_paysnap.sql บน Supabase)',
        });
      } else if (res.error) {
        setFeedback({ type: 'err', text: `ดำเนินการไม่สำเร็จ: ${res.error}` });
        throw new Error(res.error);
      } else {
        setFeedback({
          type: 'ok',
          text:
            action === 'lock'
              ? 'ล็อกรอบจ่ายและแช่แข็ง Snapshot สำเร็จ'
              : action === 'paid'
                ? 'บันทึกสถานะจ่ายเงินเดือนเรียบร้อย'
                : 'ปลดล็อกกลับเป็น Draft แล้ว',
        });
      }
    });
  };

  const applyManualAdjustment = () => {
    if (!detailModalItem || isReadOnly || isLockedOrPaid) {
      setDetailModalItem(null);
      return;
    }
    const recalculated = recalcPaySnapItemTotals(detailModalItem);
    setItems((prev) => prev.map((it) => (it.userName === recalculated.userName ? recalculated : it)));
    setDetailModalItem(null);
    markDirty();
  };

  const warningIssues = preCheckIssues.filter((i) => i.severity !== 'info');

  return (
    <div className="space-y-4">
      {/* Control Header */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <CalendarDays size={18} className="text-[#5A8A88] shrink-0" />
              <select
                value={selectedPeriodKey}
                onChange={(e) => setSelectedPeriodKey(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[12px] font-bold text-[#2D4A49] focus:outline-none focus:border-[#5A8A88]"
              >
                {periodOptions.map((p) => {
                  const r = runs.find((x) => x.periodKey === p.periodKey);
                  const tag = r ? (r.status === 'paid' ? ' [จ่ายแล้ว]' : r.status === 'locked' ? ' [ล็อกแล้ว]' : ' [Draft]') : '';
                  return (
                    <option key={p.periodKey} value={p.periodKey}>
                      {p.periodLabel}{tag}
                    </option>
                  );
                })}
              </select>
            </div>
            {activeRun && statusBadge(activeRun.status)}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!isReadOnly && !isLockedOrPaid && (
              <button
                type="button"
                disabled={loadingLive || !selectedPeriod}
                onClick={() => selectedPeriod && loadLiveDraft(selectedPeriod, activeRun, items)}
                className="h-8 px-3 rounded-lg border border-[#5A8A88] bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw size={13} className={loadingLive ? 'animate-spin' : ''} />
                <span>ดึงข้อมูลสดใหม่</span>
              </button>
            )}

            {activeRun && items.length > 0 && (
              <button
                type="button"
                onClick={() => exportPaySnapRunCsv(activeRun, items)}
                className="h-8 px-3 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download size={13} />
                <span>Export CSV</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="h-8 px-3 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <History size={13} />
              <span>ประวัติรอบจ่าย ({runs.length})</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E8F3F2] text-[10.5px] text-[#6B8F8E]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {selectedPeriod && (
              <span className="tabular-nums">
                ช่วงคิดเงิน: <strong className="text-[#2D4A49]">{formatThaiShortDate(selectedPeriod.periodStart)} – {formatThaiShortDate(selectedPeriod.periodEnd)}</strong>
              </span>
            )}
            {selectedPeriod?.payDate && (
              <span className="tabular-nums">
                กำหนดจ่าย: <strong className="text-[#2D4A49]">{formatThaiShortDate(selectedPeriod.payDate)}</strong>
              </span>
            )}
            {lastSyncedAt && !isLockedOrPaid && (
              <span className="tabular-nums">อัปเดตสดเมื่อ {lastSyncedAt} น.</span>
            )}
            {activeRun?.lockedBy && (
              <span>
                ล็อกโดย <strong>{activeRun.lockedBy}</strong>
              </span>
            )}
          </div>

          {!isReadOnly && activeRun && (
            <div className="flex flex-wrap items-center gap-2">
              {!isLockedOrPaid && (
                <>
                  <SaveButton
                    onClick={handleSaveDraft}
                    isSaving={isSaving}
                    isDirty={isDirty}
                    justSaved={justSaved}
                    label="บันทึกร่าง (Draft)"
                  />
                  <button
                    type="button"
                    disabled={items.length === 0 || isSaving}
                    onClick={() => setConfirmAction('lock')}
                    className="h-8 px-3 rounded-lg bg-[#5A8A88] hover:bg-[#497270] text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Lock size={13} />
                    <span>ล็อกรอบจ่าย</span>
                  </button>
                </>
              )}
              {activeRun.status === 'locked' && (
                <>
                  {canUnlock && (
                    <button
                      type="button"
                      onClick={() => setConfirmAction('unlock')}
                      className="h-8 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Unlock size={13} />
                      <span>ปลดล็อก (Admin)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmAction('paid')}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Banknote size={13} />
                    <span>ทำเครื่องหมายจ่ายแล้ว</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl px-4 py-2.5 text-[11px] font-medium flex items-center gap-2 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 size={14} className="shrink-0" />
          ) : (
            <AlertTriangle size={14} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Run History Drawer */}
      {showHistory && (
        <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-[12.5px] font-bold text-[#2D4A49] flex items-center gap-1.5">
              <History size={14} className="text-[#5A8A88]" />
              <span>ประวัติรอบคำนวณเงินเดือนที่บันทึกไว้</span>
            </h3>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="text-[10.5px] text-[#6B8F8E] hover:text-[#2D4A49] cursor-pointer"
            >
              ซ่อน
            </button>
          </div>
          {runs.length === 0 ? (
            <p className="text-[11px] text-[#6B8F8E] py-2">ยังไม่มีประวัติรอบจ่ายที่บันทึกไว้</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {runs.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    if (periodOptions.some((p) => p.periodKey === r.periodKey)) {
                      setSelectedPeriodKey(r.periodKey);
                    }
                    setShowHistory(false);
                  }}
                  className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                    r.periodKey === selectedPeriodKey
                      ? 'bg-[#E8F3F2] border-[#5A8A88]'
                      : 'bg-[#F8FBFB] border-[#D4E4E3] hover:border-[#A8BCBB]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#2D4A49] truncate">
                      {r.periodLabel}
                    </span>
                    <span
                      className={`text-[9px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                        r.status === 'paid'
                          ? 'bg-emerald-100 text-emerald-800'
                          : r.status === 'locked'
                            ? 'bg-[#D4E4E3] text-[#2D4A49]'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {r.status.toUpperCase()}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-[#6B8F8E] mt-1 flex items-center justify-between tabular-nums">
                    <span>{r.totalEmployees} คน</span>
                    <span className="font-bold text-[#2D4A49]">{formatTHB(r.totalNet)} ฿</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-3.5 md:p-4">
          <div className="flex items-center gap-2 text-[10.5px] text-[#6B8F8E] font-medium">
            <Banknote size={14} className="text-emerald-600" />
            <span>ยอดจ่ายสุทธิรวม (Net)</span>
          </div>
          <div className="text-[18px] md:text-[22px] font-bold text-[#2D4A49] tabular-nums mt-1">
            {formatTHB(totals.net)} <span className="text-[11px] font-normal">฿</span>
          </div>
          <div className="text-[9.5px] text-[#6B8F8E] tabular-nums mt-0.5">
            รายรับรวม {formatTHB(totals.gross)} ฿
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-3.5 md:p-4">
          <div className="flex items-center gap-2 text-[10.5px] text-[#6B8F8E] font-medium">
            <Clock size={14} className="text-[#5A8A88]" />
            <span>ค่าล่วงเวลารวม (OT)</span>
          </div>
          <div className="text-[18px] md:text-[22px] font-bold text-[#2D4A49] tabular-nums mt-1">
            {formatTHB(totals.ot)} <span className="text-[11px] font-normal">฿</span>
          </div>
          <div className="text-[9.5px] text-[#6B8F8E] tabular-nums mt-0.5">
            รวม {totals.otHours.toFixed(2)} ชม.
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-3.5 md:p-4">
          <div className="flex items-center gap-2 text-[10.5px] text-[#6B8F8E] font-medium">
            <TrendingDown size={14} className="text-rose-500" />
            <span>ยอดหักรวมทั้งหมด</span>
          </div>
          <div className="text-[18px] md:text-[22px] font-bold text-rose-700 tabular-nums mt-1">
            -{formatTHB(totals.deductions)} <span className="text-[11px] font-normal">฿</span>
          </div>
          <div className="text-[9.5px] text-[#6B8F8E] tabular-nums mt-0.5">
            สาย {totals.lateCount} ครั้ง · ขาด {totals.absentDays} วัน
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-3.5 md:p-4">
          <div className="flex items-center gap-2 text-[10.5px] text-[#6B8F8E] font-medium">
            <Users size={14} className="text-[#5A8A88]" />
            <span>จำนวนพนักงาน</span>
          </div>
          <div className="text-[18px] md:text-[22px] font-bold text-[#2D4A49] tabular-nums mt-1">
            {totals.employees} <span className="text-[11px] font-normal">คน</span>
          </div>
          <div className="text-[9.5px] text-[#6B8F8E] mt-0.5">
            สาขา {branch}
          </div>
        </div>
      </div>

      {/* Pre-Payroll Check Alert Panel */}
      {!isLockedOrPaid && preCheckIssues.length > 0 && (
        <section className="rounded-2xl border border-amber-300 bg-amber-50/70 shadow-xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowPreCheck((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 text-amber-900">
              <AlertTriangle size={16} className="text-amber-600 shrink-0" />
              <span className="text-[12px] font-bold">
                Pre-Payroll Check: พบรายการควรตรวจสอบก่อนล็อกรอบ ({preCheckIssues.length} รายการ)
              </span>
              {warningIssues.length > 0 && (
                <span className="text-[9.5px] px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 font-bold tabular-nums">
                  {warningIssues.length} คำเตือน
                </span>
              )}
            </div>
            {showPreCheck ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {showPreCheck && (
            <div className="px-4 pb-3.5 max-h-48 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-1.5">
              {preCheckIssues.slice(0, 30).map((issue) => (
                <div
                  key={issue.id}
                  className="bg-white/90 rounded-lg border border-amber-200 px-3 py-2 text-[10.5px]"
                >
                  <div className="font-bold text-[#2D4A49]">{issue.title}</div>
                  <div className="text-[#6B8F8E]">{issue.detail}</div>
                </div>
              ))}
              {preCheckIssues.length > 30 && (
                <div className="text-[10px] text-amber-800 px-2 py-1">
                  ...และอีก {preCheckIssues.length - 30} รายการ
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Main Payroll Table / Cards */}
      <section className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs overflow-hidden">
        {loadingLive ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-[#6B8F8E]">
            <Loader2 size={22} className="animate-spin text-[#5A8A88]" />
            <span className="text-[11.5px] font-medium">
              กำลังดึงข้อมูลเวลาและวันลาสดจาก Hello, Crenn และ Leave Portal...
            </span>
          </div>
        ) : items.length === 0 ? (
          <div className="py-14 text-center text-[11.5px] text-[#6B8F8E] space-y-2">
            <div>ไม่พบข้อมูลพนักงานในรอบจ่ายนี้</div>
            <div className="text-[10.5px]">ตรวจสอบรายชื่อพนักงานใน User Security Settings และฐานเงินเดือน</div>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-[#F0F5F4] border-b border-[#D4E4E3] text-[#2D4A49]">
                  <tr>
                    <th className="px-4 py-3 font-bold">พนักงาน</th>
                    <th className="px-3 py-3 font-bold text-center">มา/ตาราง</th>
                    <th className="px-3 py-3 font-bold text-center">ขาด/ลา</th>
                    <th className="px-3 py-3 font-bold text-center">มาสาย</th>
                    <th className="px-3 py-3 font-bold text-right">ค่าจ้างฐาน</th>
                    <th className="px-3 py-3 font-bold text-right">OT + เบี้ยขยัน/อื่นๆ</th>
                    <th className="px-3 py-3 font-bold text-right">ยอดหักรวม</th>
                    <th className="px-3 py-3 font-bold text-right">สุทธิรับจริง</th>
                    <th className="px-3 py-3 font-bold text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8F3F2]">
                  {items.map((it) => {
                    const extras = it.otPayAmount + it.allowanceAmount + it.diligenceBonusAmount + it.manualAddition;
                    return (
                      <tr key={it.userName} className="hover:bg-[#F8FBFB] transition-colors">
                        <td className="px-4 py-3">
                          <div className="font-bold text-[#2D4A49]">{it.userName}</div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            {it.userRole} · {it.payType === 'monthly' ? 'รายเดือน' : it.payType === 'daily' ? 'รายวัน' : 'รายชม.'}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          <span className="font-semibold text-[#2D4A49]">{it.workedDays}</span>
                          <span className="text-[#6B8F8E]"> / {it.scheduledDays}</span>
                          {it.missingCheckoutCount > 0 && (
                            <div className="text-[9px] text-orange-700 font-semibold">
                              ลืมออก {it.missingCheckoutCount}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          <div className={it.absentDays > 0 ? 'text-rose-700 font-bold' : 'text-[#6B8F8E]'}>
                            ขาด {it.absentDays}
                          </div>
                          <div className="text-[9.5px] text-[#6B8F8E]">
                            ลา {it.paidLeaveDays + it.unpaidLeaveDays}
                            {it.unpaidLeaveDays > 0 && (
                              <span className="text-purple-700 font-semibold"> (หัก {it.unpaidLeaveDays})</span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-center tabular-nums">
                          {it.lateCount > 0 ? (
                            <span className="text-amber-800 font-semibold">
                              {it.lateCount} ครั้ง ({it.lateMinutes} น.)
                            </span>
                          ) : (
                            <span className="text-[#A8BCBB]">-</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums font-medium text-[#2D4A49]">
                          {formatTHB(it.basePayAmount)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <div className="font-medium text-emerald-700">+{formatTHB(extras)}</div>
                          {it.otMinutesTotal > 0 && (
                            <div className="text-[9px] text-[#6B8F8E]">
                              OT {formatOtHours(it.otMinutesTotal)}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums font-medium text-rose-700">
                          -{formatTHB(it.totalDeductions)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums font-bold text-[#2D4A49] text-[12px]">
                          {formatTHB(it.netPay)} ฿
                        </td>
                        <td className="px-3 py-3 text-center">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetailModalItem({ ...it })}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              <Eye size={12} />
                              <span>{isLockedOrPaid || isReadOnly ? 'ดูรายละเอียด' : 'ดู/ปรับยอด'}</span>
                            </button>
                            {onOpenSlip && selectedPeriod?.periodKey && (
                              <button
                                type="button"
                                onClick={() => onOpenSlip(selectedPeriod.periodKey, it.userName)}
                                title="เปิดสลิปเงินเดือน"
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#5A8A88]/40 bg-white hover:bg-[#E8F3F2] text-[#2D4A49] text-[10px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                <Receipt size={12} className="text-[#5A8A88]" />
                                <span>ดูสลิป</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#E8F3F2]">
              {items.map((it) => {
                const extras = it.otPayAmount + it.allowanceAmount + it.diligenceBonusAmount + it.manualAddition;
                return (
                  <div key={it.userName} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[12.5px] font-bold text-[#2D4A49]">{it.userName}</div>
                        <div className="text-[10px] text-[#6B8F8E]">
                          {it.userRole} · มา {it.workedDays}/{it.scheduledDays} วัน
                          {it.lateCount > 0 ? ` · สาย ${it.lateMinutes}น.` : ''}
                          {it.absentDays > 0 ? ` · ขาด ${it.absentDays}ว.` : ''}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-[13.5px] font-bold text-[#2D4A49]">
                          {formatTHB(it.netPay)} ฿
                        </div>
                        <div className="text-[9.5px] text-rose-600">
                          หัก -{formatTHB(it.totalDeductions)}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] text-[#6B8F8E] tabular-nums">
                      <span>ฐาน {formatTHB(it.basePayAmount)} · เพิ่ม +{formatTHB(extras)}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenSlip && selectedPeriod?.periodKey && (
                          <button
                            type="button"
                            onClick={() => onOpenSlip(selectedPeriod.periodKey, it.userName)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#5A8A88]/40 bg-white text-[#2D4A49] font-semibold cursor-pointer"
                          >
                            <Receipt size={11} className="text-[#5A8A88]" />
                            <span>สลิป</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDetailModalItem({ ...it })}
                          className="px-2.5 py-1 rounded-lg bg-[#E8F3F2] text-[#2D4A49] font-semibold cursor-pointer"
                        >
                          {isLockedOrPaid || isReadOnly ? 'ดูรายละเอียด' : 'ดู/ปรับยอด'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Detail + Manual Adjustment Modal (No backdrop/Escape close per §12) */}
      {detailModalItem && (
        <div className="fixed inset-0 z-50 bg-[#1B3130]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold">
                  รายละเอียดเงินเดือน: {detailModalItem.userName}
                </h3>
                <p className="text-[10.5px] text-[#D4E4E3]">
                  {selectedPeriod?.periodLabel} · สุทธิ{' '}
                  <strong className="tabular-nums">
                    {formatTHB(recalcPaySnapItemTotals(detailModalItem).netPay)} ฿
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModalItem(null)}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-[11px]">
              {/* Breakdown Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-emerald-50/50 border border-emerald-200 p-3 space-y-1.5">
                  <div className="font-bold text-emerald-800 text-[11.5px]">รายรับ (Earnings)</div>
                  <div className="flex justify-between tabular-nums">
                    <span>ค่าจ้างฐาน</span>
                    <strong>{formatTHB(detailModalItem.basePayAmount)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>
                      ค่า OT ({formatOtHours(detailModalItem.otMinutesTotal)})
                    </span>
                    <strong>{formatTHB(detailModalItem.otPayAmount)} ฿</strong>
                  </div>
                  {getOrderedOtBreakdownEntries(detailModalItem.otBreakdown).length > 0 && (
                    <div className="text-[9.5px] text-[#6B8F8E] pl-2">
                      {getOrderedOtBreakdownEntries(detailModalItem.otBreakdown)
                        .map((e) => `${e.label}: ${formatOtHours(e.minutes)}`)
                        .join(' · ')}
                    </div>
                  )}
                  <div className="flex justify-between tabular-nums">
                    <span>ค่าตำแหน่ง / อาหารกลางวัน / อื่นๆ</span>
                    <strong>{formatTHB(detailModalItem.allowanceAmount)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>เบี้ยขยัน</span>
                    <strong>{formatTHB(detailModalItem.diligenceBonusAmount)} ฿</strong>
                  </div>
                  {detailModalItem.diligenceLostReason && (
                    <div className="text-[9.5px] text-rose-700">
                      ตัดเบี้ยขยันเนื่องจาก: {detailModalItem.diligenceLostReason}
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-rose-50/50 border border-rose-200 p-3 space-y-1.5">
                  <div className="font-bold text-rose-800 text-[11.5px]">รายการหัก (Deductions)</div>
                  <div className="flex justify-between tabular-nums">
                    <span>มาสาย ({detailModalItem.lateCount} ครั้ง / {detailModalItem.lateMinutes} น.)</span>
                    <strong>{formatTHB(detailModalItem.lateDeduction)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>ขาดงาน ({detailModalItem.absentDays} วัน)</span>
                    <strong>{formatTHB(detailModalItem.absentDeduction)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>ลาไม่รับค่าจ้าง ({detailModalItem.unpaidLeaveDays} วัน)</span>
                    <strong>{formatTHB(detailModalItem.unpaidLeaveDeduction)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>ประกันสังคม (SSO)</span>
                    <strong>{formatTHB(detailModalItem.ssoDeduction)} ฿</strong>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span>ภาษีหัก ณ ที่จ่าย</span>
                    <strong>{formatTHB(detailModalItem.taxDeduction)} ฿</strong>
                  </div>
                </div>
              </div>

              {/* Manual Adjustments */}
              <div className="rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] p-3.5 space-y-2.5">
                <div className="font-bold text-[#2D4A49] text-[11.5px]">
                  ปรับยอดเพิ่ม/หักพิเศษรายรอบ (Manual Adjustment)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block font-semibold text-emerald-800">เงินเพิ่มพิเศษ (฿)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={isLockedOrPaid || isReadOnly}
                      value={detailModalItem.manualAddition}
                      onChange={(e) =>
                        setDetailModalItem({
                          ...detailModalItem,
                          manualAddition: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums disabled:opacity-60"
                    />
                    <input
                      type="text"
                      disabled={isLockedOrPaid || isReadOnly}
                      value={detailModalItem.manualAdditionNote || ''}
                      placeholder="เหตุผล เช่น โบนัสยอดขาย / ทิป / ค่าเดินทาง"
                      onChange={(e) =>
                        setDetailModalItem({
                          ...detailModalItem,
                          manualAdditionNote: e.target.value,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-[#D4E4E3] bg-white text-[10.5px] disabled:opacity-60"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block font-semibold text-rose-800">รายการหักพิเศษ (฿)</label>
                    <input
                      type="number"
                      min={0}
                      disabled={isLockedOrPaid || isReadOnly}
                      value={detailModalItem.manualDeduction}
                      onChange={(e) =>
                        setDetailModalItem({
                          ...detailModalItem,
                          manualDeduction: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums disabled:opacity-60"
                    />
                    <input
                      type="text"
                      disabled={isLockedOrPaid || isReadOnly}
                      value={detailModalItem.manualDeductionNote || ''}
                      placeholder="เหตุผล เช่น เบิกล่วงหน้า / ของเสียหาย"
                      onChange={(e) =>
                        setDetailModalItem({
                          ...detailModalItem,
                          manualDeductionNote: e.target.value,
                        })
                      }
                      className="w-full h-8 px-2.5 rounded-lg border border-[#D4E4E3] bg-white text-[10.5px] disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>

              {/* Daily Attendance Log Snapshot */}
              <div className="space-y-2">
                <div className="font-bold text-[#2D4A49] text-[11.5px]">
                  สรุปรายวันในรอบจ่าย ({detailModalItem.dailyDetails.length} วัน)
                </div>
                <div className="max-h-56 overflow-y-auto border border-[#D4E4E3] rounded-xl divide-y divide-[#E8F3F2]">
                  {detailModalItem.dailyDetails.map((d) => {
                    const meta = dayKindMeta[d.kind] || dayKindMeta.day_off;
                    return (
                      <div
                        key={d.date}
                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px]"
                      >
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums font-semibold text-[#2D4A49] w-20">
                            {d.date}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border text-[9.5px] font-semibold ${meta.cls}`}>
                            {d.leaveLabel || meta.label}
                          </span>
                          {d.normalHours && d.normalHours > 0 && d.kind !== 'day_off' && d.kind !== 'before_start' && (
                            <span className="text-[9.5px] text-[#6B8F8E] tabular-nums">
                              (ปกติ {d.normalHours} ชม.)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 text-[#6B8F8E] tabular-nums">
                          {(d.checkInTime || d.checkOutTime) && (
                            <span>
                              {d.checkInTime?.slice(0, 5) || '--:--'} –{' '}
                              {d.checkOutTime?.slice(0, 5) || '--:--'}
                            </span>
                          )}
                          {d.lateMinutes > 0 && (
                            <span className="text-amber-700 font-semibold">สาย {d.lateMinutes}น.</span>
                          )}
                          {d.otMinutes > 0 && (
                            <span className="text-emerald-700 font-semibold">
                              OT {formatOtHours(d.otMinutes)}
                            </span>
                          )}
                          {d.note && !d.leaveLabel && <span>{d.note}</span>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[#D4E4E3] bg-[#F8FBFB] flex flex-wrap items-center justify-between gap-2">
              <div>
                {onOpenSlip && selectedPeriod?.periodKey && (
                  <button
                    type="button"
                    onClick={() => {
                      const targetName = detailModalItem.userName;
                      setDetailModalItem(null);
                      onOpenSlip(selectedPeriod.periodKey, targetName);
                    }}
                    className="h-8 px-3 rounded-lg border border-[#5A8A88]/50 bg-white hover:bg-[#E8F3F2] text-[#2D4A49] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Receipt size={13} className="text-[#5A8A88]" />
                    <span>ดูสลิปเงินเดือน</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDetailModalItem(null)}
                  className="h-8 px-4 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold cursor-pointer"
                >
                  ปิด
                </button>
                {!isLockedOrPaid && !isReadOnly && (
                  <button
                    type="button"
                    onClick={applyManualAdjustment}
                    className="h-8 px-4 rounded-lg bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold cursor-pointer"
                  >
                    บันทึกการปรับยอด (Draft)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal for Lock / Unlock / Mark Paid */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-[#1B3130]/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-[14px] font-bold text-[#2D4A49]">
              {confirmAction === 'lock'
                ? 'ยืนยันการล็อกรอบจ่ายเงินเดือน?'
                : confirmAction === 'paid'
                  ? 'ยืนยันบันทึกสถานะจ่ายเงินแล้ว?'
                  : 'ยืนยันปลดล็อกกลับเป็น Draft?'}
            </h3>
            <p className="text-[11px] text-[#6B8F8E] leading-relaxed">
              {confirmAction === 'lock'
                ? 'เมื่อล็อกรอบ ระบบจะแช่แข็งตัวเลข Snapshot ป้องกันการเปลี่ยนแปลงย้อนหลังจากการแก้เวลาหรือใบลาภายหลัง'
                : confirmAction === 'paid'
                  ? 'ระบบจะบันทึกผู้ทำรายการและเวลาจ่ายเงิน และส่งแจ้งเตือนสรุปรอบจ่าย (หากเปิดใช้งาน)'
                  : 'การปลดล็อกจะทำให้สามารถปรับยอดและดึงข้อมูลสดใหม่ได้อีกครั้ง'}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="h-8 px-4 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold cursor-pointer"
              >
                ปิด
              </button>
              <button
                type="button"
                onClick={() => handleTransitionStatus(confirmAction)}
                className={`h-8 px-4 rounded-lg text-white text-[11px] font-semibold cursor-pointer ${
                  confirmAction === 'paid'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : confirmAction === 'unlock'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-[#2D4A49] hover:bg-[#203635]'
                }`}
              >
                ยืนยัน
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
