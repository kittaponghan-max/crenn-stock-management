import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  MapPin,
  History,
  Settings2,
  CalendarClock,
  Coffee,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Loader2,
  FileClock,
  ArrowLeftRight,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { sendDiscordNotification } from '../../lib/discordNotify';
import { PagePermission, resolveChildPermission } from '../../utils/permissions';
import {
  AttendanceMode,
  AttendanceRecord,
  AttendanceType,
  BranchGeofenceConfig,
} from '../../types/hellocrenn';
import {
  getDefaultGeofenceConfig,
  getOtTypeLabel,
  normalizeGeofenceConfig,
} from '../../utils/gpsUtils';
import {
  fetchBranchAttendanceState,
  fetchCorrectionRequests,
  fetchDeviceChangeRequests,
  fetchShiftSwapRequests,
  getAttendanceStorageKey,
  getGeofenceStorageKey,
  recordBranchAttendance,
  runMissingAttendanceAlertCheck,
  syncServerTime,
} from '../../utils/attendanceSecurity';
import { AttendanceDashboard } from './AttendanceDashboard';
import { AttendanceScanner } from './AttendanceScanner';
import { AttendanceHistory } from './AttendanceHistory';
import { GeofenceSettings } from './GeofenceSettings';
import { ShiftSettings } from './ShiftSettings';
import { CorrectionAndDevicePanel } from './CorrectionAndDevicePanel';
import { ShiftSwapAndRosterPanel } from './ShiftSwapAndRosterPanel';

interface HelloCrennAppProps {
  currentUser: {
    name: string;
    role: string;
    branch: string;
  };
  onSwitchToCafe: () => void;
  onSwitchToProdCalc?: () => void;
  onSwitchToLeavePortal?: () => void;
  onSwitchToSop?: () => void;
  onSwitchToPaySnap?: () => void;
  onOpenSettings?: () => void;
  onLogout: () => void;
  canEditGeofence?: boolean;
  isReadOnly?: boolean;
  tabPermissions?: {
    dashboard?: PagePermission;
    scan: PagePermission;
    history: PagePermission;
    corrections?: PagePermission;
    correctionsRequests?: PagePermission;
    correctionsDevices?: PagePermission;
    correctionsAudit?: PagePermission;
    shifts?: PagePermission;
    shiftsTemplates?: PagePermission;
    shiftsEmployees?: PagePermission;
    shiftsHolidays?: PagePermission;
    settings: PagePermission;
  };
}

export function HelloCrennApp({
  currentUser,
  onSwitchToCafe,
  onSwitchToProdCalc,
  onSwitchToLeavePortal,
  onSwitchToSop,
  onSwitchToPaySnap,
  onOpenSettings,
  onLogout,
  canEditGeofence = false,
  isReadOnly = false,
  tabPermissions,
}: HelloCrennAppProps) {
  const roleUpper = (currentUser.role || '').toUpperCase().trim();
  const isDefaultAdminRole =
    roleUpper === 'CO-FOUNDER' ||
    roleUpper === 'COFOUNDER' ||
    roleUpper === 'ADMIN' ||
    roleUpper === 'OWNER';

  const rawCorrectionsPerm: PagePermission =
    tabPermissions?.corrections ??
    (tabPermissions?.scan !== 'hidden' || tabPermissions?.history !== 'hidden' || isDefaultAdminRole
      ? 'edit'
      : 'hidden');
  const rawShiftsPerm: PagePermission =
    tabPermissions?.shifts ?? tabPermissions?.settings ?? (canEditGeofence ? 'edit' : 'read');

  const effectivePerms = {
    dashboard: tabPermissions?.dashboard ?? (isDefaultAdminRole ? 'edit' : 'hidden'),
    scan: tabPermissions?.scan ?? 'edit',
    history: tabPermissions?.history ?? 'edit',
    corrections: rawCorrectionsPerm,
    correctionsRequests: resolveChildPermission(
      rawCorrectionsPerm,
      tabPermissions?.correctionsRequests ?? rawCorrectionsPerm
    ),
    correctionsDevices: resolveChildPermission(
      rawCorrectionsPerm,
      tabPermissions?.correctionsDevices ?? rawCorrectionsPerm
    ),
    correctionsAudit: resolveChildPermission(
      rawCorrectionsPerm,
      tabPermissions?.correctionsAudit ??
        (rawCorrectionsPerm === 'hidden'
          ? 'hidden'
          : isDefaultAdminRole || roleUpper === 'BRANCH MANAGER' || roleUpper === 'BRANCHMANAGER'
            ? 'edit'
            : 'read')
    ),
    shifts: rawShiftsPerm,
    shiftsTemplates: resolveChildPermission(
      rawShiftsPerm,
      tabPermissions?.shiftsTemplates ?? rawShiftsPerm
    ),
    shiftsEmployees: resolveChildPermission(
      rawShiftsPerm,
      tabPermissions?.shiftsEmployees ?? rawShiftsPerm
    ),
    shiftsHolidays: resolveChildPermission(
      rawShiftsPerm,
      tabPermissions?.shiftsHolidays ?? rawShiftsPerm
    ),
    settings: tabPermissions?.settings ?? (canEditGeofence ? 'edit' : 'read'),
  };

  type HelloCrennTab =
    | 'dashboard'
    | 'scan'
    | 'history'
    | 'corrections'
    | 'roster'
    | 'settings'
    | 'shifts';

  const hasVisibleCorrectionsSub =
    effectivePerms.corrections !== 'hidden' &&
    (effectivePerms.correctionsRequests !== 'hidden' ||
      effectivePerms.correctionsDevices !== 'hidden' ||
      effectivePerms.correctionsAudit !== 'hidden');
  const hasVisibleShiftsSub =
    effectivePerms.shifts !== 'hidden' &&
    (effectivePerms.shiftsTemplates !== 'hidden' ||
      effectivePerms.shiftsEmployees !== 'hidden' ||
      effectivePerms.shiftsHolidays !== 'hidden');

  const canAccessCorrections = hasVisibleCorrectionsSub;
  const canViewShifts = hasVisibleShiftsSub;
  const isCorrectionsReadOnly = isReadOnly || effectivePerms.corrections !== 'edit';
  const canModifyShifts =
    !isReadOnly &&
    effectivePerms.shifts === 'edit' &&
    (effectivePerms.shiftsTemplates === 'edit' ||
      effectivePerms.shiftsEmployees === 'edit' ||
      effectivePerms.shiftsHolidays === 'edit');

  const canApproveRequests =
    !isCorrectionsReadOnly &&
    (effectivePerms.dashboard === 'edit' ||
      effectivePerms.settings === 'edit' ||
      effectivePerms.shifts === 'edit');

  const canViewRoster =
    effectivePerms.scan !== 'hidden' ||
    canAccessCorrections ||
    canViewShifts ||
    effectivePerms.dashboard !== 'hidden';
  const isRosterReadOnly =
    isReadOnly ||
    (effectivePerms.scan === 'read' &&
      effectivePerms.corrections === 'read' &&
      !canApproveRequests);

  const getFirstVisibleTab = useCallback((): HelloCrennTab => {
    if (effectivePerms.dashboard !== 'hidden') return 'dashboard';
    if (effectivePerms.scan !== 'hidden') return 'scan';
    if (effectivePerms.history !== 'hidden') return 'history';
    if (hasVisibleCorrectionsSub) return 'corrections';
    if (canViewRoster) return 'roster';
    if (hasVisibleShiftsSub) return 'shifts';
    return 'settings';
  }, [
    effectivePerms.dashboard,
    effectivePerms.scan,
    effectivePerms.history,
    hasVisibleCorrectionsSub,
    canViewRoster,
    hasVisibleShiftsSub,
  ]);

  const [currentTab, setCurrentTab] = useState<HelloCrennTab>(() => getFirstVisibleTab());
  const [correctionsSubTab, setCorrectionsSubTab] = useState<'corrections' | 'devices' | 'audit'>(
    () =>
      effectivePerms.correctionsRequests !== 'hidden'
        ? 'corrections'
        : effectivePerms.correctionsDevices !== 'hidden'
          ? 'devices'
          : 'audit'
  );
  const [pendingRequestCount, setPendingRequestCount] = useState<number>(0);
  const [pendingSwapCount, setPendingSwapCount] = useState<number>(0);

  useEffect(() => {
    if (currentTab === 'dashboard' && effectivePerms.dashboard === 'hidden') {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'scan' && effectivePerms.scan === 'hidden') {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'history' && effectivePerms.history === 'hidden') {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'corrections' && !hasVisibleCorrectionsSub) {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'roster' && !canViewRoster) {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'shifts' && !hasVisibleShiftsSub) {
      setCurrentTab(getFirstVisibleTab());
    } else if (currentTab === 'settings' && effectivePerms.settings === 'hidden') {
      setCurrentTab(getFirstVisibleTab());
    }
  }, [
    currentTab,
    effectivePerms.dashboard,
    effectivePerms.scan,
    effectivePerms.history,
    hasVisibleCorrectionsSub,
    canViewRoster,
    hasVisibleShiftsSub,
    effectivePerms.settings,
    getFirstVisibleTab,
  ]);
  const [dbStatus, setDbStatus] = useState<'connected' | 'checking' | 'offline'>(
    supabase ? 'checking' : 'offline'
  );
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [scanMenuOpen, setScanMenuOpen] = useState(false);
  const [mobileScanMenuOpen, setMobileScanMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const scanMenuRef = useRef<HTMLDivElement>(null);
  const mobileScanMenuRef = useRef<HTMLDivElement>(null);
  const scanHoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearScanHoverTimer = () => {
    if (scanHoverTimerRef.current) {
      clearTimeout(scanHoverTimerRef.current);
      scanHoverTimerRef.current = null;
    }
  };

  const scheduleCloseScanMenu = () => {
    clearScanHoverTimer();
    scanHoverTimerRef.current = setTimeout(() => {
      setScanMenuOpen(false);
    }, 160);
  };

  const [geofenceConfig, setGeofenceConfig] = useState<BranchGeofenceConfig>(() => {
    try {
      const saved = localStorage.getItem(getGeofenceStorageKey(currentUser.branch));
      if (saved) return normalizeGeofenceConfig(JSON.parse(saved), currentUser.branch);
    } catch {}
    return getDefaultGeofenceConfig(currentUser.branch);
  });

  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(() => {
    try {
      const saved = localStorage.getItem(getAttendanceStorageKey(currentUser.branch));
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setUserMenuOpen(false);
      }
      if (scanMenuRef.current && !scanMenuRef.current.contains(e.target as Node)) {
        setScanMenuOpen(false);
      }
      if (mobileScanMenuRef.current && !mobileScanMenuRef.current.contains(e.target as Node)) {
        setMobileScanMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setUserMenuOpen(false);
        setScanMenuOpen(false);
        setMobileScanMenuOpen(false);
      }
    };
    if (userMenuOpen || scanMenuOpen || mobileScanMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [userMenuOpen, scanMenuOpen, mobileScanMenuOpen]);

  // Load geofence config and attendance logs + sync server time + run missing check-in/out alert check
  useEffect(() => {
    let isMounted = true;
    setDbStatus(supabase ? 'checking' : 'offline');

    const loadFromSupabase = async () => {
      await syncServerTime(false);
      const [state, corrList, devReqList, swapList] = await Promise.all([
        fetchBranchAttendanceState(currentUser.branch),
        fetchCorrectionRequests(currentUser.branch),
        fetchDeviceChangeRequests(currentUser.branch),
        fetchShiftSwapRequests(currentUser.branch),
      ]);
      if (!isMounted) return;

      setGeofenceConfig(state.geofenceConfig);
      setAttendanceRecords(state.attendanceRecords);
      setDbStatus(state.dbConnected ? 'connected' : 'offline');

      const pendingCount =
        corrList.filter((r) => r.status === 'pending').length +
        devReqList.filter((r) => r.status === 'pending').length;
      setPendingRequestCount(pendingCount);

      const userLower = currentUser.name.trim().toLowerCase();
      const myPeerPending = swapList.filter(
        (r) =>
          r.status === 'pending_peer' &&
          r.peerName?.trim().toLowerCase() === userLower
      );
      const managerPending = canApproveRequests
        ? swapList.filter((r) => r.status === 'pending_manager')
        : [];
      setPendingSwapCount(
        new Set([...myPeerPending.map((r) => r.id), ...managerPending.map((r) => r.id)]).size
      );

      await runMissingAttendanceAlertCheck({
        branch: currentUser.branch,
        geofenceConfig: state.geofenceConfig,
        attendanceRecords: state.attendanceRecords,
      });
    };

    loadFromSupabase();
    const interval = setInterval(() => {
      loadFromSupabase();
    }, 5 * 60 * 1000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [currentUser.branch, currentUser.name, canApproveRequests]);

  const handleRecordAttendance = useCallback(
    async (payload: {
      type: AttendanceType;
      mode: AttendanceMode;
      latitude: number;
      longitude: number;
      distanceMeters: number;
      accuracyMeters: number;
      note?: string;
      selfieBlob?: Blob;
      selfieFallbackDataUrl?: string;
    }): Promise<{ record: AttendanceRecord | null; blockedReason?: string }> => {
      if (isReadOnly || effectivePerms.scan !== 'edit') return { record: null };

      const result = await recordBranchAttendance({
        currentUser,
        geofenceConfig,
        existingRecords: attendanceRecords,
        type: payload.type,
        mode: payload.mode,
        latitude: payload.latitude,
        longitude: payload.longitude,
        distanceMeters: payload.distanceMeters,
        accuracyMeters: payload.accuracyMeters,
        note: payload.note,
        selfieBlob: payload.selfieBlob,
        selfieFallbackDataUrl: payload.selfieFallbackDataUrl,
      });

      setAttendanceRecords(result.nextRecords);
      return { record: result.record, blockedReason: result.blockedReason };
    },
    [attendanceRecords, currentUser, effectivePerms.scan, geofenceConfig, isReadOnly]
  );

  const handleSaveGeofenceConfig = async (
    nextConfig: BranchGeofenceConfig,
    source: 'geofence' | 'shifts' = 'geofence'
  ) => {
    if (isReadOnly) return;
    if (source === 'geofence' && effectivePerms.settings !== 'edit') return;
    if (
      source === 'shifts' &&
      (effectivePerms.shifts !== 'edit' ||
        (effectivePerms.shiftsTemplates !== 'edit' &&
          effectivePerms.shiftsEmployees !== 'edit' &&
          effectivePerms.shiftsHolidays !== 'edit'))
    ) {
      return;
    }
    const enriched: BranchGeofenceConfig = {
      ...nextConfig,
      shiftOverrides: nextConfig.shiftOverrides ?? geofenceConfig.shiftOverrides ?? [],
      branch: currentUser.branch,
      updatedBy: currentUser.name,
      updatedAt: new Date().toISOString(),
    };

    setGeofenceConfig(enriched);
    try {
      localStorage.setItem(getGeofenceStorageKey(currentUser.branch), JSON.stringify(enriched));
    } catch {}

    if (supabase) {
      try {
        await supabase.from('branch_geofences').upsert(
          {
            branch: enriched.branch,
            branch_label: enriched.branchLabel,
            latitude: enriched.latitude,
            longitude: enriched.longitude,
            radius_meters: enriched.radiusMeters,
            max_accuracy_meters: enriched.maxAccuracyMeters,
            shift_start_time: enriched.shiftStartTime,
            shift_end_time: enriched.shiftEndTime,
            grace_minutes: enriched.graceMinutes,
            ot_step_minutes: enriched.otStepMinutes ?? 30,
            employee_shifts: enriched.employeeShifts || {},
            auto_checkin_enabled: enriched.autoCheckinEnabled,
            auto_checkout_enabled: enriched.autoCheckoutEnabled,
            is_configured: enriched.isConfigured,
            updated_by: enriched.updatedBy,
            updated_at: enriched.updatedAt,
          },
          { onConflict: 'branch' }
        );
      } catch (err) {
        console.warn('Supabase branch_geofences table save note:', err);
      }

      await supabase.from('app_settings').upsert(
        [
          {
            branch: currentUser.branch,
            setting_key: 'hellocrenn_geofence_config',
            setting_value: enriched,
          },
          {
            branch: currentUser.branch,
            setting_key: 'hellocrenn_shift_config',
            setting_value: {
              defaultOtMultiplier: enriched.defaultOtMultiplier ?? 1.5,
              shiftTemplates: enriched.shiftTemplates || [],
              holidayOverrides: enriched.holidayOverrides || [],
              shiftStartTime: enriched.shiftStartTime,
              shiftEndTime: enriched.shiftEndTime,
              graceMinutes: enriched.graceMinutes,
              otStepMinutes: enriched.otStepMinutes ?? 30,
              staleCheckoutOtCutoffHours: enriched.staleCheckoutOtCutoffHours ?? 2,
              requireSelfieDefault: enriched.requireSelfieDefault ?? true,
              deviceBindingEnabled: enriched.deviceBindingEnabled ?? true,
              employeeShifts: enriched.employeeShifts || {},
              updatedAt: enriched.updatedAt,
              updatedBy: enriched.updatedBy,
            },
          },
        ],
        { onConflict: 'branch,setting_key' }
      );
    }

    const customStaffCount = Object.keys(enriched.employeeShifts || {}).length;
    const templateCount = (enriched.shiftTemplates || []).length;
    const defaultOtLabel = getOtTypeLabel(enriched.defaultOtMultiplier ?? 1.5);
    const otRuleLabel =
      enriched.otStepMinutes && enriched.otStepMinutes > 0
        ? `คิดโอทีทุก ${enriched.otStepMinutes} นาที (${defaultOtLabel})`
        : `ไม่คิดโอทีอัตโนมัติ (${defaultOtLabel})`;

    // Non-blocking Discord Notification synced 1:1 with User Security Setting
    sendDiscordNotification(
      `🛰️ **[Hello, Crenn — อัปเดตพิกัดสาขาและกะงาน · สาขา ${currentUser.branch}]**\n` +
        `👤 ผู้ตั้งค่า: ${currentUser.name}\n` +
        `📌 พิกัดร้าน: ${enriched.latitude.toFixed(6)}, ${enriched.longitude.toFixed(6)} (รัศมี ${enriched.radiusMeters} ม.)\n` +
        `⏰ กะมาตรฐาน: ${enriched.shiftStartTime} – ${enriched.shiftEndTime} น. (อนุโลมสาย ${enriched.graceMinutes} นาที | ${otRuleLabel} | หยุดนับ OT ค้างสแกนออกหลังเลิกกะ ${enriched.staleCheckoutOtCutoffHours ?? 2} ชม.)\n` +
        `📅 ตารางเวลากะงาน: ${templateCount} รูปแบบ | ผูกกะพนักงาน: ${customStaffCount} คน\n` +
        `📸 Live Selfie: ${enriched.requireSelfieDefault ?? true ? 'บังคับเป็นค่าเริ่มต้น' : 'ไม่บังคับ (เลือกเปิดรายคน)'} | 📱 Device Binding: ${enriched.deviceBindingEnabled ?? true ? 'เปิดใช้งาน' : 'ปิด'}\n` +
        `🤖 Auto Check-in: ${enriched.autoCheckinEnabled ? 'เปิด' : 'ปิด'} | Auto Check-out: ${enriched.autoCheckoutEnabled ? 'เปิด' : 'ปิด'}`,
      'notifyOnHelloCrennGeofence'
    );
  };

  const branchLabel =
    currentUser.branch === 'Rayong'
      ? 'สาขาระยอง (Rayong)'
      : currentUser.branch === 'Bangkok'
        ? 'สาขากรุงเทพฯ (Bangkok)'
        : currentUser.branch;

  const userInitial = (currentUser.name || 'U').charAt(0).toUpperCase();

  const scanSubItems: Array<{
    id: 'dashboard' | 'scan';
    label: string;
    description: string;
    emoji: string;
  }> = [
    ...(effectivePerms.dashboard !== 'hidden'
      ? [
          {
            id: 'dashboard' as const,
            label: 'สแกนเวลา (ภาพรวมพนักงาน · Admin)',
            description: 'ดูสถานะเข้า-ออกงานและโอทีของพนักงานทุกคน',
            emoji: '📊',
          },
        ]
      : []),
    ...(effectivePerms.scan !== 'hidden'
      ? [
          {
            id: 'scan' as const,
            label: 'สแกนเวลาตนเอง (My GPS Check-in)',
            description: 'สแกน GPS และดูสรุปเวลาทำงานเฉพาะของคุณ',
            emoji: '📍',
          },
        ]
      : []),
  ];

  const isScanGroupActive = currentTab === 'dashboard' || currentTab === 'scan';

  const openCorrectionsTab = useCallback(
    (subTab: 'corrections' | 'devices' | 'audit' = 'corrections') => {
      if (!canAccessCorrections) return;
      let targetSub = subTab;
      if (targetSub === 'corrections' && effectivePerms.correctionsRequests === 'hidden') {
        targetSub = effectivePerms.correctionsDevices !== 'hidden' ? 'devices' : 'audit';
      } else if (targetSub === 'devices' && effectivePerms.correctionsDevices === 'hidden') {
        targetSub = effectivePerms.correctionsRequests !== 'hidden' ? 'corrections' : 'audit';
      } else if (targetSub === 'audit' && effectivePerms.correctionsAudit === 'hidden') {
        targetSub = effectivePerms.correctionsRequests !== 'hidden' ? 'corrections' : 'devices';
      }
      setCorrectionsSubTab(targetSub);
      setCurrentTab('corrections');
    },
    [
      canAccessCorrections,
      effectivePerms.correctionsRequests,
      effectivePerms.correctionsDevices,
      effectivePerms.correctionsAudit,
    ]
  );

  const singleNavItems: Array<{
    id: 'history' | 'corrections' | 'roster' | 'shifts' | 'settings';
    label: string;
    badgeCount?: number;
    icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
  }> = [
    ...(effectivePerms.history !== 'hidden'
      ? [{ id: 'history' as const, label: 'ประวัติเข้า-ออก', icon: History }]
      : []),
    ...(canAccessCorrections
      ? [
          {
            id: 'corrections' as const,
            label: 'ขอแก้เวลา',
            badgeCount: canApproveRequests && pendingRequestCount > 0 ? pendingRequestCount : undefined,
            icon: FileClock,
          },
        ]
      : []),
    ...(canViewRoster
      ? [
          {
            id: 'roster' as const,
            label: 'ตารางเวร/แลกเวร',
            badgeCount: pendingSwapCount > 0 ? pendingSwapCount : undefined,
            icon: ArrowLeftRight,
          },
        ]
      : []),
    ...(canViewShifts
      ? [{ id: 'shifts' as const, label: 'กะงาน & โอที', icon: CalendarClock }]
      : []),
    ...(effectivePerms.settings !== 'hidden'
      ? [{ id: 'settings' as const, label: 'พิกัดสาขา', icon: Settings2 }]
      : []),
  ];

  const defaultHomeTab: HelloCrennTab = getFirstVisibleTab();

  const isScanReadOnly = isReadOnly || effectivePerms.scan === 'read';
  const canModifyGeofence =
    !isReadOnly &&
    (canEditGeofence || effectivePerms.settings === 'edit') &&
    effectivePerms.settings === 'edit';

  return (
    <div className="min-h-screen bg-brand-canvas text-brand-dark font-sans pb-28 overflow-x-clip">
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* ROW 1: TOP NAVIGATION BAR (Matches Main App TopNav & DESIGN_STANDARD §8) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-brand-border shadow-xs px-4 md:px-6 lg:px-8 py-3 w-full">
        <div className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto flex items-center justify-between">
          {/* Left: Brand Wordmark CRENN + Sub-App Label */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCurrentTab(defaultHomeTab)}
              className="text-left group focus:outline-none cursor-pointer"
              title="กลับหน้าหลัก (Hello, Crenn)"
            >
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-[0.22em] uppercase leading-none font-sans">
                CRENN
              </h1>
              <p className="text-[9px] text-brand-accent-text font-bold tracking-widest uppercase mt-0.5">
                Hello, Crenn · GPS Time
              </p>
            </button>
          </div>

          {/* Center: Icon-Above-Label Navigation Tabs */}
          <nav
            aria-label="เมนูหลัก Hello, Crenn"
            className="hidden md:flex items-center justify-center gap-1 flex-1 px-2"
          >
            {scanSubItems.length > 0 && (
              <div
                ref={scanMenuRef}
                className="relative overflow-visible"
                onMouseEnter={() => {
                  clearScanHoverTimer();
                  setScanMenuOpen(true);
                }}
                onMouseLeave={scheduleCloseScanMenu}
              >
                <button
                  type="button"
                  onClick={() => setScanMenuOpen((prev) => !prev)}
                  className={`flex flex-col items-center justify-center gap-[2px] px-[12px] py-[6px] rounded-lg min-w-[68px] cursor-pointer relative transition-all duration-150 ${
                    isScanGroupActive || scanMenuOpen
                      ? 'bg-brand-tint text-brand-accent-text'
                      : 'text-brand-muted-soft hover:bg-brand-canvas hover:text-brand-accent-text'
                  }`}
                  title="สแกนเวลา"
                  aria-expanded={scanMenuOpen}
                  aria-haspopup="menu"
                  aria-current={isScanGroupActive ? 'page' : undefined}
                >
                  <MapPin size={18} strokeWidth={1.5} />
                  <span
                    className={`text-[9px] leading-none whitespace-nowrap mt-[1px] flex items-center gap-[2px] ${
                      isScanGroupActive || scanMenuOpen ? 'font-semibold text-brand-accent-text' : 'font-normal'
                    }`}
                  >
                    สแกนเวลา
                    <ChevronDown
                      size={7}
                      className={`transition-transform duration-150 shrink-0 ${
                        scanMenuOpen ? 'rotate-180 text-brand-accent-text' : 'text-current opacity-60'
                      }`}
                    />
                  </span>
                </button>

                {scanMenuOpen && (
                  <div
                    role="menu"
                    onMouseEnter={clearScanHoverTimer}
                    onMouseLeave={scheduleCloseScanMenu}
                    className="absolute top-[calc(100%+4px)] left-1/2 -translate-x-1/2 min-w-[270px] bg-white rounded-2xl shadow-xl border border-brand-border p-2 z-[100] animate-in fade-in zoom-in-95 duration-150"
                  >
                    {/* Invisible hover bridge */}
                    <div className="absolute -top-3 left-0 right-0 h-3 bg-transparent" aria-hidden="true" />
                    <div className="px-3 pt-1 pb-1.5 text-[10px] font-bold text-brand-accent-text uppercase tracking-wider select-none">
                      ระบบลงเวลา (Attendance)
                    </div>
                    <div className="space-y-1">
                      {scanSubItems.map((sub) => {
                        const isSubActive = currentTab === sub.id;
                        return (
                          <button
                            key={sub.id}
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setCurrentTab(sub.id);
                              setScanMenuOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition-all duration-150 cursor-pointer text-left group select-none ${
                              isSubActive
                                ? 'bg-brand-tint text-brand-dark font-bold shadow-xs'
                                : 'text-slate-700 hover:bg-brand-canvas hover:text-brand-dark font-medium'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 flex-1 min-w-0 pr-1">
                              <span className="text-sm shrink-0 leading-none mt-0.5">{sub.emoji}</span>
                              <div className="min-w-0 flex-1">
                                <span className="block text-[12px] text-brand-dark leading-tight">
                                  {sub.label}
                                </span>
                                <span className="block text-[10px] font-normal text-brand-muted mt-0.5 leading-tight">
                                  {sub.description}
                                </span>
                              </div>
                            </div>
                            {isSubActive ? (
                              <span className="w-1.5 h-1.5 rounded-full bg-brand-accent-text shrink-0 ml-2" />
                            ) : (
                              <ChevronRight
                                size={13}
                                className="text-slate-300 group-hover:text-brand-accent-text transition-colors shrink-0 ml-2"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {singleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCurrentTab(item.id);
                    setScanMenuOpen(false);
                  }}
                  className={`flex flex-col items-center justify-center gap-[2px] px-[12px] py-[6px] rounded-lg min-w-[68px] cursor-pointer relative transition-all duration-150 ${
                    isActive
                      ? 'bg-brand-tint text-brand-accent-text'
                      : 'text-brand-muted-soft hover:bg-brand-canvas hover:text-brand-accent-text'
                  }`}
                  title={item.label}
                  aria-current={isActive ? 'page' : undefined}
                >
                  <Icon size={18} strokeWidth={1.5} />
                  {item.badgeCount ? (
                    <span className="absolute top-1 right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                      {item.badgeCount}
                    </span>
                  ) : null}
                  <span
                    className={`text-[9px] leading-none whitespace-nowrap mt-[1px] ${
                      isActive ? 'font-semibold text-brand-accent-text' : 'font-normal'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right: User Avatar Pill + Dropdown Menu */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="relative inline-block text-left select-none" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setUserMenuOpen((prev) => !prev)}
                className="flex items-center gap-2 pl-1 pr-3 py-1 rounded-full bg-brand-tint hover:bg-brand-tint-hover border border-brand-border transition-colors focus:outline-none shadow-xs cursor-pointer"
                title="โปรไฟล์ผู้ใช้"
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
              >
                <div className="w-7 h-7 rounded-full bg-brand-accent-text text-white flex items-center justify-center text-xs font-bold uppercase shrink-0">
                  {userInitial}
                </div>
                <div className="text-left hidden sm:block">
                  <p className="text-[11px] font-bold text-slate-800 leading-tight">
                    {currentUser.name}
                  </p>
                  {currentUser.role && (
                    <p className="text-[9px] text-brand-accent-text font-semibold leading-tight capitalize">
                      {currentUser.role}
                    </p>
                  )}
                </div>
                <ChevronDown
                  size={12}
                  className={`text-brand-accent-text transition-transform duration-200 shrink-0 ${
                    userMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {userMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 top-full mt-1.5 w-[225px] bg-white border border-brand-border rounded-[12px] p-1.5 shadow-[0_8px_24px_rgba(var(--brand-shadow-rgb),0.12)] z-[200] animate-in fade-in slide-in-from-top-2 duration-150"
                >
                  <div className="px-3 py-2 rounded-lg bg-brand-surface-subtle border border-brand-border/60 mb-1">
                    <p className="text-[11px] font-bold text-brand-dark truncate">
                      {currentUser.name}
                    </p>
                    <p className="text-[10px] text-brand-muted truncate mt-0.5">
                      📍 {branchLabel}
                    </p>
                  </div>

                  {onOpenSettings && (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setUserMenuOpen(false);
                          onOpenSettings();
                        }}
                        className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                      >
                        <div className="flex items-center gap-[10px] min-w-0">
                          <span className="text-[14px] shrink-0 leading-none">⚙️</span>
                          <span className="truncate text-[12px]">ตั้งค่า / Settings</span>
                        </div>
                        <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                      </button>
                      <div className="h-[1px] bg-brand-border mx-2 my-1" />
                    </>
                  )}

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onSwitchToCafe();
                    }}
                    className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                  >
                    <div className="flex items-center gap-[10px] min-w-0">
                      <span className="text-[14px] shrink-0 leading-none">☕</span>
                      <span className="truncate text-[12px]">สลับไป Cafe Management</span>
                    </div>
                    <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                  </button>

                  {onSwitchToProdCalc && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onSwitchToProdCalc();
                      }}
                      className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                    >
                      <div className="flex items-center gap-[10px] min-w-0">
                        <span className="text-[14px] shrink-0 leading-none">🧮</span>
                        <span className="truncate text-[12px]">สลับไป ProdCalc</span>
                      </div>
                      <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                    </button>
                  )}

                  {onSwitchToLeavePortal && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onSwitchToLeavePortal();
                      }}
                      className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                    >
                      <div className="flex items-center gap-[10px] min-w-0">
                        <span className="text-[14px] shrink-0 leading-none">🗓️</span>
                        <span className="truncate text-[12px]">สลับไป Leave Portal</span>
                      </div>
                      <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                    </button>
                  )}

                  {onSwitchToSop && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onSwitchToSop();
                      }}
                      className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                    >
                      <div className="flex items-center gap-[10px] min-w-0">
                        <span className="text-[14px] shrink-0 leading-none">📋</span>
                        <span className="truncate text-[12px]">สลับไป SOP</span>
                      </div>
                      <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                    </button>
                  )}

                  {onSwitchToPaySnap && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setUserMenuOpen(false);
                        onSwitchToPaySnap();
                      }}
                      className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-brand-dark hover:bg-brand-tint hover:text-brand-accent-text font-normal transition-all duration-100 cursor-pointer text-left group select-none"
                    >
                      <div className="flex items-center gap-[10px] min-w-0">
                        <span className="text-[14px] shrink-0 leading-none">💰</span>
                        <span className="truncate text-[12px]">สลับไป PaySnap</span>
                      </div>
                      <ChevronRight size={13} className="text-brand-muted-soft group-hover:text-brand-accent-text shrink-0 ml-2 transition-colors" />
                    </button>
                  )}

                  <div className="h-[1px] bg-brand-border mx-2 my-1" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full flex items-center justify-between px-3 py-[9px] rounded-lg text-xs text-rose-600 hover:bg-rose-50 font-medium transition-all duration-100 cursor-pointer text-left group select-none"
                  >
                    <div className="flex items-center gap-[10px] min-w-0">
                      <span className="text-[14px] shrink-0 leading-none">🚪</span>
                      <span className="truncate text-[12px]">ออกจากระบบ (Logout)</span>
                    </div>
                    <ChevronRight size={13} className="text-rose-400 group-hover:text-rose-600 shrink-0 ml-2 transition-colors" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* ROW 2: SECONDARY STATUS & APP SWITCHER BAR */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <section className="w-full relative bg-white/80 backdrop-blur-xs border-b border-brand-border shadow-xs px-4 md:px-6 lg:px-8 py-2 z-10 shrink-0">
        <div className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs min-h-[32px]">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <button
              type="button"
              onClick={onSwitchToCafe}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-tint hover:bg-brand-tint-hover border border-brand-accent text-brand-dark transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
              title="สลับไปยังระบบ Cafe Management System"
            >
              <Coffee size={13} className="text-brand-accent-text" />
              <span>Cafe Management</span>
            </button>
            {onSwitchToProdCalc && (
              <button
                type="button"
                onClick={onSwitchToProdCalc}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-status-info-bg hover:bg-brand-tint-hover border border-status-info text-brand-dark transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
                title="เปิดแอปพลิเคชัน ProdCalc (คำนวณต้นทุนการผลิต)"
              >
                <span className="text-sm">🧮</span>
                <span>ProdCalc</span>
              </button>
            )}
            {onSwitchToLeavePortal && (
              <button
                type="button"
                onClick={onSwitchToLeavePortal}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-surface-alt hover:bg-brand-tint border border-brand-accent text-brand-dark transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
                title="เปิดแอปพลิเคชัน Leave Portal (ระบบบริหารจัดการการลา)"
              >
                <span className="text-sm">🗓️</span>
                <span>Leave Portal</span>
              </button>
            )}
            {onSwitchToSop && (
              <button
                type="button"
                onClick={onSwitchToSop}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-surface-alt hover:bg-brand-tint border border-status-info text-brand-dark transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
                title="เปิดแอปพลิเคชัน SOP (คู่มือมาตรฐานการทำงานและรายงาน R&D)"
              >
                <span className="text-sm">📋</span>
                <span>SOP</span>
              </button>
            )}
            {onSwitchToPaySnap && (
              <button
                type="button"
                onClick={onSwitchToPaySnap}
                className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FDF8EE] hover:bg-[#F7EDD4] border border-[#C99B3B] text-[#785610] transition-colors focus:outline-none shadow-xs text-[11.5px] sm:text-xs font-bold cursor-pointer whitespace-nowrap"
                title="เปิดแอปพลิเคชัน PaySnap (คำนวณเงินเดือน)"
              >
                <span className="text-sm">💰</span>
                <span>PaySnap</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 font-semibold text-[11px] whitespace-nowrap shrink-0 ml-auto">
            {dbStatus === 'connected' && (
              <>
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-status-success opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-status-success shadow-[0_0_6px_var(--color-status-success)]"></span>
                </span>
                <span className="text-emerald-700 whitespace-nowrap">Supabase ● Connected</span>
              </>
            )}

            {dbStatus === 'checking' && (
              <>
                <Loader2 size={12} className="animate-spin text-amber-500 shrink-0" />
                <span className="text-amber-700 whitespace-nowrap">Supabase ● Connecting...</span>
              </>
            )}

            {dbStatus === 'offline' && (
              <>
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0"></span>
                <span className="text-rose-700 whitespace-nowrap">Supabase ● Disconnected (Offline)</span>
              </>
            )}
          </div>
        </div>
      </section>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* MAIN CONTAINER (Aligned to max-w-6xl grid) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <main className="max-w-md md:max-w-4xl lg:max-w-6xl mx-auto px-4 md:px-6 lg:px-8 py-5 md:py-8">
        {currentTab === 'dashboard' && effectivePerms.dashboard !== 'hidden' && (
          <AttendanceDashboard
            currentBranch={currentUser.branch}
            currentUser={{
              name: currentUser.name,
              role: currentUser.role,
              branch: currentUser.branch,
            }}
            geofenceConfig={geofenceConfig}
            attendanceRecords={attendanceRecords}
            canScanSelf={effectivePerms.scan !== 'hidden'}
            onOpenSelfScan={() => setCurrentTab('scan')}
            canEditGeofence={canModifyGeofence}
            canAdminCheckout={canApproveRequests}
            onRecordsUpdated={setAttendanceRecords}
            onOpenGeofenceSettings={
              effectivePerms.settings !== 'hidden' ? () => setCurrentTab('settings') : undefined
            }
            onOpenShiftSettings={
              canViewShifts ? () => setCurrentTab('shifts') : undefined
            }
            pendingRequestCount={canApproveRequests ? pendingRequestCount : 0}
            onOpenCorrectionsTab={canAccessCorrections ? openCorrectionsTab : undefined}
          />
        )}

        {currentTab === 'scan' && effectivePerms.scan !== 'hidden' && (
          <AttendanceScanner
            currentUser={currentUser}
            geofenceConfig={geofenceConfig}
            attendanceRecords={attendanceRecords}
            onRecordAttendance={handleRecordAttendance}
            onOpenGeofenceSettings={
              effectivePerms.settings !== 'hidden' ? () => setCurrentTab('settings') : undefined
            }
            onOpenCorrectionsTab={canAccessCorrections ? openCorrectionsTab : undefined}
            canOpenCorrectionRequest={effectivePerms.correctionsRequests !== 'hidden'}
            canOpenDeviceManage={effectivePerms.correctionsDevices !== 'hidden'}
            canEditGeofence={canModifyGeofence}
            isReadOnly={isScanReadOnly}
          />
        )}

        {currentTab === 'history' && effectivePerms.history !== 'hidden' && (
          <AttendanceHistory
            records={attendanceRecords}
            currentBranch={currentUser.branch}
            geofenceConfig={geofenceConfig}
          />
        )}

        {currentTab === 'corrections' && canAccessCorrections && (
          <CorrectionAndDevicePanel
            currentUser={currentUser}
            geofenceConfig={geofenceConfig}
            attendanceRecords={attendanceRecords}
            canApproveRequests={canApproveRequests}
            isReadOnly={isCorrectionsReadOnly}
            initialSubTab={correctionsSubTab}
            subTabPermissions={{
              corrections: effectivePerms.correctionsRequests,
              devices: effectivePerms.correctionsDevices,
              audit: effectivePerms.correctionsAudit,
            }}
            onRecordsUpdated={setAttendanceRecords}
            onPendingCountChange={setPendingRequestCount}
          />
        )}

        {currentTab === 'roster' && canViewRoster && (
          <ShiftSwapAndRosterPanel
            currentUser={currentUser}
            geofenceConfig={geofenceConfig}
            attendanceRecords={attendanceRecords}
            canApproveRequests={canApproveRequests}
            isReadOnly={isRosterReadOnly}
            onShiftOverridesUpdated={(nextConfig, nextRecords) => {
              setGeofenceConfig(nextConfig);
              setAttendanceRecords(nextRecords);
            }}
            onPendingSwapCountChange={setPendingSwapCount}
          />
        )}

        {currentTab === 'shifts' && canViewShifts && (
          <ShiftSettings
            config={geofenceConfig}
            canEdit={!isReadOnly && effectivePerms.shifts === 'edit'}
            subTabPermissions={{
              templates: effectivePerms.shiftsTemplates,
              employees: effectivePerms.shiftsEmployees,
              holidays: effectivePerms.shiftsHolidays,
            }}
            onSaveConfig={(next) => handleSaveGeofenceConfig(next, 'shifts')}
            attendanceRecords={attendanceRecords}
            actorName={currentUser.name}
            actorRole={currentUser.role}
            onRecordsUpdated={setAttendanceRecords}
            onOpenGeofenceSettings={
              effectivePerms.settings !== 'hidden' ? () => setCurrentTab('settings') : undefined
            }
          />
        )}

        {currentTab === 'settings' && effectivePerms.settings !== 'hidden' && (
          <GeofenceSettings
            config={geofenceConfig}
            canEdit={canModifyGeofence}
            onSaveConfig={(next) => handleSaveGeofenceConfig(next, 'geofence')}
            onOpenShiftSettings={canViewShifts ? () => setCurrentTab('shifts') : undefined}
          />
        )}
      </main>

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* FLOATING BOTTOM NAVIGATION (Desktop, Tablet & Mobile) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      <nav
        aria-label="เมนูนำทางล่าง Hello, Crenn"
        className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 print:hidden pointer-events-none select-none"
      >
        <div
          ref={mobileScanMenuRef}
          className="pointer-events-auto relative max-w-md md:max-w-xl mx-auto bg-white/95 border border-brand-border backdrop-blur-md shadow-[0_8px_24px_rgba(var(--brand-shadow-rgb),0.16)] rounded-2xl p-1"
        >
          <div className="flex items-center gap-0.5 md:gap-1 max-md:overflow-x-auto max-md:justify-start md:justify-around scrollbar-none">
            {scanSubItems.length > 0 && (
              <button
                type="button"
                onClick={() => setMobileScanMenuOpen((prev) => !prev)}
                className={`shrink-0 min-w-[66px] md:min-w-0 md:flex-1 py-1.5 px-1.5 rounded-xl text-[10px] flex flex-col items-center gap-0.5 transition-all cursor-pointer whitespace-nowrap ${
                  isScanGroupActive || mobileScanMenuOpen
                    ? 'bg-brand-tint text-brand-accent-text font-semibold'
                    : 'text-brand-muted-soft hover:bg-brand-canvas hover:text-brand-accent-text'
                }`}
                aria-expanded={mobileScanMenuOpen}
                aria-haspopup="menu"
              >
                <MapPin size={16} strokeWidth={1.5} />
                <span className="flex items-center gap-0.5">
                  สแกนเวลา
                  <ChevronUp
                    size={9}
                    className={`transition-transform duration-150 ${
                      mobileScanMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>
            )}

            {singleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCurrentTab(item.id);
                    setMobileScanMenuOpen(false);
                  }}
                  className={`relative shrink-0 min-w-[66px] md:min-w-0 md:flex-1 py-1.5 px-1.5 rounded-xl text-[10px] flex flex-col items-center gap-0.5 transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-brand-tint text-brand-accent-text font-semibold'
                      : 'text-brand-muted-soft hover:bg-brand-canvas hover:text-brand-accent-text'
                  }`}
                >
                  <Icon size={16} strokeWidth={1.5} />
                  {item.badgeCount ? (
                    <span className="absolute top-0.5 right-2 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-600 text-white text-[9.5px] font-bold flex items-center justify-center tabular-nums">
                      {item.badgeCount}
                    </span>
                  ) : null}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {mobileScanMenuOpen && scanSubItems.length > 0 && (
            <div
              role="menu"
              className="absolute bottom-[calc(100%+10px)] left-0 w-[265px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-xl border border-brand-border p-2 z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
            >
              <div className="px-3 pt-1 pb-1.5 text-[10px] font-bold text-brand-accent-text uppercase tracking-wider select-none">
                ระบบลงเวลา (Attendance)
              </div>
              <div className="space-y-1">
                {scanSubItems.map((sub) => {
                  const isSubActive = currentTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setCurrentTab(sub.id);
                        setMobileScanMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 md:py-2 rounded-xl text-xs transition-all cursor-pointer text-left ${
                        isSubActive
                          ? 'bg-brand-tint text-brand-dark font-bold'
                          : 'text-slate-700 hover:bg-brand-canvas font-medium'
                      }`}
                    >
                      <div className="flex items-start gap-2 min-w-0 pr-1">
                        <span className="text-sm shrink-0 leading-none mt-0.5">{sub.emoji}</span>
                        <div className="min-w-0">
                          <span className="block text-[12px] leading-tight">{sub.label}</span>
                          <span className="block text-[10px] font-normal text-brand-muted mt-0.5 leading-tight">
                            {sub.description}
                          </span>
                        </div>
                      </div>
                      {isSubActive ? (
                        <span className="w-1.5 h-1.5 rounded-full bg-brand-accent-text shrink-0 ml-2" />
                      ) : (
                        <ChevronRight size={13} className="text-slate-300 shrink-0 ml-2" />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </nav>
    </div>
  );
}

export default HelloCrennApp;
