import React, { useState, useEffect, useMemo } from 'react';
import {
  Users,
  Clock,
  Search,
  MapPin,
  Settings2,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Timer,
  Camera,
  FileClock,
  X,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  AttendanceRecord,
  BranchGeofenceConfig,
  EmployeeShiftConfig,
  OtBreakdownMap,
  OtMultiplier,
} from '../../types/hellocrenn';
import {
  calculateShiftOtBreakdown,
  evaluateAttendanceStatus,
  evaluateMissingCheckoutState,
  formatDistanceMeters,
  formatMinutesDuration,
  formatOtDuration,
  formatOtHours,
  getOrderedOtBreakdownEntries,
  getOtTypeLabel,
  getStatusLabelTH,
  normalizeStaleCheckoutCutoffHours,
  resolveEmployeeShift,
  summarizeOtByMultiplier,
} from '../../utils/gpsUtils';
import {
  adminBypassCheckout,
  analyzeDeviceSharing,
  getDeviceShortId,
  getSyncedNow,
  syncServerTime,
} from '../../utils/attendanceSecurity';
import { AttendanceCalendar } from './AttendanceCalendar';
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
  toLocalDateStr,
  formatThaiNumericDate,
} from '../ui';

interface BranchStaffMember {
  id?: string;
  name: string;
  role: string;
}

type StatusFilter =
  | 'ALL'
  | 'CHECKED_IN'
  | 'LATE'
  | 'STALE_MISSING_OUT'
  | 'NOT_SCANNED'
  | 'HAS_OT'
  | 'IGNORED';

interface AdminCheckoutTarget {
  userName: string;
  userRole: string;
  dateStr: string;
  checkIn: AttendanceRecord;
}

interface AttendanceDashboardProps {
  currentBranch: string;
  currentUser?: {
    name: string;
    role: string;
    branch: string;
  };
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  canScanSelf?: boolean;
  onOpenSelfScan?: () => void;
  canEditGeofence?: boolean;
  canAdminCheckout?: boolean;
  onRecordsUpdated?: (nextRecords: AttendanceRecord[]) => void;
  onOpenGeofenceSettings?: () => void;
  onOpenShiftSettings?: () => void;
  pendingRequestCount?: number;
  onOpenCorrectionsTab?: (subTab?: 'corrections' | 'devices') => void;
}

const getOtBadgeClass = (multiplier: OtMultiplier): string => {
  if (multiplier === 3) return 'bg-rose-50 text-rose-700 border-rose-200';
  if (multiplier === 2) return 'bg-amber-50 text-amber-800 border-amber-200';
  if (multiplier === 1) return 'bg-sky-50 text-sky-800 border-sky-200';
  return 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]';
};

export const AttendanceDashboard: React.FC<AttendanceDashboardProps> = ({
  currentBranch,
  currentUser,
  geofenceConfig,
  attendanceRecords,
  canScanSelf = false,
  onOpenSelfScan,
  canEditGeofence = false,
  canAdminCheckout = false,
  onRecordsUpdated,
  onOpenGeofenceSettings,
  onOpenShiftSettings,
  pendingRequestCount = 0,
  onOpenCorrectionsTab,
}) => {
  const [now, setNow] = useState<Date>(() => getSyncedNow().date);
  const [staffMembers, setStaffMembers] = useState<BranchStaffMember[]>([]);
  const [loadingStaff, setLoadingStaff] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [previewSelfieRec, setPreviewSelfieRec] = useState<AttendanceRecord | null>(null);

  // Admin Bypass Check-out Modal State
  const [adminCheckoutTarget, setAdminCheckoutTarget] =
    useState<AdminCheckoutTarget | null>(null);
  const [adminCheckoutTime, setAdminCheckoutTime] = useState<string>('17:00');
  const [adminCheckoutReason, setAdminCheckoutReason] = useState<string>(
    'ลืมสแกนออกงานหลังเลิกกะ'
  );
  const [submittingAdminCheckout, setSubmittingAdminCheckout] = useState<boolean>(false);
  const [adminCheckoutError, setAdminCheckoutError] = useState<string | null>(null);
  const [adminCheckoutSuccessNotice, setAdminCheckoutSuccessNotice] = useState<string | null>(
    null
  );

  // Sync server clock & live clock (1s) for real-time work duration & accrued OT display
  useEffect(() => {
    let mounted = true;
    syncServerTime(false).then(() => {
      if (mounted) setNow(getSyncedNow().date);
    });
    const timer = setInterval(() => setNow(getSyncedNow().date), 1000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  // Load branch staff from Supabase app_users + LocalStorage fallback
  useEffect(() => {
    let isMounted = true;
    const branch = currentBranch || geofenceConfig.branch || 'Rayong';

    const loadStaff = async () => {
      setLoadingStaff(true);
      const foundMap = new Map<string, BranchStaffMember>();

      const register = (u: any) => {
        if (!u || !u.name) return;
        const name = String(u.name).trim();
        if (!name) return;
        const key = name.toLowerCase();
        if (!foundMap.has(key)) {
          foundMap.set(key, {
            id: u.id ? String(u.id) : undefined,
            name,
            role: u.role ? String(u.role) : 'Staff',
          });
        }
      };

      if (supabase) {
        try {
          const { data, error } = await supabase
            .from('app_users')
            .select('id, name, role, branch')
            .eq('branch', branch);
          if (!error && Array.isArray(data)) {
            data.forEach(register);
          }
        } catch (err) {
          console.warn('AttendanceDashboard load staff error:', err);
        }
      }

      if (typeof window !== 'undefined') {
        const storageKeys = [`cafe-app-users-${branch}`, 'cafe-app-users', 'app_users'];
        storageKeys.forEach((sk) => {
          try {
            const raw = localStorage.getItem(sk);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed
                .filter((u: any) => !u.branch || u.branch === branch)
                .forEach(register);
            }
          } catch {}
        });
      }

      if (isMounted) {
        setStaffMembers(Array.from(foundMap.values()));
        setLoadingStaff(false);
      }
    };

    loadStaff();
    return () => {
      isMounted = false;
    };
  }, [currentBranch, geofenceConfig.branch]);

  const todayStr = toLocalDateStr(now);
  const timeString = now.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const todayBranchRecords = useMemo(() => {
    return attendanceRecords.filter(
      (r) => r.date === todayStr && r.branch === currentBranch
    );
  }, [attendanceRecords, todayStr, currentBranch]);

  const deviceAnalysis = useMemo(
    () => analyzeDeviceSharing(todayBranchRecords),
    [todayBranchRecords]
  );

  const cutoffHours = normalizeStaleCheckoutCutoffHours(
    geofenceConfig.staleCheckoutOtCutoffHours,
    2
  );
  const canUseAdminCheckout = Boolean(canAdminCheckout && currentUser && onRecordsUpdated);

  useEffect(() => {
    if (!adminCheckoutTarget && !previewSelfieRec) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (adminCheckoutTarget && !submittingAdminCheckout) {
          setAdminCheckoutTarget(null);
        } else if (previewSelfieRec) {
          setPreviewSelfieRec(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [adminCheckoutTarget, previewSelfieRec, submittingAdminCheckout]);

  const openAdminCheckoutModal = (target: AdminCheckoutTarget) => {
    const targetDateObj = new Date(`${target.dateStr}T12:00:00`);
    const shiftOnDate = resolveEmployeeShift(
      geofenceConfig,
      target.userName,
      Number.isNaN(targetDateObj.getTime()) ? now : targetDateObj
    );
    setAdminCheckoutTarget(target);
    setAdminCheckoutTime(shiftOnDate.shiftEndTime || '17:00');
    setAdminCheckoutReason('ลืมสแกนออกงานหลังเลิกกะ');
    setAdminCheckoutError(null);
  };

  const adminCheckoutPreview = useMemo(() => {
    if (!adminCheckoutTarget) return null;
    const targetDateObj = new Date(`${adminCheckoutTarget.dateStr}T12:00:00`);
    const shift = resolveEmployeeShift(
      geofenceConfig,
      adminCheckoutTarget.userName,
      Number.isNaN(targetDateObj.getTime()) ? now : targetDateObj
    );
    const cleanHHMM = /^\d{2}:\d{2}$/.test(adminCheckoutTime.trim())
      ? adminCheckoutTime.trim()
      : shift.shiftEndTime || '17:00';
    const validCheckInDate = !Number.isNaN(new Date(adminCheckoutTarget.checkIn.recordedAt).getTime())
      ? new Date(adminCheckoutTarget.checkIn.recordedAt)
      : null;

    let checkoutDate = new Date(`${adminCheckoutTarget.dateStr}T${cleanHHMM}:00`);
    if (Number.isNaN(checkoutDate.getTime())) checkoutDate = new Date(now);
    if (validCheckInDate && checkoutDate.getTime() < validCheckInDate.getTime()) {
      const [sH, sM] = shift.shiftStartTime.split(':').map(Number);
      const [eH, eM] = shift.shiftEndTime.split(':').map(Number);
      if ((eH || 0) * 60 + (eM || 0) <= (sH || 0) * 60 + (sM || 0)) {
        checkoutDate = new Date(checkoutDate.getTime() + 86400000);
      }
    }

    const isBeforeCheckIn = Boolean(
      validCheckInDate && checkoutDate.getTime() < validCheckInDate.getTime()
    );
    const evalRes = evaluateAttendanceStatus(
      'check_out',
      checkoutDate,
      geofenceConfig,
      adminCheckoutTarget.userName,
      validCheckInDate
    );
    return {
      shift,
      cleanHHMM,
      checkoutDate,
      isBeforeCheckIn,
      evalRes,
      workDuration: validCheckInDate
        ? formatMinutesDuration(validCheckInDate.toISOString(), checkoutDate.toISOString())
        : '—',
    };
  }, [adminCheckoutTarget, adminCheckoutTime, geofenceConfig, now]);

  const handleConfirmAdminCheckout = async () => {
    if (!adminCheckoutTarget || !currentUser || !onRecordsUpdated) return;
    if (adminCheckoutPreview?.isBeforeCheckIn) {
      setAdminCheckoutError('เวลาออกงานต้องไม่ก่อนเวลาสแกนเข้างาน');
      return;
    }
    setSubmittingAdminCheckout(true);
    setAdminCheckoutError(null);
    try {
      const res = await adminBypassCheckout({
        branch: currentBranch,
        targetUserName: adminCheckoutTarget.userName,
        targetUserRole: adminCheckoutTarget.userRole,
        targetDate: adminCheckoutTarget.dateStr,
        checkoutTimeHHMM: adminCheckoutTime,
        reason: adminCheckoutReason,
        actorName: currentUser.name,
        actorRole: currentUser.role,
        geofenceConfig,
        existingRecords: attendanceRecords,
      });
      onRecordsUpdated(res.nextRecords);
      setAdminCheckoutSuccessNotice(
        `บันทึก Check-out แทนให้ ${adminCheckoutTarget.userName} (${formatThaiNumericDate(
          adminCheckoutTarget.dateStr
        )} เวลา ${res.record.timeDisplay.slice(0, 5)} น.) เรียบร้อยแล้ว`
      );
      setAdminCheckoutTarget(null);
    } catch (err: any) {
      setAdminCheckoutError(err?.message || 'ไม่สามารถบันทึก Admin Check-out ได้ กรุณาลองใหม่');
    } finally {
      setSubmittingAdminCheckout(false);
    }
  };

  // Build unified employee overview rows
  const employeeRows = useMemo(() => {
    const map = new Map<string, BranchStaffMember>();

    staffMembers.forEach((m) => {
      map.set(m.name.trim().toLowerCase(), m);
    });

    const shiftEntries = Object.values(
      geofenceConfig.employeeShifts ?? {}
    ) as EmployeeShiftConfig[];
    shiftEntries.forEach((s) => {
      if (!s || !s.userName) return;
      const key = s.userName.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: s.userId,
          name: s.userName.trim(),
          role: s.userRole || 'Staff',
        });
      }
    });

    todayBranchRecords.forEach((rec) => {
      if (!rec.userName) return;
      const key = rec.userName.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          name: rec.userName.trim(),
          role: rec.userRole || 'Staff',
        });
      }
    });

    const rows = Array.from(map.values()).map((emp) => {
      const key = emp.name.trim().toLowerCase();
      const empRecords = todayBranchRecords.filter(
        (r) => r.userName.trim().toLowerCase() === key
      );
      const checkIn = empRecords.find((r) => r.type === 'check_in') || null;
      const checkOut = empRecords.find((r) => r.type === 'check_out') || null;
      const shift = resolveEmployeeShift(geofenceConfig, emp.name, now);

      const checkInDate = checkIn ? new Date(checkIn.recordedAt) : null;
      const validCheckInDate =
        checkInDate && !Number.isNaN(checkInDate.getTime()) ? checkInDate : null;

      const empCutoffHours = shift.staleCheckoutOtCutoffHours ?? cutoffHours;
      const missingState =
        checkIn && !checkOut
          ? evaluateMissingCheckoutState({
              dateStr: todayStr,
              checkInDate: validCheckInDate,
              shift,
              now,
              cutoffHours: empCutoffHours,
            })
          : null;
      const isStaleMissingOut = Boolean(missingState?.isStaleMissingCheckout);

      // Compute OT accurately using the employee's configured shift, OT mode & multiplier
      const otDisabled = shift.isDayOff
        ? shift.dayOffOtRule === 'ignore' ||
          (shift.otCalculationMode === 'step' && shift.otStepMinutes <= 0)
        : shift.otCalculationMode === 'step' &&
          shift.otStepMinutes <= 0 &&
          !shift.isOvertimeSchedule;
      let otMinutes = 0;
      let otMultiplier: OtMultiplier = checkOut?.otMultiplier ?? shift.otMultiplier;
      let otBreakdown: OtBreakdownMap | undefined = checkOut?.otBreakdown;
      let isLiveOt = false;
      if (!otDisabled) {
        if (checkOut) {
          const checkOutDate = new Date(checkOut.recordedAt);
          if (!Number.isNaN(checkOutDate.getTime())) {
            const otRes = calculateShiftOtBreakdown({
              checkOutDate,
              checkInDate: validCheckInDate,
              shift,
            });
            otMinutes = otRes.totalMinutes;
            otBreakdown = otRes.totalMinutes > 0 ? otRes.breakdown : undefined;
            otMultiplier = shift.otTierEnabled
              ? otRes.primaryMultiplier
              : (checkOut.otMultiplier ?? otRes.primaryMultiplier);
          } else {
            otMinutes = checkOut.otMinutes ?? 0;
            otBreakdown = checkOut.otBreakdown;
          }
        } else if (checkIn && !isStaleMissingOut) {
          const otRes = calculateShiftOtBreakdown({
            checkOutDate: now,
            checkInDate: validCheckInDate,
            shift,
          });
          otMinutes = otRes.totalMinutes;
          otBreakdown = otRes.totalMinutes > 0 ? otRes.breakdown : undefined;
          otMultiplier = otRes.primaryMultiplier;
          isLiveOt = true;
        }
      }

      const workDurationDisplay = checkIn
        ? checkOut
          ? formatMinutesDuration(checkIn.recordedAt, checkOut.recordedAt)
          : isStaleMissingOut
            ? 'ค้างสแกนออก'
            : formatMinutesDuration(checkIn.recordedAt, now.toISOString())
        : '—';

      const statusGroup: 'not_scanned' | 'working' | 'stale_missing_out' | 'checked_out' = !checkIn
        ? 'not_scanned'
        : checkOut
          ? 'checked_out'
          : isStaleMissingOut
            ? 'stale_missing_out'
            : 'working';

      return {
        emp,
        shift,
        checkIn,
        checkOut,
        otMinutes,
        otMultiplier,
        otBreakdown,
        otDisabled,
        isLiveOt,
        isStaleMissingOut,
        empCutoffHours,
        workDurationDisplay,
        statusGroup,
      };
    });

    // Sort: stale missing check-out & active working first -> checked-out -> not scanned alphabetically
    return rows.sort((a, b) => {
      const aScore =
        a.statusGroup === 'stale_missing_out'
          ? 3
          : a.checkIn
            ? a.checkOut
              ? 1
              : 2
            : 0;
      const bScore =
        b.statusGroup === 'stale_missing_out'
          ? 3
          : b.checkIn
            ? b.checkOut
              ? 1
              : 2
            : 0;
      if (aScore !== bScore) return bScore - aScore;
      return a.emp.name.localeCompare(b.emp.name, 'th');
    });
  }, [staffMembers, geofenceConfig, todayBranchRecords, now, todayStr, cutoffHours]);

  const monitoredRows = useMemo(
    () => employeeRows.filter((r) => !r.shift.ignored),
    [employeeRows]
  );
  const ignoredRows = useMemo(
    () => employeeRows.filter((r) => r.shift.ignored),
    [employeeRows]
  );

  const summary = useMemo(() => {
    const totalStaff = monitoredRows.length;
    const checkedInRows = monitoredRows.filter((r) => r.checkIn !== null);
    const onTimeCount = checkedInRows.filter((r) => r.checkIn?.status === 'on_time').length;
    const lateCount = checkedInRows.filter((r) => r.checkIn?.status === 'late').length;
    const workingCount = monitoredRows.filter((r) => r.statusGroup === 'working').length;
    const staleMissingOutCount = monitoredRows.filter(
      (r) => r.statusGroup === 'stale_missing_out'
    ).length;
    const checkedOutCount = monitoredRows.filter((r) => r.statusGroup === 'checked_out').length;
    const notScannedCount = monitoredRows.filter((r) => r.statusGroup === 'not_scanned').length;
    const otRows = monitoredRows.filter((r) => r.otMinutes > 0);
    const otByType = summarizeOtByMultiplier(
      otRows.map((r) => ({
        otMinutes: r.otMinutes,
        otMultiplier: r.otMultiplier,
        otBreakdown: r.otBreakdown,
      }))
    );

    return {
      totalStaff,
      checkedInCount: checkedInRows.length,
      onTimeCount,
      lateCount,
      workingCount,
      staleMissingOutCount,
      checkedOutCount,
      notScannedCount,
      otStaffCount: otRows.length,
      totalOtMinutes: otByType.totalMinutes,
      otByType,
      ignoredCount: ignoredRows.length,
    };
  }, [monitoredRows, ignoredRows.length]);

  const filteredRows = useMemo(() => {
    return employeeRows
      .filter((r) => {
        if (statusFilter === 'IGNORED') return r.shift.ignored;
        if (r.shift.ignored) return false;
        if (statusFilter === 'CHECKED_IN') return r.checkIn !== null;
        if (statusFilter === 'LATE') return r.checkIn?.status === 'late';
        if (statusFilter === 'STALE_MISSING_OUT') return r.statusGroup === 'stale_missing_out';
        if (statusFilter === 'NOT_SCANNED') return r.checkIn === null;
        if (statusFilter === 'HAS_OT') return r.otMinutes > 0;
        return true;
      })
      .filter((r) => {
        if (!searchTerm.trim()) return true;
        const q = searchTerm.trim().toLowerCase();
        return (
          r.emp.name.toLowerCase().includes(q) ||
          r.emp.role.toLowerCase().includes(q) ||
          r.shift.shiftName.toLowerCase().includes(q)
        );
      });
  }, [employeeRows, statusFilter, searchTerm]);

  const filterOptions: Array<{ value: StatusFilter; label: string; count?: number }> = [
    { value: 'ALL', label: 'พนักงานที่ Monitor ทั้งหมด', count: summary.totalStaff },
    { value: 'CHECKED_IN', label: 'สแกนเข้างานแล้ว', count: summary.checkedInCount },
    {
      value: 'STALE_MISSING_OUT',
      label: 'ค้างสแกนออก (หยุดนับ OT)',
      count: summary.staleMissingOutCount,
    },
    { value: 'LATE', label: 'มาสายวันนี้', count: summary.lateCount },
    { value: 'NOT_SCANNED', label: 'ยังไม่สแกนเข้างาน', count: summary.notScannedCount },
    { value: 'HAS_OT', label: 'มีโอทีวันนี้', count: summary.otStaffCount },
    ...(summary.ignoredCount > 0
      ? [{ value: 'IGNORED' as const, label: 'ไม่ต้อง Monitor (Ignore)', count: summary.ignoredCount }]
      : []),
  ];

  const shiftBtnHandler = onOpenShiftSettings ?? onOpenGeofenceSettings;

  return (
    <div className="space-y-4">
      <PageHeaderBanner
        variant="sub"
        icon={<Users size={18} />}
        title="สแกนเวลา · ภาพรวมพนักงานทุกคน (Admin Dashboard)"
        branchLabel={geofenceConfig.branchLabel}
        subtitle={`ติดตามสถานะเข้า-ออกงาน เวลาทำงานจริง และสรุป OT แยกตามชนิด (1 เท่า / 1.5 เท่า / 2 เท่า / 3 เท่า) รายบุคคล`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#E8F3F2] border border-[#D4E4E3] flex items-center gap-1.5 text-[10px] md:text-[11px] font-bold text-[#2D4A49] tabular-nums">
              <Clock size={13} className="text-[#5A8A88]" />
              <span>{formatThaiNumericDate(todayStr)}</span>
              <span className="text-[#5A8A88]">·</span>
              <span className="tabular-nums">{timeString}</span>
            </div>
            {canScanSelf && onOpenSelfScan && (
              <button
                type="button"
                onClick={onOpenSelfScan}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <MapPin size={13} />
                <span>สแกนเวลาตนเอง</span>
              </button>
            )}
            {canEditGeofence && shiftBtnHandler && (
              <button
                type="button"
                onClick={shiftBtnHandler}
                className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Settings2 size={13} className="text-[#5A8A88]" />
                <span>ตั้งค่ากะ & OT</span>
              </button>
            )}
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search
                size={13}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none"
              />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ค้นหาชื่อพนักงาน, ตำแหน่ง หรือชื่อกะ..."
                className="w-full h-[38px] md:h-[32px] pl-8 pr-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
              />
            </div>

            <div className="flex items-center gap-2">
              <StandardDropdown
                label="สถานะ:"
                options={filterOptions}
                value={statusFilter}
                onChange={(val) => setStatusFilter(val as StatusFilter)}
                align="right"
              />
            </div>
          </div>
        }
      />

      {/* 4 Summary KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 md:gap-3">
        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 shadow-[0_2px_8px_rgba(90,138,136,0.05)]">
          <div className="flex items-center justify-between text-[10px] md:text-[11px] text-[#6B8F8E]">
            <span>เช็คอินแล้ววันนี้</span>
            <CheckCircle2 size={14} className="text-[#5A8A88]" />
          </div>
          <p className="text-xl font-bold text-[#2D4A49] tabular-nums mt-1">
            {summary.checkedInCount} <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">/ {summary.totalStaff} คน</span>
          </p>
          <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1 tabular-nums">
            ยังไม่สแกน {summary.notScannedCount} คน
            {summary.ignoredCount > 0 ? ` · Ignore ${summary.ignoredCount} คน` : ''}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 shadow-[0_2px_8px_rgba(90,138,136,0.05)]">
          <div className="flex items-center justify-between text-[10px] md:text-[11px] text-[#6B8F8E]">
            <span>ตรงเวลา / มาสาย</span>
            <AlertTriangle size={14} className={summary.lateCount > 0 ? 'text-amber-600' : 'text-emerald-600'} />
          </div>
          <p className="text-xl font-bold text-emerald-700 tabular-nums mt-1">
            {summary.onTimeCount}{' '}
            <span className="text-[10px] md:text-[11px] font-bold text-amber-700">· สาย {summary.lateCount}</span>
          </p>
          <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1">ประเมินตามกะแต่ละบุคคล</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 shadow-[0_2px_8px_rgba(90,138,136,0.05)]">
          <div className="flex items-center justify-between text-[10px] md:text-[11px] text-[#6B8F8E]">
            <span>กำลังปฏิบัติงาน / ออกงานแล้ว</span>
            <LogOut size={14} className="text-[#5A8A88]" />
          </div>
          <p className="text-xl font-bold text-[#2D4A49] tabular-nums mt-1">
            {summary.workingCount}{' '}
            <span className="text-[10px] md:text-[11px] font-normal text-[#6B8F8E]">/ ออกแล้ว {summary.checkedOutCount}</span>
          </p>
          <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1 tabular-nums">
            {summary.staleMissingOutCount > 0 ? (
              <span className="text-amber-700 font-semibold">
                ค้างสแกนออก {summary.staleMissingOutCount} คน (หยุดนับ OT แล้ว)
              </span>
            ) : (
              'อัปเดตสถานะแบบ Real-time'
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-4 shadow-[0_2px_8px_rgba(90,138,136,0.05)]">
          <div className="flex items-center justify-between text-[10px] md:text-[11px] text-[#6B8F8E]">
            <span>โอที (OT) สะสมวันนี้</span>
            <Timer size={14} className="text-[#5A8A88]" />
          </div>
          <p className="text-xl font-bold text-[#5A8A88] tabular-nums mt-1">
            {summary.totalOtMinutes > 0 ? formatOtHours(summary.totalOtMinutes) : '0.00 ชม.'}
          </p>
          <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1 tabular-nums">
            พนักงานที่มี OT {summary.otStaffCount} คน
            {summary.totalOtMinutes > 0 ? ` · ${formatOtDuration(summary.totalOtMinutes)}` : ''}
          </p>
        </div>
      </div>

      {/* Clear OT Type Breakdown Strip */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] px-4 py-3 shadow-[0_2px_8px_rgba(90,138,136,0.04)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
          <Timer size={14} className="text-[#5A8A88]" />
          <span>สรุปชั่วโมงโอทีวันนี้แยกตามชนิด</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[10px] md:text-[11px]">
          {summary.otByType.orderedTypes.map((bucket) => (
            <div
              key={bucket.multiplier}
              className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 tabular-nums ${getOtBadgeClass(
                bucket.multiplier
              )}`}
            >
              <span className="font-bold">{bucket.label}:</span>
              <span className="tabular-nums font-bold">{formatOtHours(bucket.minutes)}</span>
              {bucket.count > 0 && (
                <span className="text-[9.5px] md:text-[10.5px] opacity-80">({bucket.count} คน)</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Admin Check-out Confirmation Feedback */}
      {adminCheckoutSuccessNotice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-2 text-[10px] md:text-[11px] font-bold text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
            <span>{adminCheckoutSuccessNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setAdminCheckoutSuccessNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 p-1 rounded cursor-pointer"
            aria-label="ปิดการแจ้งเตือน"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Stale Missing Check-out Banner */}
      {summary.staleMissingOutCount > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[10px] md:text-[11px] font-bold text-amber-900 tabular-nums">
            <AlertTriangle size={15} className="text-amber-700 shrink-0" />
            <span>
              พบพนักงานค้างสแกนออกเกินเวลาที่กำหนด จำนวน{' '}
              <strong className="underline">{summary.staleMissingOutCount}</strong> คน (ระบบหยุดนับ OT ไหลค้างแล้ว
              {canUseAdminCheckout ? ' · Admin สามารถกด Check-out แทนได้' : ''})
            </span>
          </div>
          {statusFilter !== 'STALE_MISSING_OUT' ? (
            <button
              type="button"
              onClick={() => setStatusFilter('STALE_MISSING_OUT')}
              className="min-h-[40px] md:min-h-0 md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              ดูรายการค้างสแกนออก
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStatusFilter('ALL')}
              className="min-h-[40px] md:min-h-0 md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-amber-300 text-amber-900 text-[11px] font-bold cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              แสดงทั้งหมด
            </button>
          )}
        </div>
      )}

      {/* Pending Correction / Device Change Approval Banner */}
      {pendingRequestCount > 0 && onOpenCorrectionsTab && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[10px] md:text-[11px] font-bold text-amber-900 tabular-nums">
            <FileClock size={15} className="text-amber-700 shrink-0" />
            <span>
              มีคำขอแก้ไขเวลาย้อนหลัง / ขอเปลี่ยนอุปกรณ์รออนุมัติจำนวน{' '}
              <strong className="underline">{pendingRequestCount}</strong> รายการ
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenCorrectionsTab('corrections')}
            className="min-h-[44px] md:min-h-0 md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-bold cursor-pointer whitespace-nowrap self-start sm:self-center"
          >
            ตรวจสอบและอนุมัติ
          </button>
        </div>
      )}

      {/* Duplicate-Device Security Alert Strip (shown only if shared device detected today) */}
      {deviceAnalysis.alerts.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl px-4 py-3 text-rose-900 space-y-1.5">
          <div className="flex items-center gap-2 text-[10px] md:text-[11px] font-bold text-rose-800">
            <AlertTriangle size={15} className="text-rose-600 shrink-0" />
            <span>แจ้งเตือนความปลอดภัย: พบการใช้อุปกรณ์เดียวกันสแกนเวลาให้พนักงานหลายคนวันนี้</span>
          </div>
          <div className="space-y-1 pl-6">
            {deviceAnalysis.alerts.map((al) => (
              <p key={al.deviceId} className="text-[10px] md:text-[11px] text-rose-800 tabular-nums">
                • อุปกรณ์ <strong className="font-bold">{al.deviceShortId}</strong>
                {al.deviceLabel ? ` (${al.deviceLabel})` : ''} ถูกใช้ลงเวลาซ้ำโดย:{' '}
                <strong className="font-bold">{al.users.join(', ')}</strong>
              </p>
            ))}
          </div>
        </div>
      )}

      {/* Team Monitoring Calendar & Monthly Summary (DESIGN_STANDARD.md §11) */}
      <AttendanceCalendar
        mode="team"
        currentBranch={currentBranch}
        geofenceConfig={geofenceConfig}
        attendanceRecords={attendanceRecords}
        staffMembers={staffMembers}
        now={now}
        onPreviewSelfie={setPreviewSelfieRec}
        canAdminCheckout={canUseAdminCheckout}
        onOpenAdminCheckout={openAdminCheckoutModal}
      />

      {/* Staff Attendance Overview Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
            ตารางสรุปเวลาเข้า-ออกงานและโอทีพนักงานวันนี้ — {geofenceConfig.branchLabel}
          </h3>
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
            {loadingStaff
              ? 'กำลังโหลดรายชื่อพนักงาน...'
              : `แสดง ${filteredRows.length} จาก ${statusFilter === 'IGNORED' ? summary.ignoredCount : summary.totalStaff} คน`}
          </span>
        </div>

        <StandardTableCard>
          <StandardTable minWidthClassName="min-w-[860px]">
            <StandardThead>
              <StandardHeaderRow>
                <StandardTh>พนักงาน / กะงาน</StandardTh>
                <StandardTh>สถานะปัจจุบัน</StandardTh>
                <StandardTh>เวลาเข้างาน (Check-in)</StandardTh>
                <StandardTh>เวลาออกงาน (Check-out)</StandardTh>
                <StandardTh>เวลาทำงาน</StandardTh>
                <StandardTh align="right">โอที (OT) · ชนิด & ชั่วโมง</StandardTh>
              </StandardHeaderRow>
            </StandardThead>
            <StandardTbody>
              {filteredRows.length === 0 ? (
                <StandardTableEmpty
                  colSpan={6}
                  icon={<Users size={20} />}
                  title="ไม่พบข้อมูลพนักงานตามเงื่อนไขที่เลือก"
                  description="ลองล้างคำค้นหา หรือเปลี่ยนตัวกรองสถานะเพื่อดูรายชื่อพนักงานทั้งหมดในสาขา"
                />
              ) : (
                filteredRows.map(
                  ({
                    emp,
                    shift,
                    checkIn,
                    checkOut,
                    otMinutes,
                    otMultiplier,
                    otBreakdown,
                    otDisabled,
                    isLiveOt,
                    isStaleMissingOut,
                    empCutoffHours,
                    workDurationDisplay,
                    statusGroup,
                  }) => {
                    const breakdownEntries = getOrderedOtBreakdownEntries(otBreakdown);
                    return (
                    <StandardTr key={emp.name}>
                      <StandardTd>
                        <div className="font-bold text-[#2D4A49]">{emp.name}</div>
                        <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] mt-0.5 flex flex-wrap items-center gap-1">
                          <span>{emp.role}</span>
                          <span>·</span>
                          <span className="font-semibold text-[#5A8A88]">{shift.shiftName}</span>
                          <span className="tabular-nums">
                            ({shift.shiftStartTime}–{shift.shiftEndTime})
                          </span>
                          {(shift.isOvertimeSchedule || shift.isDayOff) && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                              OT เต็มเวลา
                            </span>
                          )}
                        </div>
                      </StandardTd>

                      <StandardTd>
                        {shift.ignored ? (
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] md:text-[10.5px] font-medium text-amber-700">
                            <span className="w-2 h-2 rounded-full bg-amber-400" />
                            ไม่ต้อง Monitor (Ignore)
                          </span>
                        ) : statusGroup === 'not_scanned' ? (
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] md:text-[10.5px] font-medium text-slate-400">
                            <span className="w-2 h-2 rounded-full bg-slate-300" />
                            ยังไม่สแกนเข้างาน
                          </span>
                        ) : statusGroup === 'stale_missing_out' ? (
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] md:text-[10.5px] font-bold text-amber-800">
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                            ค้างสแกนออก (หยุดนับ OT)
                          </span>
                        ) : statusGroup === 'working' ? (
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] md:text-[10.5px] font-semibold text-emerald-700">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                            กำลังปฏิบัติงาน
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88]">
                            <span className="w-2 h-2 rounded-full bg-[#5A8A88]" />
                            ออกงานแล้ว
                          </span>
                        )}
                      </StandardTd>

                      <StandardTd>
                        {checkIn ? (
                          <div>
                            <div className="tabular-nums font-bold text-[#2D4A49]">
                              {checkIn.timeDisplay}
                            </div>
                            <div className="text-[9.5px] md:text-[10.5px] mt-0.5">
                              <span
                                className={`font-semibold ${
                                  checkIn.status === 'late' ? 'text-amber-700' : 'text-emerald-700'
                                }`}
                              >
                                {getStatusLabelTH(checkIn.status)}
                              </span>
                              <span className="text-[#6B8F8E]">
                                {' '}· {checkIn.mode === 'auto' ? 'Auto' : 'Manual'} ·{' '}
                                {formatDistanceMeters(checkIn.distanceMeters)}
                              </span>
                            </div>
                            {(checkIn.deviceId || checkIn.selfieUrl || checkIn.correctedBy || checkIn.suspiciousFlags?.includes('clock_drift')) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[9.5px] md:text-[10.5px] tabular-nums">
                                {checkIn.selfieUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewSelfieRec(checkIn)}
                                    className="h-[28px] md:h-[26px] px-2 rounded-[6px] border bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border-[#D4E4E3] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Camera size={10} />
                                    <span>ดูรูป</span>
                                  </button>
                                )}
                                {checkIn.correctedBy && (
                                  <span className="px-1.5 py-0.5 rounded border bg-sky-50 text-sky-700 border-sky-200 font-semibold whitespace-nowrap">
                                    แก้เวลาโดย {checkIn.correctedBy}
                                  </span>
                                )}
                                {checkIn.deviceId && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded border font-semibold whitespace-nowrap ${
                                      deviceAnalysis.sharedByRecordId.has(checkIn.id)
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-[#F0F5F4] text-[#6B8F8E] border-[#D4E4E3]'
                                    }`}
                                    title={
                                      deviceAnalysis.sharedByRecordId.has(checkIn.id)
                                        ? `เครื่องนี้ถูกใช้สแกนให้ ${deviceAnalysis.sharedByRecordId.get(checkIn.id)?.otherUsers.join(', ')} ด้วย`
                                        : checkIn.deviceLabel || undefined
                                    }
                                  >
                                    {deviceAnalysis.sharedByRecordId.has(checkIn.id)
                                      ? `เครื่องซ้ำ (${checkIn.deviceShortId || getDeviceShortId(checkIn.deviceId)})`
                                      : checkIn.deviceShortId || getDeviceShortId(checkIn.deviceId)}
                                  </span>
                                )}
                                {checkIn.suspiciousFlags?.includes('clock_drift') && (
                                  <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200 font-semibold whitespace-nowrap">
                                    นาฬิกาเครื่องคลาดเคลื่อน
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[9px] md:text-[10px] text-slate-400">—</span>
                        )}
                      </StandardTd>

                      <StandardTd>
                        {checkOut ? (
                          <div>
                            <div className="tabular-nums font-bold text-[#2D4A49]">
                              {checkOut.timeDisplay}
                            </div>
                            <div className="text-[9.5px] md:text-[10.5px] mt-0.5">
                              <span
                                className={`font-semibold ${
                                  checkOut.status === 'early_out'
                                    ? 'text-amber-700'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {getStatusLabelTH(checkOut.status)}
                              </span>
                              <span className="text-[#6B8F8E]">
                                {' '}· {checkOut.mode === 'auto' ? 'Auto' : 'Manual'} ·{' '}
                                {formatDistanceMeters(checkOut.distanceMeters)}
                              </span>
                            </div>
                            {(checkOut.deviceId || checkOut.selfieUrl || checkOut.correctedBy || checkOut.adminBypassCheckout || checkOut.suspiciousFlags?.includes('clock_drift')) && (
                              <div className="mt-1 flex flex-wrap items-center gap-1 text-[9.5px] md:text-[10.5px] tabular-nums">
                                {checkOut.selfieUrl && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewSelfieRec(checkOut)}
                                    className="h-[28px] md:h-[26px] px-2 rounded-[6px] border bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border-[#D4E4E3] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  >
                                    <Camera size={10} />
                                    <span>ดูรูป</span>
                                  </button>
                                )}
                                {checkOut.adminBypassCheckout ? (
                                  <span className="px-1.5 py-0.5 rounded border bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold whitespace-nowrap">
                                    Admin Check-out โดย {checkOut.correctedBy || 'Admin'}
                                  </span>
                                ) : (
                                  checkOut.correctedBy && (
                                    <span className="px-1.5 py-0.5 rounded border bg-sky-50 text-sky-700 border-sky-200 font-semibold whitespace-nowrap">
                                      แก้เวลาโดย {checkOut.correctedBy}
                                    </span>
                                  )
                                )}
                                {checkOut.deviceId && (
                                  <span
                                    className={`px-1.5 py-0.5 rounded border font-semibold whitespace-nowrap ${
                                      deviceAnalysis.sharedByRecordId.has(checkOut.id)
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : 'bg-[#F0F5F4] text-[#6B8F8E] border-[#D4E4E3]'
                                    }`}
                                    title={
                                      deviceAnalysis.sharedByRecordId.has(checkOut.id)
                                        ? `เครื่องนี้ถูกใช้สแกนให้ ${deviceAnalysis.sharedByRecordId.get(checkOut.id)?.otherUsers.join(', ')} ด้วย`
                                        : checkOut.deviceLabel || undefined
                                    }
                                  >
                                    {deviceAnalysis.sharedByRecordId.has(checkOut.id)
                                      ? `เครื่องซ้ำ (${checkOut.deviceShortId || getDeviceShortId(checkOut.deviceId)})`
                                      : checkOut.deviceShortId || getDeviceShortId(checkOut.deviceId)}
                                  </span>
                                )}
                                {checkOut.suspiciousFlags?.includes('clock_drift') && (
                                  <span className="px-1.5 py-0.5 rounded border bg-amber-50 text-amber-800 border-amber-200 font-semibold whitespace-nowrap">
                                    นาฬิกาเครื่องคลาดเคลื่อน
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        ) : checkIn ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`text-[9.5px] md:text-[10.5px] font-semibold ${
                                isStaleMissingOut ? 'text-amber-700' : 'text-slate-400'
                              }`}
                            >
                              {isStaleMissingOut ? 'ค้างสแกนออก' : 'รอออกงาน'}
                            </span>
                            {canUseAdminCheckout && (
                              <button
                                type="button"
                                onClick={() =>
                                  openAdminCheckoutModal({
                                    userName: emp.name,
                                    userRole: emp.role,
                                    dateStr: todayStr,
                                    checkIn,
                                  })
                                }
                                className="h-[28px] md:h-[26px] px-2 rounded-[6px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[9.5px] md:text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                              >
                                <LogOut size={10} />
                                <span>Check-out แทน</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[9px] md:text-[10px] text-slate-400">—</span>
                        )}
                      </StandardTd>

                      <StandardTd>
                        <div
                          className={`tabular-nums font-semibold ${
                            statusGroup === 'stale_missing_out' ? 'text-amber-800' : 'text-[#2D4A49]'
                          }`}
                        >
                          {workDurationDisplay}
                        </div>
                        {statusGroup === 'working' && (
                          <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">กำลังนับเวลา</div>
                        )}
                        {statusGroup === 'stale_missing_out' && (
                          <div className="text-[9.5px] md:text-[10.5px] text-amber-700">
                            ค้างปิดกะ (รอเวลาออกจริง)
                          </div>
                        )}
                      </StandardTd>

                      <StandardTd align="right">
                        {!checkIn ? (
                          <span className="text-[9px] md:text-[10px] text-slate-400">—</span>
                        ) : isStaleMissingOut ? (
                          <div className="flex flex-col items-end gap-0.5">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 text-amber-800 text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap">
                              หยุดนับ OT
                            </span>
                            <span className="text-[9.5px] md:text-[10.5px] text-amber-700 tabular-nums">
                              ค้างสแกนออก (&gt; {empCutoffHours} ชม. หลังเลิกกะ)
                            </span>
                          </div>
                        ) : otDisabled ? (
                          <div>
                            <span className="text-[9px] md:text-[10px] text-slate-400">ไม่คิดโอที</span>
                          </div>
                        ) : (
                          <div className="flex flex-col items-end gap-0.5">
                            {breakdownEntries.length > 1 ? (
                              <>
                                <div className="flex flex-wrap items-center justify-end gap-1">
                                  {breakdownEntries.map((entry) => (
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
                                <div className="text-[9.5px] md:text-[10.5px] text-emerald-700 font-bold tabular-nums">
                                  รวม +{formatOtHours(otMinutes)}
                                </div>
                              </>
                            ) : (
                              <div className="flex items-center justify-end gap-1.5">
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap shrink-0 ${getOtBadgeClass(
                                    breakdownEntries[0]?.multiplier ?? otMultiplier
                                  )}`}
                                >
                                  {getOtTypeLabel(breakdownEntries[0]?.multiplier ?? otMultiplier)}
                                </span>
                                <span
                                  className={`tabular-nums font-bold whitespace-nowrap ${
                                    otMinutes > 0 ? 'text-emerald-700' : 'text-[#6B8F8E]'
                                  }`}
                                >
                                  {otMinutes > 0 ? `+${formatOtHours(otMinutes)}` : '0.00 ชม.'}
                                </span>
                              </div>
                            )}
                            <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums">
                              {otMinutes > 0 ? `${formatOtDuration(otMinutes)} · ` : ''}
                              {isLiveOt ? 'สะสมขณะนี้ · ' : ''}
                              {shift.otCalculationMode === 'actual'
                                ? 'นาทีจริง'
                                : `ทุก ${shift.otStepMinutes} น.`}
                            </div>
                          </div>
                        )}
                      </StandardTd>
                    </StandardTr>
                    );
                  }
                )
              )}
            </StandardTbody>
          </StandardTable>
        </StandardTableCard>
      </div>

      {/* Admin Bypass Check-out Modal */}
      {adminCheckoutTarget && adminCheckoutPreview && (
        <div
          className="fixed inset-0 z-[145] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-checkout-modal-title"
        >
          <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#2D4A49] text-white px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <LogOut size={16} className="shrink-0" />
                <div className="min-w-0">
                  <h3
                    id="admin-checkout-modal-title"
                    className="text-[14px] md:text-[15px] font-bold truncate"
                  >
                    Admin Check-out แทนพนักงาน
                  </h3>
                  <p className="text-[10px] md:text-[11px] text-white/75 truncate">
                    บันทึกเวลาออกงานและปิดกะแทนเมื่อพนักงานลืมสแกนออก
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submittingAdminCheckout}
                onClick={() => setAdminCheckoutTarget(null)}
                className="w-[36px] h-[36px] md:w-auto md:h-auto md:p-1 flex items-center justify-center rounded-lg hover:bg-white/10 text-white/80 hover:text-white cursor-pointer shrink-0 disabled:opacity-50"
                aria-label="ปิดหน้าต่าง"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-4 space-y-3.5 text-[11px] md:text-[12px]">
              {/* Target Summary */}
              <div className="p-3 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#2D4A49] text-[12px] md:text-[13px]">
                    {adminCheckoutTarget.userName}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-white border border-[#D4E4E3] text-[#5A8A88] text-[10px] font-semibold">
                    {adminCheckoutTarget.userRole}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                  <span>
                    วันที่:{' '}
                    <strong className="text-[#2D4A49]">
                      {formatThaiNumericDate(adminCheckoutTarget.dateStr)}
                    </strong>
                  </span>
                  <span>
                    เข้างาน:{' '}
                    <strong className="text-[#2D4A49]">
                      {adminCheckoutTarget.checkIn.timeDisplay}
                    </strong>
                  </span>
                  <span>
                    กะงาน:{' '}
                    <strong className="text-[#2D4A49]">
                      {adminCheckoutPreview.shift.shiftName} (
                      {adminCheckoutPreview.shift.shiftStartTime}–
                      {adminCheckoutPreview.shift.shiftEndTime})
                    </strong>
                  </span>
                </div>
              </div>

              {/* Check-out Time Input & Quick Presets */}
              <div className="space-y-2">
                <label className="block text-[11px] font-bold text-[#2D4A49]">
                  เวลาออกงานจริงที่ต้องการบันทึก (Check-out Time)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="time"
                    value={adminCheckoutTime}
                    onChange={(e) => setAdminCheckoutTime(e.target.value)}
                    disabled={submittingAdminCheckout}
                    className="h-[38px] md:h-[34px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] text-[#2D4A49] text-[12px] font-bold tabular-nums outline-none focus:border-[#5A8A88]"
                  />
                  <button
                    type="button"
                    disabled={submittingAdminCheckout}
                    onClick={() =>
                      setAdminCheckoutTime(adminCheckoutPreview.shift.shiftEndTime || '17:00')
                    }
                    className="h-[38px] md:h-[34px] px-2.5 rounded-[8px] bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] border border-[#D4E4E3] text-[10px] md:text-[11px] font-semibold cursor-pointer tabular-nums whitespace-nowrap"
                  >
                    เวลาเลิกกะ ({adminCheckoutPreview.shift.shiftEndTime})
                  </button>
                  <button
                    type="button"
                    disabled={submittingAdminCheckout}
                    onClick={() => {
                      const d = getSyncedNow().date;
                      setAdminCheckoutTime(
                        `${String(d.getHours()).padStart(2, '0')}:${String(
                          d.getMinutes()
                        ).padStart(2, '0')}`
                      );
                    }}
                    className="h-[38px] md:h-[34px] px-2.5 rounded-[8px] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] border border-[#D4E4E3] text-[10px] md:text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    เวลาปัจจุบัน
                  </button>
                </div>
              </div>

              {/* Live Status & OT Preview */}
              <div className="p-3 rounded-xl bg-white border border-[#D4E4E3] flex flex-wrap items-center justify-between gap-2 text-[10.5px] md:text-[11px] tabular-nums">
                <div>
                  <span className="text-[#6B8F8E]">สถานะหลังบันทึก: </span>
                  <strong
                    className={
                      adminCheckoutPreview.evalRes.status === 'early_out'
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                    }
                  >
                    {getStatusLabelTH(adminCheckoutPreview.evalRes.status)}
                  </strong>
                  <span className="text-[#6B8F8E]">
                    {' '}
                    · ทำงาน {adminCheckoutPreview.workDuration}
                  </span>
                </div>
                <span className="font-bold text-sky-700">
                  {adminCheckoutPreview.evalRes.otMinutes > 0
                    ? `OT +${formatOtHours(adminCheckoutPreview.evalRes.otMinutes)}`
                    : 'OT 0.00 ชม.'}
                </span>
              </div>

              {adminCheckoutPreview.isBeforeCheckIn && (
                <p className="text-[10.5px] text-rose-600 font-semibold">
                  เวลาออกงานที่เลือกอยู่ก่อนเวลาสแกนเข้างาน กรุณาตรวจสอบเวลาอีกครั้ง
                </p>
              )}

              {/* Reason + Quick Reason Chips */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-[#2D4A49]">
                  เหตุผล / หมายเหตุ (บันทึกลง Audit Log)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'ลืมสแกนออกงานหลังเลิกกะ',
                    'ออกงานนอกสถานที่ / กลับก่อนลืมสแกน',
                    'มือถือแบตหมด / GPS ขัดข้องตอนเลิกกะ',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={submittingAdminCheckout}
                      onClick={() => setAdminCheckoutReason(preset)}
                      className={`px-2 py-1 rounded-md border text-[10px] font-medium cursor-pointer transition-colors ${
                        adminCheckoutReason === preset
                          ? 'bg-[#2D4A49] text-white border-[#2D4A49]'
                          : 'bg-[#F8FCFC] hover:bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={adminCheckoutReason}
                  onChange={(e) => setAdminCheckoutReason(e.target.value)}
                  disabled={submittingAdminCheckout}
                  placeholder="ระบุเหตุผลที่ Admin Check-out แทน..."
                  className="w-full h-[38px] md:h-[34px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>

              {adminCheckoutError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[10.5px] font-semibold">
                  {adminCheckoutError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E8F3F2]">
                <button
                  type="button"
                  disabled={submittingAdminCheckout}
                  onClick={() => setAdminCheckoutTarget(null)}
                  className="h-[40px] md:h-[34px] px-4 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={submittingAdminCheckout || adminCheckoutPreview.isBeforeCheckIn}
                  onClick={handleConfirmAdminCheckout}
                  className="h-[40px] md:h-[34px] px-4 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <LogOut size={13} />
                  <span>
                    {submittingAdminCheckout ? 'กำลังบันทึก...' : 'ยืนยัน Check-out แทน'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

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
                หลักฐาน Live Selfie · {previewSelfieRec.userName} ({previewSelfieRec.type === 'check_in' ? 'เข้างาน' : 'ออกงาน'} · {previewSelfieRec.timeDisplay})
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

export default AttendanceDashboard;
