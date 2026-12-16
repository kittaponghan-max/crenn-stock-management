import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Navigation,
  RefreshCw,
  LogIn,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Radio,
  Camera,
  Smartphone,
  FileClock,
  X,
  Send,
} from 'lucide-react';
import {
  AttendanceMode,
  AttendanceRecord,
  AttendanceType,
  BranchGeofenceConfig,
  GpsPositionState,
  OtBreakdownMap,
  OtMultiplier,
} from '../../types/hellocrenn';
import {
  calculateHaversineDistanceMeters,
  calculateShiftOtBreakdown,
  evaluateMissingCheckoutState,
  formatDistanceMeters,
  formatMinutesDuration,
  formatOtBreakdownText,
  formatOtDuration,
  formatOtHours,
  getOrderedOtBreakdownEntries,
  getOtTypeLabel,
  getStatusLabelTH,
  resolveEmployeeShift,
} from '../../utils/gpsUtils';
import {
  DeviceVerificationResult,
  getOrCreateDeviceIdentity,
  getSyncedNow,
  submitDeviceChangeRequest,
  syncServerTime,
  verifyDeviceBindingForUser,
} from '../../utils/attendanceSecurity';
import { LiveSelfieCameraModal } from './LiveSelfieCameraModal';
import { AttendanceCalendar } from './AttendanceCalendar';
import {
  PageHeaderBanner,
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

interface AttendanceScannerProps {
  currentUser: {
    name: string;
    role: string;
    branch: string;
  };
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  onRecordAttendance: (payload: {
    type: AttendanceType;
    mode: AttendanceMode;
    latitude: number;
    longitude: number;
    distanceMeters: number;
    accuracyMeters: number;
    note?: string;
    selfieBlob?: Blob;
    selfieFallbackDataUrl?: string;
  }) => Promise<{ record: AttendanceRecord | null; blockedReason?: string }>;
  onOpenGeofenceSettings?: () => void;
  onOpenCorrectionsTab?: (subTab?: 'corrections' | 'devices') => void;
  canOpenCorrectionRequest?: boolean;
  canOpenDeviceManage?: boolean;
  canEditGeofence?: boolean;
  isReadOnly?: boolean;
}

export const AttendanceScanner: React.FC<AttendanceScannerProps> = ({
  currentUser,
  geofenceConfig,
  attendanceRecords,
  onRecordAttendance,
  onOpenGeofenceSettings,
  onOpenCorrectionsTab,
  canOpenCorrectionRequest = true,
  canOpenDeviceManage = true,
  canEditGeofence = false,
  isReadOnly = false,
}) => {
  const [now, setNow] = useState<Date>(() => getSyncedNow().date);
  const [timeSyncMeta, setTimeSyncMeta] = useState<{
    timeSource: 'server' | 'supabase' | 'client';
    clockOffsetSec: number;
    hasClockDrift: boolean;
  }>(() => {
    const s = getSyncedNow();
    return {
      timeSource: s.timeSource,
      clockOffsetSec: s.clockOffsetSec,
      hasClockDrift: s.hasClockDrift,
    };
  });
  const [autoModeActive, setAutoModeActive] = useState<boolean>(geofenceConfig.autoCheckinEnabled);
  const [noteInput, setNoteInput] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const [deviceVerification, setDeviceVerification] = useState<DeviceVerificationResult | null>(null);
  const [showDeviceRequestForm, setShowDeviceRequestForm] = useState<boolean>(false);
  const [deviceChangeReason, setDeviceChangeReason] = useState<string>('');
  const [submittingDeviceRequest, setSubmittingDeviceRequest] = useState<boolean>(false);
  const [pendingSelfieType, setPendingSelfieType] = useState<AttendanceType | null>(null);
  const [previewSelfieRec, setPreviewSelfieRec] = useState<AttendanceRecord | null>(null);

  const [gps, setGps] = useState<GpsPositionState>({
    status: 'idle',
    latitude: null,
    longitude: null,
    accuracyMeters: null,
    distanceMeters: null,
    withinGeofence: false,
    accuracyAcceptable: false,
    lastUpdatedAt: null,
  });

  const autoTriggeredKeyRef = useRef<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  useEffect(() => {
    setAutoModeActive(geofenceConfig.autoCheckinEnabled);
  }, [geofenceConfig.autoCheckinEnabled]);

  // Verify Device Binding status for current user & branch
  useEffect(() => {
    let mounted = true;
    verifyDeviceBindingForUser({
      branch: currentUser.branch,
      userName: currentUser.name,
      geofenceConfig,
    }).then((res) => {
      if (mounted) setDeviceVerification(res);
    });
    return () => {
      mounted = false;
    };
  }, [currentUser.branch, currentUser.name, geofenceConfig, attendanceRecords.length]);

  // Sync authoritative server clock & run live clock (1s)
  useEffect(() => {
    let mounted = true;
    syncServerTime(false).then((meta) => {
      if (!mounted) return;
      setTimeSyncMeta(meta);
      setNow(getSyncedNow().date);
    });
    const timer = setInterval(() => {
      const synced = getSyncedNow();
      setNow(synced.date);
    }, 1000);
    return () => {
      mounted = false;
      clearInterval(timer);
    };
  }, []);

  const todayStr = toLocalDateStr(now);

  const myTodayRecords = attendanceRecords
    .filter(
      (r) =>
        r.date === todayStr &&
        r.branch === currentUser.branch &&
        r.userName.toLowerCase() === currentUser.name.toLowerCase()
    )
    .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());

  const todayCheckIn = myTodayRecords.find((r) => r.type === 'check_in') || null;
  const todayCheckOut = myTodayRecords.find((r) => r.type === 'check_out') || null;

  const employeeShift = resolveEmployeeShift(geofenceConfig, currentUser.name, now);

  // Dynamically calculate OT aligned with this employee's configured shift, OT rules & multiplier
  const isOtEnabled = employeeShift.isDayOff
    ? employeeShift.dayOffOtRule !== 'ignore' &&
      (employeeShift.otCalculationMode === 'actual' || employeeShift.otStepMinutes > 0)
    : employeeShift.otCalculationMode === 'actual' ||
      employeeShift.otStepMinutes > 0 ||
      employeeShift.isOvertimeSchedule;
  const checkInDateObj = todayCheckIn ? new Date(todayCheckIn.recordedAt) : null;
  const validCheckInDate =
    checkInDateObj && !Number.isNaN(checkInDateObj.getTime()) ? checkInDateObj : null;

  const missingCheckoutState =
    todayCheckIn && !todayCheckOut
      ? evaluateMissingCheckoutState({
          dateStr: todayStr,
          checkInDate: validCheckInDate,
          shift: employeeShift,
          now,
          cutoffHours:
            employeeShift.staleCheckoutOtCutoffHours ??
            geofenceConfig.staleCheckoutOtCutoffHours,
        })
      : null;
  const isStaleMissingCheckout = Boolean(missingCheckoutState?.isStaleMissingCheckout);

  const otReferenceDate = todayCheckOut
    ? new Date(todayCheckOut.recordedAt)
    : todayCheckIn && !isStaleMissingCheckout
      ? now
      : null;

  const computedOtResult =
    todayCheckIn &&
    isOtEnabled &&
    !isStaleMissingCheckout &&
    otReferenceDate &&
    !Number.isNaN(otReferenceDate.getTime())
      ? calculateShiftOtBreakdown({
          checkOutDate: otReferenceDate,
          checkInDate: validCheckInDate,
          shift: employeeShift,
        })
      : {
          totalMinutes: 0,
          primaryMultiplier: employeeShift.otMultiplier,
          breakdown: {} as OtBreakdownMap,
        };
  const computedOtMinutes = computedOtResult.totalMinutes;
  const computedOtBreakdown = computedOtResult.breakdown;
  const activeOtEntries = getOrderedOtBreakdownEntries(computedOtBreakdown);
  const activeOtMultiplier: OtMultiplier =
    employeeShift.otTierEnabled && computedOtMinutes > 0
      ? computedOtResult.primaryMultiplier
      : (todayCheckOut?.otMultiplier ?? employeeShift.otMultiplier);
  const enabledTierSummaryText = employeeShift.otTierEnabled
    ? employeeShift.otRateTiers
        .filter((t) => t.enabled)
        .map((t) =>
          employeeShift.otTierMode === 'worked_hours'
            ? `${t.multiplier}x (> ${Number((t.startAfterMinutes / 60).toFixed(2))} ชม.)`
            : `${t.multiplier}x (${t.startTime}+)`
        )
        .join(' · ')
    : '';
  const isLiveOtAccruing = Boolean(
    todayCheckIn && !todayCheckOut && isOtEnabled && !isStaleMissingCheckout
  );
  const workDurationText = todayCheckIn
    ? todayCheckOut
      ? formatMinutesDuration(todayCheckIn.recordedAt, todayCheckOut.recordedAt)
      : isStaleMissingCheckout
        ? 'ค้างสแกนออก'
        : formatMinutesDuration(todayCheckIn.recordedAt, now.toISOString())
    : '—';

  const updateGpsFromCoords = (coords: GeolocationCoordinates) => {
    const distanceMeters = calculateHaversineDistanceMeters(
      coords.latitude,
      coords.longitude,
      geofenceConfig.latitude,
      geofenceConfig.longitude
    );
    const accuracyMeters = Math.round(coords.accuracy || 0);
    const withinGeofence = distanceMeters <= geofenceConfig.radiusMeters;
    const accuracyAcceptable = accuracyMeters <= geofenceConfig.maxAccuracyMeters;

    setGps({
      status: 'ready',
      latitude: coords.latitude,
      longitude: coords.longitude,
      accuracyMeters,
      distanceMeters,
      withinGeofence,
      accuracyAcceptable,
      lastUpdatedAt: getSyncedNow().date.toLocaleTimeString('th-TH', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });
  };

  const handleGpsError = (err: GeolocationPositionError) => {
    let status: GpsPositionState['status'] = 'error';
    let message = 'ไม่สามารถระบุตำแหน่ง GPS ได้';
    if (err.code === err.PERMISSION_DENIED) {
      status = 'denied';
      message = 'เบราว์เซอร์ยังไม่ได้รับอนุญาตให้เข้าถึงตำแหน่ง GPS กรุณาเปิดสิทธิ์ Location';
    } else if (err.code === err.POSITION_UNAVAILABLE) {
      status = 'unavailable';
      message = 'ไม่พบสัญญาณ GPS ในขณะนี้ กรุณาลองใหม่อีกครั้ง';
    } else if (err.code === err.TIMEOUT) {
      status = 'error';
      message = 'การดึงพิกัด GPS ใช้เวลานานเกินกำหนด กรุณากดรีเฟรชพิกัด';
    }
    setGps((prev) => ({
      ...prev,
      status,
      errorMessage: message,
    }));
  };

  const requestManualRefresh = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGps((prev) => ({
        ...prev,
        status: 'unavailable',
        errorMessage: 'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับ Geolocation API',
      }));
      return;
    }
    setGps((prev) => ({ ...prev, status: 'locating', errorMessage: undefined }));
    navigator.geolocation.getCurrentPosition(
      (pos) => updateGpsFromCoords(pos.coords),
      (err) => handleGpsError(err),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  // Continuous GPS watch for Auto Check-in / real-time geofence distance
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGps((prev) => ({
        ...prev,
        status: 'unavailable',
        errorMessage: 'อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับ Geolocation API',
      }));
      return;
    }

    setGps((prev) => ({ ...prev, status: 'locating', errorMessage: undefined }));

    navigator.geolocation.getCurrentPosition(
      (pos) => updateGpsFromCoords(pos.coords),
      (err) => handleGpsError(err),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => updateGpsFromCoords(pos.coords),
      (err) => handleGpsError(err),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 3000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [
    geofenceConfig.latitude,
    geofenceConfig.longitude,
    geofenceConfig.radiusMeters,
    geofenceConfig.maxAccuracyMeters,
  ]);

  // Auto GPS Check-in / Check-out Effect (Never bypasses Live Selfie or Device Binding)
  useEffect(() => {
    if (isReadOnly || isSubmitting || !autoModeActive || employeeShift.ignored) return;
    if (employeeShift.requireSelfie) return;
    if (deviceVerification && !deviceVerification.allowed) return;
    if (gps.status !== 'ready' || gps.latitude === null || gps.longitude === null) return;
    if (!gps.withinGeofence || !gps.accuracyAcceptable) return;

    // Determine whether Auto Check-in or Auto Check-out should trigger
    let targetType: AttendanceType | null = null;
    if (!todayCheckIn && geofenceConfig.autoCheckinEnabled) {
      targetType = 'check_in';
    } else if (
      todayCheckIn &&
      !todayCheckOut &&
      geofenceConfig.autoCheckoutEnabled
    ) {
      const [endH, endM] = employeeShift.shiftEndTime.split(':').map(Number);
      const currentMins = now.getHours() * 60 + now.getMinutes();
      const shiftEndMins = (endH || 17) * 60 + (endM || 0);
      if (currentMins >= shiftEndMins) {
        targetType = 'check_out';
      }
    }

    if (!targetType) return;

    const triggerKey = `${todayStr}:${currentUser.name}:${targetType}`;
    if (autoTriggeredKeyRef.current === triggerKey) return;
    autoTriggeredKeyRef.current = triggerKey;

    const runAutoSubmit = async () => {
      setIsSubmitting(true);
      try {
        const res = await onRecordAttendance({
          type: targetType!,
          mode: 'auto',
          latitude: gps.latitude!,
          longitude: gps.longitude!,
          distanceMeters: gps.distanceMeters ?? 0,
          accuracyMeters: gps.accuracyMeters ?? 0,
        });
        if (res.record) {
          setFeedbackBanner({
            type: 'success',
            message:
              targetType === 'check_in'
                ? `Auto GPS Check-in สำเร็จ เวลา ${res.record.timeDisplay} (${getStatusLabelTH(res.record.status)})`
                : `Auto GPS Check-out สำเร็จ เวลา ${res.record.timeDisplay}`,
          });
        } else if (res.blockedReason) {
          setFeedbackBanner({
            type: 'error',
            message: res.blockedReason,
          });
        }
      } finally {
        setIsSubmitting(false);
      }
    };

    runAutoSubmit();
  }, [
    isReadOnly,
    isSubmitting,
    autoModeActive,
    gps,
    todayCheckIn,
    todayCheckOut,
    geofenceConfig.autoCheckinEnabled,
    geofenceConfig.autoCheckoutEnabled,
    employeeShift.shiftEndTime,
    employeeShift.ignored,
    employeeShift.requireSelfie,
    deviceVerification,
    todayStr,
    currentUser.name,
    now,
    onRecordAttendance,
  ]);

  const submitManualAttendance = async (
    type: AttendanceType,
    selfie?: { blob: Blob; fallbackDataUrl: string }
  ) => {
    if (isReadOnly || isSubmitting) return;
    if (gps.status !== 'ready' || gps.latitude === null || gps.longitude === null) {
      setFeedbackBanner({
        type: 'error',
        message: 'ไม่พบพิกัด GPS ปัจจุบัน กรุณากดอัปเดตพิกัดก่อนลงเวลา',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await onRecordAttendance({
        type,
        mode: 'manual',
        latitude: gps.latitude,
        longitude: gps.longitude,
        distanceMeters: gps.distanceMeters ?? 0,
        accuracyMeters: gps.accuracyMeters ?? 0,
        note: noteInput.trim() || undefined,
        selfieBlob: selfie?.blob,
        selfieFallbackDataUrl: selfie?.fallbackDataUrl,
      });
      if (res.record) {
        setNoteInput('');
        setFeedbackBanner({
          type: 'success',
          message:
            type === 'check_in'
              ? `บันทึกเวลาเข้างานสำเร็จ เวลา ${res.record.timeDisplay} (${getStatusLabelTH(res.record.status)})`
              : `บันทึกเวลาออกงานสำเร็จ เวลา ${res.record.timeDisplay} (${getStatusLabelTH(res.record.status)})`,
        });
      } else if (res.blockedReason) {
        setFeedbackBanner({
          type: 'error',
          message: res.blockedReason,
        });
        const refreshed = await verifyDeviceBindingForUser({
          branch: currentUser.branch,
          userName: currentUser.name,
          geofenceConfig,
        });
        setDeviceVerification(refreshed);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleManualAction = async (type: AttendanceType) => {
    if (isReadOnly || isSubmitting) return;
    if (deviceVerification && !deviceVerification.allowed) {
      setFeedbackBanner({
        type: 'error',
        message:
          deviceVerification.reason ||
          'อุปกรณ์นี้ยังไม่ได้รับอนุญาตให้ลงเวลาในชื่อพนักงานคนนี้ กรุณาส่งคำขอเปลี่ยนอุปกรณ์',
      });
      return;
    }
    if (gps.status !== 'ready' || gps.latitude === null || gps.longitude === null) {
      setFeedbackBanner({
        type: 'error',
        message: 'ไม่พบพิกัด GPS ปัจจุบัน กรุณากดอัปเดตพิกัดก่อนลงเวลา',
      });
      return;
    }
    if (!gps.withinGeofence) {
      setFeedbackBanner({
        type: 'error',
        message: `อยู่นอกพื้นที่ร้าน (ห่าง ${formatDistanceMeters(gps.distanceMeters)} จากรัศมีที่กำหนด ${geofenceConfig.radiusMeters} ม.)`,
      });
      return;
    }
    if (!gps.accuracyAcceptable) {
      setFeedbackBanner({
        type: 'error',
        message: `สัญญาณ GPS มีความคลาดเคลื่อนสูง (±${gps.accuracyMeters} ม.) เกินค่าที่กำหนด ${geofenceConfig.maxAccuracyMeters} ม. กรุณารอสัญญาณหรือย้ายไปจุดที่โล่งขึ้น`,
      });
      return;
    }

    if (employeeShift.requireSelfie) {
      setPendingSelfieType(type);
      return;
    }

    await submitManualAttendance(type);
  };

  const handleSubmitQuickDeviceRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingDeviceRequest || !deviceChangeReason.trim()) return;
    setSubmittingDeviceRequest(true);
    try {
      await submitDeviceChangeRequest({
        branch: currentUser.branch,
        userName: currentUser.name,
        userRole: currentUser.role,
        reason: deviceChangeReason.trim(),
      });
      setDeviceChangeReason('');
      setShowDeviceRequestForm(false);
      setFeedbackBanner({
        type: 'info',
        message: 'ส่งคำขอเปลี่ยนอุปกรณ์เรียบร้อยแล้ว กรุณารอ Admin / ผู้จัดการสาขาอนุมัติ',
      });
    } finally {
      setSubmittingDeviceRequest(false);
    }
  };

  // Compute radial visualizer position (normalized inside SVG radar)
  const radarPoint = (() => {
    if (gps.distanceMeters === null) return { x: 100, y: 100, clampedRatio: 0 };
    const maxDisplayDist = Math.max(geofenceConfig.radiusMeters * 1.8, 150);
    const ratio = Math.min(gps.distanceMeters / maxDisplayDist, 0.92);
    // Deterministic angle from lat/lng delta so marker reflects directional offset cleanly
    const dy = (gps.latitude ?? geofenceConfig.latitude) - geofenceConfig.latitude;
    const dx = (gps.longitude ?? geofenceConfig.longitude) - geofenceConfig.longitude;
    const angle = dx === 0 && dy === 0 ? -Math.PI / 4 : Math.atan2(-dy, dx);
    const maxPx = 76;
    return {
      x: 100 + Math.cos(angle) * ratio * maxPx,
      y: 100 + Math.sin(angle) * ratio * maxPx,
      clampedRatio: ratio,
    };
  })();

  const storeRingRadiusPx = (() => {
    const maxDisplayDist = Math.max(geofenceConfig.radiusMeters * 1.8, 150);
    return Math.round((geofenceConfig.radiusMeters / maxDisplayDist) * 76);
  })();

  const isDeviceBlocked = Boolean(deviceVerification && !deviceVerification.allowed);

  const canCheckIn =
    !isReadOnly &&
    !isSubmitting &&
    !isDeviceBlocked &&
    !todayCheckIn &&
    gps.status === 'ready' &&
    gps.withinGeofence &&
    gps.accuracyAcceptable;

  const canCheckOut =
    !isReadOnly &&
    !isSubmitting &&
    !isDeviceBlocked &&
    !!todayCheckIn &&
    !todayCheckOut &&
    gps.status === 'ready' &&
    gps.withinGeofence &&
    gps.accuracyAcceptable;

  const timeString = now.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="space-y-4">
      <PageHeaderBanner
        variant="sub"
        icon={<Navigation size={18} />}
        title="สแกนเวลาตนเอง (GPS Auto Check-in)"
        branchLabel={geofenceConfig.branchLabel}
        subtitle={`กะ: ${employeeShift.shiftName} (${employeeShift.shiftStartTime} – ${employeeShift.shiftEndTime} น.) · อนุโลมสาย ${employeeShift.graceMinutes} นาที · ${
          isOtEnabled
            ? `${
                employeeShift.otTierEnabled && enabledTierSummaryText
                  ? `OT แยกเรท [${enabledTierSummaryText}]`
                  : getOtTypeLabel(employeeShift.otMultiplier)
              } (${
                employeeShift.otCalculationMode === 'actual'
                  ? 'นับนาทีจริง'
                  : `ทุก ${employeeShift.otStepMinutes} นาที`
              }${
                employeeShift.requireMinDailyWorkForOt
                  ? ` · เกิน ${((employeeShift.minDailyWorkMinutesForOt ?? 480) / 60).toFixed(1).replace(/\.0$/, '')} ชม./วัน`
                  : ''
              })`
            : 'ไม่คิด OT'
        } · รัศมี ${geofenceConfig.radiusMeters} ม.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#E8F3F2] border border-[#D4E4E3] flex items-center gap-1.5 text-[10px] md:text-[11px] font-bold text-[#2D4A49] tabular-nums">
              <Clock size={13} className="text-[#5A8A88]" />
              <span>{formatThaiNumericDate(todayStr)}</span>
              <span className="text-[#5A8A88]">·</span>
              <span className="tabular-nums">{timeString}</span>
              {timeSyncMeta.timeSource === 'server' && (
                <span
                  className="ml-0.5 px-1.5 py-0.5 rounded bg-white text-[#5A8A88] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0"
                  title="ซิงค์เวลากับเซิร์ฟเวอร์แล้ว"
                >
                  Server
                </span>
              )}
            </div>
            {onOpenCorrectionsTab && canOpenCorrectionRequest && (
              <button
                type="button"
                onClick={() => onOpenCorrectionsTab('corrections')}
                className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="ยื่นคำขอแก้ไขเวลาย้อนหลังกรณีลืมสแกน"
              >
                <FileClock size={13} className="text-[#5A8A88]" />
                <span>ลืมสแกน / ขอแก้เวลา</span>
              </button>
            )}
            <button
              type="button"
              onClick={requestManualRefresh}
              className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              title="รีเฟรชพิกัด GPS ปัจจุบัน"
            >
              <RefreshCw size={13} className={gps.status === 'locating' ? 'animate-spin text-[#5A8A88]' : 'text-[#5A8A88]'} />
              <span>รีเฟรช GPS</span>
            </button>
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <div className="flex flex-wrap items-center gap-2 text-[10px] md:text-[11px] text-[#2D4A49]">
              <Radio size={14} className={autoModeActive && !employeeShift.requireSelfie ? 'text-emerald-600' : 'text-[#6B8F8E]'} />
              <span className="font-semibold">โหมด Auto Check-in:</span>
              {employeeShift.requireSelfie ? (
                <span className="min-h-[34px] md:min-h-0 md:h-[28px] py-1 md:py-0 px-2.5 rounded-[7px] text-[10px] md:text-[11px] font-semibold border bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3] inline-flex items-center gap-1.5">
                  <Camera size={12} className="text-[#5A8A88]" />
                  <span>บังคับถ่าย Live Selfie ก่อนลงเวลา</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => setAutoModeActive((prev) => !prev)}
                  className={`min-h-[34px] md:min-h-0 md:h-[28px] py-1 md:py-0 px-2.5 rounded-[7px] text-[10px] md:text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                    autoModeActive
                      ? 'bg-[#5A8A88] text-white border-[#5A8A88]'
                      : 'bg-[#F0F5F4] text-[#6B8F8E] border-[#D4E4E3]'
                  }`}
                >
                  {autoModeActive ? 'เปิดใช้งานอยู่' : 'ปิดไว้ (สแกนด้วยตนเอง)'}
                </button>
              )}
              <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                · อุปกรณ์: <strong className="text-[#2D4A49]">{getOrCreateDeviceIdentity().deviceShortId}</strong> ({getOrCreateDeviceIdentity().deviceLabel})
              </span>
            </div>

            {employeeShift.ignored && (
              <div className="flex items-center gap-2 text-[10px] md:text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                <AlertTriangle size={13} className="shrink-0" />
                <span>บัญชีนี้ถูกตั้งค่าเป็น Ignore (ปิด Auto GPS และไม่ต้อง Monitor เวลาเข้า-ออกงาน)</span>
              </div>
            )}

            {!geofenceConfig.isConfigured && (
              <div className="flex items-center gap-2 text-[10px] md:text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                <AlertTriangle size={13} className="shrink-0" />
                <span>กำลังใช้พิกัดอ้างอิงเริ่มต้นของสาขา</span>
                {canEditGeofence && onOpenGeofenceSettings && (
                  <button
                    type="button"
                    onClick={onOpenGeofenceSettings}
                    className="underline font-bold hover:text-amber-900 cursor-pointer ml-1"
                  >
                    ตั้งค่าพิกัดจริง
                  </button>
                )}
              </div>
            )}
          </div>
        }
      />

      {isDeviceBlocked && deviceVerification && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3.5 text-rose-900 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5">
              <Smartphone size={17} className="text-rose-600 shrink-0 mt-0.5" />
              <div className="text-[11px] md:text-[12px] leading-relaxed">
                <p className="font-bold text-rose-800">
                  อุปกรณ์นี้ไม่ได้รับอนุญาตให้ลงเวลาในชื่อ {currentUser.name}
                </p>
                <p className="text-[10px] md:text-[11px] text-rose-700 mt-0.5 tabular-nums">
                  {deviceVerification.reason}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {!isReadOnly && (
                <button
                  type="button"
                  onClick={() => setShowDeviceRequestForm((prev) => !prev)}
                  className="min-h-[44px] md:min-h-0 md:h-[32px] px-3 rounded-[8px] bg-rose-700 hover:bg-rose-800 text-white text-[12px] md:text-[11px] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Send size={12} />
                  <span>ขอเปลี่ยนอุปกรณ์เป็นเครื่องนี้</span>
                </button>
              )}
              {onOpenCorrectionsTab && canOpenDeviceManage && (
                <button
                  type="button"
                  onClick={() => onOpenCorrectionsTab('devices')}
                  className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-rose-100 border border-rose-200 text-rose-800 text-[10px] md:text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  จัดการอุปกรณ์
                </button>
              )}
            </div>
          </div>

          {showDeviceRequestForm && (
            <form
              onSubmit={handleSubmitQuickDeviceRequest}
              className="pt-2.5 border-t border-rose-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <input
                type="text"
                required
                value={deviceChangeReason}
                onChange={(e) => setDeviceChangeReason(e.target.value)}
                placeholder="ระบุเหตุผล เช่น เปลี่ยนโทรศัพท์เครื่องใหม่ / เครื่องเดิมซ่อม หรือแบตหมด..."
                className="flex-1 h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-rose-200 text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-rose-400"
              />
              <button
                type="submit"
                disabled={submittingDeviceRequest || !deviceChangeReason.trim()}
                className="min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-bold cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {submittingDeviceRequest ? 'กำลังส่งคำขอ...' : 'ส่งคำขออนุมัติ'}
              </button>
            </form>
          )}
        </div>
      )}

      {!isDeviceBlocked &&
        employeeShift.requireSelfie &&
        geofenceConfig.autoCheckinEnabled &&
        gps.withinGeofence &&
        gps.accuracyAcceptable &&
        (!todayCheckIn || (todayCheckIn && !todayCheckOut && geofenceConfig.autoCheckoutEnabled)) && (
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-[#D4E4E3] bg-[#E8F3F2] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold">
            <Camera size={15} className="text-[#5A8A88] shrink-0" />
            <span>
              คุณอยู่ในพื้นที่สาขาแล้ว — บัญชีนี้บังคับยืนยันตัวตนด้วยกล้องหน้า กรุณากดปุ่ม{' '}
              <strong>
                {!todayCheckIn ? 'ถ่าย Selfie & Check-in' : 'ถ่าย Selfie & Check-out'}
              </strong>{' '}
              ด้านล่างเพื่อลงเวลา
            </span>
          </div>
        )}

      {timeSyncMeta.hasClockDrift && (
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 text-[10px] md:text-[11px] font-medium">
          <AlertTriangle size={15} className="text-amber-600 shrink-0" />
          <span className="tabular-nums">
            ตรวจพบเวลาในเครื่องของคุณคลาดเคลื่อนจากเซิร์ฟเวอร์ประมาณ{' '}
            <strong>{Math.round(Math.abs(timeSyncMeta.clockOffsetSec) / 60)} นาที</strong> — ระบบใช้เวลาเซิร์ฟเวอร์จริงในการบันทึกและประเมินสถานะเข้า-ออกงาน
          </span>
        </div>
      )}

      {feedbackBanner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-[10px] md:text-[11px] font-medium ${
            feedbackBanner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedbackBanner.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-[#E8F3F2] border-[#D4E4E3] text-[#2D4A49]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedbackBanner.type === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="shrink-0" />
            )}
            <span>{feedbackBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedbackBanner(null)}
            className="min-h-[34px] md:min-h-0 px-2 text-[10px] md:text-[11px] underline opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            ปิด
          </button>
        </div>
      )}

      {/* 2-Column Balanced Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Live GPS Geofence & Scan Controls */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] flex flex-col justify-between space-y-5">
          <div className="flex flex-col sm:flex-row items-center gap-5">
            {/* Technical Radial Geofence Visualizer */}
            <div className="shrink-0 flex flex-col items-center">
              <svg
                viewBox="0 0 200 200"
                className="w-44 h-44 rounded-full bg-[#F8FCFC] border border-[#D4E4E3]"
                role="img"
                aria-label="แผนภาพระยะห่างจากพิกัดสาขา"
              >
                {/* Outer reference ring */}
                <circle cx="100" cy="100" r="82" fill="none" stroke="#D4E4E3" strokeDasharray="3 3" strokeWidth="1" />
                {/* Crosshair axes */}
                <line x1="100" y1="14" x2="100" y2="186" stroke="#E8F3F2" strokeWidth="1" />
                <line x1="14" y1="100" x2="186" y2="100" stroke="#E8F3F2" strokeWidth="1" />
                {/* Allowed geofence radius circle */}
                <circle
                  cx="100"
                  cy="100"
                  r={storeRingRadiusPx}
                  fill={gps.withinGeofence ? 'rgba(16, 185, 129, 0.12)' : 'rgba(90, 138, 136, 0.10)'}
                  stroke={gps.withinGeofence ? '#10B981' : '#5A8A88'}
                  strokeWidth="1.75"
                />
                {/* Store anchor point */}
                <circle cx="100" cy="100" r="4.5" fill="#2D4A49" />
                <text x="100" y="91" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#2D4A49">
                  สาขา
                </text>
                {/* Employee live GPS point */}
                {gps.status === 'ready' && (
                  <>
                    <line
                      x1="100"
                      y1="100"
                      x2={radarPoint.x}
                      y2={radarPoint.y}
                      stroke={gps.withinGeofence ? '#059669' : '#E11D48'}
                      strokeWidth="1.5"
                      strokeDasharray="2 2"
                    />
                    <circle
                      cx={radarPoint.x}
                      cy={radarPoint.y}
                      r="6"
                      fill={gps.withinGeofence ? '#10B981' : '#E11D48'}
                      stroke="#FFFFFF"
                      strokeWidth="2"
                    />
                  </>
                )}
              </svg>
              <span className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-2 tabular-nums">
                รัศมีอนุญาต: {geofenceConfig.radiusMeters} ม.
              </span>
            </div>

            {/* Live GPS Metrics */}
            <div className="flex-1 w-full space-y-3">
              <div>
                <p className="text-[10px] md:text-[11px] font-semibold text-[#6B8F8E]">สถานะสัญญาณ GPS ปัจจุบัน</p>
                <div className="mt-1 flex items-center gap-2">
                  {gps.status === 'locating' && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] md:text-[13px] font-bold text-amber-700">
                      <RefreshCw size={15} className="animate-spin" /> กำลังค้นหาพิกัด GPS...
                    </span>
                  )}
                  {gps.status === 'ready' && gps.withinGeofence && gps.accuracyAcceptable && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] md:text-[13px] font-bold text-emerald-700">
                      <CheckCircle2 size={16} /> อยู่ในพื้นที่สาขา พร้อมลงเวลา
                    </span>
                  )}
                  {gps.status === 'ready' && gps.withinGeofence && !gps.accuracyAcceptable && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] md:text-[13px] font-bold text-amber-700 tabular-nums">
                      <AlertTriangle size={16} /> ความแม่นยำ GPS ต่ำเกินไป (±{gps.accuracyMeters} ม.)
                    </span>
                  )}
                  {gps.status === 'ready' && !gps.withinGeofence && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] md:text-[13px] font-bold text-rose-700">
                      <AlertTriangle size={16} /> อยู่นอกพื้นที่ที่กำหนด
                    </span>
                  )}
                  {(gps.status === 'denied' || gps.status === 'unavailable' || gps.status === 'error') && (
                    <span className="inline-flex items-center gap-1.5 text-[12px] md:text-[13px] font-bold text-rose-700">
                      <AlertTriangle size={16} /> ไม่สามารถรับพิกัด GPS
                    </span>
                  )}
                </div>
                {gps.errorMessage && (
                  <p className="text-[10px] md:text-[11px] text-rose-600 mt-1">{gps.errorMessage}</p>
                )}
              </div>

              {/* Clean Metric Grid (No nested bordered card stack — hairline divider grid) */}
              <div className="grid grid-cols-2 gap-x-4 gap-y-2.5 pt-3 border-t border-[#E8F3F2] text-[11px] md:text-[12px]">
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">ระยะห่างจากสาขา</span>
                  <span
                    className={`font-bold text-base tabular-nums ${
                      gps.distanceMeters === null
                        ? 'text-slate-400'
                        : gps.withinGeofence
                          ? 'text-emerald-700'
                          : 'text-rose-600'
                    }`}
                  >
                    {formatDistanceMeters(gps.distanceMeters)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">ความคลาดเคลื่อน GPS</span>
                  <span className="font-bold text-base text-[#2D4A49] tabular-nums">
                    {gps.accuracyMeters !== null ? `±${gps.accuracyMeters} ม.` : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">พิกัดของคุณ</span>
                  <span className="text-[11px] md:text-[12px] font-medium text-[#2D4A49] tabular-nums">
                    {gps.latitude !== null && gps.longitude !== null
                      ? `${gps.latitude.toFixed(5)}, ${gps.longitude.toFixed(5)}`
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] block">อัปเดตล่าสุด</span>
                  <span className="text-[11px] md:text-[12px] font-medium text-[#2D4A49] tabular-nums">
                    {gps.lastUpdatedAt || '—'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Note & Action Buttons */}
          <div className="pt-4 border-t border-[#E8F3F2] space-y-3">
            <div>
              <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                หมายเหตุเพิ่มเติม (ถ้ามี)
              </label>
              <input
                type="text"
                disabled={isReadOnly || (!!todayCheckIn && !!todayCheckOut)}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="เช่น เข้ากะเช้าช่วยเตรียมเบเกอรี่ / ออกตรวจสาขา..."
                className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88] disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={!canCheckIn}
                onClick={() => handleManualAction('check_in')}
                className="min-h-[44px] md:min-h-0 md:h-[42px] px-4 rounded-xl bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap tabular-nums"
              >
                {employeeShift.requireSelfie && !todayCheckIn ? (
                  <Camera size={15} />
                ) : (
                  <LogIn size={15} />
                )}
                <span>
                  {todayCheckIn
                    ? `เข้างานแล้ว (${todayCheckIn.timeDisplay})`
                    : employeeShift.requireSelfie
                      ? 'ถ่าย Selfie & Check-in'
                      : 'สแกนเข้างาน (Check-in)'}
                </span>
              </button>

              <button
                type="button"
                disabled={!canCheckOut}
                onClick={() => handleManualAction('check_out')}
                className="min-h-[44px] md:min-h-0 md:h-[42px] px-4 rounded-xl bg-[#5A8A88] hover:bg-[#497573] text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap tabular-nums"
              >
                {employeeShift.requireSelfie && todayCheckIn && !todayCheckOut ? (
                  <Camera size={15} />
                ) : (
                  <LogOut size={15} />
                )}
                <span>
                  {todayCheckOut
                    ? `ออกงานแล้ว (${todayCheckOut.timeDisplay})`
                    : employeeShift.requireSelfie
                      ? 'ถ่าย Selfie & Check-out'
                      : 'สแกนออกงาน (Check-out)'}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Right: Today's Personal Attendance Card */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#E8F3F2] pb-3">
              <div>
                <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">สรุปเวลาทำงานวันนี้ของคุณ</h2>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                  {currentUser.name} · {currentUser.role}
                </p>
              </div>
              <ShieldCheck size={18} className="text-[#5A8A88]" />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between py-2 border-b border-[#F0F5F4]">
                <div>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">เวลาเข้างาน (Check-in)</p>
                  <p className="text-lg font-bold text-[#2D4A49] tabular-nums mt-0.5">
                    {todayCheckIn ? todayCheckIn.timeDisplay : '— : — : —'}
                  </p>
                </div>
                <div className="text-right">
                  {todayCheckIn ? (
                    <>
                      <span
                        className={`text-[11px] md:text-[12px] font-bold ${
                          todayCheckIn.status === 'late' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {getStatusLabelTH(todayCheckIn.status)}
                      </span>
                      <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
                        {todayCheckIn.mode === 'auto' ? 'Auto GPS' : 'Manual'} · {formatDistanceMeters(todayCheckIn.distanceMeters)}
                      </p>
                    </>
                  ) : (
                    <span className="text-[11px] md:text-[12px] text-slate-400 font-medium">ยังไม่สแกนเข้างาน</span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between py-2 border-b border-[#F0F5F4]">
                <div>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E]">เวลาออกงาน (Check-out)</p>
                  <p className="text-lg font-bold text-[#2D4A49] tabular-nums mt-0.5">
                    {todayCheckOut ? todayCheckOut.timeDisplay : '— : — : —'}
                  </p>
                </div>
                <div className="text-right">
                  {todayCheckOut ? (
                    <>
                      <span
                        className={`text-[11px] md:text-[12px] font-bold ${
                          todayCheckOut.status === 'early_out' ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {getStatusLabelTH(todayCheckOut.status)}
                      </span>
                      <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
                        {todayCheckOut.mode === 'auto' ? 'Auto GPS' : 'Manual'} · {formatDistanceMeters(todayCheckOut.distanceMeters)}
                      </p>
                    </>
                  ) : isStaleMissingCheckout ? (
                    <span className="text-[11px] md:text-[12px] text-amber-700 font-bold">
                      ค้างสแกนออก (หยุดนับ OT)
                    </span>
                  ) : (
                    <span className="text-[11px] md:text-[12px] text-slate-400 font-medium">
                      {todayCheckIn ? 'กำลังปฏิบัติงาน' : 'รอเข้างาน'}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between pt-1 pb-2 border-b border-[#F0F5F4]">
                <div>
                  <span className="text-[11px] md:text-[12px] font-semibold text-[#6B8F8E] block">ระยะเวลาทำงานรวมวันนี้</span>
                  {todayCheckIn && !todayCheckOut && (
                    <span
                      className={`text-[10px] md:text-[11px] ${
                        isStaleMissingCheckout ? 'text-amber-700 font-semibold' : 'text-[#6B8F8E]'
                      }`}
                    >
                      {isStaleMissingCheckout
                        ? `เกินเวลาเลิกกะเกิน ${missingCheckoutState?.cutoffHours ?? 2} ชม. · กรุณาสแกนออกหรือยื่นขอแก้เวลา`
                        : 'กำลังนับเวลาทำงานแบบ Real-time'}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[12px] md:text-[13px] font-bold tabular-nums ${
                    isStaleMissingCheckout ? 'text-amber-800' : 'text-[#2D4A49]'
                  }`}
                >
                  {workDurationText}
                </span>
              </div>

              <div className="flex items-center justify-between pt-1">
                <div>
                  <span className="text-[11px] md:text-[12px] font-semibold text-[#5A8A88] block">
                    โอที (OT) ·{' '}
                    {employeeShift.otTierEnabled && enabledTierSummaryText
                      ? 'คิดแยกเรทตามช่วงเวลา'
                      : getOtTypeLabel(activeOtMultiplier)}
                  </span>
                  <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                    {isOtEnabled
                      ? `${employeeShift.shiftName} · ${
                          employeeShift.otTierEnabled && enabledTierSummaryText
                            ? enabledTierSummaryText
                            : employeeShift.isOvertimeSchedule || employeeShift.isDayOff
                              ? 'คิดเวลาทำงานเป็น OT'
                              : `เลิก ${employeeShift.shiftEndTime} น.`
                        } · ${
                          employeeShift.otCalculationMode === 'actual'
                            ? 'นับตามเวลาจริง'
                            : `คิดทุก ${employeeShift.otStepMinutes} นาที`
                        }`
                      : `${employeeShift.shiftName} · ไม่คิดโอที`}
                  </span>
                </div>
                <div className="text-right">
                  {!todayCheckIn ? (
                    <span className="text-[12px] md:text-[13px] font-bold text-slate-400 tabular-nums">—</span>
                  ) : isStaleMissingCheckout ? (
                    <>
                      <span className="text-[12px] md:text-[13px] font-bold text-amber-700 tabular-nums block">
                        หยุดนับ OT
                      </span>
                      <span className="text-[10px] md:text-[11px] text-amber-700 tabular-nums">
                        ค้างสแกนออก (&gt; {missingCheckoutState?.cutoffHours ?? 2} ชม.)
                      </span>
                    </>
                  ) : !isOtEnabled ? (
                    <span className="text-[11px] md:text-[12px] font-medium text-slate-400">ไม่คิดโอที</span>
                  ) : computedOtMinutes > 0 ? (
                    <>
                      <span className="text-[12px] md:text-[13px] font-bold text-emerald-700 tabular-nums block">
                        +{formatOtHours(computedOtMinutes)}
                      </span>
                      <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums block">
                        {activeOtEntries.length > 1
                          ? formatOtBreakdownText(computedOtBreakdown, activeOtMultiplier, computedOtMinutes)
                          : `${formatOtDuration(computedOtMinutes)} · ${
                              isLiveOtAccruing
                                ? 'สะสมขณะปฏิบัติงาน'
                                : getOtTypeLabel(activeOtEntries[0]?.multiplier ?? activeOtMultiplier)
                            }`}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-[12px] md:text-[13px] font-bold text-[#6B8F8E] tabular-nums block">
                        0.00 ชม.
                      </span>
                      <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
                        {isLiveOtAccruing
                          ? employeeShift.isOvertimeSchedule || employeeShift.isDayOff
                            ? 'กำลังสะสม OT'
                            : employeeShift.otTierEnabled && enabledTierSummaryText
                              ? `เกณฑ์เรท: ${enabledTierSummaryText}`
                              : `เริ่มนับหลัง ${employeeShift.shiftEndTime} น.`
                          : 'ไม่เข้าเกณฑ์โอที'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <p className="text-[10px] md:text-[11px] text-[#6B8F8E] pt-3 border-t border-[#E8F3F2] mt-4 leading-relaxed">
            หมายเหตุ: การสแกนอัตโนมัติ (Auto GPS) จะทำงานทันทีเมื่อเปิดหน้านี้และอยู่ในรัศมีสาขาที่กำหนด พร้อมอัปเดตประวัติไปยังระบบหลักแบบ Real-time
          </p>
        </section>
      </div>

      {/* Today's Personal Check-in Log Table (Strictly filtered to currentUser) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-[12px] md:text-[13px] font-bold text-[#2D4A49]">
            ประวัติการสแกนเวลาของคุณวันนี้ — {currentUser.name}
          </h3>
          <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums">
            ทั้งหมด {myTodayRecords.length} รายการ
          </span>
        </div>

        <StandardTableCard>
          <StandardTable minWidthClassName="min-w-[680px]">
            <StandardThead>
              <StandardHeaderRow>
                <StandardTh>เวลา</StandardTh>
                <StandardTh>ประเภท</StandardTh>
                <StandardTh>วิธีสแกน</StandardTh>
                <StandardTh align="right">ระยะห่าง</StandardTh>
                <StandardTh>สถานะ</StandardTh>
                <StandardTh align="right">โอที (OT)</StandardTh>
              </StandardHeaderRow>
            </StandardThead>
            <StandardTbody>
              {myTodayRecords.length === 0 ? (
                <StandardTableEmpty
                  colSpan={6}
                  icon={<MapPin size={20} />}
                  title="คุณยังไม่มีรายการสแกนเวลาในวันนี้"
                  description="เมื่อคุณเข้าสู่พื้นที่สาขา ระบบ Auto GPS หรือการกดสแกนจะบันทึกและแสดงผลเฉพาะของคุณที่นี่"
                />
              ) : (
                myTodayRecords.map((rec) => {
                  const recDate = new Date(rec.recordedAt);
                  const recOtRes =
                    rec.type === 'check_out' && isOtEnabled && !Number.isNaN(recDate.getTime())
                      ? calculateShiftOtBreakdown({
                          checkOutDate: recDate,
                          checkInDate: validCheckInDate,
                          shift: employeeShift,
                        })
                      : null;
                  const recOtMinutes = recOtRes ? recOtRes.totalMinutes : 0;
                  const recOtBreakdown = recOtRes && recOtRes.totalMinutes > 0 ? recOtRes.breakdown : rec.otBreakdown;
                  const recOtEntries = getOrderedOtBreakdownEntries(recOtBreakdown);
                  const recOtMult =
                    employeeShift.otTierEnabled && recOtRes && recOtMinutes > 0
                      ? recOtRes.primaryMultiplier
                      : (rec.otMultiplier ?? employeeShift.otMultiplier);
                  return (
                    <StandardTr key={rec.id}>
                      <StandardTd nowrap className="tabular-nums font-semibold">
                        {rec.timeDisplay}
                      </StandardTd>
                      <StandardTd nowrap>
                        <span
                          className={`font-semibold ${
                            rec.type === 'check_in' ? 'text-[#2D4A49]' : 'text-[#5A8A88]'
                          }`}
                        >
                          {rec.type === 'check_in' ? 'เข้างาน' : 'ออกงาน'}
                        </span>
                      </StandardTd>
                      <StandardTd nowrap className="text-[#6B8F8E]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{rec.mode === 'auto' ? 'Auto GPS' : 'Manual'}</span>
                          {rec.selfieUrl && (
                            <button
                              type="button"
                              onClick={() => setPreviewSelfieRec(rec)}
                              className="h-[28px] md:h-[26px] px-2 rounded-[6px] bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Camera size={10} />
                              <span>ดูรูป</span>
                            </button>
                          )}
                          {rec.correctedBy && (
                            <span className="px-2 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                              แก้เวลาโดย {rec.correctedBy}
                            </span>
                          )}
                        </div>
                        {rec.deviceShortId && (
                          <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums mt-0.5">
                            {rec.deviceShortId}
                          </div>
                        )}
                      </StandardTd>
                      <StandardTd align="right" nowrap className="tabular-nums">
                        {formatDistanceMeters(rec.distanceMeters)}
                      </StandardTd>
                      <StandardTd nowrap>
                        <span
                          className={`font-semibold whitespace-nowrap ${
                            rec.status === 'on_time' || rec.status === 'completed'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {getStatusLabelTH(rec.status)}
                        </span>
                      </StandardTd>
                      <StandardTd align="right" nowrap className="tabular-nums">
                        {rec.type === 'check_out' ? (
                          !isOtEnabled ? (
                            <span className="text-slate-400">ไม่คิดโอที</span>
                          ) : recOtMinutes > 0 ? (
                            recOtEntries.length > 1 ? (
                              <span className="font-bold text-emerald-700 whitespace-nowrap">
                                {formatOtBreakdownText(recOtBreakdown, recOtMult, recOtMinutes)} (รวม +{formatOtHours(recOtMinutes)})
                              </span>
                            ) : (
                              <span className="font-bold text-emerald-700 whitespace-nowrap">
                                {getOtTypeLabel(recOtEntries[0]?.multiplier ?? recOtMult)} · +{formatOtHours(recOtMinutes)}
                              </span>
                            )
                          ) : (
                            <span className="text-[#6B8F8E]">0.00 ชม.</span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </StandardTd>
                    </StandardTr>
                  );
                })
              )}
            </StandardTbody>
          </StandardTable>
        </StandardTableCard>
      </div>

      {/* Personal Attendance Calendar & Monthly Monitor (DESIGN_STANDARD.md §11) */}
      <AttendanceCalendar
        mode="personal"
        currentBranch={currentUser.branch}
        currentUserName={currentUser.name}
        geofenceConfig={geofenceConfig}
        attendanceRecords={attendanceRecords}
        now={now}
        onPreviewSelfie={setPreviewSelfieRec}
      />

      {/* Live Selfie Camera Modal */}
      {pendingSelfieType && (
        <LiveSelfieCameraModal
          open={Boolean(pendingSelfieType)}
          attendanceType={pendingSelfieType}
          userName={currentUser.name}
          branchLabel={geofenceConfig.branchLabel}
          onClose={() => setPendingSelfieType(null)}
          onConfirm={async (selfie) => {
            const target = pendingSelfieType;
            setPendingSelfieType(null);
            if (target) {
              await submitManualAttendance(target, selfie);
            }
          }}
        />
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
                หลักฐาน Live Selfie · {previewSelfieRec.userName} ({previewSelfieRec.timeDisplay})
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
            <div className="p-4 bg-[#F8FCFC]">
              <img
                src={previewSelfieRec.selfieUrl}
                alt={`Selfie ${previewSelfieRec.userName}`}
                className="w-full rounded-xl border border-[#D4E4E3] object-contain max-h-[65vh]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
