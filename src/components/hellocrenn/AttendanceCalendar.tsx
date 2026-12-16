import React, { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Camera,
  Timer,
  Users,
  AlertTriangle,
  CheckCircle2,
  LogOut,
} from 'lucide-react';
import {
  AttendanceRecord,
  BranchGeofenceConfig,
  EmployeeShiftConfig,
  OtBreakdownMap,
  OtMultiplier,
} from '../../types/hellocrenn';
import {
  calculateShiftOtBreakdown,
  evaluateMissingCheckoutState,
  formatOtBreakdownText,
  formatOtDuration,
  formatOtHours,
  getOrderedOtBreakdownEntries,
  getOtTypeLabel,
  getStatusLabelTH,
  normalizeStaleCheckoutCutoffHours,
  resolveEmployeeShift,
  summarizeOtByMultiplier,
} from '../../utils/gpsUtils';
import { getSyncedNow } from '../../utils/attendanceSecurity';
import { toLocalDateStr } from '../ui';

export type CalendarMonitorFilter = 'ALL' | 'LATE' | 'HAS_OT';

export interface CalendarStaffMember {
  id?: string;
  name: string;
  role: string;
}

interface AttendanceCalendarProps {
  mode: 'team' | 'personal';
  currentBranch: string;
  currentUserName?: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  staffMembers?: CalendarStaffMember[];
  now?: Date;
  onPreviewSelfie?: (record: AttendanceRecord) => void;
  canAdminCheckout?: boolean;
  onOpenAdminCheckout?: (target: {
    userName: string;
    userRole: string;
    dateStr: string;
    checkIn: AttendanceRecord;
  }) => void;
}

interface DayEmployeeAttendance {
  dateStr: string;
  userName: string;
  userRole: string;
  shiftName: string;
  checkIn: AttendanceRecord | null;
  checkOut: AttendanceRecord | null;
  isLate: boolean;
  isEarlyOut: boolean;
  isOnTime: boolean;
  isStaleMissingOut: boolean;
  cutoffHoursUsed: number;
  minutesPastShiftEnd: number;
  otMinutes: number;
  otMultiplier: OtMultiplier;
  otBreakdown?: OtBreakdownMap;
  isLiveOt: boolean;
}

interface MonthlyEmployeeSummary {
  userName: string;
  userRole: string;
  shiftName: string;
  presentDays: number;
  onTimeCount: number;
  lateCount: number;
  otMinutes: number;
  otByMultiplier: Record<OtMultiplier, number>;
  notableDates: Array<{
    dateStr: string;
    dayLabel: string;
    isLate: boolean;
    otMinutes: number;
  }>;
}

const WEEKDAY_HEADERS = [
  'อา (Sun)',
  'จ (Mon)',
  'อ (Tue)',
  'พ (Wed)',
  'พฤ (Thu)',
  'ศ (Fri)',
  'ส (Sat)',
];

const toLocalYMD = (year: number, monthZeroIdx: number, day: number): string => {
  return `${year}-${String(monthZeroIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

const formatShortThaiDayMonth = (dateStr: string): string => {
  const dt = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
};

const formatCompactHours = (otMinutes: number): string => {
  const hrs = otMinutes / 60;
  return hrs >= 10 ? hrs.toFixed(1) : hrs.toFixed(2).replace(/\.00$/, '');
};

export const AttendanceCalendar: React.FC<AttendanceCalendarProps> = ({
  mode,
  currentBranch,
  currentUserName,
  geofenceConfig,
  attendanceRecords,
  staffMembers = [],
  now: nowProp,
  onPreviewSelfie,
  canAdminCheckout = false,
  onOpenAdminCheckout,
}) => {
  const referenceNow = nowProp ?? getSyncedNow().date;
  const todayStr = toLocalDateStr(referenceNow);
  const cutoffHours = normalizeStaleCheckoutCutoffHours(
    geofenceConfig.staleCheckoutOtCutoffHours,
    2
  );

  const [selectedMonth, setSelectedMonth] = useState<Date>(() => {
    const d = getSyncedNow().date;
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const [selectedDateFilter, setSelectedDateFilter] = useState<string | null>(null);
  const [monitorFilter, setMonitorFilter] = useState<CalendarMonitorFilter>('ALL');

  const monthYearKey = `${selectedMonth.getFullYear()}-${String(
    selectedMonth.getMonth() + 1
  ).padStart(2, '0')}`;

  const monthYearLabel = selectedMonth.toLocaleDateString('th-TH', {
    month: 'long',
    year: 'numeric',
  });

  const isViewingCurrentMonth =
    selectedMonth.getFullYear() === referenceNow.getFullYear() &&
    selectedMonth.getMonth() === referenceNow.getMonth();

  // Build role lookup from staffMembers + employeeShifts + attendanceRecords
  const roleByLowerName = useMemo(() => {
    const map = new Map<string, { name: string; role: string }>();
    staffMembers.forEach((m) => {
      if (!m?.name) return;
      map.set(m.name.trim().toLowerCase(), {
        name: m.name.trim(),
        role: m.role || 'Staff',
      });
    });
    const shiftEntries = Object.values(
      geofenceConfig.employeeShifts ?? {}
    ) as EmployeeShiftConfig[];
    shiftEntries.forEach((s) => {
      if (!s?.userName) return;
      const k = s.userName.trim().toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          name: s.userName.trim(),
          role: s.userRole || 'Staff',
        });
      }
    });
    attendanceRecords.forEach((r) => {
      if (r.branch !== currentBranch || !r.userName) return;
      const k = r.userName.trim().toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          name: r.userName.trim(),
          role: r.userRole || 'Staff',
        });
      }
    });
    return map;
  }, [staffMembers, geofenceConfig.employeeShifts, attendanceRecords, currentBranch]);

  // Scope records to current branch (+ currentUserName if personal mode) and selected month
  const scopedMonthRecords = useMemo(() => {
    const targetLower = currentUserName?.trim().toLowerCase();
    return attendanceRecords.filter((r) => {
      if (r.branch !== currentBranch) return false;
      if (!r.date || !r.date.startsWith(monthYearKey)) return false;
      if (mode === 'personal' && targetLower) {
        return r.userName.trim().toLowerCase() === targetLower;
      }
      return true;
    });
  }, [attendanceRecords, currentBranch, monthYearKey, mode, currentUserName]);

  // Group records by YYYY-MM-DD -> array of DayEmployeeAttendance
  const dailyAttendanceByDate = useMemo(() => {
    const byDate = new Map<string, DayEmployeeAttendance[]>();
    const rawGrouped = new Map<string, Map<string, AttendanceRecord[]>>();

    scopedMonthRecords.forEach((rec) => {
      const empKey = rec.userName.trim().toLowerCase();
      if (!rawGrouped.has(rec.date)) rawGrouped.set(rec.date, new Map());
      const empMap = rawGrouped.get(rec.date)!;
      if (!empMap.has(empKey)) empMap.set(empKey, []);
      empMap.get(empKey)!.push(rec);
    });

    rawGrouped.forEach((empMap, dateStr) => {
      const targetDate = new Date(`${dateStr}T12:00:00`);
      const items: DayEmployeeAttendance[] = [];

      empMap.forEach((recs, empKey) => {
        const sorted = [...recs].sort(
          (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime()
        );
        const checkIn = sorted.find((r) => r.type === 'check_in') || null;
        const checkOut =
          [...sorted].reverse().find((r) => r.type === 'check_out') || null;
        const sample = checkIn || checkOut || sorted[0];
        const info = roleByLowerName.get(empKey);
        const userName = info?.name || sample.userName;
        const userRole = info?.role || sample.userRole || 'Staff';

        const shift = resolveEmployeeShift(
          geofenceConfig,
          userName,
          Number.isNaN(targetDate.getTime()) ? referenceNow : targetDate
        );

        const checkInDate = checkIn ? new Date(checkIn.recordedAt) : null;
        const validCheckInDate =
          checkInDate && !Number.isNaN(checkInDate.getTime()) ? checkInDate : null;

        const otDisabled = shift.isDayOff
          ? shift.dayOffOtRule === 'ignore' ||
            (shift.otCalculationMode === 'step' && shift.otStepMinutes <= 0)
          : shift.otCalculationMode === 'step' &&
            shift.otStepMinutes <= 0 &&
            !shift.isOvertimeSchedule;

        const itemCutoffHours = shift.staleCheckoutOtCutoffHours ?? cutoffHours;
        const missingState =
          checkIn && !checkOut
            ? evaluateMissingCheckoutState({
                dateStr,
                checkInDate: validCheckInDate,
                shift,
                now: referenceNow,
                cutoffHours: itemCutoffHours,
              })
            : null;
        const isStaleMissingOut = Boolean(missingState?.isStaleMissingCheckout);
        const minutesPastShiftEnd = missingState?.minutesPastShiftEnd ?? 0;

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
          } else if (
            checkIn &&
            !isStaleMissingOut &&
            (dateStr === todayStr ||
              (validCheckInDate !== null &&
                referenceNow.getTime() - validCheckInDate.getTime() < 24 * 3600000))
          ) {
            const otRes = calculateShiftOtBreakdown({
              checkOutDate: referenceNow,
              checkInDate: validCheckInDate,
              shift,
            });
            otMinutes = otRes.totalMinutes;
            otBreakdown = otRes.totalMinutes > 0 ? otRes.breakdown : undefined;
            otMultiplier = otRes.primaryMultiplier;
            if (otMinutes > 0) isLiveOt = true;
          }
        }

        const isLate = checkIn?.status === 'late';
        const isEarlyOut = checkOut?.status === 'early_out';
        const isOnTime = Boolean(checkIn && checkIn.status === 'on_time');

        items.push({
          dateStr,
          userName,
          userRole,
          shiftName: checkOut?.shiftName || checkIn?.shiftName || shift.shiftName,
          checkIn,
          checkOut,
          isLate,
          isEarlyOut,
          isOnTime,
          isStaleMissingOut,
          cutoffHoursUsed: itemCutoffHours,
          minutesPastShiftEnd,
          otMinutes,
          otMultiplier,
          otBreakdown,
          isLiveOt,
        });
      });

      // Sort within a day: Stale missing check-out / Late first -> Has OT -> On time -> alphabetical
      items.sort((a, b) => {
        const score = (x: DayEmployeeAttendance) =>
          x.isStaleMissingOut ? 4 : x.isLate ? 3 : x.otMinutes > 0 ? 2 : 1;
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return a.userName.localeCompare(b.userName, 'th');
      });

      byDate.set(dateStr, items);
    });

    return byDate;
  }, [scopedMonthRecords, roleByLowerName, geofenceConfig, referenceNow, todayStr]);

  // Build 7-column calendar cells
  const calendarDays = useMemo(() => {
    const year = selectedMonth.getFullYear();
    const month = selectedMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{
      dayNum: number;
      dateStr: string;
      isCurrentMonth: boolean;
      items: DayEmployeeAttendance[];
    }> = [];

    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push({ dayNum: 0, dateStr: '', isCurrentMonth: false, items: [] });
    }

    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = toLocalYMD(year, month, d);
      const rawItems = dailyAttendanceByDate.get(dateStr) || [];
      const items =
        monitorFilter === 'LATE'
          ? rawItems.filter((it) => it.isLate)
          : monitorFilter === 'HAS_OT'
            ? rawItems.filter((it) => it.otMinutes > 0)
            : rawItems;

      cells.push({
        dayNum: d,
        dateStr,
        isCurrentMonth: true,
        items,
      });
    }

    return cells;
  }, [selectedMonth, dailyAttendanceByDate, monitorFilter]);

  // Monthly aggregate totals (always computed on full month records for stable KPI strip)
  const monthlyStats = useMemo(() => {
    let onTimeCount = 0;
    let lateCount = 0;
    let totalDaysWithRecords = 0;
    const otItems: Array<{
      otMinutes: number;
      otMultiplier?: OtMultiplier;
      otBreakdown?: OtBreakdownMap;
    }> = [];

    dailyAttendanceByDate.forEach((items) => {
      if (items.length > 0) totalDaysWithRecords += 1;
      items.forEach((it) => {
        if (it.isLate) lateCount += 1;
        else if (it.isOnTime) onTimeCount += 1;
        if (it.otMinutes > 0) {
          otItems.push({
            otMinutes: it.otMinutes,
            otMultiplier: it.otMultiplier,
            otBreakdown: it.otBreakdown,
          });
        }
      });
    });

    const otSummary = summarizeOtByMultiplier(otItems);

    return {
      onTimeCount,
      lateCount,
      totalDaysWithRecords,
      otSummary,
    };
  }, [dailyAttendanceByDate]);

  // Team mode: per-employee monthly breakdown
  const teamMonthlyEmployees = useMemo(() => {
    if (mode !== 'team') return [] as MonthlyEmployeeSummary[];

    const map = new Map<string, MonthlyEmployeeSummary>();

    // Seed with non-ignored known branch staff so managers see everyone cleanly
    roleByLowerName.forEach((info, empKey) => {
      const shift = resolveEmployeeShift(geofenceConfig, info.name, selectedMonth);
      if (shift.ignored) return;
      map.set(empKey, {
        userName: info.name,
        userRole: info.role,
        shiftName: shift.shiftName,
        presentDays: 0,
        onTimeCount: 0,
        lateCount: 0,
        otMinutes: 0,
        otByMultiplier: { 1: 0, 1.5: 0, 2: 0, 3: 0 },
        notableDates: [],
      });
    });

    dailyAttendanceByDate.forEach((items) => {
      items.forEach((it) => {
        const empKey = it.userName.trim().toLowerCase();
        if (!map.has(empKey)) {
          map.set(empKey, {
            userName: it.userName,
            userRole: it.userRole,
            shiftName: it.shiftName,
            presentDays: 0,
            onTimeCount: 0,
            lateCount: 0,
            otMinutes: 0,
            otByMultiplier: { 1: 0, 1.5: 0, 2: 0, 3: 0 },
            notableDates: [],
          });
        }
        const entry = map.get(empKey)!;
        entry.presentDays += 1;
        if (it.isLate) entry.lateCount += 1;
        else if (it.isOnTime) entry.onTimeCount += 1;
        if (it.otMinutes > 0) {
          entry.otMinutes += it.otMinutes;
          const entries = getOrderedOtBreakdownEntries(it.otBreakdown);
          if (entries.length > 0) {
            entries.forEach((b) => {
              entry.otByMultiplier[b.multiplier] =
                (entry.otByMultiplier[b.multiplier] || 0) + b.minutes;
            });
          } else {
            entry.otByMultiplier[it.otMultiplier] =
              (entry.otByMultiplier[it.otMultiplier] || 0) + it.otMinutes;
          }
        }
        if (it.isLate || it.otMinutes > 0) {
          entry.notableDates.push({
            dateStr: it.dateStr,
            dayLabel: formatShortThaiDayMonth(it.dateStr),
            isLate: it.isLate,
            otMinutes: it.otMinutes,
          });
        }
      });
    });

    let list = Array.from(map.values());
    if (monitorFilter === 'LATE') {
      list = list.filter((e) => e.lateCount > 0);
    } else if (monitorFilter === 'HAS_OT') {
      list = list.filter((e) => e.otMinutes > 0);
    }

    list.forEach((e) => {
      e.notableDates.sort((a, b) => b.dateStr.localeCompare(a.dateStr));
    });

    return list.sort((a, b) => {
      if (monitorFilter === 'LATE' && a.lateCount !== b.lateCount) {
        return b.lateCount - a.lateCount;
      }
      if (monitorFilter === 'HAS_OT' && a.otMinutes !== b.otMinutes) {
        return b.otMinutes - a.otMinutes;
      }
      if (a.lateCount !== b.lateCount) return b.lateCount - a.lateCount;
      if (a.otMinutes !== b.otMinutes) return b.otMinutes - a.otMinutes;
      if (a.presentDays !== b.presentDays) return b.presentDays - a.presentDays;
      return a.userName.localeCompare(b.userName, 'th');
    });
  }, [mode, roleByLowerName, geofenceConfig, selectedMonth, dailyAttendanceByDate, monitorFilter]);

  // Personal mode: chronological day logs in selected month
  const personalMonthlyDays = useMemo(() => {
    if (mode !== 'personal') return [] as DayEmployeeAttendance[];
    const rows: DayEmployeeAttendance[] = [];
    dailyAttendanceByDate.forEach((items) => {
      items.forEach((it) => {
        if (monitorFilter === 'LATE' && !it.isLate) return;
        if (monitorFilter === 'HAS_OT' && it.otMinutes <= 0) return;
        rows.push(it);
      });
    });
    return rows.sort((a, b) => b.dateStr.localeCompare(a.dateStr));
  }, [mode, dailyAttendanceByDate, monitorFilter]);

  const selectedDayDetails = useMemo(() => {
    if (!selectedDateFilter) return null;
    const allItems = dailyAttendanceByDate.get(selectedDateFilter) || [];
    const items =
      monitorFilter === 'LATE'
        ? allItems.filter((it) => it.isLate)
        : monitorFilter === 'HAS_OT'
          ? allItems.filter((it) => it.otMinutes > 0)
          : allItems;
    return {
      dateStr: selectedDateFilter,
      items,
      totalCount: allItems.length,
    };
  }, [selectedDateFilter, dailyAttendanceByDate, monitorFilter]);

  const handleShiftMonth = (offset: number) => {
    setSelectedMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + offset, 1));
    setSelectedDateFilter(null);
  };

  const handleJumpToday = () => {
    setSelectedMonth(new Date(referenceNow.getFullYear(), referenceNow.getMonth(), 1));
    setSelectedDateFilter(todayStr);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6">
      {/* LEFT 7-COLUMNS: Standard Calendar & Attendance Grid (DESIGN_STANDARD.md §11) */}
      <div className="lg:col-span-7 bg-white rounded-2xl p-4 md:p-5 border border-[#D4E4E3] shadow-xs space-y-4">
        {/* Calendar Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarIcon size={16} className="text-[#5A8A88] shrink-0" />
            <h2 className="text-[13px] sm:text-[14px] font-bold text-slate-800 tracking-tight">
              Calendar & Attendance{' '}
              <span className="text-[11px] sm:text-[12px] text-slate-400 font-medium">
                {mode === 'team'
                  ? '(ปฏิทินติดตามเวลาและโอทีทีม)'
                  : '(ปฏิทินเวลาเข้างานและโอทีของคุณ)'}
              </span>
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isViewingCurrentMonth && (
              <button
                type="button"
                onClick={handleJumpToday}
                className="h-[32px] md:h-[28px] px-2.5 rounded-lg bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                วันนี้
              </button>
            )}
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] flex items-center justify-center rounded-lg hover:bg-[#E8F3F2] text-[#5A8A88] transition-colors cursor-pointer"
              title="เดือนก่อนหน้า"
              aria-label="เดือนก่อนหน้า"
            >
              <ChevronLeft size={15} />
            </button>

            <span className="text-[12px] sm:text-[13px] font-bold text-[#2D4A49] min-w-[115px] text-center tabular-nums">
              {monthYearLabel}
            </span>

            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              className="w-[36px] h-[36px] md:w-[30px] md:h-[30px] flex items-center justify-center rounded-lg hover:bg-[#E8F3F2] text-[#5A8A88] transition-colors cursor-pointer"
              title="เดือนถัดไป"
              aria-label="เดือนถัดไป"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        {/* 7-Column Calendar (horizontally scrollable on narrow mobile) */}
        <div className="overflow-x-auto scrollbar-thin pb-1">
          <div className="min-w-[440px] sm:min-w-0 space-y-1.5">
            {/* 7-Column Days of Week Header */}
            <div className="grid grid-cols-7 gap-1 text-center font-bold text-[10px] sm:text-[11px] text-slate-400 py-0.5">
              {WEEKDAY_HEADERS.map((label) => (
                <span key={label}>{label}</span>
              ))}
            </div>

            {/* 7-Column Monthly Grid */}
            <div className="grid grid-cols-7 gap-1.5">
          {calendarDays.map((cell, idx) => {
            if (!cell.isCurrentMonth) {
              return (
                <div
                  key={`blank-${idx}`}
                  className="min-h-[78px] rounded-xl bg-slate-50/50 border border-slate-100 p-1 opacity-30 select-none"
                />
              );
            }

            const hasLate = cell.items.some((it) => it.isLate);
            const hasStaleMissingOut = cell.items.some((it) => it.isStaleMissingOut);
            const hasWarning = hasLate || hasStaleMissingOut;
            const hasOnTime = cell.items.some((it) => it.isOnTime);
            const hasOt = cell.items.some((it) => it.otMinutes > 0);
            const isSelected = selectedDateFilter === cell.dateStr;
            const isToday = cell.dateStr === todayStr;

            const cellSurfaceClass = isSelected
              ? 'bg-[#2D4A49] text-white border-[#2D4A49] shadow-md ring-2 ring-[#5A8A88]/40'
              : hasWarning && (hasOnTime || hasOt)
                ? `bg-gradient-to-br from-amber-50 to-emerald-50 border-amber-300 text-slate-800 hover:brightness-95 ${
                    isToday ? 'ring-2 ring-[#5A8A88]' : ''
                  }`
                : hasWarning
                  ? `bg-amber-50/90 border-amber-300 text-amber-950 hover:bg-amber-100/75 ${
                      isToday ? 'ring-2 ring-[#5A8A88]' : ''
                    }`
                  : hasOnTime || hasOt
                    ? `bg-emerald-50/90 border-emerald-300 text-emerald-950 hover:bg-emerald-100/75 ${
                        isToday ? 'ring-2 ring-[#5A8A88]' : ''
                      }`
                    : isToday
                      ? 'bg-[#E8F3F2] border-[#5A8A88] text-[#2D4A49] font-bold'
                      : 'bg-white border-[#D4E4E3]/80 hover:bg-[#F4F9F8] text-slate-700';

            const badges: Array<{
              key: string;
              kind: 'late' | 'ot' | 'on_time';
              label: string;
              title: string;
            }> =
              mode === 'team'
                ? cell.items.map((it) => {
                    const firstName = it.userName.split(' ')[0];
                    if (it.isStaleMissingOut) {
                      return {
                        key: `${cell.dateStr}-${it.userName}`,
                        kind: 'late',
                        label: `⚠ ${firstName} ค้างออก`,
                        title: `${it.userName}: ค้างสแกนออก (หยุดนับ OT หลังเลิกกะ ${it.cutoffHoursUsed} ชม.)`,
                      };
                    }
                    if (it.isLate) {
                      return {
                        key: `${cell.dateStr}-${it.userName}`,
                        kind: 'late',
                        label:
                          it.otMinutes > 0
                            ? `⏳ ${firstName} +${formatCompactHours(it.otMinutes)}h`
                            : `⏳ ${firstName}`,
                        title: `${it.userName}: มาสาย (${it.checkIn?.timeDisplay || ''})${
                          it.otMinutes > 0 ? ` · OT +${formatOtHours(it.otMinutes)}` : ''
                        }`,
                      };
                    }
                    if (it.otMinutes > 0) {
                      const otText = formatOtBreakdownText(
                        it.otBreakdown,
                        it.otMultiplier,
                        it.otMinutes
                      );
                      return {
                        key: `${cell.dateStr}-${it.userName}`,
                        kind: 'ot',
                        label: `⏱ ${firstName} +${formatCompactHours(it.otMinutes)}h`,
                        title: `${it.userName}: ${otText}`,
                      };
                    }
                    return {
                      key: `${cell.dateStr}-${it.userName}`,
                      kind: 'on_time',
                      label: `✓ ${firstName}`,
                      title: `${it.userName}: เข้าตรงเวลา (${it.checkIn?.timeDisplay || ''})`,
                    };
                  })
                : cell.items.flatMap((it) => {
                    const arr: Array<{
                      key: string;
                      kind: 'late' | 'ot' | 'on_time';
                      label: string;
                      title: string;
                    }> = [];
                    if (it.checkIn) {
                      const hhmm = it.checkIn.timeDisplay.slice(0, 5);
                      arr.push({
                        key: `${cell.dateStr}-in`,
                        kind: it.isLate ? 'late' : 'on_time',
                        label: it.isLate ? `⏳ สาย ${hhmm}` : `✓ เข้า ${hhmm}`,
                        title: `เข้างาน ${it.checkIn.timeDisplay} (${getStatusLabelTH(
                          it.checkIn.status
                        )})`,
                      });
                    }
                    if (it.isStaleMissingOut) {
                      arr.push({
                        key: `${cell.dateStr}-stale`,
                        kind: 'late',
                        label: '⚠ ค้างสแกนออก',
                        title: `ลืมสแกนออกงาน — หยุดนับ OT แล้ว`,
                      });
                    } else if (it.otMinutes > 0) {
                      arr.push({
                        key: `${cell.dateStr}-ot`,
                        kind: 'ot',
                        label: `⏱ OT +${formatCompactHours(it.otMinutes)}h`,
                        title: formatOtBreakdownText(
                          it.otBreakdown,
                          it.otMultiplier,
                          it.otMinutes
                        ),
                      });
                    } else if (it.checkOut) {
                      const outHhmm = it.checkOut.timeDisplay.slice(0, 5);
                      arr.push({
                        key: `${cell.dateStr}-out`,
                        kind: it.isEarlyOut ? 'late' : 'on_time',
                        label: it.isEarlyOut ? `⚠ ออก ${outHhmm}` : `✓ ออก ${outHhmm}`,
                        title: `ออกงาน ${it.checkOut.timeDisplay} (${getStatusLabelTH(
                          it.checkOut.status
                        )})`,
                      });
                    }
                    return arr;
                  });

            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() =>
                  setSelectedDateFilter((prev) =>
                    prev === cell.dateStr ? null : cell.dateStr
                  )
                }
                className={`min-h-[78px] rounded-xl p-1.5 flex flex-col justify-between text-left transition-all border cursor-pointer relative overflow-hidden ${cellSurfaceClass}`}
              >
                <div className="flex items-center justify-between w-full gap-0.5">
                  <span
                    className={`text-[11px] font-bold leading-none tabular-nums ${
                      isSelected
                        ? 'text-white'
                        : isToday
                          ? 'text-[#5A8A88]'
                          : hasLate && !hasOnTime
                            ? 'text-amber-800'
                            : hasOnTime && !hasLate
                              ? 'text-emerald-800'
                              : 'text-slate-700'
                    }`}
                  >
                    {cell.dayNum}
                  </span>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {(hasLate || hasStaleMissingOut) && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-amber-300' : 'bg-amber-500'
                        }`}
                        title={
                          hasStaleMissingOut ? 'มีรายการมาสาย / ค้างสแกนออก' : 'มีรายการมาสาย'
                        }
                      />
                    )}
                    {hasOt && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-sky-300' : 'bg-sky-500'
                        }`}
                        title="มีชั่วโมงโอที (OT)"
                      />
                    )}
                    {hasOnTime && (
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                        }`}
                        title="มีรายการเข้างานตรงเวลา"
                      />
                    )}
                    {isToday && (
                      <span className="text-[9px] px-1 bg-[#5A8A88] text-white rounded font-semibold leading-tight">
                        วันนี้
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Event Stack (Max 2 rows + overflow counter) */}
                {badges.length > 0 && (
                  <div className="space-y-0.5 w-full mt-1">
                    {badges.slice(0, 2).map((badge) => (
                      <div
                        key={badge.key}
                        className={`text-[9px] px-1 py-0.5 rounded truncate font-semibold leading-tight tabular-nums ${
                          isSelected
                            ? badge.kind === 'ot'
                              ? 'bg-sky-400/30 text-sky-100'
                              : badge.kind === 'on_time'
                                ? 'bg-emerald-400/30 text-emerald-100'
                                : 'bg-amber-400/30 text-amber-100'
                            : badge.kind === 'ot'
                              ? 'bg-sky-100 text-sky-800 border border-sky-200/70'
                              : badge.kind === 'on_time'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200/70'
                                : 'bg-amber-100 text-amber-800 border border-amber-200/70'
                        }`}
                        title={badge.title}
                      >
                        <span className="truncate">{badge.label}</span>
                      </div>
                    ))}
                    {badges.length > 2 && (
                      <p
                        className={`text-[8px] font-bold leading-tight tabular-nums ${
                          isSelected
                            ? 'text-emerald-200'
                            : hasLate
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        +{badges.length - 2} รายการ
                      </p>
                    )}
                  </div>
                )}
              </button>
            );
          })}
            </div>
          </div>
        </div>

        {/* Calendar Status Legend */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 text-[10px] sm:text-[11px] text-[#6B8F8E]">
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded bg-emerald-100 border border-emerald-300 inline-block" />
            ตรงเวลา (On Time)
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded bg-amber-100 border border-amber-300 inline-block" />
            มาสาย (Late)
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded bg-sky-100 border border-sky-300 inline-block" />
            มีโอที (OT)
          </span>
          <span className="flex items-center gap-1.5 font-medium">
            <span className="w-2.5 h-2.5 rounded bg-[#E8F3F2] border border-[#5A8A88] inline-block" />
            วันนี้ (Today)
          </span>
        </div>

        {/* Selected Date Detail Drawer */}
        {selectedDayDetails && (
          <div className="p-3 bg-[#F8FCFC] border border-[#D4E4E3] rounded-xl space-y-2">
            <div className="flex items-center justify-between gap-2 border-b border-[#D4E4E3]/70 pb-2">
              <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                <CalendarIcon size={13} className="text-[#5A8A88] shrink-0" />
                <span>
                  รายละเอียดวันที่{' '}
                  {new Date(`${selectedDayDetails.dateStr}T12:00:00`).toLocaleDateString(
                    'th-TH',
                    {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    }
                  )}{' '}
                  <span className="text-[#5A8A88] font-semibold tabular-nums">
                    ({selectedDayDetails.dateStr})
                  </span>
                </span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedDateFilter(null)}
                className="text-[10px] text-rose-600 hover:underline cursor-pointer font-bold shrink-0 whitespace-nowrap"
              >
                ล้างตัวกรองวันที่
              </button>
            </div>

            {selectedDayDetails.items.length === 0 ? (
              <p className="text-[10px] md:text-[11px] text-slate-400 py-1 tabular-nums">
                {monitorFilter === 'ALL'
                  ? `ไม่มีบันทึกการสแกนเข้า-ออกงานในวันที่ ${selectedDayDetails.dateStr}`
                  : `ไม่พบรายการที่ตรงกับตัวกรองในวันที่ ${selectedDayDetails.dateStr} (ทั้งหมด ${selectedDayDetails.totalCount} รายการ)`}
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[260px] overflow-y-auto pr-1 scrollbar-thin">
                {selectedDayDetails.items.map((item) => {
                  const needsWarning =
                    item.isLate || item.isEarlyOut || item.isStaleMissingOut;
                  const selfieRec =
                    item.checkIn?.selfieUrl
                      ? item.checkIn
                      : item.checkOut?.selfieUrl
                        ? item.checkOut
                        : null;

                  return (
                    <div
                      key={`detail-${item.dateStr}-${item.userName}`}
                      className={`p-2.5 rounded-lg border text-[11px] md:text-[12px] space-y-1.5 ${
                        needsWarning
                          ? 'bg-amber-50/70 border-amber-200'
                          : 'bg-emerald-50/70 border-emerald-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-[#2D4A49] truncate">
                            {item.userName}
                          </span>
                          <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] bg-white px-1.5 py-0.5 rounded border border-[#D4E4E3] shrink-0 whitespace-nowrap">
                            {item.userRole}
                          </span>
                          <span className="text-[10px] md:text-[11px] text-slate-500 truncate">
                            · {item.shiftName}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {item.checkIn && (
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap shrink-0 ${
                                item.isLate
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                              }`}
                            >
                              {item.isLate ? '⏳ มาสาย' : '✓ ตรงเวลา'}
                            </span>
                          )}
                          {item.isStaleMissingOut && (
                            <span className="px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap shrink-0">
                              ⚠ ค้างสแกนออก (หยุดนับ OT)
                            </span>
                          )}
                          {item.otMinutes > 0 && (() => {
                            const otEntries = getOrderedOtBreakdownEntries(item.otBreakdown);
                            return otEntries.length > 1 ? (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold bg-sky-100 text-sky-800 border border-sky-300 whitespace-nowrap shrink-0 tabular-nums">
                                ⏱ OT รวม +{formatOtHours(item.otMinutes)}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold bg-sky-100 text-sky-800 border border-sky-300 whitespace-nowrap shrink-0 tabular-nums">
                                ⏱ {getOtTypeLabel(otEntries[0]?.multiplier ?? item.otMultiplier)} +{formatOtHours(item.otMinutes)}
                              </span>
                            );
                          })()}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] md:text-[11px] text-slate-600 tabular-nums">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            เข้า:{' '}
                            <strong className="text-[#2D4A49]">
                              {item.checkIn ? item.checkIn.timeDisplay : '—'}
                            </strong>
                          </span>
                          <span>
                            ออก:{' '}
                            <strong
                              className={
                                item.isStaleMissingOut ? 'text-amber-800' : 'text-[#2D4A49]'
                              }
                            >
                              {item.checkOut
                                ? item.checkOut.timeDisplay
                                : item.isStaleMissingOut
                                  ? 'ค้างสแกนออก (หยุดนับ OT)'
                                  : 'ยังไม่สแกนออก'}
                            </strong>
                          </span>
                          {item.otMinutes > 0 && (
                            <span className="text-sky-700 font-semibold">
                              {getOrderedOtBreakdownEntries(item.otBreakdown).length > 1
                                ? formatOtBreakdownText(item.otBreakdown, item.otMultiplier, item.otMinutes)
                                : `OT ${formatOtDuration(item.otMinutes)}`}
                              {item.isLiveOt ? ' (สะสมขณะนี้)' : ''}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.checkOut?.adminBypassCheckout && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-semibold whitespace-nowrap">
                              Admin Check-out โดย {item.checkOut.correctedBy || 'Admin'}
                            </span>
                          )}
                          {(item.checkIn?.correctedBy ||
                            (item.checkOut?.correctedBy && !item.checkOut?.adminBypassCheckout)) && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-semibold whitespace-nowrap">
                              แก้เวลาโดย {item.checkIn?.correctedBy || item.checkOut?.correctedBy}
                            </span>
                          )}
                          {canAdminCheckout && onOpenAdminCheckout && item.checkIn && !item.checkOut && (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenAdminCheckout({
                                  userName: item.userName,
                                  userRole: item.userRole,
                                  dateStr: item.dateStr,
                                  checkIn: item.checkIn!,
                                })
                              }
                              className="h-[32px] md:h-[28px] px-2.5 rounded-[7px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                            >
                              <LogOut size={11} />
                              <span>Check-out แทน</span>
                            </button>
                          )}
                          {selfieRec && onPreviewSelfie && (
                            <button
                              type="button"
                              onClick={() => onPreviewSelfie(selfieRec)}
                              className="h-[32px] md:h-[28px] px-2 rounded bg-white hover:bg-[#E8F3F2] text-[#2D4A49] border border-[#D4E4E3] text-[10px] md:text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Camera size={10} />
                              <span>ดูรูป</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* RIGHT 5-COLUMNS: Monthly Monitor Panel (Punctuality + Late + OT Breakdown) */}
      <div className="lg:col-span-5 bg-white rounded-2xl p-4 md:p-5 border border-[#D4E4E3] shadow-xs space-y-4 flex flex-col">
        <div className="space-y-3">
          {/* Panel Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div className="flex items-center gap-2 min-w-0">
              {mode === 'team' ? (
                <Users size={15} className="text-[#5A8A88] shrink-0" />
              ) : (
                <Clock size={15} className="text-[#5A8A88] shrink-0" />
              )}
              <h2 className="text-[13px] sm:text-[14px] font-bold text-slate-800 tracking-tight truncate">
                {mode === 'team' ? 'สรุปรายบุคคลประจำเดือน' : 'สรุปเวลาของคุณประจำเดือน'}{' '}
                <span className="text-[11px] text-slate-400 font-medium tabular-nums">
                  ({monthYearLabel})
                </span>
              </h2>
            </div>

            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8F3F2] text-[#5A8A88] shrink-0 tabular-nums whitespace-nowrap">
              {mode === 'team'
                ? `${teamMonthlyEmployees.length} คน`
                : `${personalMonthlyDays.length} วัน`}
            </span>
          </div>

          {/* 3-Column Monthly Aggregate Strip */}
          <div className="grid grid-cols-3 divide-x divide-[#E8F3F2] bg-[#F8FCFC] border border-[#D4E4E3]/80 rounded-xl py-2.5 px-1 text-center">
            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-[#6B8F8E]">
                <CheckCircle2 size={11} className="text-emerald-600 shrink-0" />
                <span>ตรงเวลา</span>
              </div>
              <p className="text-base sm:text-lg font-extrabold text-emerald-700 tabular-nums mt-0.5">
                {monthlyStats.onTimeCount}
              </p>
              <span className="text-[10px] text-slate-400">
                {mode === 'team' ? 'ครั้ง' : 'วัน'}
              </span>
            </div>

            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-[#6B8F8E]">
                <AlertTriangle
                  size={11}
                  className={
                    monthlyStats.lateCount > 0 ? 'text-amber-600 shrink-0' : 'text-slate-400 shrink-0'
                  }
                />
                <span>มาสาย</span>
              </div>
              <p
                className={`text-base sm:text-lg font-extrabold tabular-nums mt-0.5 ${
                  monthlyStats.lateCount > 0 ? 'text-amber-700' : 'text-slate-500'
                }`}
              >
                {monthlyStats.lateCount}
              </p>
              <span className="text-[10px] text-slate-400">
                {mode === 'team' ? 'ครั้ง' : 'วัน'}
              </span>
            </div>

            <div className="px-2">
              <div className="flex items-center justify-center gap-1 text-[10px] font-semibold text-[#6B8F8E]">
                <Timer size={11} className="text-sky-600 shrink-0" />
                <span>OT รวม</span>
              </div>
              <p className="text-base sm:text-lg font-extrabold text-sky-700 tabular-nums mt-0.5">
                +{monthlyStats.otSummary.totalHours.toFixed(2)}
              </p>
              <span className="text-[10px] text-slate-400">ชม.</span>
            </div>
          </div>

          {/* OT Multiplier Breakdown Sub-strip (shown when OT > 0) */}
          {monthlyStats.otSummary.totalMinutes > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums">
              <span className="text-[#6B8F8E] font-semibold">แยกตามเรท OT:</span>
              {monthlyStats.otSummary.orderedTypes
                .filter((b) => b.minutes > 0)
                .map((b) => (
                  <span
                    key={b.multiplier}
                    className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 border border-sky-200 font-semibold whitespace-nowrap"
                  >
                    {b.label}: {b.hours.toFixed(2)} ชม.
                  </span>
                ))}
            </div>
          )}

          {/* Filter Tabs */}
          <div className="bg-[#F0F5F4] p-1 rounded-xl border border-[#D4E4E3] flex items-center gap-1">
            {(
              [
                { value: 'ALL', label: 'ทั้งหมด' },
                { value: 'LATE', label: 'มาสาย' },
                { value: 'HAS_OT', label: 'มีโอที (OT)' },
              ] as Array<{ value: CalendarMonitorFilter; label: string }>
            ).map((tab) => {
              const active = monitorFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setMonitorFilter(tab.value)}
                  className={`flex-1 min-h-[34px] md:min-h-0 py-1.5 px-2.5 rounded-lg text-[10px] md:text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#2D4A49] text-white shadow-2xs'
                      : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-white/60'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Monitor Body */}
        <div className="flex-1 max-h-[390px] overflow-y-auto pr-1 space-y-2 scrollbar-thin">
          {mode === 'team' ? (
            teamMonthlyEmployees.length === 0 ? (
              <div className="py-10 text-center text-[10px] md:text-[11px] text-slate-400">
                ไม่พบพนักงานที่ตรงกับเงื่อนไขในเดือน {monthYearLabel}
              </div>
            ) : (
              teamMonthlyEmployees.map((emp) => (
                <div
                  key={emp.userName}
                  className="p-2.5 rounded-xl border border-[#D4E4E3]/80 bg-[#F8FCFC]/75 hover:bg-[#F0F7F6] transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-bold flex items-center justify-center uppercase shrink-0">
                        {emp.userName.slice(0, 1)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] truncate">
                          {emp.userName}
                        </p>
                        <p className="text-[10px] md:text-[11px] text-[#6B8F8E] truncate">
                          {emp.userRole} · {emp.shiftName}
                        </p>
                      </div>
                    </div>

                    <span className="text-[10px] md:text-[11px] font-semibold text-[#6B8F8E] tabular-nums whitespace-nowrap shrink-0">
                      มาทำงาน {emp.presentDays} วัน
                    </span>
                  </div>

                  {/* Punctuality & OT Summary Badges */}
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] tabular-nums">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold whitespace-nowrap">
                      ตรงเวลา {emp.onTimeCount} วัน
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border font-semibold whitespace-nowrap ${
                        emp.lateCount > 0
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-50 text-slate-400 border-slate-200'
                      }`}
                    >
                      มาสาย {emp.lateCount} วัน
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md border font-semibold whitespace-nowrap ${
                        emp.otMinutes > 0
                          ? 'bg-sky-50 text-sky-800 border-sky-200'
                          : 'bg-slate-50 text-slate-400 border-slate-200'
                      }`}
                    >
                      OT {emp.otMinutes > 0 ? `+${formatOtHours(emp.otMinutes)}` : '0.00 ชม.'}
                    </span>
                    {emp.otMinutes > 0 &&
                      getOrderedOtBreakdownEntries(emp.otByMultiplier).map((tier) => (
                        <span
                          key={tier.multiplier}
                          className="px-1.5 py-0.5 rounded-md bg-white text-sky-800 border border-sky-200 font-semibold whitespace-nowrap"
                        >
                          {tier.label} {formatOtHours(tier.minutes)}
                        </span>
                      ))}
                  </div>

                  {/* Clickable Recent Late / OT Dates */}
                  {emp.notableDates.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-[#E8F3F2]">
                      <span className="text-[10px] text-[#6B8F8E] mr-0.5">วันที่พบ:</span>
                      {emp.notableDates.slice(0, 4).map((nd) => (
                        <button
                          key={`${emp.userName}-${nd.dateStr}`}
                          type="button"
                          onClick={() => setSelectedDateFilter(nd.dateStr)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border cursor-pointer transition-colors tabular-nums whitespace-nowrap ${
                            selectedDateFilter === nd.dateStr
                              ? 'bg-[#2D4A49] text-white border-[#2D4A49]'
                              : nd.isLate
                                ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border-sky-200'
                          }`}
                          title="คลิกเพื่อดูรายละเอียดวันดังกล่าวบนปฏิทิน"
                        >
                          {nd.dayLabel}
                          {nd.isLate ? ' (สาย)' : ''}
                          {nd.otMinutes > 0 ? ` (+${formatCompactHours(nd.otMinutes)}h)` : ''}
                        </button>
                      ))}
                      {emp.notableDates.length > 4 && (
                        <span className="text-[10px] text-[#6B8F8E] font-semibold tabular-nums">
                          +{emp.notableDates.length - 4} วัน
                        </span>
                      )}
                    </div>
                  )}
                </div>
              ))
            )
          ) : personalMonthlyDays.length === 0 ? (
            <div className="py-10 text-center text-[10px] md:text-[11px] text-slate-400">
              ไม่มีรายการสแกนเวลาในเดือน {monthYearLabel}
            </div>
          ) : (
            personalMonthlyDays.map((day) => {
              const isSelected = selectedDateFilter === day.dateStr;
              const dt = new Date(`${day.dateStr}T12:00:00`);
              const dateLabel = Number.isNaN(dt.getTime())
                ? day.dateStr
                : dt.toLocaleDateString('th-TH', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  });

              return (
                <button
                  key={`my-day-${day.dateStr}`}
                  type="button"
                  onClick={() =>
                    setSelectedDateFilter((prev) =>
                      prev === day.dateStr ? null : day.dateStr
                    )
                  }
                  className={`w-full text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                    isSelected
                      ? 'bg-[#E8F3F2] border-[#5A8A88] shadow-2xs'
                      : 'bg-[#F8FCFC]/80 border-[#D4E4E3]/80 hover:bg-[#F0F7F6]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] tabular-nums">
                      {dateLabel}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {day.checkIn && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold whitespace-nowrap ${
                            day.isLate
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          }`}
                        >
                          {day.isLate ? 'มาสาย' : 'ตรงเวลา'}
                        </span>
                      )}
                      {day.otMinutes > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[9.5px] md:text-[10.5px] font-bold bg-sky-100 text-sky-800 border border-sky-200 tabular-nums whitespace-nowrap">
                          OT +{formatOtHours(day.otMinutes)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                    <span>
                      เข้า:{' '}
                      <strong className="text-[#2D4A49]">
                        {day.checkIn ? day.checkIn.timeDisplay.slice(0, 5) : '—'}
                      </strong>{' '}
                      · ออก:{' '}
                      <strong className="text-[#2D4A49]">
                        {day.checkOut ? day.checkOut.timeDisplay.slice(0, 5) : 'ยังไม่สแกนออก'}
                      </strong>
                    </span>
                    {day.otMinutes > 0 && (
                      <span className="text-sky-700 font-semibold">
                        {getOrderedOtBreakdownEntries(day.otBreakdown).length > 1
                          ? formatOtBreakdownText(day.otBreakdown, day.otMultiplier, day.otMinutes)
                          : getOtTypeLabel(day.otMultiplier)}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

export default AttendanceCalendar;
