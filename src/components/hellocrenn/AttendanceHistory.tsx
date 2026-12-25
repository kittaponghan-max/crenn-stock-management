import React, { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import {
  History,
  Search,
  Filter,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Timer,
  Users,
  ChevronDown,
  ChevronUp,
  Camera,
  X,
  Info,
  Loader2,
  DatabaseBackup,
} from 'lucide-react';
import { AttendanceRecord, BranchGeofenceConfig, OtMultiplier } from '../../types/hellocrenn';
import {
  formatDistanceMeters,
  formatOtBreakdownText,
  formatOtDuration,
  formatOtHours,
  getOrderedOtBreakdownEntries,
  getOtTypeLabel,
  getStatusLabelTH,
  normalizeOtMultiplier,
  resolveEmployeeShift,
  summarizeOtByMultiplier,
} from '../../utils/gpsUtils';
import {
  analyzeDeviceSharing,
  backfillBackupToAttendanceLogs,
  fetchAttendanceRecordsByDateRange,
  getDeviceShortId,
} from '../../utils/attendanceSecurity';
import {
  PageHeaderBanner,
  DateRangeFilter,
  StandardDropdown,
  ExportButton,
  exportRowsToXlsx,
  StandardTableCard,
  StandardTable,
  StandardThead,
  StandardHeaderRow,
  StandardTh,
  StandardTbody,
  StandardTr,
  StandardTd,
  StandardTableEmpty,
  toLocalDateStr,
  normalizeDateRange,
  formatThaiNumericDate,
} from '../ui';

interface AttendanceHistoryProps {
  records: AttendanceRecord[];
  currentBranch: string;
  geofenceConfig?: BranchGeofenceConfig;
}

type RangeId = 'today' | '7d' | '30d' | 'custom';

const getOtBadgeClass = (multiplier: OtMultiplier): string => {
  if (multiplier === 3) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (multiplier === 2) return 'bg-amber-50 text-amber-800 border-amber-200';
  if (multiplier === 1) return 'bg-sky-50 text-sky-800 border-sky-200';
  return 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]';
};

export const AttendanceHistory: React.FC<AttendanceHistoryProps> = ({
  records,
  currentBranch,
  geofenceConfig,
}) => {
  const getDaysAgoStr = (daysAgo: number) => {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return toLocalDateStr(d);
  };

  const todayStr = toLocalDateStr();
  const [activeRange, setActiveRange] = useState<RangeId>('30d');
  const [startDate, setStartDate] = useState<string>(getDaysAgoStr(30));
  const [endDate, setEndDate] = useState<string>(todayStr);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');
  const [showStaffOtBreakdown, setShowStaffOtBreakdown] = useState<boolean>(true);
  const [selectedOtEmployee, setSelectedOtEmployee] = useState<string | null>(null);
  const [previewSelfieRec, setPreviewSelfieRec] = useState<AttendanceRecord | null>(null);
  const [remoteRangeRecords, setRemoteRangeRecords] = useState<AttendanceRecord[]>([]);
  const [loadingRange, setLoadingRange] = useState<boolean>(false);
  const [oldestDbDate, setOldestDbDate] = useState<string | null>(null);
  const [recoveredBackupCount, setRecoveredBackupCount] = useState<number>(0);
  const [rangeLoadError, setRangeLoadError] = useState<string | null>(null);
  const [isBackfilling, setIsBackfilling] = useState<boolean>(false);
  const [backfillNotice, setBackfillNotice] = useState<string | null>(null);
  const exportAreaRef = useRef<HTMLDivElement>(null);

  const reloadRangeRecords = useCallback(async () => {
    if (!currentBranch || !startDate || !endDate) return;
    setLoadingRange(true);
    setRangeLoadError(null);
    const res = await fetchAttendanceRecordsByDateRange(currentBranch, startDate, endDate);
    setRemoteRangeRecords(res.records);
    setOldestDbDate(res.oldestDate);
    setRecoveredBackupCount(res.recoveredFromBackupCount);
    setRangeLoadError(res.error || null);
    setLoadingRange(false);
  }, [currentBranch, startDate, endDate]);

  useEffect(() => {
    let cancelled = false;
    if (!currentBranch || !startDate || !endDate) return;

    const timer = window.setTimeout(async () => {
      setLoadingRange(true);
      setRangeLoadError(null);
      const res = await fetchAttendanceRecordsByDateRange(currentBranch, startDate, endDate);
      if (cancelled) return;
      setRemoteRangeRecords(res.records);
      setOldestDbDate(res.oldestDate);
      setRecoveredBackupCount(res.recoveredFromBackupCount);
      setRangeLoadError(res.error || null);
      setLoadingRange(false);
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [currentBranch, startDate, endDate]);

  const handleBackfillToTable = async () => {
    if (isBackfilling) return;
    setIsBackfilling(true);
    setBackfillNotice(null);
    const res = await backfillBackupToAttendanceLogs(currentBranch);
    if (res.error) {
      setBackfillNotice(`ย้ายข้อมูลไม่สำเร็จ: ${res.error}`);
    } else if (res.failedCount > 0) {
      setBackfillNotice(
        `ย้ายข้อมูลเข้าตารางถาวรแล้ว ${res.migratedCount} รายการ (ไม่สำเร็จ ${res.failedCount} รายการ)`
      );
    } else {
      setBackfillNotice(
        `ย้ายข้อมูลเก่าทั้งหมด ${res.migratedCount} รายการลงตาราง attendance_logs ถาวรเรียบร้อยแล้ว`
      );
    }
    setIsBackfilling(false);
    await reloadRangeRecords();
  };

  const handleRangeChange = (rangeId: RangeId) => {
    setActiveRange(rangeId);
    const today = toLocalDateStr();
    if (rangeId === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (rangeId === '7d') {
      setStartDate(getDaysAgoStr(7));
      setEndDate(today);
    } else if (rangeId === '30d') {
      setStartDate(getDaysAgoStr(30));
      setEndDate(today);
    }
  };

  const handleDateChange = (s: string, e: string) => {
    const changedField = s !== startDate ? 'start' : 'end';
    const norm = normalizeDateRange(s, e, changedField);
    setStartDate(norm.startDate);
    setEndDate(norm.endDate);
  };

  const resolveRecordOtMultiplier = useCallback(
    (rec: AttendanceRecord): OtMultiplier => {
      if (rec.otMultiplier !== undefined && rec.otMultiplier !== null) {
        return normalizeOtMultiplier(rec.otMultiplier);
      }
      if (geofenceConfig) {
        const dt = new Date(rec.recordedAt);
        const validDate = !Number.isNaN(dt.getTime()) ? dt : new Date();
        return resolveEmployeeShift(geofenceConfig, rec.userName, validDate).otMultiplier;
      }
      return 1.5;
    },
    [geofenceConfig]
  );

  const allMergedRecords = useMemo(() => {
    const seenIds = new Set<string>();
    const seenComposites = new Set<string>();
    const merged: AttendanceRecord[] = [];
    const register = (r: AttendanceRecord) => {
      if (!r) return;
      const dateStr = typeof r.date === 'string' ? r.date.slice(0, 10) : String(r.date || '').slice(0, 10);
      const compKey = `${String(r.branch || '').trim().toLowerCase()}|${dateStr}|${String(r.userName || '').trim().toLowerCase()}|${r.type}`;
      if ((r.id && seenIds.has(r.id)) || seenComposites.has(compKey)) return;
      if (r.id) seenIds.add(r.id);
      seenComposites.add(compKey);
      merged.push(dateStr !== r.date ? { ...r, date: dateStr } : r);
    };
    // Prefer freshly fetched DB range rows first, then in-memory prop rows
    remoteRangeRecords.forEach(register);
    records.forEach(register);
    return merged;
  }, [remoteRangeRecords, records]);

  const branchRecords = useMemo(() => {
    const targetBranch = currentBranch.trim().toLowerCase();
    return allMergedRecords.filter(
      (r) => String(r.branch || '').trim().toLowerCase() === targetBranch
    );
  }, [allMergedRecords, currentBranch]);

  const filteredRecords = useMemo(() => {
    return branchRecords
      .filter((r) => r.date >= startDate && r.date <= endDate)
      .filter((r) => (typeFilter === 'ALL' ? true : r.type === typeFilter))
      .filter((r) => {
        if (!searchTerm.trim()) return true;
        const q = searchTerm.trim().toLowerCase();
        return (
          r.userName.toLowerCase().includes(q) ||
          r.userRole.toLowerCase().includes(q) ||
          (r.shiftName || '').toLowerCase().includes(q) ||
          (r.note || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  }, [branchRecords, startDate, endDate, typeFilter, searchTerm]);

  const deviceAnalysis = useMemo(() => analyzeDeviceSharing(allMergedRecords), [allMergedRecords]);

  const summary = useMemo(() => {
    const checkIns = filteredRecords.filter((r) => r.type === 'check_in');
    const onTime = checkIns.filter((r) => r.status === 'on_time').length;
    const late = checkIns.filter((r) => r.status === 'late').length;
    const autoCount = filteredRecords.filter((r) => r.mode === 'auto').length;
    return {
      total: filteredRecords.length,
      onTime,
      late,
      autoCount,
    };
  }, [filteredRecords]);

  const otRecords = useMemo(
    () =>
      filteredRecords.filter(
        (r) => r.type === 'check_out' && (r.otMinutes ?? 0) > 0
      ),
    [filteredRecords]
  );

  const otSummary = useMemo(
    () =>
      summarizeOtByMultiplier(
        otRecords.map((r) => ({
          otMinutes: r.otMinutes ?? 0,
          otMultiplier: resolveRecordOtMultiplier(r),
          otBreakdown: r.otBreakdown,
        }))
      ),
    [otRecords, resolveRecordOtMultiplier]
  );

  const employeeOtBreakdown = useMemo(() => {
    const map = new Map<
      string,
      {
        userName: string;
        userRole: string;
        minutes1: number;
        minutes15: number;
        minutes2: number;
        minutes3: number;
        totalMinutes: number;
        otDays: number;
      }
    >();

    otRecords.forEach((rec) => {
      const mins = rec.otMinutes ?? 0;
      if (mins <= 0) return;
      const key = rec.userName.trim().toLowerCase();
      const existing = map.get(key) || {
        userName: rec.userName,
        userRole: rec.userRole,
        minutes1: 0,
        minutes15: 0,
        minutes2: 0,
        minutes3: 0,
        totalMinutes: 0,
        otDays: 0,
      };
      const entries = getOrderedOtBreakdownEntries(rec.otBreakdown);
      if (entries.length > 0) {
        entries.forEach((entry) => {
          if (entry.multiplier === 1) existing.minutes1 += entry.minutes;
          else if (entry.multiplier === 2) existing.minutes2 += entry.minutes;
          else if (entry.multiplier === 3) existing.minutes3 += entry.minutes;
          else existing.minutes15 += entry.minutes;
        });
      } else {
        const mult = resolveRecordOtMultiplier(rec);
        if (mult === 1) existing.minutes1 += mins;
        else if (mult === 2) existing.minutes2 += mins;
        else if (mult === 3) existing.minutes3 += mins;
        else existing.minutes15 += mins;
      }
      existing.totalMinutes += mins;
      existing.otDays += 1;
      map.set(key, existing);
    });

    return Array.from(map.values()).sort((a, b) => b.totalMinutes - a.totalMinutes);
  }, [otRecords, resolveRecordOtMultiplier]);

  const maxEmployeeOtMinutes = useMemo(
    () => Math.max(...employeeOtBreakdown.map((item) => item.totalMinutes), 1),
    [employeeOtBreakdown]
  );

  const effectiveSelectedOtEmployee = useMemo(() => {
    if (!selectedOtEmployee) return null;
    const targetKey = selectedOtEmployee.trim().toLowerCase();
    const stillExists = employeeOtBreakdown.some(
      (item) => item.userName.trim().toLowerCase() === targetKey
    );
    return stillExists ? selectedOtEmployee : null;
  }, [selectedOtEmployee, employeeOtBreakdown]);

  const displayedRecords = useMemo(() => {
    if (!effectiveSelectedOtEmployee) return filteredRecords;
    const targetKey = effectiveSelectedOtEmployee.trim().toLowerCase();
    return filteredRecords.filter(
      (r) => r.userName.trim().toLowerCase() === targetKey
    );
  }, [filteredRecords, effectiveSelectedOtEmployee]);

  const typeOptions = [
    { value: 'ALL', label: 'ทุกประเภท', count: branchRecords.length },
    { value: 'check_in', label: 'เข้างาน (Check-in)' },
    { value: 'check_out', label: 'ออกงาน (Check-out)' },
  ];

  const handleExportExcel = () => {
    const rows = displayedRecords.map((r) => {
      const hasOt = r.type === 'check_out' && (r.otMinutes ?? 0) > 0;
      const otMult = hasOt ? resolveRecordOtMultiplier(r) : null;
      const otEntries = hasOt ? getOrderedOtBreakdownEntries(r.otBreakdown) : [];
      const sharedInfo = deviceAnalysis.sharedByRecordId.get(r.id);
      const flags: string[] = [];
      if (sharedInfo) flags.push(`เครื่องซ้ำกับ: ${sharedInfo.otherUsers.join(', ')}`);
      if (r.suspiciousFlags?.includes('clock_drift')) flags.push('นาฬิกาอุปกรณ์คลาดเคลื่อน');
      return {
        วันที่: formatThaiNumericDate(r.date),
        เวลา: r.timeDisplay,
        สาขา: r.branch,
        พนักงาน: r.userName,
        ตำแหน่ง: r.userRole,
        กะงาน: r.shiftName || '-',
        ประเภท: r.type === 'check_in' ? 'เข้างาน' : 'ออกงาน',
        วิธีสแกน: r.mode === 'auto' ? 'Auto GPS' : 'Manual',
        สถานะ: getStatusLabelTH(r.status),
        'ชนิด OT': hasOt
          ? otEntries.length > 1
            ? otEntries.map((e) => e.label).join(' + ')
            : getOtTypeLabel(otEntries[0]?.multiplier ?? otMult ?? 1.5)
          : '-',
        'รายละเอียด OT แยกเรท': hasOt
          ? formatOtBreakdownText(r.otBreakdown, otMult ?? 1.5, r.otMinutes)
          : '-',
        'OT (ชั่วโมง)': r.type === 'check_out' ? Number(((r.otMinutes ?? 0) / 60).toFixed(2)) : 0,
        'OT (นาที)': r.type === 'check_out' ? (r.otMinutes ?? 0) : 0,
        'ระยะห่าง (ม.)': r.distanceMeters,
        'ความคลาดเคลื่อน GPS (ม.)': r.accuracyMeters,
        พิกัด: `${r.latitude.toFixed(6)}, ${r.longitude.toFixed(6)}`,
        'รหัสอุปกรณ์': r.deviceId ? (r.deviceShortId || getDeviceShortId(r.deviceId)) : '-',
        อุปกรณ์: r.deviceLabel || '-',
        'แหล่งเวลา': r.timeSource === 'server' ? 'Server Time' : r.timeSource || '-',
        'หลักฐาน Live Selfie': r.selfieUrl
          ? r.selfieUrl.startsWith('http')
            ? r.selfieUrl
            : 'แนบรูปภาพแล้ว'
          : '-',
        'แก้ไขเวลาโดย': r.correctedBy || '-',
        'ตรวจสอบความปลอดภัย': flags.length > 0 ? flags.join(' | ') : 'ปกติ',
        หมายเหตุ: r.note || '',
      };
    });
    exportRowsToXlsx({
      rows,
      fileName: `Hello_Crenn_Attendance_${currentBranch}_${startDate}_to_${endDate}`,
      sheetName: 'Attendance',
    });
  };

  return (
    <div ref={exportAreaRef} className="space-y-4">
      <PageHeaderBanner
        variant="sub"
        icon={<History size={18} />}
        title="ประวัติเวลาเข้า-ออกงาน (Attendance History)"
        branchLabel={`สาขา: ${currentBranch}`}
        subtitle="ตรวจสอบบันทึกเวลาเข้า-ออกงานและสรุปชั่วโมง OT แยกตามชนิด (1 เท่า / 1.5 เท่า / 2 เท่า / 3 เท่า) พร้อมส่งออก Excel / .png / PDF"
        actions={
          <ExportButton
            disabled={displayedRecords.length === 0}
            onExportExcel={handleExportExcel}
            pngConfig={{
              targetRef: exportAreaRef,
              fileName: `Hello_Crenn_Attendance_${currentBranch}_${startDate}_to_${endDate}`,
              backgroundColor: '#F0F5F4',
            }}
            onExportPrint={() => window.print()}
          />
        }
        toolbar={
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 w-full">
            <DateRangeFilter
              options={[
                { id: 'today', label: 'วันนี้' },
                { id: '7d', label: '7 วัน' },
                { id: '30d', label: '30 วัน' },
                { id: 'custom', label: 'กำหนดเอง' },
              ]}
              activeRange={activeRange}
              onRangeChange={handleRangeChange}
              customRangeId="custom"
              startDate={startDate}
              endDate={endDate}
              onDateChange={handleDateChange}
              rangeSummary={`${formatThaiNumericDate(startDate)} – ${formatThaiNumericDate(endDate)}`}
            />
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[190px] flex-1 sm:flex-initial">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ค้นหาชื่อพนักงาน, ตำแหน่ง หรือกะ..."
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>
              <StandardDropdown
                options={typeOptions}
                value={typeFilter}
                onChange={setTypeFilter}
                leadingIcon={<Filter size={12} />}
                align="right"
                ariaLabel="กรองประเภทการลงเวลา"
              />
            </div>
          </div>
        }
      />

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-3">
        <div className="bg-white rounded-xl border border-[#D4E4E3] p-3.5">
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">รายการในช่วงที่เลือก</span>
          <span className="text-xl font-bold text-[#2D4A49] tabular-nums mt-1 block">
            {summary.total}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#D4E4E3] p-3.5">
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">เข้างานตรงเวลา</span>
          <span className="text-xl font-bold text-emerald-700 tabular-nums mt-1 block">
            {summary.onTime}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#D4E4E3] p-3.5">
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">มาสาย</span>
          <span className="text-xl font-bold text-amber-700 tabular-nums mt-1 block">
            {summary.late}
          </span>
        </div>
        <div className="bg-white rounded-xl border border-[#D4E4E3] p-3.5">
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">สแกนแบบ Auto GPS</span>
          <span className="text-xl font-bold text-[#5A8A88] tabular-nums mt-1 block">
            {summary.autoCount}
          </span>
        </div>
      </div>

      {/* Date-Range Sync Status & Historical Coverage Notice */}
      {(loadingRange ||
        recoveredBackupCount > 0 ||
        backfillNotice ||
        (oldestDbDate && startDate < oldestDbDate) ||
        rangeLoadError) && (
        <div className="space-y-2">
          {loadingRange && (
            <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3] text-[10.5px] md:text-[11px] text-[#5A8A88]">
              <Loader2 size={13} className="animate-spin shrink-0" />
              <span>
                กำลังดึงข้อมูลเวลาเข้า-ออกย้อนหลังช่วง {formatThaiNumericDate(startDate)} – {formatThaiNumericDate(endDate)} จากฐานข้อมูล...
              </span>
            </div>
          )}

          {!loadingRange && recoveredBackupCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#E8F3F2] border border-[#D4E4E3] text-[10.5px] md:text-[11px] text-[#2D4A49]">
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <Info size={14} className="text-[#5A8A88] shrink-0 mt-0.5" />
                <span className="tabular-nums">
                  ระบบกู้คืนและผสานข้อมูลย้อนหลังจากชุดสำรอง (app_settings) เพิ่มเติมจำนวน{' '}
                  <strong>{recoveredBackupCount}</strong> รายการ ที่ยังไม่ถูกเก็บในตารางถาวร attendance_logs
                </span>
              </div>
              <button
                type="button"
                onClick={handleBackfillToTable}
                disabled={isBackfilling}
                className="h-[32px] md:h-[28px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#3A5F5E] disabled:opacity-60 text-white text-[10px] md:text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                {isBackfilling ? (
                  <Loader2 size={12} className="animate-spin" />
                ) : (
                  <DatabaseBackup size={12} />
                )}
                <span>{isBackfilling ? 'กำลังย้ายข้อมูล...' : 'ย้ายลงตารางถาวร'}</span>
              </button>
            </div>
          )}

          {backfillNotice && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[10.5px] md:text-[11px] text-emerald-900">
              <CheckCircle2 size={14} className="text-emerald-600 shrink-0 mt-0.5" />
              <span>{backfillNotice}</span>
            </div>
          )}

          {!loadingRange && oldestDbDate && startDate < oldestDbDate && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[10.5px] md:text-[11px] text-amber-900">
              <Info size={14} className="text-amber-600 shrink-0 mt-0.5" />
              <span className="tabular-nums">
                ช่วงวันที่เลือกเริ่มต้นก่อนข้อมูลที่มีในระบบ: ข้อมูลเวลาเข้า-ออกเก่าสุดของสาขา{' '}
                <strong>{currentBranch}</strong> ที่พบในฐานข้อมูลและชุดสำรองคือ{' '}
                <strong>{formatThaiNumericDate(oldestDbDate)}</strong> (ไม่พบรายการก่อนวันที่ดังกล่าว)
              </span>
            </div>
          )}

          {!loadingRange && rangeLoadError && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-[10.5px] md:text-[11px] text-rose-800">
              <AlertTriangle size={14} className="text-rose-600 shrink-0 mt-0.5" />
              <span>
                ไม่สามารถดึงข้อมูลย้อนหลังเพิ่มเติมจากฐานข้อมูลได้ชั่วคราว ({rangeLoadError}) ระบบแสดงข้อมูลที่มีอยู่ในเครื่องแทน
              </span>
            </div>
          )}
        </div>
      )}

      {/* Overtime Summary by Multiplier (1x / 1.5x / 2x / 3x) */}
      <section className="bg-white rounded-2xl border border-[#D4E4E3] p-4 shadow-[0_2px_8px_rgba(90,138,136,0.05)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Timer size={15} className="text-[#5A8A88]" />
            <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
              สรุปชั่วโมงโอทีแยกตามชนิด (Overtime Summary)
            </h3>
            <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
              · รวมทั้งหมด{' '}
              <strong className="text-[#2D4A49] tabular-nums">
                {formatOtHours(otSummary.totalMinutes)}
              </strong>{' '}
              ({otRecords.length} ครั้ง)
            </span>
          </div>

          {employeeOtBreakdown.length > 0 && (
            <button
              type="button"
              onClick={() => setShowStaffOtBreakdown((prev) => !prev)}
              className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Users size={12} className="text-[#5A8A88]" />
              <span>สรุปรายพนักงาน ({employeeOtBreakdown.length} คน)</span>
              {showStaffOtBreakdown ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {otSummary.orderedTypes.map((bucket) => (
            <div
              key={bucket.multiplier}
              className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between ${getOtBadgeClass(
                bucket.multiplier
              )}`}
            >
              <div>
                <div className="text-[11px] md:text-[12px] font-bold">{bucket.label}</div>
                <div className="text-[10px] md:text-[11px] opacity-80 tabular-nums mt-0.5">
                  {bucket.count > 0
                    ? `${bucket.count} รายการ · ${formatOtDuration(bucket.minutes)}`
                    : 'ยังไม่มีรายการในช่วงนี้'}
                </div>
              </div>
              <div className="text-right">
                <span className="text-base font-bold tabular-nums">
                  {formatOtHours(bucket.minutes)}
                </span>
              </div>
            </div>
          ))}
        </div>

        {showStaffOtBreakdown && employeeOtBreakdown.length > 0 && (
          <div className="pt-3 border-t border-[#E4EFEF] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] md:text-[11px] text-[#6B8F8E]">
                <span className="font-bold text-[#2D4A49]">สรุป OT รายพนักงาน</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{employeeOtBreakdown.length} คน (เรียงจากชั่วโมงสูงสุด)</span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline">คลิกการ์ดเพื่อดูเฉพาะพนักงานคนนั้นในตาราง</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[2px] bg-sky-500 inline-block" aria-hidden="true" />
                  <span>1x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[2px] bg-[#5A8A88] inline-block" aria-hidden="true" />
                  <span>1.5x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[2px] bg-amber-500 inline-block" aria-hidden="true" />
                  <span>2x</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-[2px] bg-rose-500 inline-block" aria-hidden="true" />
                  <span>3x</span>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 md:gap-3">
              {employeeOtBreakdown.map((item, idx) => {
                const isSelected =
                  effectiveSelectedOtEmployee?.trim().toLowerCase() ===
                  item.userName.trim().toLowerCase();
                const barWidthPct = Math.max(
                  4,
                  Math.round((item.totalMinutes / maxEmployeeOtMinutes) * 100)
                );
                const teamSharePct =
                  otSummary.totalMinutes > 0
                    ? (item.totalMinutes / otSummary.totalMinutes) * 100
                    : 0;
                const avgMinutesPerDay =
                  item.otDays > 0 ? Math.round(item.totalMinutes / item.otDays) : 0;

                const seg1 = item.totalMinutes > 0 ? (item.minutes1 / item.totalMinutes) * 100 : 0;
                const seg15 = item.totalMinutes > 0 ? (item.minutes15 / item.totalMinutes) * 100 : 0;
                const seg2 = item.totalMinutes > 0 ? (item.minutes2 / item.totalMinutes) * 100 : 0;
                const seg3 = item.totalMinutes > 0 ? (item.minutes3 / item.totalMinutes) * 100 : 0;

                const rateCells = [
                  {
                    label: 'OT 1x',
                    minutes: item.minutes1,
                    activeClass: 'text-sky-800',
                    dotClass: 'bg-sky-500',
                  },
                  {
                    label: 'OT 1.5x',
                    minutes: item.minutes15,
                    activeClass: 'text-[#2D4A49]',
                    dotClass: 'bg-[#5A8A88]',
                  },
                  {
                    label: 'OT 2x',
                    minutes: item.minutes2,
                    activeClass: 'text-amber-800',
                    dotClass: 'bg-amber-500',
                  },
                  {
                    label: 'OT 3x',
                    minutes: item.minutes3,
                    activeClass: 'text-rose-700',
                    dotClass: 'bg-rose-500',
                  },
                ];

                return (
                  <button
                    key={item.userName}
                    type="button"
                    onClick={() =>
                      setSelectedOtEmployee((prev) =>
                        prev?.trim().toLowerCase() === item.userName.trim().toLowerCase()
                          ? null
                          : item.userName
                      )
                    }
                    aria-pressed={isSelected}
                    className={`w-full text-left rounded-xl border p-3.5 transition-all cursor-pointer space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5A8A88] ${
                      isSelected
                        ? 'bg-[#E8F3F2]/80 border-[#5A8A88] ring-1 ring-[#5A8A88]/40'
                        : 'bg-[#F8FCFC] border-[#D4E4E3] hover:bg-[#F4F9F8] hover:border-[#5A8A88]/60'
                    }`}
                  >
                    {/* Header: Employee identity & total OT */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-8 h-8 rounded-[8px] flex items-center justify-center text-[11px] font-bold shrink-0 ${
                            idx === 0
                              ? 'bg-[#2D4A49] text-white'
                              : 'bg-[#E8F3F2] text-[#2D4A49] border border-[#D4E4E3]'
                          }`}
                        >
                          {item.userName.trim().charAt(0).toUpperCase() || 'U'}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12px] md:text-[13px] font-bold text-[#2D4A49] truncate leading-snug">
                            {item.userName}
                          </div>
                          <div className="text-[10px] md:text-[11px] text-[#6B8F8E] truncate tabular-nums">
                            {item.userRole || 'พนักงาน'} · {item.otDays} ครั้ง
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[15px] md:text-[16px] font-extrabold text-emerald-700 tabular-nums leading-tight whitespace-nowrap">
                          {formatOtHours(item.totalMinutes)}
                        </div>
                        <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums whitespace-nowrap mt-0.5">
                          {formatOtDuration(item.totalMinutes)}
                        </div>
                      </div>
                    </div>

                    {/* Visual proportion bar & share context */}
                    <div className="space-y-1.5">
                      <div className="h-2 w-full rounded-full bg-[#E8F3F2] overflow-hidden">
                        <div
                          className="h-full flex rounded-full overflow-hidden transition-all duration-300"
                          style={{ width: `${barWidthPct}%` }}
                        >
                          {seg1 > 0 && <div className="h-full bg-sky-500" style={{ width: `${seg1}%` }} />}
                          {seg15 > 0 && <div className="h-full bg-[#5A8A88]" style={{ width: `${seg15}%` }} />}
                          {seg2 > 0 && <div className="h-full bg-amber-500" style={{ width: `${seg2}%` }} />}
                          {seg3 > 0 && <div className="h-full bg-rose-500" style={{ width: `${seg3}%` }} />}
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums">
                        <span>สัดส่วน {teamSharePct.toFixed(1)}% ของ OT ทีม</span>
                        <span className={isSelected ? 'text-[#5A8A88] font-semibold' : ''}>
                          {isSelected ? 'กำลังกรองตารางอยู่' : `เฉลี่ย ${formatOtHours(avgMinutesPerDay)}/ครั้ง`}
                        </span>
                      </div>
                    </div>

                    {/* 4-rate breakdown strip */}
                    <div className="grid grid-cols-4 gap-1.5 pt-2.5 border-t border-[#E4EFEF]">
                      {rateCells.map((cell) => (
                        <div key={cell.label} className="min-w-0">
                          <div className="flex items-center gap-1 text-[9.5px] md:text-[10px] text-[#6B8F8E] whitespace-nowrap">
                            <span
                              className={`w-1.5 h-1.5 rounded-[2px] shrink-0 ${
                                cell.minutes > 0 ? cell.dotClass : 'bg-[#D4E4E3]'
                              }`}
                              aria-hidden="true"
                            />
                            <span>{cell.label}</span>
                          </div>
                          <div
                            className={`text-[10.5px] md:text-[11px] font-bold tabular-nums whitespace-nowrap mt-0.5 ${
                              cell.minutes > 0 ? cell.activeClass : 'text-[#A8BCBB] font-normal'
                            }`}
                          >
                            {cell.minutes > 0 ? formatOtHours(cell.minutes) : '—'}
                          </div>
                        </div>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {effectiveSelectedOtEmployee && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-[#E8F3F2] border border-[#D4E4E3] rounded-xl text-[10px] md:text-[11px] text-[#2D4A49]">
          <span className="tabular-nums">
            กำลังแสดงประวัติเฉพาะพนักงาน: <strong>{effectiveSelectedOtEmployee}</strong> ({displayedRecords.length} รายการ)
          </span>
          <button
            type="button"
            onClick={() => setSelectedOtEmployee(null)}
            className="h-[30px] md:h-[26px] px-2.5 rounded-[7px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors"
          >
            แสดงพนักงานทั้งหมด
          </button>
        </div>
      )}

      <StandardTableCard>
        <StandardTable minWidthClassName="min-w-[960px]">
          <StandardThead>
            <StandardHeaderRow>
              <StandardTh>วันที่</StandardTh>
              <StandardTh>เวลา</StandardTh>
              <StandardTh>พนักงาน / กะงาน</StandardTh>
              <StandardTh>ประเภท</StandardTh>
              <StandardTh>รูปแบบ</StandardTh>
              <StandardTh align="right">ระยะห่าง</StandardTh>
              <StandardTh>พิกัด GPS</StandardTh>
              <StandardTh>สถานะ</StandardTh>
              <StandardTh align="right">OT (ชนิด & ชั่วโมง)</StandardTh>
              <StandardTh>หมายเหตุ</StandardTh>
            </StandardHeaderRow>
          </StandardThead>
          <StandardTbody>
            {displayedRecords.length === 0 ? (
              <StandardTableEmpty
                colSpan={10}
                icon={<Clock size={20} />}
                title="ไม่พบประวัติการลงเวลาในช่วงที่เลือก"
                description="ลองปรับช่วงวันที่หรือคำค้นหาเพื่อดูรายการย้อนหลัง"
              />
            ) : (
              displayedRecords.map((rec) => {
                const hasOt = rec.type === 'check_out' && (rec.otMinutes ?? 0) > 0;
                const otMult = hasOt ? resolveRecordOtMultiplier(rec) : null;
                const otEntries = hasOt ? getOrderedOtBreakdownEntries(rec.otBreakdown) : [];
                return (
                  <StandardTr key={rec.id}>
                    <StandardTd className="tabular-nums font-medium">
                      {formatThaiNumericDate(rec.date)}
                    </StandardTd>
                    <StandardTd className="tabular-nums font-semibold">
                      {rec.timeDisplay}
                    </StandardTd>
                    <StandardTd>
                      <div className="font-semibold text-[#2D4A49]">{rec.userName}</div>
                      <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">
                        {rec.userRole}
                        {rec.shiftName ? ` · ${rec.shiftName}` : ''}
                      </div>
                    </StandardTd>
                    <StandardTd>
                      <span
                        className={
                          rec.type === 'check_in'
                            ? 'font-semibold text-[#2D4A49]'
                            : 'font-semibold text-[#5A8A88]'
                        }
                      >
                        {rec.type === 'check_in' ? 'เข้างาน' : 'ออกงาน'}
                      </span>
                    </StandardTd>
                    <StandardTd className="text-[#6B8F8E]">
                      <div>{rec.mode === 'auto' ? 'Auto GPS' : 'Manual'}</div>
                      {(rec.deviceId || rec.selfieUrl || rec.correctedBy || rec.adminBypassCheckout || rec.suspiciousFlags?.includes('clock_drift')) && (
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[9.5px] md:text-[10.5px] tabular-nums">
                          {rec.selfieUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewSelfieRec(rec)}
                              className="h-[28px] md:h-[26px] px-2 rounded-[6px] border bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border-[#D4E4E3] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Camera size={10} />
                              <span>ดูรูป</span>
                            </button>
                          )}
                          {rec.adminBypassCheckout ? (
                            <span className="px-1.5 py-0.5 rounded border bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold whitespace-nowrap">
                              Admin Check-out โดย {rec.correctedBy || 'Admin'}
                            </span>
                          ) : (
                            rec.correctedBy && (
                              <span className="px-1.5 py-0.5 rounded border bg-sky-50 text-sky-700 border-sky-200 font-semibold whitespace-nowrap">
                                แก้เวลาโดย {rec.correctedBy}
                              </span>
                            )
                          )}
                          {rec.deviceId && (
                            <span
                              className={`px-1.5 py-0.5 rounded border font-semibold whitespace-nowrap ${
                                deviceAnalysis.sharedByRecordId.has(rec.id)
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-[#F0F5F4] text-[#6B8F8E] border-[#D4E4E3]'
                              }`}
                              title={
                                deviceAnalysis.sharedByRecordId.has(rec.id)
                                  ? `เครื่องซ้ำกับ: ${deviceAnalysis.sharedByRecordId.get(rec.id)?.otherUsers.join(', ')}`
                                  : rec.deviceLabel || undefined
                              }
                            >
                              {deviceAnalysis.sharedByRecordId.has(rec.id)
                                ? `เครื่องซ้ำ · ${rec.deviceShortId || getDeviceShortId(rec.deviceId)}`
                                : rec.deviceShortId || getDeviceShortId(rec.deviceId)}
                            </span>
                          )}
                          {rec.suspiciousFlags?.includes('clock_drift') && (
                            <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200 font-semibold whitespace-nowrap">
                              เวลาเครื่องคลาดเคลื่อน
                            </span>
                          )}
                        </div>
                      )}
                    </StandardTd>
                    <StandardTd align="right" className="tabular-nums">
                      {formatDistanceMeters(rec.distanceMeters)}
                    </StandardTd>
                    <StandardTd className="tabular-nums text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">
                      {rec.latitude.toFixed(5)}, {rec.longitude.toFixed(5)}
                    </StandardTd>
                    <StandardTd nowrap>
                      <span
                        className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap ${
                          rec.status === 'on_time' || rec.status === 'completed'
                            ? 'text-emerald-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {rec.status === 'on_time' || rec.status === 'completed' ? (
                          <CheckCircle2 size={12} />
                        ) : (
                          <AlertTriangle size={12} />
                        )}
                        {getStatusLabelTH(rec.status)}
                      </span>
                    </StandardTd>
                    <StandardTd align="right" nowrap>
                      {hasOt && otMult ? (
                        <div className="flex flex-col items-end gap-0.5">
                          {otEntries.length > 1 ? (
                            <>
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                {otEntries.map((entry) => (
                                  <span
                                    key={entry.multiplier}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap shrink-0 tabular-nums ${getOtBadgeClass(
                                      entry.multiplier
                                    )}`}
                                  >
                                    <span>{entry.label}</span>
                                    <span>+{formatOtHours(entry.minutes)}</span>
                                  </span>
                                ))}
                              </div>
                              <span className="text-[9.5px] md:text-[10.5px] font-bold text-emerald-700 tabular-nums whitespace-nowrap">
                                รวม +{formatOtHours(rec.otMinutes)} · {formatOtDuration(rec.otMinutes)}
                              </span>
                            </>
                          ) : (
                            <>
                              <div className="flex items-center justify-end gap-1.5">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap shrink-0 ${getOtBadgeClass(
                                    otEntries[0]?.multiplier ?? otMult
                                  )}`}
                                >
                                  {getOtTypeLabel(otEntries[0]?.multiplier ?? otMult)}
                                </span>
                                <span className="tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                                  +{formatOtHours(rec.otMinutes)}
                                </span>
                              </div>
                              <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums whitespace-nowrap">
                                {formatOtDuration(rec.otMinutes)}
                              </span>
                            </>
                          )}
                        </div>
                      ) : (
                        <span className="text-[#A8BCBB]">—</span>
                      )}
                    </StandardTd>
                    <StandardTd className="text-[#6B8F8E] max-w-[180px] truncate">
                      {rec.note || '—'}
                    </StandardTd>
                  </StandardTr>
                );
              })
            )}
          </StandardTbody>
        </StandardTable>
      </StandardTableCard>

      {/* Selfie Preview Lightbox */}
      {previewSelfieRec && previewSelfieRec.selfieUrl && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl max-w-md w-full overflow-hidden"
          >
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between">
              <div className="text-[14px] md:text-[15px] font-bold tabular-nums">
                หลักฐาน Live Selfie · {previewSelfieRec.userName} ({formatThaiNumericDate(previewSelfieRec.date)} {previewSelfieRec.timeDisplay})
              </div>
              <button
                type="button"
                onClick={() => setPreviewSelfieRec(null)}
                className="w-[36px] h-[36px] md:w-auto md:h-auto md:p-1 flex items-center justify-center rounded-lg hover:bg-white/10 text-white/80 hover:text-white cursor-pointer shrink-0"
                aria-label="ปิดรูปภาพ"
                title="ปิด"
              >
                <X size={16} />
              </button>
            </div>
            <div className="p-4 bg-[#F8FCFC] space-y-2">
              <img
                src={previewSelfieRec.selfieUrl}
                alt={`Selfie ${previewSelfieRec.userName}`}
                className="w-full rounded-xl border border-[#D4E4E3] object-contain max-h-[65vh]"
              />
              {previewSelfieRec.deviceShortId && (
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] text-center tabular-nums">
                  อุปกรณ์: {previewSelfieRec.deviceShortId} ({previewSelfieRec.deviceLabel}) · ระยะห่าง {formatDistanceMeters(previewSelfieRec.distanceMeters)}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
