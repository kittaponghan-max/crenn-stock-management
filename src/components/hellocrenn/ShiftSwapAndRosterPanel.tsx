import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  CalendarDays,
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  Send,
  Users,
  UserCheck,
  ShieldCheck,
  Ban,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import {
  AttendanceRecord,
  BranchGeofenceConfig,
  ShiftSwapRequest,
  ShiftSwapType,
} from '../../types/hellocrenn';
import {
  ApprovedLeaveSpan,
  cancelShiftSwapRequest,
  fetchApprovedLeaveRangesForBranch,
  fetchShiftSwapRequests,
  respondPeerShiftSwap,
  reviewManagerShiftSwap,
  submitShiftSwapRequest,
} from '../../utils/attendanceSecurity';
import {
  DAY_OF_WEEK_LIST,
  resolveEmployeeShift,
} from '../../utils/gpsUtils';
import {
  PageHeaderBanner,
  ExportButton,
  exportRowsToXlsx,
  SaveButton,
  STANDARD_NATIVE_SELECT_CLASS,
  toLocalDateStr,
  formatThaiNumericDate,
} from '../ui';

interface BranchStaffOption {
  name: string;
  role: string;
}

interface ShiftSwapAndRosterPanelProps {
  currentUser: {
    name: string;
    role: string;
    branch: string;
  };
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  canApproveRequests: boolean;
  isReadOnly?: boolean;
  onShiftOverridesUpdated: (
    nextConfig: BranchGeofenceConfig,
    nextRecords: AttendanceRecord[]
  ) => void;
  onPendingSwapCountChange?: (count: number) => void;
}

type PanelSubTab = 'roster' | 'swaps';
type RequestFilter = 'pending' | 'my_peer' | 'manager_queue' | 'all';

const parseYmdLocal = (ymd: string): Date => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0, 0);
};

const getMondayOfWeek = (baseDate: Date): Date => {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0, 0);
  const jsDay = d.getDay(); // 0 = Sun, 1 = Mon...
  const diffToMon = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diffToMon);
  return d;
};

const addDaysLocal = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const THAI_SHORT_MONTHS = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

const formatThaiShortDate = (date: Date): string => {
  return `${date.getDate()} ${THAI_SHORT_MONTHS[date.getMonth()]}`;
};

const formatThaiDateTime = (iso?: string): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${formatThaiNumericDate(toLocalDateStr(d))} ${d.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  })} น.`;
};

const STATUS_META: Record<
  ShiftSwapRequest['status'],
  { label: string; textClass: string; borderClass: string }
> = {
  pending_peer: {
    label: 'ขั้น 1/2 · รอคู่แลกยืนยัน',
    textClass: 'text-amber-700 bg-amber-50',
    borderClass: 'border-amber-200',
  },
  pending_manager: {
    label: 'ขั้น 2/2 · รอผู้จัดการอนุมัติ',
    textClass: 'text-sky-700 bg-sky-50',
    borderClass: 'border-sky-200',
  },
  approved: {
    label: 'อนุมัติแล้ว',
    textClass: 'text-emerald-700 bg-emerald-50',
    borderClass: 'border-emerald-200',
  },
  rejected: {
    label: 'ไม่อนุมัติ / ปฏิเสธ',
    textClass: 'text-rose-700 bg-rose-50',
    borderClass: 'border-rose-200',
  },
  cancelled: {
    label: 'ยกเลิกคำขอ',
    textClass: 'text-slate-600 bg-slate-100',
    borderClass: 'border-slate-200',
  },
};

export const ShiftSwapAndRosterPanel: React.FC<ShiftSwapAndRosterPanelProps> = ({
  currentUser,
  geofenceConfig,
  attendanceRecords,
  canApproveRequests,
  isReadOnly = false,
  onShiftOverridesUpdated,
  onPendingSwapCountChange,
}) => {
  const [subTab, setSubTab] = useState<PanelSubTab>('roster');
  const [weekStart, setWeekStart] = useState<Date>(() => getMondayOfWeek(new Date()));
  const [staffList, setStaffList] = useState<BranchStaffOption[]>([]);
  const [swapRequests, setSwapRequests] = useState<ShiftSwapRequest[]>([]);
  const [leaveSpans, setLeaveSpans] = useState<ApprovedLeaveSpan[]>([]);
  const [loading, setLoading] = useState(true);

  // Roster filters
  const [rosterSearch, setRosterSearch] = useState('');
  const [rosterRoleFilter, setRosterRoleFilter] = useState('ALL');

  // Swap form state
  const [swapType, setSwapType] = useState<ShiftSwapType>('peer_swap');
  const [requesterOffDate, setRequesterOffDate] = useState<string>(() => toLocalDateStr(new Date()));
  const [requesterWorkDate, setRequesterWorkDate] = useState<string>(() =>
    toLocalDateStr(addDaysLocal(new Date(), 1))
  );
  const [peerName, setPeerName] = useState<string>('');
  const [requesterTargetShiftId, setRequesterTargetShiftId] = useState<string>('');
  const [swapReason, setSwapReason] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Request list filters & action notes
  const [reqFilter, setReqFilter] = useState<RequestFilter>('pending');
  const [reqSearch, setReqSearch] = useState('');
  const [actionNotes, setActionNotes] = useState<Record<string, string>>({});
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const weekDates = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysLocal(weekStart, i)),
    [weekStart]
  );
  const weekStartYmd = toLocalDateStr(weekDates[0]);
  const weekEndYmd = toLocalDateStr(weekDates[6]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const branch = currentUser.branch;
      // Compute a wide leave range covering current week + selected form dates
      const rangeStart = weekStartYmd < requesterOffDate ? weekStartYmd : requesterOffDate;
      const rangeEnd = weekEndYmd > requesterWorkDate ? weekEndYmd : requesterWorkDate;

      const [swaps, leaves] = await Promise.all([
        fetchShiftSwapRequests(branch),
        fetchApprovedLeaveRangesForBranch(branch, rangeStart, rangeEnd),
      ]);

      // Load branch staff from Supabase app_users + localStorage + geofenceConfig.employeeShifts
      const staffMap = new Map<string, BranchStaffOption>();
      const register = (name?: string, role?: string) => {
        if (!name || !name.trim()) return;
        const clean = name.trim();
        const k = clean.toLowerCase();
        if (!staffMap.has(k)) {
          staffMap.set(k, { name: clean, role: (role || 'Staff').trim() });
        }
      };

      if (supabase) {
        try {
          const { data } = await supabase
            .from('app_users')
            .select('name, role, branch')
            .eq('branch', branch);
          if (Array.isArray(data)) {
            data.forEach((u: any) => register(u.name, u.role));
          }
        } catch {}
      }

      if (typeof window !== 'undefined') {
        [`cafe-app-users-${branch}`, 'cafe-app-users', 'app_users'].forEach((sk) => {
          try {
            const raw = localStorage.getItem(sk);
            if (!raw) return;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              parsed
                .filter((u: any) => !u.branch || u.branch === branch)
                .forEach((u: any) => register(u.name, u.role));
            }
          } catch {}
        });
      }

      (
        Object.values(geofenceConfig.employeeShifts || {}) as Array<{
          userName?: string;
          userRole?: string;
        }>
      ).forEach((emp) => {
        register(emp.userName, emp.userRole);
      });
      register(currentUser.name, currentUser.role);

      const sortedStaff = Array.from(staffMap.values()).sort((a, b) =>
        a.name.localeCompare(b.name, 'th')
      );

      setStaffList(sortedStaff);
      setSwapRequests(swaps);
      setLeaveSpans(leaves);
    } finally {
      setLoading(false);
    }
  }, [
    currentUser.branch,
    currentUser.name,
    currentUser.role,
    geofenceConfig.employeeShifts,
    weekStartYmd,
    weekEndYmd,
    requesterOffDate,
    requesterWorkDate,
  ]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Count actionable pending items for current user / manager badge
  const currentUserLower = currentUser.name.trim().toLowerCase();
  const myPendingPeerRequests = useMemo(
    () =>
      swapRequests.filter(
        (r) =>
          r.status === 'pending_peer' &&
          r.peerName?.trim().toLowerCase() === currentUserLower
      ),
    [swapRequests, currentUserLower]
  );

  const pendingManagerRequests = useMemo(
    () => swapRequests.filter((r) => r.status === 'pending_manager'),
    [swapRequests]
  );

  useEffect(() => {
    if (!onPendingSwapCountChange) return;
    const count = canApproveRequests
      ? new Set([
          ...myPendingPeerRequests.map((r) => r.id),
          ...pendingManagerRequests.map((r) => r.id),
        ]).size
      : myPendingPeerRequests.length;
    onPendingSwapCountChange(count);
  }, [canApproveRequests, myPendingPeerRequests, pendingManagerRequests, onPendingSwapCountChange]);

  const leaveMapByUserDate = useMemo(() => {
    const map = new Map<string, ApprovedLeaveSpan>();
    leaveSpans.forEach((span) => {
      const userLower = span.userName.trim().toLowerCase();
      // Expand dates within weekDates + form dates
      const start = parseYmdLocal(span.fromDate);
      const end = parseYmdLocal(span.toDate);
      let cursor = new Date(start);
      let guard = 0;
      while (cursor.getTime() <= end.getTime() && guard < 60) {
        map.set(`${userLower}|${toLocalDateStr(cursor)}`, span);
        cursor = addDaysLocal(cursor, 1);
        guard++;
      }
    });
    return map;
  }, [leaveSpans]);

  const pendingSwapTouchMap = useMemo(() => {
    const map = new Map<string, ShiftSwapRequest>();
    swapRequests
      .filter((r) => r.status === 'pending_peer' || r.status === 'pending_manager')
      .forEach((r) => {
        const reqKey = r.requesterName.trim().toLowerCase();
        map.set(`${reqKey}|${r.requesterOffDate}`, r);
        map.set(`${reqKey}|${r.requesterWorkDate}`, r);
        if (r.peerName) {
          const peerKey = r.peerName.trim().toLowerCase();
          map.set(`${peerKey}|${r.requesterOffDate}`, r);
          map.set(`${peerKey}|${r.requesterWorkDate}`, r);
        }
      });
    return map;
  }, [swapRequests]);

  const roleOptions = useMemo(() => {
    const set = new Set<string>();
    staffList.forEach((s) => {
      if (s.role) set.add(s.role);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [staffList]);

  const filteredStaff = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return staffList.filter((emp) => {
      if (rosterRoleFilter !== 'ALL' && emp.role !== rosterRoleFilter) return false;
      if (!q) return true;
      return (
        emp.name.toLowerCase().includes(q) ||
        emp.role.toLowerCase().includes(q)
      );
    });
  }, [staffList, rosterSearch, rosterRoleFilter]);

  const peerCandidates = useMemo(
    () =>
      staffList.filter((emp) => {
        if (emp.name.trim().toLowerCase() === currentUserLower) return false;
        const shift = resolveEmployeeShift(geofenceConfig, emp.name, new Date());
        return !shift.ignored;
      }),
    [staffList, currentUserLower, geofenceConfig]
  );

  useEffect(() => {
    if (!peerName && peerCandidates.length > 0) {
      const sameRole = peerCandidates.find(
        (c) => c.role.toLowerCase() === currentUser.role.toLowerCase()
      );
      setPeerName((sameRole || peerCandidates[0]).name);
    }
  }, [peerName, peerCandidates, currentUser.role]);

  // Daily coverage counts for the selected week
  const dailyCoverage = useMemo(() => {
    return weekDates.map((d) => {
      const ymd = toLocalDateStr(d);
      let working = 0;
      let offOrLeave = 0;
      staffList.forEach((emp) => {
        const shift = resolveEmployeeShift(geofenceConfig, emp.name, d);
        if (shift.ignored) return;
        const leave = leaveMapByUserDate.get(`${emp.name.trim().toLowerCase()}|${ymd}`);
        if (leave || shift.isDayOff) {
          offOrLeave++;
        } else {
          working++;
        }
      });
      return { ymd, working, offOrLeave };
    });
  }, [weekDates, staffList, geofenceConfig, leaveMapByUserDate]);

  // Live preview of requester & peer schedules for the chosen dates
  const selectedPeerObj = useMemo(
    () => staffList.find((s) => s.name === peerName),
    [staffList, peerName]
  );

  const formSchedulePreview = useMemo(() => {
    const offDateObj = requesterOffDate ? parseYmdLocal(requesterOffDate) : null;
    const workDateObj = requesterWorkDate ? parseYmdLocal(requesterWorkDate) : null;

    const inspectUserDate = (userName: string, dateObj: Date | null, ymd: string) => {
      if (!userName || !dateObj || !ymd) return null;
      const shift = resolveEmployeeShift(geofenceConfig, userName, dateObj);
      const leave = leaveMapByUserDate.get(`${userName.trim().toLowerCase()}|${ymd}`);
      return { shift, leave };
    };

    return {
      reqOnOffDate: inspectUserDate(currentUser.name, offDateObj, requesterOffDate),
      reqOnWorkDate: inspectUserDate(currentUser.name, workDateObj, requesterWorkDate),
      peerOnOffDate:
        swapType === 'peer_swap' && peerName
          ? inspectUserDate(peerName, offDateObj, requesterOffDate)
          : null,
      peerOnWorkDate:
        swapType === 'peer_swap' && peerName
          ? inspectUserDate(peerName, workDateObj, requesterWorkDate)
          : null,
    };
  }, [
    currentUser.name,
    geofenceConfig,
    leaveMapByUserDate,
    peerName,
    requesterOffDate,
    requesterWorkDate,
    swapType,
  ]);

  const handleQuickCellClick = (empName: string, ymd: string, isDayOff: boolean) => {
    if (isReadOnly) return;
    if (empName.trim().toLowerCase() !== currentUserLower) return;
    if (isDayOff) {
      setRequesterWorkDate(ymd);
    } else {
      setRequesterOffDate(ymd);
    }
    setFormFeedback(null);
    setSubTab('swaps');
  };

  const handleSubmitSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    setFormFeedback(null);

    if (!requesterOffDate || !requesterWorkDate) {
      setFormFeedback({ type: 'error', message: 'กรุณาระบุวันที่ขอหยุดและวันที่มาทำแทนให้ครบถ้วน' });
      return;
    }
    if (requesterOffDate === requesterWorkDate && swapType === 'self_reschedule') {
      setFormFeedback({
        type: 'error',
        message: 'การเลื่อนวันหยุดต้องเลือกวันที่ขอหยุดและวันที่มาทำงานชดเชยเป็นคนละวันกัน',
      });
      return;
    }
    if (swapType === 'peer_swap' && !peerName.trim()) {
      setFormFeedback({ type: 'error', message: 'กรุณาเลือกเพื่อนร่วมงานคู่แลกเวร' });
      return;
    }
    if (!swapReason.trim()) {
      setFormFeedback({ type: 'error', message: 'กรุณาระบุเหตุผลการขอแลกเวร / สลับวันหยุด' });
      return;
    }
    if (formSchedulePreview.reqOnOffDate?.leave || formSchedulePreview.reqOnWorkDate?.leave) {
      setFormFeedback({
        type: 'error',
        message: 'ไม่สามารถยื่นแลกเวรในวันที่คุณมีวันลาที่อนุมัติแล้วได้',
      });
      return;
    }
    if (
      swapType === 'peer_swap' &&
      (formSchedulePreview.peerOnOffDate?.leave || formSchedulePreview.peerOnWorkDate?.leave)
    ) {
      setFormFeedback({
        type: 'error',
        message: `${peerName} มีวันลาที่อนุมัติแล้วในวันที่เลือก กรุณาเลือกวันหรือคู่แลกอื่น`,
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await submitShiftSwapRequest({
        branch: currentUser.branch,
        swapType,
        requesterName: currentUser.name,
        requesterRole: currentUser.role,
        requesterOffDate,
        requesterWorkDate,
        peerName: swapType === 'peer_swap' ? peerName : undefined,
        peerRole: swapType === 'peer_swap' ? selectedPeerObj?.role : undefined,
        requesterTargetShiftId: requesterTargetShiftId || undefined,
        reason: swapReason,
      });
      setSwapRequests(res.requests);
      setSwapReason('');
      setReqFilter('pending');
      setFormFeedback({
        type: 'success',
        message:
          swapType === 'peer_swap'
            ? `ส่งคำขอแลกเวรถึง ${peerName} เรียบร้อยแล้ว (ขั้นที่ 1/2: รอเพื่อนยืนยันก่อนส่งให้ผู้จัดการอนุมัติ)`
            : 'ส่งคำขอเลื่อนวันหยุดเรียบร้อยแล้ว (รอผู้จัดการสาขาอนุมัติ)',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePeerRespond = async (requestId: string, decision: 'accepted' | 'declined') => {
    if (isReadOnly) return;
    setProcessingId(requestId);
    setActionFeedback(null);
    try {
      const next = await respondPeerShiftSwap({
        branch: currentUser.branch,
        requestId,
        decision,
        actorName: currentUser.name,
        actorRole: currentUser.role,
        note: actionNotes[requestId],
      });
      setSwapRequests(next);
      setActionFeedback({
        type: 'success',
        message:
          decision === 'accepted'
            ? 'ยืนยันรับแลกเวรแล้ว คำขอถูกส่งต่อไปยังผู้จัดการสาขาเพื่ออนุมัติขั้นสุดท้าย'
            : 'บันทึกการปฏิเสธคำขอแลกเวรเรียบร้อยแล้ว',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleManagerReview = async (
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => {
    if (isReadOnly || !canApproveRequests) return;
    setProcessingId(requestId);
    setActionFeedback(null);
    try {
      const res = await reviewManagerShiftSwap({
        branch: currentUser.branch,
        requestId,
        decision,
        reviewerName: currentUser.name,
        reviewerRole: currentUser.role,
        reviewNote: actionNotes[requestId],
        geofenceConfig,
        attendanceRecords,
      });
      setSwapRequests(res.requests);
      onShiftOverridesUpdated(res.nextConfig, res.nextRecords);
      setActionFeedback({
        type: 'success',
        message:
          decision === 'approved'
            ? 'อนุมัติสลับเวรเรียบร้อยแล้ว ตารางเวรรายวัน การคำนวณ OT และการแจ้งเตือนอัปเดตทันที'
            : 'ปฏิเสธคำขอแลกเวรเรียบร้อยแล้ว',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    if (isReadOnly) return;
    setProcessingId(requestId);
    setActionFeedback(null);
    try {
      const next = await cancelShiftSwapRequest({
        branch: currentUser.branch,
        requestId,
        actorName: currentUser.name,
        actorRole: currentUser.role,
      });
      setSwapRequests(next);
      setActionFeedback({ type: 'success', message: 'ยกเลิกคำขอแลกเวรเรียบร้อยแล้ว' });
    } finally {
      setProcessingId(null);
    }
  };

  const filteredRequests = useMemo(() => {
    const q = reqSearch.trim().toLowerCase();
    return swapRequests.filter((r) => {
      if (reqFilter === 'pending') {
        if (r.status !== 'pending_peer' && r.status !== 'pending_manager') return false;
      } else if (reqFilter === 'my_peer') {
        if (
          r.status !== 'pending_peer' ||
          r.peerName?.trim().toLowerCase() !== currentUserLower
        ) {
          return false;
        }
      } else if (reqFilter === 'manager_queue') {
        if (r.status !== 'pending_manager' && r.status !== 'pending_peer') return false;
      }
      if (!q) return true;
      return (
        r.requesterName.toLowerCase().includes(q) ||
        (r.peerName || '').toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.requesterOffDate.includes(q) ||
        r.requesterWorkDate.includes(q)
      );
    });
  }, [swapRequests, reqFilter, reqSearch, currentUserLower]);

  const handleExportRosterExcel = () => {
    const rows: Record<string, string | number | boolean | null | undefined>[] = filteredStaff.map(
      (emp) => {
        const row: Record<string, string | number | boolean | null | undefined> = {
          พนักงาน: emp.name,
          ตำแหน่ง: emp.role,
        };
        weekDates.forEach((d, i) => {
          const colKey = `${DAY_OF_WEEK_LIST[i].shortLabel} ${formatThaiShortDate(d)}`;
          const ymd = toLocalDateStr(d);
          const leave = leaveMapByUserDate.get(`${emp.name.trim().toLowerCase()}|${ymd}`);
          if (leave) {
            row[colKey] = `ลางาน (${leave.leaveType || 'อนุมัติแล้ว'})`;
            return;
          }
          const shift = resolveEmployeeShift(geofenceConfig, emp.name, d);
          if (shift.ignored) {
            row[colKey] = 'Ignore';
          } else if (shift.isSwapOverride && shift.isDayOff) {
            row[colKey] = `หยุดสลับเวร (${shift.swapLabel || ''})`;
          } else if (shift.isDayOff) {
            row[colKey] = 'หยุดประจำ';
          } else if (shift.isSwapOverride) {
            row[colKey] = `มาทำแทน ${shift.shiftStartTime}-${shift.shiftEndTime} (${shift.swapLabel || ''})`;
          } else {
            row[colKey] = `${shift.shiftStartTime}-${shift.shiftEndTime} (${shift.shiftName})`;
          }
        });
        return row;
      }
    );
    exportRowsToXlsx({
      fileName: `HelloCrenn_WeeklyRoster_${currentUser.branch}_${weekStartYmd}.xlsx`,
      sheetName: 'WeeklyRoster',
      rows,
    });
  };

  const todayYmd = toLocalDateStr(new Date());

  return (
    <div className="space-y-5">
      <PageHeaderBanner
        variant="sub"
        icon={<CalendarDays size={18} />}
        title="ปฏิทินตารางเวรรายสัปดาห์ & ระบบแลกเวร"
        branchLabel={geofenceConfig.branchLabel}
        subtitle="รวมวันหยุดประจำ, สลับเวรที่อนุมัติแล้ว และวันลางาน พร้อม workflow อนุมัติ 2 ขั้น (คู่แลก → ผู้จัดการ)"
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {subTab === 'roster' && (
              <ExportButton onExportExcel={handleExportRosterExcel} label="ส่งออกตารางเวร" />
            )}
            <button
              type="button"
              onClick={() => setSubTab(subTab === 'roster' ? 'swaps' : 'roster')}
              className="flex items-center gap-1.5 min-h-[40px] md:min-h-[34px] px-3.5 py-2 rounded-lg bg-[#2D4A49] hover:bg-[#1E3534] text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-xs"
            >
              <ArrowLeftRight size={14} />
              <span>{subTab === 'roster' ? 'ขอแลกเวร / อนุมัติ' : 'ดูปฏิทินรายสัปดาห์'}</span>
            </button>
          </div>
        }
      />

      {/* Actionable Inbox Alert when user has incoming peer swap or manager approvals */}
      {(myPendingPeerRequests.length > 0 || (canApproveRequests && pendingManagerRequests.length > 0)) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-0.5">
              {myPendingPeerRequests.length > 0 && (
                <p className="font-semibold">
                  มีเพื่อนร่วมงานส่งคำขอแลกเวรถึงคุณ {myPendingPeerRequests.length} รายการ (รอคุณกดยืนยันรับแลกเวร)
                </p>
              )}
              {canApproveRequests && pendingManagerRequests.length > 0 && (
                <p className="font-semibold">
                  มีคำขอแลกเวรที่คู่แลกยืนยันแล้ว {pendingManagerRequests.length} รายการ (รอผู้จัดการอนุมัติ)
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setReqFilter(myPendingPeerRequests.length > 0 ? 'my_peer' : 'manager_queue');
              setSubTab('swaps');
            }}
            className="min-h-[40px] md:min-h-[32px] px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            เปิดตรวจสอบคำขอ
          </button>
        </div>
      )}

      {/* Segmented Sub-Tab Switcher */}
      <div className="flex items-center gap-1 p-1 bg-white border border-[#D4E4E3] rounded-xl w-full sm:w-fit">
        <button
          type="button"
          onClick={() => setSubTab('roster')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'roster'
              ? 'bg-[#2D4A49] text-white shadow-2xs'
              : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4]'
          }`}
        >
          <CalendarDays size={14} />
          <span>ปฏิทินตารางเวร (7 วัน)</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('swaps')}
          className={`flex-1 sm:flex-initial flex items-center justify-center gap-1.5 min-h-[40px] md:min-h-[34px] px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            subTab === 'swaps'
              ? 'bg-[#2D4A49] text-white shadow-2xs'
              : 'text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4]'
          }`}
        >
          <ArrowLeftRight size={14} />
          <span>
            คำขอแลกเวร & อนุมัติ
            {myPendingPeerRequests.length + (canApproveRequests ? pendingManagerRequests.length : 0) > 0
              ? ` (${myPendingPeerRequests.length + (canApproveRequests ? pendingManagerRequests.length : 0)})`
              : ''}
          </span>
        </button>
      </div>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TAB 1: WEEKLY ROSTER CALENDAR            */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {subTab === 'roster' && (
        <div className="bg-white rounded-2xl border border-[#D4E4E3] overflow-hidden">
          {/* Toolbar */}
          <div className="p-4 border-b border-[#E2EAE9] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setWeekStart((prev) => addDaysLocal(prev, -7))}
                className="min-h-[40px] md:min-h-[34px] px-2.5 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] flex items-center gap-1 text-xs font-medium cursor-pointer"
              >
                <ChevronLeft size={15} />
                <span className="hidden sm:inline">สัปดาห์ก่อน</span>
              </button>
              <button
                type="button"
                onClick={() => setWeekStart(getMondayOfWeek(new Date()))}
                className="min-h-[40px] md:min-h-[34px] px-3 rounded-lg border border-[#D4E4E3] bg-[#E8F3F2] hover:bg-[#D8EAE8] text-[#2D4A49] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                สัปดาห์นี้
              </button>
              <button
                type="button"
                onClick={() => setWeekStart((prev) => addDaysLocal(prev, 7))}
                className="min-h-[40px] md:min-h-[34px] px-2.5 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] flex items-center gap-1 text-xs font-medium cursor-pointer"
              >
                <span className="hidden sm:inline">สัปดาห์ถัดไป</span>
                <ChevronRight size={15} />
              </button>
              <span className="text-xs md:text-sm font-bold text-[#2D4A49] ml-1 tabular-nums">
                {formatThaiShortDate(weekDates[0])} – {formatThaiShortDate(weekDates[6])}{' '}
                {weekDates[6].getFullYear() + 543}
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="relative flex-1 sm:flex-initial min-w-[180px]">
                <Search
                  size={14}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B8F8E]"
                />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="ค้นหาชื่อพนักงาน..."
                  className="w-full h-[40px] md:h-[34px] pl-8 pr-3 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                />
              </div>
              <select
                value={rosterRoleFilter}
                onChange={(e) => setRosterRoleFilter(e.target.value)}
                className={`${STANDARD_NATIVE_SELECT_CLASS} h-[40px] md:h-[34px] text-xs`}
              >
                <option value="ALL">ทุกตำแหน่ง ({staffList.length})</option>
                {roleOptions.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quiet text instruction & legend (no pills) */}
          <div className="px-4 py-2.5 bg-[#F8FCFC] border-b border-[#E2EAE9] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#476E6C]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>ทำงานปกติ = เวลาเริ่ม–เลิกกะ</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500">หยุดประจำ = วันหยุดประจำสัปดาห์</span>
              <span aria-hidden="true">·</span>
              <span className="text-sky-700 font-semibold">สลับเวร (อนุมัติแล้ว) = ปรับ OT & แจ้งเตือนอัตโนมัติ</span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-700 font-semibold">ลางาน = ซิงค์จาก Leave Portal</span>
            </div>
            {!isReadOnly && (
              <span className="text-[#5A8A88] font-medium">
                คลิกช่องวันที่ในแถวชื่อของคุณเพื่อขอแลกเวรได้ทันที
              </span>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-xs text-[#6B8F8E]">กำลังโหลดตารางเวรประจำสัปดาห์...</div>
          ) : filteredStaff.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#6B8F8E]">
              ไม่พบข้อมูลพนักงานในสาขานี้
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[920px] text-xs">
                <thead>
                  <tr className="bg-[#2D4A49] text-white">
                    <th className="sticky left-0 z-10 bg-[#2D4A49] text-left px-3.5 py-2.5 font-semibold w-[190px] border-r border-white/15">
                      พนักงาน · ตำแหน่ง
                    </th>
                    {weekDates.map((d, idx) => {
                      const ymd = toLocalDateStr(d);
                      const isToday = ymd === todayYmd;
                      const cov = dailyCoverage[idx];
                      return (
                        <th
                          key={ymd}
                          className={`px-2.5 py-2 text-center font-semibold border-r border-white/10 last:border-r-0 ${
                            isToday ? 'bg-[#3C6664]' : ''
                          }`}
                        >
                          <div className="text-[11px] font-bold">
                            {DAY_OF_WEEK_LIST[idx].label} {formatThaiShortDate(d)}
                            {isToday ? ' (วันนี้)' : ''}
                          </div>
                          <div className="text-[10px] font-normal text-white/80 mt-0.5 tabular-nums">
                            ทำงาน {cov.working} · หยุด/ลา {cov.offOrLeave}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE9]">
                  {filteredStaff.map((emp) => {
                    const isSelf = emp.name.trim().toLowerCase() === currentUserLower;
                    return (
                      <tr
                        key={emp.name}
                        className={isSelf ? 'bg-[#F4FAF9]' : 'hover:bg-[#F8FCFC]'}
                      >
                        <td
                          className={`sticky left-0 z-10 px-3.5 py-2.5 border-r border-[#E2EAE9] ${
                            isSelf ? 'bg-[#F4FAF9]' : 'bg-white'
                          }`}
                        >
                          <div className="font-bold text-[#2D4A49] truncate max-w-[170px]">
                            {emp.name}
                            {isSelf ? ' (คุณ)' : ''}
                          </div>
                          <div className="text-[10.5px] text-[#6B8F8E] truncate max-w-[170px]">
                            {emp.role}
                          </div>
                        </td>
                        {weekDates.map((d) => {
                          const ymd = toLocalDateStr(d);
                          const empLower = emp.name.trim().toLowerCase();
                          const leave = leaveMapByUserDate.get(`${empLower}|${ymd}`);
                          const pendingSwap = pendingSwapTouchMap.get(`${empLower}|${ymd}`);
                          const shift = resolveEmployeeShift(geofenceConfig, emp.name, d);
                          const clickable = isSelf && !isReadOnly && !shift.ignored && !leave;

                          let cellBg = 'bg-white';
                          let cellTitle = `${shift.shiftStartTime}–${shift.shiftEndTime}`;
                          let cellSub = shift.shiftName;
                          let textTone = 'text-[#2D4A49]';

                          if (shift.ignored) {
                            cellBg = 'bg-slate-50';
                            textTone = 'text-slate-400';
                            cellTitle = 'Ignore';
                            cellSub = 'ไม่ติดตามเวลา';
                          } else if (leave) {
                            cellBg = 'bg-rose-50/70';
                            textTone = 'text-rose-800';
                            cellTitle = 'ลางาน (อนุมัติแล้ว)';
                            cellSub = leave.leaveType || 'Leave Portal';
                          } else if (shift.isSwapOverride && shift.isDayOff) {
                            cellBg = 'bg-amber-50/80';
                            textTone = 'text-amber-900';
                            cellTitle = 'หยุดสลับเวร';
                            cellSub = shift.swapLabel || 'อนุมัติแล้ว';
                          } else if (shift.isSwapOverride && !shift.isDayOff) {
                            cellBg = 'bg-sky-50/90';
                            textTone = 'text-sky-900';
                            cellTitle = `มาทำแทน ${shift.shiftStartTime}–${shift.shiftEndTime}`;
                            cellSub = shift.swapLabel || 'สลับเวร (อนุมัติแล้ว)';
                          } else if (shift.isDayOff) {
                            cellBg = 'bg-slate-50/90';
                            textTone = 'text-slate-500';
                            cellTitle = 'หยุดประจำ';
                            cellSub = shift.isHolidayOverride
                              ? shift.holidayLabel || 'วันหยุดพิเศษ'
                              : 'วันหยุดสัปดาห์';
                          } else if (shift.isHolidayOverride) {
                            cellBg = 'bg-amber-50/50';
                            textTone = 'text-amber-900';
                            cellTitle = `${shift.shiftStartTime}–${shift.shiftEndTime}`;
                            cellSub = `${shift.holidayLabel || 'วันหยุดพิเศษ'} (${shift.otMultiplier}x)`;
                          }

                          return (
                            <td
                              key={ymd}
                              className={`p-1.5 border-r border-[#E2EAE9] last:border-r-0 align-top ${cellBg}`}
                            >
                              <button
                                type="button"
                                disabled={!clickable}
                                onClick={() => clickable && handleQuickCellClick(emp.name, ymd, shift.isDayOff)}
                                className={`w-full text-left p-1.5 rounded-lg transition-colors ${
                                  clickable
                                    ? 'hover:bg-[#E8F3F2] cursor-pointer'
                                    : 'cursor-default'
                                }`}
                              >
                                <div className={`text-[11px] font-bold leading-tight tabular-nums ${textTone}`}>
                                  {cellTitle}
                                </div>
                                <div className="text-[10px] text-[#6B8F8E] mt-0.5 leading-tight truncate max-w-[130px]">
                                  {cellSub}
                                </div>
                                {pendingSwap && !shift.isSwapOverride && (
                                  <div className="text-[9.5px] font-semibold text-amber-700 mt-1">
                                    รออนุมัติแลกเวร
                                  </div>
                                )}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TAB 2: SWAP REQUEST FORM & 2-STEP QUEUE  */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {subTab === 'swaps' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Request Form */}
          <div className="lg:col-span-5 bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#2D4A49]">ยื่นคำขอแลกเวร / สลับวันหยุด</h3>
              <p className="text-[11px] text-[#6B8F8E] mt-0.5">
                เมื่อได้รับอนุมัติครบ 2 ขั้น ระบบจะสลับกะเฉพาะวันนั้นโดยไม่กระทบวันหยุดประจำสัปดาห์หน้า
              </p>
            </div>

            {isReadOnly ? (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                บัญชีของคุณอยู่ในโหมดดูอย่างเดียว (Read-Only) ไม่สามารถส่งคำขอแลกเวรได้
              </div>
            ) : (
              <form onSubmit={handleSubmitSwap} className="space-y-3.5">
                {/* Swap Type */}
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F0F5F4] rounded-xl border border-[#D4E4E3]">
                  <button
                    type="button"
                    onClick={() => setSwapType('peer_swap')}
                    className={`min-h-[40px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      swapType === 'peer_swap'
                        ? 'bg-white text-[#2D4A49] shadow-2xs'
                        : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                    }`}
                  >
                    แลกเวรกับเพื่อน (2 ขั้น)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSwapType('self_reschedule')}
                    className={`min-h-[40px] md:min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                      swapType === 'self_reschedule'
                        ? 'bg-white text-[#2D4A49] shadow-2xs'
                        : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                    }`}
                  >
                    เลื่อนวันหยุดตัวเอง
                  </button>
                </div>

                {/* Dates */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#2D4A49] mb-1">
                      วันที่ฉันขอหยุด (วันทำงานเดิม)
                    </label>
                    <input
                      type="date"
                      value={requesterOffDate}
                      onChange={(e) => setRequesterOffDate(e.target.value)}
                      required
                      className="w-full h-[40px] md:h-[34px] px-2.5 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                    />
                    {formSchedulePreview.reqOnOffDate && (
                      <p className="mt-1 text-[10.5px] text-[#476E6C]">
                        สถานะเดิม:{' '}
                        {formSchedulePreview.reqOnOffDate.leave ? (
                          <span className="text-rose-600 font-semibold">ลางาน (อนุมัติแล้ว)</span>
                        ) : formSchedulePreview.reqOnOffDate.shift.isDayOff ? (
                          <span className="text-amber-700 font-semibold">เป็นวันหยุดอยู่แล้ว</span>
                        ) : (
                          <span className="text-emerald-700 font-semibold">
                            ทำงาน ({formSchedulePreview.reqOnOffDate.shift.shiftStartTime}–
                            {formSchedulePreview.reqOnOffDate.shift.shiftEndTime})
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#2D4A49] mb-1">
                      วันที่ฉันมาทำแทน (วันหยุดเดิม)
                    </label>
                    <input
                      type="date"
                      value={requesterWorkDate}
                      onChange={(e) => setRequesterWorkDate(e.target.value)}
                      required
                      className="w-full h-[40px] md:h-[34px] px-2.5 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                    />
                    {formSchedulePreview.reqOnWorkDate && (
                      <p className="mt-1 text-[10.5px] text-[#476E6C]">
                        สถานะเดิม:{' '}
                        {formSchedulePreview.reqOnWorkDate.leave ? (
                          <span className="text-rose-600 font-semibold">ลางาน (อนุมัติแล้ว)</span>
                        ) : formSchedulePreview.reqOnWorkDate.shift.isDayOff ? (
                          <span className="text-emerald-700 font-semibold">วันหยุดประจำ (มาทำแทนได้)</span>
                        ) : (
                          <span className="text-amber-700 font-semibold">
                            มีกะทำงานอยู่แล้ว ({formSchedulePreview.reqOnWorkDate.shift.shiftStartTime}–
                            {formSchedulePreview.reqOnWorkDate.shift.shiftEndTime})
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                </div>

                {/* Peer Selector + Peer Schedule Check */}
                {swapType === 'peer_swap' && (
                  <div className="space-y-2">
                    <label className="block text-[11px] font-semibold text-[#2D4A49]">
                      เพื่อนร่วมงานคู่แลก (ต้องกดยืนยันขั้นที่ 1)
                    </label>
                    <select
                      value={peerName}
                      onChange={(e) => setPeerName(e.target.value)}
                      className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[40px] md:h-[34px] text-xs`}
                    >
                      {peerCandidates.length === 0 ? (
                        <option value="">ไม่พบพนักงานอื่นในสาขา</option>
                      ) : (
                        peerCandidates.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name} ({p.role})
                          </option>
                        ))
                      )}
                    </select>

                    {selectedPeerObj && (
                      <div className="p-2.5 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3] text-[11px] space-y-1">
                        <div className="font-semibold text-[#2D4A49]">
                          ตารางของ {selectedPeerObj.name} · {selectedPeerObj.role}
                        </div>
                        <div className="text-[#476E6C]">
                          วันที่ {formatThaiNumericDate(requesterOffDate)} (มาทำแทนคุณ):{' '}
                          {formSchedulePreview.peerOnOffDate?.leave ? (
                            <span className="text-rose-600 font-semibold">ติดวันลาที่อนุมัติแล้ว</span>
                          ) : formSchedulePreview.peerOnOffDate?.shift.isDayOff ? (
                            <span className="text-emerald-700 font-semibold">วันหยุดประจำ (ว่างรับแลกได้)</span>
                          ) : (
                            <span className="text-amber-700 font-semibold">
                              มีกะทำงาน {formSchedulePreview.peerOnOffDate?.shift.shiftStartTime}–
                              {formSchedulePreview.peerOnOffDate?.shift.shiftEndTime}
                            </span>
                          )}
                        </div>
                        <div className="text-[#476E6C]">
                          วันที่ {formatThaiNumericDate(requesterWorkDate)} (หยุดสลับกับคุณ):{' '}
                          {formSchedulePreview.peerOnWorkDate?.leave ? (
                            <span className="text-rose-600 font-semibold">ติดวันลาที่อนุมัติแล้ว</span>
                          ) : formSchedulePreview.peerOnWorkDate?.shift.isDayOff ? (
                            <span className="text-amber-700 font-semibold">เป็นวันหยุดอยู่แล้ว</span>
                          ) : (
                            <span className="text-emerald-700 font-semibold">
                              มีกะทำงาน {formSchedulePreview.peerOnWorkDate?.shift.shiftStartTime}–
                              {formSchedulePreview.peerOnWorkDate?.shift.shiftEndTime}
                            </span>
                          )}
                        </div>
                        {selectedPeerObj.role.toLowerCase() !== currentUser.role.toLowerCase() && (
                          <div className="text-amber-700 font-medium pt-0.5">
                            หมายเหตุ: ตำแหน่งต่างกัน ({currentUser.role} ↔ {selectedPeerObj.role}) ผู้จัดการจะพิจารณาความเหมาะสมก่อนอนุมัติ
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Optional Shift Template Selector */}
                {(geofenceConfig.shiftTemplates || []).length > 1 && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[#2D4A49] mb-1">
                      กะงานที่จะลงเวลาในวันที่มาทำแทน (ไม่บังคับ)
                    </label>
                    <select
                      value={requesterTargetShiftId}
                      onChange={(e) => setRequesterTargetShiftId(e.target.value)}
                      className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[40px] md:h-[34px] text-xs`}
                    >
                      <option value="">ใช้กะมาตรฐานของพนักงานอัตโนมัติ</option>
                      {(geofenceConfig.shiftTemplates || []).map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name} ({tpl.checkInTime}–{tpl.checkOutTime})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Reason */}
                <div>
                  <label className="block text-[11px] font-semibold text-[#2D4A49] mb-1">
                    เหตุผลการขอแลกเวร / สลับวันหยุด
                  </label>
                  <textarea
                    rows={2}
                    value={swapReason}
                    onChange={(e) => setSwapReason(e.target.value)}
                    placeholder="เช่น ติดธุระครอบครัว ขอสลับวันหยุดพุธ ↔ ศุกร์กับเพื่อน"
                    required
                    className="w-full p-2.5 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                  />
                </div>

                {formFeedback && (
                  <div
                    className={`p-2.5 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                      formFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                    }`}
                  >
                    {formFeedback.type === 'success' ? (
                      <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                    )}
                    <span>{formFeedback.message}</span>
                  </div>
                )}

                <SaveButton
                  type="submit"
                  isSaving={isSubmitting}
                  label={swapType === 'peer_swap' ? 'ส่งคำขอแลกเวรให้เพื่อนยืนยัน' : 'ส่งคำขอเลื่อนวันหยุด'}
                  className="w-full justify-center min-h-[44px] md:min-h-[36px]"
                />
              </form>
            )}
          </div>

          {/* Right Column: 2-Step Approval Queue & History */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-[#D4E4E3] p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-bold text-[#2D4A49]">
                  รายการคำขอแลกเวร & สถานะอนุมัติ 2 ขั้น
                </h3>
                <p className="text-[11px] text-[#6B8F8E]">
                  1. ผู้ขอยื่น → 2. คู่แลกยืนยัน → 3. ผู้จัดการอนุมัติ (อัปเดต OT และแจ้งเตือนอัตโนมัติ)
                </p>
              </div>
              <div className="relative min-w-[180px]">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E]"
                />
                <input
                  type="text"
                  value={reqSearch}
                  onChange={(e) => setReqSearch(e.target.value)}
                  placeholder="ค้นหาชื่อ / วันที่ / เหตุผล"
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-2.5 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                />
              </div>
            </div>

            {/* Filter tabs */}
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: 'pending' as const, label: 'กำลังดำเนินการ' },
                {
                  id: 'my_peer' as const,
                  label: `รอฉันยืนยัน (${myPendingPeerRequests.length})`,
                },
                {
                  id: 'manager_queue' as const,
                  label: `คิวผู้จัดการ (${pendingManagerRequests.length})`,
                },
                { id: 'all' as const, label: `ทั้งหมด (${swapRequests.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReqFilter(tab.id)}
                  className={`min-h-[36px] md:min-h-[30px] px-3 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    reqFilter === tab.id
                      ? 'bg-[#2D4A49] text-white border-[#2D4A49]'
                      : 'bg-white text-[#476E6C] border-[#D4E4E3] hover:bg-[#F0F5F4]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {actionFeedback && (
              <div
                className={`p-2.5 rounded-lg border text-xs font-medium flex items-start gap-2 ${
                  actionFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
                <span>{actionFeedback.message}</span>
              </div>
            )}

            {filteredRequests.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#6B8F8E] border border-dashed border-[#D4E4E3] rounded-xl">
                ยังไม่มีคำขอแลกเวรในหมวดที่เลือก
              </div>
            ) : (
              <div className="space-y-3">
                {filteredRequests.map((req) => {
                  const meta = STATUS_META[req.status];
                  const isPeerTarget =
                    req.status === 'pending_peer' &&
                    req.peerName?.trim().toLowerCase() === currentUserLower;
                  const isRequester =
                    req.requesterName.trim().toLowerCase() === currentUserLower;
                  const canCancel =
                    !isReadOnly &&
                    isRequester &&
                    (req.status === 'pending_peer' || req.status === 'pending_manager');
                  const canManagerAct =
                    !isReadOnly &&
                    canApproveRequests &&
                    (req.status === 'pending_manager' || req.status === 'pending_peer');
                  const isBusy = processingId === req.id;

                  return (
                    <div
                      key={req.id}
                      className="rounded-xl border border-[#D4E4E3] p-3.5 space-y-2.5 bg-white"
                    >
                      {/* Top Line: Parties + Status */}
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-[#2D4A49]">
                            {req.requesterName}{' '}
                            <span className="font-normal text-[#6B8F8E]">
                              ({req.requesterRole || 'Staff'})
                            </span>
                            {req.swapType === 'peer_swap' && req.peerName ? (
                              <>
                                {' '}
                                ↔ {req.peerName}{' '}
                                <span className="font-normal text-[#6B8F8E]">
                                  ({req.peerRole || 'Staff'})
                                </span>
                              </>
                            ) : (
                              <span className="font-normal text-[#6B8F8E]"> · เลื่อนวันหยุดตัวเอง</span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#6B8F8E] mt-0.5 tabular-nums">
                            ยื่นเมื่อ {formatThaiDateTime(req.requestedAt)}
                          </div>
                        </div>

                        <span
                          className={`text-[10.5px] font-semibold px-2 py-0.5 rounded-md border ${meta.textClass} ${meta.borderClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>

                      {/* Date Exchange Summary */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] bg-[#F8FCFC] border border-[#E2EAE9] rounded-lg p-2.5">
                        <div>
                          <div className="font-semibold text-[#2D4A49]">{req.requesterName}</div>
                          <div className="text-[#476E6C] tabular-nums">
                            หยุด: <span className="font-semibold text-[#2D4A49]">{formatThaiNumericDate(req.requesterOffDate)}</span>{' '}
                            · ทำแทน: <span className="font-semibold text-[#2D4A49]">{formatThaiNumericDate(req.requesterWorkDate)}</span>
                          </div>
                        </div>
                        {req.swapType === 'peer_swap' && req.peerName && (
                          <div>
                            <div className="font-semibold text-[#2D4A49]">{req.peerName}</div>
                            <div className="text-[#476E6C] tabular-nums">
                              ทำแทน: <span className="font-semibold text-[#2D4A49]">{formatThaiNumericDate(req.requesterOffDate)}</span>{' '}
                              · หยุด: <span className="font-semibold text-[#2D4A49]">{formatThaiNumericDate(req.requesterWorkDate)}</span>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="text-xs text-[#2D4A49]">
                        <span className="text-[#6B8F8E]">เหตุผล: </span>
                        {req.reason}
                      </div>

                      {/* 2-Step Approval Audit Trail */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-[#476E6C] border-t border-[#E2EAE9] pt-2">
                        <span className="flex items-center gap-1">
                          <Send size={11} className="text-[#5A8A88]" />
                          1. ผู้ขอยื่นคำขอ
                        </span>
                        {req.swapType === 'peer_swap' && (
                          <>
                            <span aria-hidden="true">→</span>
                            <span className="flex items-center gap-1">
                              <Users size={11} className="text-[#5A8A88]" />
                              2. คู่แลก:{' '}
                              {req.peerDecision === 'accepted'
                                ? `ยืนยันแล้ว (${req.peerRespondedBy})`
                                : req.peerDecision === 'declined'
                                  ? `ปฏิเสธ (${req.peerRespondedBy})`
                                  : req.bypassedPeer
                                    ? 'ข้ามขั้นโดยผู้จัดการ'
                                    : 'รอยืนยัน'}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">→</span>
                        <span className="flex items-center gap-1">
                          <ShieldCheck size={11} className="text-[#5A8A88]" />
                          {req.swapType === 'peer_swap' ? '3.' : '2.'} ผู้จัดการ:{' '}
                          {req.status === 'approved'
                            ? `อนุมัติแล้ว (${req.reviewedBy})`
                            : req.status === 'rejected' && !req.peerDecision
                              ? `ปฏิเสธ (${req.reviewedBy})`
                              : req.status === 'cancelled'
                                ? 'ยกเลิกแล้ว'
                                : 'รออนุมัติ'}
                        </span>
                      </div>

                      {(req.peerNote || req.reviewNote) && (
                        <div className="text-[11px] text-[#476E6C] bg-[#F0F5F4] px-2.5 py-1.5 rounded-lg">
                          {req.peerNote && <div>หมายเหตุคู่แลก: {req.peerNote}</div>}
                          {req.reviewNote && <div>หมายเหตุผู้จัดการ: {req.reviewNote}</div>}
                        </div>
                      )}

                      {/* Action Controls */}
                      {((isPeerTarget && !isReadOnly) || canManagerAct || canCancel) && (
                        <div className="pt-1 space-y-2 border-t border-[#E2EAE9]">
                          {(isPeerTarget || canManagerAct) && (
                            <input
                              type="text"
                              value={actionNotes[req.id] || ''}
                              onChange={(e) =>
                                setActionNotes((prev) => ({
                                  ...prev,
                                  [req.id]: e.target.value,
                                }))
                              }
                              placeholder="หมายเหตุเพิ่มเติม (ไม่บังคับ)..."
                              className="w-full h-[36px] md:h-[30px] px-2.5 rounded-lg border border-[#D4E4E3] text-xs text-[#2D4A49] focus:outline-none focus:ring-2 focus:ring-[#5A8A88]"
                            />
                          )}

                          <div className="flex flex-wrap items-center gap-2">
                            {isPeerTarget && !isReadOnly && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handlePeerRespond(req.id, 'accepted')}
                                  className="min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <UserCheck size={14} />
                                  <span>ยอมรับการแลกเวร</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handlePeerRespond(req.id, 'declined')}
                                  className="min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle size={14} />
                                  <span>ไม่สะดวก / ปฏิเสธ</span>
                                </button>
                              </>
                            )}

                            {canManagerAct && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleManagerReview(req.id, 'approved')}
                                  className="min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-lg bg-[#2D4A49] hover:bg-[#1E3534] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 size={14} />
                                  <span>
                                    {req.status === 'pending_peer'
                                      ? 'อนุมัติทันที (ข้ามขั้นเพื่อน)'
                                      : 'อนุมัติสลับเวร'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleManagerReview(req.id, 'rejected')}
                                  className="min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <XCircle size={14} />
                                  <span>ไม่อนุมัติ</span>
                                </button>
                              </>
                            )}

                            {canCancel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleCancelRequest(req.id)}
                                className="min-h-[40px] md:min-h-[32px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ml-auto"
                              >
                                <Ban size={13} />
                                <span>ยกเลิกคำขอ</span>
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ShiftSwapAndRosterPanel;
