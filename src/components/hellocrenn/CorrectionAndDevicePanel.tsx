import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileClock,
  Smartphone,
  ScrollText,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Send,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AttendanceAuditLog,
  AttendanceCorrectionRequest,
  AttendanceRecord,
  AttendanceType,
  BranchGeofenceConfig,
  DeviceChangeRequest,
  EmployeeDeviceBinding,
} from '../../types/hellocrenn';
import {
  appendAuditLog,
  fetchAuditLogs,
  fetchCorrectionRequests,
  fetchDeviceBindings,
  fetchDeviceChangeRequests,
  getOrCreateDeviceIdentity,
  getSyncedNow,
  reviewCorrectionRequest,
  reviewDeviceChangeRequest,
  revokeEmployeeDeviceBinding,
  submitCorrectionRequest,
  submitDeviceChangeRequest,
} from '../../utils/attendanceSecurity';
import { resolveEmployeeShift } from '../../utils/gpsUtils';
import {
  PageHeaderBanner,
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
  SaveButton,
  STANDARD_NATIVE_SELECT_CLASS,
  toLocalDateStr,
  formatThaiNumericDate,
} from '../ui';

import { PagePermission, resolveChildPermission } from '../../utils/permissions';

type SubTab = 'corrections' | 'devices' | 'audit';

interface CorrectionAndDevicePanelProps {
  currentUser: {
    name: string;
    role: string;
    branch: string;
  };
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  canApproveRequests: boolean;
  isReadOnly?: boolean;
  initialSubTab?: SubTab;
  subTabPermissions?: {
    corrections: PagePermission;
    devices: PagePermission;
    audit: PagePermission;
  };
  onRecordsUpdated: (nextRecords: AttendanceRecord[]) => void;
  onPendingCountChange?: (count: number) => void;
}

const getAuditActionBadge = (
  actionType: AttendanceAuditLog['actionType']
): { label: string; cls: string } => {
  switch (actionType) {
    case 'device_bound':
      return { label: 'ผูกอุปกรณ์', cls: 'bg-brand-tint text-brand-dark border-brand-border' };
    case 'device_change_requested':
      return { label: 'ขอเปลี่ยนเครื่อง', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'device_change_approved':
      return { label: 'อนุมัติเปลี่ยนเครื่อง', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'device_change_rejected':
      return { label: 'ปฏิเสธเปลี่ยนเครื่อง', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'device_revoked':
      return { label: 'ปลดการผูกเครื่อง', cls: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'correction_requested':
      return { label: 'ยื่นขอแก้เวลา', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'correction_approved':
      return { label: 'อนุมัติแก้เวลา', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'correction_rejected':
      return { label: 'ปฏิเสธแก้เวลา', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'admin_checkout':
      return { label: 'Admin Check-out แทน', cls: 'bg-status-info-bg text-status-info border-status-info-border' };
    case 'shift_swap_requested':
      return { label: 'ขอแลกเวร/วันหยุด', cls: 'bg-sky-50 text-sky-700 border-sky-200' };
    case 'shift_swap_peer_accepted':
      return { label: 'เพื่อนร่วมงานตกลงแลกเวร', cls: 'bg-brand-tint text-brand-accent-text border-brand-border-strong' };
    case 'ot_reevaluated':
      return { label: 'ปัดรอบคำนวณ OT ซ้ำ', cls: 'bg-status-info-bg text-status-info border-status-info-border' };
    case 'shift_swap_peer_declined':
      return { label: 'เพื่อนร่วมงานปฏิเสธแลกเวร', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'shift_swap_approved':
      return { label: 'อนุมัติแลกเวร/วันหยุด', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
    case 'shift_swap_rejected':
      return { label: 'ไม่อนุมัติแลกเวร', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
    case 'shift_swap_cancelled':
      return { label: 'ยกเลิกคำขอแลกเวร', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
    default:
      return { label: actionType, cls: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
};

export const CorrectionAndDevicePanel: React.FC<CorrectionAndDevicePanelProps> = ({
  currentUser,
  geofenceConfig,
  attendanceRecords,
  canApproveRequests,
  isReadOnly = false,
  initialSubTab = 'corrections',
  subTabPermissions,
  onRecordsUpdated,
  onPendingCountChange,
}) => {
  const basePanelPerm: PagePermission = isReadOnly ? 'read' : 'edit';
  const permCorrections = resolveChildPermission(
    basePanelPerm,
    subTabPermissions?.corrections ?? basePanelPerm
  );
  const permDevices = resolveChildPermission(
    basePanelPerm,
    subTabPermissions?.devices ?? basePanelPerm
  );
  const permAudit = resolveChildPermission(
    basePanelPerm,
    subTabPermissions?.audit ?? basePanelPerm
  );

  const visibleSubTabs = useMemo<SubTab[]>(() => {
    const list: SubTab[] = [];
    if (permCorrections !== 'hidden') list.push('corrections');
    if (permDevices !== 'hidden') list.push('devices');
    if (permAudit !== 'hidden') list.push('audit');
    return list;
  }, [permCorrections, permDevices, permAudit]);

  const canEditCorrections = permCorrections === 'edit';
  const canEditDevices = permDevices === 'edit';
  const effectiveCanApproveCorrections = canApproveRequests && canEditCorrections;
  const effectiveCanApproveDevices = canApproveRequests && canEditDevices;

  const resolveAllowedSubTab = useCallback(
    (target: SubTab): SubTab => {
      if (visibleSubTabs.includes(target)) return target;
      return visibleSubTabs[0] || target;
    },
    [visibleSubTabs]
  );

  const [subTab, setSubTab] = useState<SubTab>(() => resolveAllowedSubTab(initialSubTab));
  const [loading, setLoading] = useState<boolean>(true);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  const [correctionRequests, setCorrectionRequests] = useState<AttendanceCorrectionRequest[]>([]);
  const [deviceBindings, setDeviceBindings] = useState<EmployeeDeviceBinding[]>([]);
  const [deviceRequests, setDeviceRequests] = useState<DeviceChangeRequest[]>([]);
  const [auditLogs, setAuditLogs] = useState<AttendanceAuditLog[]>([]);

  // Correction Request Form State
  const todayStr = toLocalDateStr(getSyncedNow().date);
  const [targetDate, setTargetDate] = useState<string>(todayStr);
  const [corrType, setCorrType] = useState<AttendanceType>('check_in');
  const [requestedHHMM, setRequestedHHMM] = useState<string>('08:00');
  const [corrReason, setCorrReason] = useState<string>('');
  const [submittingCorr, setSubmittingCorr] = useState<boolean>(false);

  // Device Change Form State
  const [deviceReason, setDeviceReason] = useState<string>('');
  const [submittingDevice, setSubmittingDevice] = useState<boolean>(false);

  // Review modal/inline state
  const [reviewingTarget, setReviewingTarget] = useState<{
    kind: 'correction' | 'device';
    id: string;
    decision: 'approved' | 'rejected';
    title: string;
  } | null>(null);
  const [reviewNote, setReviewNote] = useState<string>('');
  const [processingReview, setProcessingReview] = useState<boolean>(false);

  // Audit filter
  const [auditSearch, setAuditSearch] = useState<string>('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');

  const currentDevice = useMemo(() => getOrCreateDeviceIdentity(), []);

  useEffect(() => {
    setSubTab(resolveAllowedSubTab(initialSubTab));
  }, [initialSubTab, resolveAllowedSubTab]);

  useEffect(() => {
    if (visibleSubTabs.length > 0 && !visibleSubTabs.includes(subTab)) {
      setSubTab(visibleSubTabs[0]);
    }
  }, [subTab, visibleSubTabs]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [corrs, bindings, devReqs, logs] = await Promise.all([
        fetchCorrectionRequests(currentUser.branch),
        fetchDeviceBindings(currentUser.branch),
        fetchDeviceChangeRequests(currentUser.branch),
        fetchAuditLogs(currentUser.branch),
      ]);
      setCorrectionRequests(corrs);
      setDeviceBindings(bindings);
      setDeviceRequests(devReqs);
      setAuditLogs(logs);
    } finally {
      setLoading(false);
    }
  }, [currentUser.branch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const pendingCorrectionCount = useMemo(
    () => correctionRequests.filter((r) => r.status === 'pending').length,
    [correctionRequests]
  );
  const pendingDeviceCount = useMemo(
    () => deviceRequests.filter((r) => r.status === 'pending').length,
    [deviceRequests]
  );

  useEffect(() => {
    const visiblePending =
      (permCorrections !== 'hidden' ? pendingCorrectionCount : 0) +
      (permDevices !== 'hidden' ? pendingDeviceCount : 0);
    onPendingCountChange?.(visiblePending);
  }, [permCorrections, permDevices, pendingCorrectionCount, pendingDeviceCount, onPendingCountChange]);

  // Existing record on selected date/type for current user
  const matchedExistingRecord = useMemo(() => {
    const cleanUser = currentUser.name.trim().toLowerCase();
    return (
      attendanceRecords.find(
        (r) =>
          r.branch === currentUser.branch &&
          r.date === targetDate &&
          r.userName.trim().toLowerCase() === cleanUser &&
          r.type === corrType
      ) || null
    );
  }, [attendanceRecords, currentUser.branch, currentUser.name, targetDate, corrType]);

  // Suggest shift default time when user switches type or date
  useEffect(() => {
    if (matchedExistingRecord?.timeDisplay) {
      setRequestedHHMM(matchedExistingRecord.timeDisplay.slice(0, 5));
      return;
    }
    const parsedDate = new Date(`${targetDate}T12:00:00`);
    const shift = resolveEmployeeShift(
      geofenceConfig,
      currentUser.name,
      Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate
    );
    setRequestedHHMM(corrType === 'check_in' ? shift.shiftStartTime : shift.shiftEndTime);
  }, [matchedExistingRecord, targetDate, corrType, geofenceConfig, currentUser.name]);

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditCorrections || submittingCorr) return;
    if (!targetDate || !requestedHHMM) {
      setBanner({ type: 'error', message: 'กรุณาระบุวันที่และเวลาที่ต้องการแก้ไขให้ครบถ้วน' });
      return;
    }
    if (!corrReason.trim()) {
      setBanner({ type: 'error', message: 'กรุณาระบุเหตุผลในการขอแก้ไขเวลาย้อนหลัง' });
      return;
    }

    setSubmittingCorr(true);
    setBanner(null);
    try {
      const res = await submitCorrectionRequest({
        branch: currentUser.branch,
        userName: currentUser.name,
        userRole: currentUser.role,
        targetDate,
        type: corrType,
        requestKind: matchedExistingRecord ? 'edit_time' : 'add_missing',
        originalRecordId: matchedExistingRecord?.id,
        originalTimeDisplay: matchedExistingRecord?.timeDisplay,
        requestedTimeHHMM: requestedHHMM,
        reason: corrReason.trim(),
      });
      setCorrectionRequests(res.requests);
      setCorrReason('');
      setAuditLogs(await fetchAuditLogs(currentUser.branch));
      setBanner({
        type: 'success',
        message: 'ส่งคำขอแก้ไขเวลาเรียบร้อยแล้ว รอ Admin / ผู้จัดการสาขาตรวจสอบอนุมัติ',
      });
    } finally {
      setSubmittingCorr(false);
    }
  };

  const handleSubmitDeviceChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditDevices || submittingDevice) return;
    if (!deviceReason.trim()) {
      setBanner({ type: 'error', message: 'กรุณาระบุเหตุผลในการขอเปลี่ยนอุปกรณ์' });
      return;
    }

    setSubmittingDevice(true);
    setBanner(null);
    try {
      const res = await submitDeviceChangeRequest({
        branch: currentUser.branch,
        userName: currentUser.name,
        userRole: currentUser.role,
        reason: deviceReason.trim(),
      });
      setDeviceRequests(res.requests);
      setDeviceReason('');
      setAuditLogs(await fetchAuditLogs(currentUser.branch));
      setBanner({
        type: 'success',
        message: `ส่งคำขอผูกอุปกรณ์ใหม่ (${currentDevice.deviceShortId}) เรียบร้อยแล้ว`,
      });
    } finally {
      setSubmittingDevice(false);
    }
  };

  const handleConfirmReview = async () => {
    if (!reviewingTarget || processingReview) return;
    const canApproveThis =
      reviewingTarget.kind === 'correction'
        ? effectiveCanApproveCorrections
        : effectiveCanApproveDevices;
    if (!canApproveThis) return;
    setProcessingReview(true);
    setBanner(null);
    try {
      if (reviewingTarget.kind === 'correction') {
        const res = await reviewCorrectionRequest({
          branch: currentUser.branch,
          requestId: reviewingTarget.id,
          decision: reviewingTarget.decision,
          reviewerName: currentUser.name,
          reviewerRole: currentUser.role,
          reviewNote: reviewNote.trim() || undefined,
          geofenceConfig,
          attendanceRecords,
        });
        setCorrectionRequests(res.requests);
        onRecordsUpdated(res.nextRecords);
        setAuditLogs(await fetchAuditLogs(currentUser.branch));
        setBanner({
          type: 'success',
          message:
            reviewingTarget.decision === 'approved'
              ? 'อนุมัติคำขอแก้ไขเวลาและอัปเดต OT ในระบบเรียบร้อยแล้ว'
              : 'ปฏิเสธคำขอแก้ไขเวลาเรียบร้อยแล้ว',
        });
      } else {
        const res = await reviewDeviceChangeRequest({
          branch: currentUser.branch,
          requestId: reviewingTarget.id,
          decision: reviewingTarget.decision,
          reviewerName: currentUser.name,
          reviewerRole: currentUser.role,
          reviewNote: reviewNote.trim() || undefined,
        });
        setDeviceRequests(res.requests);
        setDeviceBindings(res.bindings);
        setAuditLogs(await fetchAuditLogs(currentUser.branch));
        setBanner({
          type: 'success',
          message:
            reviewingTarget.decision === 'approved'
              ? 'อนุมัติเปลี่ยนอุปกรณ์ให้พนักงานเรียบร้อยแล้ว'
              : 'ปฏิเสธคำขอเปลี่ยนอุปกรณ์เรียบร้อยแล้ว',
        });
      }
      setReviewingTarget(null);
      setReviewNote('');
    } finally {
      setProcessingReview(false);
    }
  };

  const handleRevokeBinding = async (binding: EmployeeDeviceBinding) => {
    if (!effectiveCanApproveDevices) return;
    const next = await revokeEmployeeDeviceBinding({
      branch: currentUser.branch,
      bindingId: binding.id,
      actorName: currentUser.name,
      actorRole: currentUser.role,
      reason: 'ปลดการผูกเครื่องโดยผู้ดูแลระบบ',
    });
    setDeviceBindings(next);
    setAuditLogs(await fetchAuditLogs(currentUser.branch));
    setBanner({
      type: 'success',
      message: `ปลดการผูกอุปกรณ์ ${binding.deviceShortId} ของ ${binding.userName} แล้ว`,
    });
  };

  const handleBindCurrentDeviceAsSelf = async () => {
    if (!effectiveCanApproveDevices) return;
    // Submit as instant approved if Admin, otherwise submit change request
    if (effectiveCanApproveDevices) {
      const { created } = await submitDeviceChangeRequest({
        branch: currentUser.branch,
        userName: currentUser.name,
        userRole: currentUser.role,
        reason: 'ผูกอุปกรณ์หลักของผู้ดูแลระบบ',
      });
      const res = await reviewDeviceChangeRequest({
        branch: currentUser.branch,
        requestId: created.id,
        decision: 'approved',
        reviewerName: currentUser.name,
        reviewerRole: currentUser.role,
        reviewNote: 'ยืนยันผูกอุปกรณ์ตนเอง',
      });
      setDeviceRequests(res.requests);
      setDeviceBindings(res.bindings);
      await appendAuditLog({
        branch: currentUser.branch,
        actionType: 'device_bound',
        actorName: currentUser.name,
        actorRole: currentUser.role,
        targetUserName: currentUser.name,
        summary: `ผูกอุปกรณ์หลัก: ${currentDevice.deviceShortId} (${currentDevice.deviceLabel})`,
        afterValue: currentDevice.deviceShortId,
      });
      setAuditLogs(await fetchAuditLogs(currentUser.branch));
      setBanner({
        type: 'success',
        message: `ผูกอุปกรณ์ ${currentDevice.deviceShortId} กับบัญชีของคุณเรียบร้อยแล้ว`,
      });
    }
  };

  const visibleCorrections = useMemo(() => {
    if (canApproveRequests) return correctionRequests;
    const clean = currentUser.name.trim().toLowerCase();
    return correctionRequests.filter((r) => r.userName.trim().toLowerCase() === clean);
  }, [correctionRequests, canApproveRequests, currentUser.name]);

  const visibleDeviceRequests = useMemo(() => {
    if (canApproveRequests) return deviceRequests;
    const clean = currentUser.name.trim().toLowerCase();
    return deviceRequests.filter((r) => r.userName.trim().toLowerCase() === clean);
  }, [deviceRequests, canApproveRequests, currentUser.name]);

  const activeBindings = useMemo(
    () => deviceBindings.filter((b) => b.branch === currentUser.branch && b.status === 'active'),
    [deviceBindings, currentUser.branch]
  );

  // Detect if multiple active staff are bound to same deviceId
  const deviceUsersMap = useMemo(() => {
    const map = new Map<string, string[]>();
    activeBindings.forEach((b) => {
      const list = map.get(b.deviceId) || [];
      list.push(b.userName);
      map.set(b.deviceId, list);
    });
    return map;
  }, [activeBindings]);

  const myActiveBinding = useMemo(() => {
    const clean = currentUser.name.trim().toLowerCase();
    return activeBindings.find((b) => b.userName.trim().toLowerCase() === clean) || null;
  }, [activeBindings, currentUser.name]);

  const myPendingDeviceReq = useMemo(() => {
    const clean = currentUser.name.trim().toLowerCase();
    return (
      deviceRequests.find(
        (r) => r.status === 'pending' && r.userName.trim().toLowerCase() === clean
      ) || null
    );
  }, [deviceRequests, currentUser.name]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs
      .filter((l) => (auditActionFilter === 'ALL' ? true : l.actionType === auditActionFilter))
      .filter((l) => {
        if (!auditSearch.trim()) return true;
        const q = auditSearch.trim().toLowerCase();
        return (
          l.actorName.toLowerCase().includes(q) ||
          l.targetUserName.toLowerCase().includes(q) ||
          l.summary.toLowerCase().includes(q) ||
          (l.reason || '').toLowerCase().includes(q)
        );
      });
  }, [auditLogs, auditActionFilter, auditSearch]);

  const handleExportAuditExcel = () => {
    const rows = filteredAuditLogs.map((l) => ({
      วันเวลาทำรายการ: new Date(l.createdAt).toLocaleString('th-TH'),
      ประเภท: getAuditActionBadge(l.actionType).label,
      ผู้ทำรายการ: `${l.actorName} (${l.actorRole || '-'})`,
      พนักงานเป้าหมาย: l.targetUserName,
      วันที่เกี่ยวข้อง: l.targetDate ? formatThaiNumericDate(l.targetDate) : '-',
      ค่าเดิม: l.beforeValue || '-',
      ค่าใหม่: l.afterValue || '-',
      รายละเอียด: l.summary,
      เหตุผล: l.reason || '-',
    }));
    exportRowsToXlsx({
      rows,
      fileName: `Hello_Crenn_Audit_Log_${currentUser.branch}_${todayStr}`,
      sheetName: 'AuditLog',
    });
  };

  const myShift = resolveEmployeeShift(geofenceConfig, currentUser.name);

  const activeSubTabIsReadOnly =
    isReadOnly ||
    (subTab === 'corrections'
      ? !canEditCorrections
      : subTab === 'devices'
        ? !canEditDevices
        : permAudit !== 'edit');

  return (
    <div className="space-y-4">
      <PageHeaderBanner
        variant="sub"
        icon={<FileClock size={18} />}
        title="ขอแก้เวลาย้อนหลัง & ผูกอุปกรณ์ (Correction & Device Binding)"
        branchLabel={geofenceConfig.branchLabel}
        subtitle="ยื่นคำขอแก้ไขเวลาที่ลืมสแกน ตรวจสอบและเปลี่ยนเครื่องประจำตัวพนักงาน พร้อมบันทึก Audit Log ทุกขั้นตอน"
        actions={
          activeSubTabIsReadOnly ? (
            <div className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-canvas border border-brand-border text-brand-muted text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5">
              <ShieldCheck size={13} className="shrink-0" />
              <span>โหมดดูอย่างเดียว (Read-Only)</span>
            </div>
          ) : undefined
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-1 bg-brand-canvas p-0.5 rounded-[9px] border border-brand-border">
              {permCorrections !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setSubTab('corrections')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    subTab === 'corrections'
                      ? 'bg-brand-accent-text text-white shadow-xs'
                      : 'text-brand-dark hover:bg-white'
                  }`}
                >
                  <FileClock size={13} />
                  <span>1. ขอแก้เวลาย้อนหลัง</span>
                  {pendingCorrectionCount > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[9.5px] md:text-[10.5px] font-bold tabular-nums ${
                        subTab === 'corrections'
                          ? 'bg-white text-brand-dark'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {pendingCorrectionCount}
                    </span>
                  )}
                </button>
              )}

              {permDevices !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setSubTab('devices')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    subTab === 'devices'
                      ? 'bg-brand-accent-text text-white shadow-xs'
                      : 'text-brand-dark hover:bg-white'
                  }`}
                >
                  <Smartphone size={13} />
                  <span>2. ผูกอุปกรณ์ (Device)</span>
                  {pendingDeviceCount > 0 && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[9.5px] md:text-[10.5px] font-bold tabular-nums ${
                        subTab === 'devices'
                          ? 'bg-white text-brand-dark'
                          : 'bg-amber-500 text-white'
                      }`}
                    >
                      {pendingDeviceCount}
                    </span>
                  )}
                </button>
              )}

              {permAudit !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setSubTab('audit')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    subTab === 'audit'
                      ? 'bg-brand-accent-text text-white shadow-xs'
                      : 'text-brand-dark hover:bg-white'
                  }`}
                >
                  <ScrollText size={13} />
                  <span>3. Audit Log ({auditLogs.length})</span>
                </button>
              )}
            </div>

            <div className="text-[10px] md:text-[11px] text-brand-muted flex items-center gap-1.5 tabular-nums">
              <ShieldCheck size={13} className="text-brand-accent-text" />
              <span>
                เครื่องปัจจุบัน:{' '}
                <strong className="text-brand-dark">{currentDevice.deviceShortId}</strong> (
                {currentDevice.deviceLabel})
              </span>
            </div>
          </div>
        }
      />

      {banner && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-[10px] md:text-[11px] font-medium ${
            banner.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 size={15} className="shrink-0" />
            ) : (
              <AlertTriangle size={15} className="shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="min-h-[34px] md:min-h-0 px-2 text-[10px] md:text-[11px] underline cursor-pointer shrink-0"
          >
            ปิด
          </button>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* SUB-TAB 1: ATTENDANCE CORRECTION REQUESTS */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {subTab === 'corrections' && permCorrections !== 'hidden' && (
        <div className="space-y-4">
          {canEditCorrections && (
            <section className="bg-white rounded-2xl border border-brand-border p-5 shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.06)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-brand-tint pb-3">
                <div>
                  <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">
                    ยื่นคำขอแก้ไขเวลาย้อนหลัง / ลืมสแกน (Correction Request)
                  </h2>
                  <p className="text-[10px] md:text-[11px] text-brand-muted mt-0.5">
                    เมื่อผู้ดูแลอนุมัติ ระบบจะอัปเดตเวลา ประเมินสถานะสาย/ตรงเวลา และคำนวณชั่วโมง OT ใหม่ให้อัตโนมัติ
                  </p>
                </div>
                <span className="text-[10px] md:text-[11px] px-2.5 py-1 rounded-lg bg-brand-tint text-brand-dark font-semibold">
                  ผู้ยื่นคำขอ: {currentUser.name}
                </span>
              </div>

              <form onSubmit={handleSubmitCorrection} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                      วันที่ปฏิบัติงาน
                    </label>
                    <input
                      type="date"
                      max={todayStr}
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                      className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark tabular-nums outline-none focus:border-brand-accent"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                      ประเภทเวลา
                    </label>
                    <select
                      value={corrType}
                      onChange={(e) => setCorrType(e.target.value as AttendanceType)}
                      className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                    >
                      <option value="check_in">เข้างาน (Check-in)</option>
                      <option value="check_out">ออกงาน (Check-out)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                      เวลาที่ขอแก้ไข / บันทึกจริง
                    </label>
                    <input
                      type="time"
                      value={requestedHHMM}
                      onChange={(e) => setRequestedHHMM(e.target.value)}
                      className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark tabular-nums outline-none focus:border-brand-accent"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                      ข้อมูลเดิมในระบบ
                    </label>
                    <div className="min-h-[38px] md:min-h-0 md:h-[32px] py-1 md:py-0 px-3 rounded-[8px] bg-brand-canvas border border-brand-border flex items-center text-[10px] md:text-[11px] text-brand-dark tabular-nums">
                      {matchedExistingRecord ? (
                        <span>
                          เดิม <strong>{matchedExistingRecord.timeDisplay}</strong> (ขอแก้เวลา)
                        </span>
                      ) : (
                        <span className="text-amber-700 font-medium">
                          ยังไม่มีข้อมูลสแกน (เพิ่มเวลาย้อนหลัง)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                      * เหตุผลในการขอแก้ไขเวลา
                    </label>
                    <input
                      type="text"
                      value={corrReason}
                      onChange={(e) => setCorrReason(e.target.value)}
                      placeholder="เช่น ลืมกด Check-out หลังปิดร้านจริงเวลา 18:30 / แบตหมดตอนถึงร้าน..."
                      className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark outline-none focus:border-brand-accent"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingCorr || !corrReason.trim()}
                    className="min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] bg-brand-dark hover:bg-brand-dark-hover text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
                  >
                    <Send size={13} />
                    <span>{submittingCorr ? 'กำลังส่งคำขอ...' : 'ส่งคำขอแก้ไขเวลา'}</span>
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* Requests Table */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[12px] md:text-[13px] font-bold text-brand-dark">
                {canApproveRequests
                  ? `รายการคำขอแก้ไขเวลาทั้งหมดในสาขา (${visibleCorrections.length} รายการ)`
                  : `ประวัติคำขอแก้ไขเวลาของคุณ (${visibleCorrections.length} รายการ)`}
              </h3>
              {loading && (
                <span className="text-[10px] md:text-[11px] text-brand-muted">กำลังโหลดข้อมูล...</span>
              )}
            </div>

            <StandardTableCard>
              <StandardTable minWidthClassName="min-w-[920px]">
                <StandardThead>
                  <StandardHeaderRow>
                    <StandardTh>พนักงาน</StandardTh>
                    <StandardTh>วันที่ขอแก้</StandardTh>
                    <StandardTh>ประเภท</StandardTh>
                    <StandardTh>เวลาเดิม ➡️ เวลาที่ขอ</StandardTh>
                    <StandardTh>เหตุผล</StandardTh>
                    <StandardTh align="center">สถานะ</StandardTh>
                    <StandardTh align="right">จัดการ</StandardTh>
                  </StandardHeaderRow>
                </StandardThead>
                <StandardTbody>
                  {visibleCorrections.length === 0 ? (
                    <StandardTableEmpty
                      colSpan={7}
                      icon={<Clock size={20} />}
                      title="ยังไม่มีคำขอแก้ไขเวลา"
                      description="พนักงานที่ลืมสแกนเข้า-ออกงานสามารถยื่นคำขอพร้อมเหตุผลได้จากฟอร์มด้านบน"
                    />
                  ) : (
                    visibleCorrections.map((req) => (
                      <StandardTr key={req.id}>
                        <StandardTd>
                          <div className="font-bold text-brand-dark">{req.userName}</div>
                          <div className="text-[9.5px] md:text-[10.5px] text-brand-muted">{req.userRole}</div>
                        </StandardTd>
                        <StandardTd nowrap className="tabular-nums font-medium">
                          {formatThaiNumericDate(req.targetDate)}
                        </StandardTd>
                        <StandardTd nowrap>
                          <span
                            className={`font-semibold ${
                              req.type === 'check_in' ? 'text-brand-dark' : 'text-brand-accent-text'
                            }`}
                          >
                            {req.type === 'check_in' ? 'เข้างาน (Check-in)' : 'ออกงาน (Check-out)'}
                          </span>
                          <div className="text-[9.5px] md:text-[10.5px] text-brand-muted">
                            {req.requestKind === 'add_missing' ? 'ลืมสแกน' : 'แก้เวลาสแกน'}
                          </div>
                        </StandardTd>
                        <StandardTd nowrap className="tabular-nums">
                          <span className="text-brand-muted">
                            {req.originalTimeDisplay || 'ไม่มี'}
                          </span>
                          <span className="mx-1.5 text-brand-accent-text">➡️</span>
                          <strong className="text-brand-dark">{req.requestedTimeHHMM} น.</strong>
                        </StandardTd>
                        <StandardTd className="max-w-[240px]">
                          <div className="text-brand-dark">{req.reason}</div>
                          {req.reviewNote && (
                            <div className="text-[9.5px] md:text-[10.5px] text-brand-muted mt-0.5">
                              ผู้พิจารณา ({req.reviewedBy}): {req.reviewNote}
                            </div>
                          )}
                        </StandardTd>
                        <StandardTd align="center" nowrap>
                          {req.status === 'pending' ? (
                            <span className="px-2 py-0.5 rounded-[6px] border border-amber-200 bg-amber-50 text-amber-800 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                              รออนุมัติ
                            </span>
                          ) : req.status === 'approved' ? (
                            <span className="px-2 py-0.5 rounded-[6px] border border-emerald-200 bg-emerald-50 text-emerald-700 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                              อนุมัติแล้ว
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-[6px] border border-rose-200 bg-rose-50 text-rose-700 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                              ปฏิเสธ
                            </span>
                          )}
                        </StandardTd>
                        <StandardTd align="right" nowrap>
                          {req.status === 'pending' && effectiveCanApproveCorrections ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewNote('');
                                  setReviewingTarget({
                                    kind: 'correction',
                                    id: req.id,
                                    decision: 'approved',
                                    title: `อนุมัติแก้เวลาของ ${req.userName} (${formatThaiNumericDate(req.targetDate)} → ${req.requestedTimeHHMM} น.)`,
                                  });
                                }}
                                className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] bg-brand-accent-text hover:bg-brand-accent-dark text-white text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <CheckCircle2 size={11} />
                                <span>อนุมัติ</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewNote('');
                                  setReviewingTarget({
                                    kind: 'correction',
                                    id: req.id,
                                    decision: 'rejected',
                                    title: `ปฏิเสธคำขอแก้เวลาของ ${req.userName} (${formatThaiNumericDate(req.targetDate)})`,
                                  });
                                }}
                                className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <XCircle size={11} />
                                <span>ปฏิเสธ</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[9.5px] md:text-[10.5px] text-brand-muted tabular-nums">
                              {req.reviewedBy ? `โดย ${req.reviewedBy}` : 'รอผู้ดูแลตรวจสอบ'}
                            </span>
                          )}
                        </StandardTd>
                      </StandardTr>
                    ))
                  )}
                </StandardTbody>
              </StandardTable>
            </StandardTableCard>
          </div>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* SUB-TAB 2: DEVICE BINDING & CHANGE REQUESTS */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {subTab === 'devices' && permDevices !== 'hidden' && (
        <div className="space-y-4">
          {/* Personal Device Status & Change Request Card */}
          <section className="bg-white rounded-2xl border border-brand-border p-5 shadow-[0_2px_8px_rgba(var(--brand-accent-rgb),0.06)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-tint pb-3">
              <div>
                <h2 className="text-[14px] md:text-[15px] font-bold text-brand-dark">
                  สถานะการผูกอุปกรณ์ของคุณ ({currentUser.name})
                </h2>
                <p className="text-[10px] md:text-[11px] text-brand-muted mt-0.5">
                  ป้องกันการใช้รหัสพนักงานคนอื่นล็อกอินเพื่อสแกนเวลาแทนกัน 100%
                </p>
              </div>
              {!(geofenceConfig.deviceBindingEnabled ?? true) ? (
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                  สาขาปิดการบังคับผูกเครื่องชั่วคราว
                </span>
              ) : myShift.bypassDeviceBinding ? (
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                  บัญชีของคุณได้รับการยกเว้น (ใช้ได้ทุกเครื่อง)
                </span>
              ) : myActiveBinding ? (
                myActiveBinding.deviceId === currentDevice.deviceId ? (
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[9.5px] md:text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0">
                    <CheckCircle2 size={13} />
                    <span>เครื่องนี้ตรงกับเครื่องที่ผูกไว้</span>
                  </span>
                ) : (
                  <span className="px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[9.5px] md:text-[10.5px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0">
                    <AlertTriangle size={13} />
                    <span>เครื่องไม่ตรงกับที่ผูกไว้ ({myActiveBinding.deviceShortId})</span>
                  </span>
                )
              ) : (
                <span className="px-2.5 py-1 rounded-lg bg-brand-tint border border-brand-border text-brand-dark text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                  ยังไม่ได้ผูกเครื่อง (จะผูกอัตโนมัติเมื่อสแกนครั้งแรก)
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] md:text-[12px]">
              <div className="p-3.5 rounded-xl bg-brand-surface-subtle border border-brand-border">
                <span className="text-[10px] md:text-[11px] text-brand-muted block">อุปกรณ์ที่กำลังใช้งานขณะนี้</span>
                <p className="font-bold text-brand-dark mt-0.5 tabular-nums">
                  {currentDevice.deviceShortId} · {currentDevice.deviceLabel}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-brand-surface-subtle border border-brand-border flex items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] md:text-[11px] text-brand-muted block">
                    อุปกรณ์หลักที่ผูกไว้กับบัญชี
                  </span>
                  <p className="font-bold text-brand-dark mt-0.5 tabular-nums">
                    {myActiveBinding
                      ? `${myActiveBinding.deviceShortId} · ${myActiveBinding.deviceLabel}`
                      : 'ยังไม่มีข้อมูลการผูกเครื่อง'}
                  </p>
                </div>
                {!myActiveBinding && effectiveCanApproveDevices && (
                  <button
                    type="button"
                    onClick={handleBindCurrentDeviceAsSelf}
                    className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-accent-text hover:bg-brand-accent-dark text-white text-[10px] md:text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    ผูกเครื่องนี้ทันที
                  </button>
                )}
              </div>
            </div>

            {canEditDevices &&
              (!myActiveBinding || myActiveBinding.deviceId !== currentDevice.deviceId) && (
                <form
                  onSubmit={handleSubmitDeviceChange}
                  className="pt-3 border-t border-brand-tint space-y-2"
                >
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2.5">
                    <div className="flex-1">
                      <label className="block text-[10px] md:text-[11px] font-semibold text-brand-dark mb-1">
                        ขอเปลี่ยนมาผูกกับเครื่องนี้ ({currentDevice.deviceShortId}) — ระบุเหตุผล
                      </label>
                      <input
                        type="text"
                        value={deviceReason}
                        onChange={(e) => setDeviceReason(e.target.value)}
                        placeholder="เช่น เปลี่ยนโทรศัพท์เครื่องใหม่ / ล้างแคชเบราว์เซอร์..."
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark outline-none focus:border-brand-accent"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submittingDevice || !deviceReason.trim()}
                      className="min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] bg-brand-dark hover:bg-brand-dark-hover text-white text-[12px] md:text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      <Send size={13} />
                      <span>
                        {submittingDevice
                          ? 'กำลังส่งคำขอ...'
                          : myPendingDeviceReq
                            ? 'ส่งคำขอเปลี่ยนเครื่องอีกครั้ง'
                            : 'ส่งคำขอเปลี่ยนอุปกรณ์'}
                      </span>
                    </button>
                  </div>
                  {myPendingDeviceReq && (
                    <p className="text-[10px] md:text-[11px] text-amber-700 font-medium">
                      ⏳ คุณมีคำขอเปลี่ยนเป็นเครื่อง {myPendingDeviceReq.newDeviceShortId} รอการอนุมัติอยู่แล้ว
                    </p>
                  )}
                </form>
              )}
          </section>

          {/* Device Change Requests Table */}
          <div className="space-y-2">
            <h3 className="text-[12px] md:text-[13px] font-bold text-brand-dark px-1">
              คำขอเปลี่ยนอุปกรณ์ ({visibleDeviceRequests.length} รายการ)
            </h3>
            <StandardTableCard>
              <StandardTable minWidthClassName="min-w-[880px]">
                <StandardThead>
                  <StandardHeaderRow>
                    <StandardTh>พนักงาน</StandardTh>
                    <StandardTh>เครื่องเดิม</StandardTh>
                    <StandardTh>เครื่องใหม่ที่ขอผูก</StandardTh>
                    <StandardTh>เหตุผล</StandardTh>
                    <StandardTh align="center">สถานะ</StandardTh>
                    <StandardTh align="right">จัดการ</StandardTh>
                  </StandardHeaderRow>
                </StandardThead>
                <StandardTbody>
                  {visibleDeviceRequests.length === 0 ? (
                    <StandardTableEmpty
                      colSpan={6}
                      icon={<Smartphone size={20} />}
                      title="ยังไม่มีคำขอเปลี่ยนอุปกรณ์"
                      description="เมื่อพนักงานสแกนจากเครื่องใหม่ ระบบจะล็อกและให้ส่งคำขออนุมัติแสดงที่นี่"
                    />
                  ) : (
                    visibleDeviceRequests.map((req) => {
                      const conflictUsers = (deviceUsersMap.get(req.newDeviceId) || []).filter(
                        (u) => u.toLowerCase() !== req.userName.trim().toLowerCase()
                      );
                      return (
                        <StandardTr key={req.id}>
                          <StandardTd>
                            <div className="font-bold text-brand-dark">{req.userName}</div>
                            <div className="text-[9.5px] md:text-[10.5px] text-brand-muted">{req.userRole}</div>
                          </StandardTd>
                          <StandardTd className="tabular-nums text-[9.5px] md:text-[10.5px] text-brand-muted">
                            {req.oldDeviceShortId ? (
                              <>
                                <div className="font-semibold text-brand-dark">{req.oldDeviceShortId}</div>
                                <div className="text-[9.5px] md:text-[10.5px]">{req.oldDeviceLabel}</div>
                              </>
                            ) : (
                              'ไม่มีเครื่องเดิม'
                            )}
                          </StandardTd>
                          <StandardTd className="tabular-nums">
                            <div className="font-bold text-brand-dark">{req.newDeviceShortId}</div>
                            <div className="text-[9.5px] md:text-[10.5px] text-brand-muted">{req.newDeviceLabel}</div>
                            {conflictUsers.length > 0 && (
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                                ซ้ำกับเครื่องของ {conflictUsers.join(', ')}
                              </span>
                            )}
                          </StandardTd>
                          <StandardTd className="max-w-[240px]">
                            <div className="text-brand-dark">{req.reason}</div>
                            {req.reviewNote && (
                              <div className="text-[9.5px] md:text-[10.5px] text-brand-muted mt-0.5">
                                {req.reviewedBy}: {req.reviewNote}
                              </div>
                            )}
                          </StandardTd>
                          <StandardTd align="center" nowrap>
                            {req.status === 'pending' ? (
                              <span className="px-2 py-0.5 rounded-[6px] border border-amber-200 bg-amber-50 text-amber-800 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                                รออนุมัติ
                              </span>
                            ) : req.status === 'approved' ? (
                              <span className="px-2 py-0.5 rounded-[6px] border border-emerald-200 bg-emerald-50 text-emerald-700 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                                อนุมัติแล้ว
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-[6px] border border-rose-200 bg-rose-50 text-rose-700 text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0">
                                ปฏิเสธ
                              </span>
                            )}
                          </StandardTd>
                          <StandardTd align="right" nowrap>
                            {req.status === 'pending' && effectiveCanApproveDevices ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewNote('');
                                    setReviewingTarget({
                                      kind: 'device',
                                      id: req.id,
                                      decision: 'approved',
                                      title: `อนุมัติเปลี่ยนอุปกรณ์ของ ${req.userName} เป็น ${req.newDeviceShortId}`,
                                    });
                                  }}
                                  className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] bg-brand-accent-text hover:bg-brand-accent-dark text-white text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <CheckCircle2 size={11} />
                                  <span>อนุมัติ</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReviewNote('');
                                    setReviewingTarget({
                                      kind: 'device',
                                      id: req.id,
                                      decision: 'rejected',
                                      title: `ปฏิเสธคำขอเปลี่ยนอุปกรณ์ของ ${req.userName}`,
                                    });
                                  }}
                                  className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <XCircle size={11} />
                                  <span>ปฏิเสธ</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[9.5px] md:text-[10.5px] text-brand-muted">
                                {req.reviewedBy ? `โดย ${req.reviewedBy}` : 'รอดำเนินการ'}
                              </span>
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

          {/* All Bound Devices (Admin / Manager Overview) */}
          {canApproveRequests && (
            <div className="space-y-2">
              <h3 className="text-[12px] md:text-[13px] font-bold text-brand-dark px-1">
                รายการอุปกรณ์ที่ผูกสิทธิ์ใช้งานอยู่ทั้งหมด ({activeBindings.length} เครื่อง)
              </h3>
              <StandardTableCard>
                <StandardTable minWidthClassName="min-w-[820px]">
                  <StandardThead>
                    <StandardHeaderRow>
                      <StandardTh>พนักงาน</StandardTh>
                      <StandardTh>รหัสอุปกรณ์</StandardTh>
                      <StandardTh>อุปกรณ์ / เบราว์เซอร์</StandardTh>
                      <StandardTh>วันที่ผูกเครื่อง</StandardTh>
                      <StandardTh>ผู้ผูกสิทธิ์</StandardTh>
                      <StandardTh align="right">จัดการ</StandardTh>
                    </StandardHeaderRow>
                  </StandardThead>
                  <StandardTbody>
                    {activeBindings.length === 0 ? (
                      <StandardTableEmpty
                        colSpan={6}
                        icon={<UserCheck size={20} />}
                        title="ยังไม่มีพนักงานที่ผูกอุปกรณ์"
                        description="ระบบจะผูกอุปกรณ์ของพนักงานแต่ละคนโดยอัตโนมัติเมื่อสแกน GPS ครั้งแรก"
                      />
                    ) : (
                      activeBindings.map((b) => {
                        const sharedCount = (deviceUsersMap.get(b.deviceId) || []).length;
                        return (
                          <StandardTr key={b.id}>
                            <StandardTd>
                              <span className="font-bold text-brand-dark">{b.userName}</span>
                              {b.userRole && (
                                <span className="text-[9.5px] md:text-[10.5px] text-brand-muted ml-1.5">
                                  ({b.userRole})
                                </span>
                              )}
                            </StandardTd>
                            <StandardTd nowrap className="tabular-nums">
                              <span
                                className={`px-2 py-0.5 rounded border text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${
                                  sharedCount > 1
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-brand-tint text-brand-dark border-brand-border'
                                }`}
                              >
                                {b.deviceShortId}
                              </span>
                            </StandardTd>
                            <StandardTd className="text-[9.5px] md:text-[10.5px] text-brand-muted">{b.deviceLabel}</StandardTd>
                            <StandardTd nowrap className="tabular-nums text-[9.5px] md:text-[10.5px] text-brand-muted">
                              {new Date(b.boundAt).toLocaleString('th-TH')}
                            </StandardTd>
                            <StandardTd nowrap className="text-[9.5px] md:text-[10.5px] text-brand-muted">
                              {b.boundBy === 'self_first_scan' ? 'ผูกอัตโนมัติครั้งแรก' : b.boundBy}
                            </StandardTd>
                            <StandardTd align="right" nowrap>
                              {effectiveCanApproveDevices ? (
                                <button
                                  type="button"
                                  onClick={() => handleRevokeBinding(b)}
                                  className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                  title="ปลดเครื่องเดิมเพื่อให้พนักงานผูกเครื่องใหม่ในการสแกนถัดไป"
                                >
                                  <RotateCcw size={11} />
                                  <span>ปลดเครื่อง (Reset)</span>
                                </button>
                              ) : (
                                <span className="text-[9.5px] md:text-[10.5px] text-brand-muted">ดูอย่างเดียว</span>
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
          )}
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* SUB-TAB 3: IMMUTABLE AUDIT LOG */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {subTab === 'audit' && permAudit !== 'hidden' && (
        <div className="space-y-3">
          <div className="bg-white rounded-2xl border border-brand-border p-4 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[200px] flex-1 max-w-xs">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-brand-muted pointer-events-none"
                />
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="ค้นหาชื่อผู้ทำรายการ, พนักงาน, รายละเอียด..."
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark outline-none focus:border-brand-accent"
                />
              </div>
              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className={`${STANDARD_NATIVE_SELECT_CLASS} h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
              >
                <option value="ALL">ทุกกิจกรรม ({auditLogs.length})</option>
                <option value="correction_requested">ยื่นขอแก้เวลา</option>
                <option value="correction_approved">อนุมัติแก้เวลา</option>
                <option value="correction_rejected">ปฏิเสธแก้เวลา</option>
                <option value="device_bound">ผูกอุปกรณ์</option>
                <option value="device_change_requested">ขอเปลี่ยนเครื่อง</option>
                <option value="device_change_approved">อนุมัติเปลี่ยนเครื่อง</option>
                <option value="device_revoked">ปลดการผูกเครื่อง</option>
              </select>
            </div>

            <ExportButton
              disabled={filteredAuditLogs.length === 0}
              onExportExcel={handleExportAuditExcel}
            />
          </div>

          <StandardTableCard>
            <StandardTable minWidthClassName="min-w-[920px]">
              <StandardThead>
                <StandardHeaderRow>
                  <StandardTh>วัน-เวลาที่บันทึก</StandardTh>
                  <StandardTh>กิจกรรม</StandardTh>
                  <StandardTh>ผู้ทำรายการ</StandardTh>
                  <StandardTh>พนักงานเป้าหมาย</StandardTh>
                  <StandardTh>เดิม ➡️ ใหม่</StandardTh>
                  <StandardTh>รายละเอียด / เหตุผล</StandardTh>
                </StandardHeaderRow>
              </StandardThead>
              <StandardTbody>
                {filteredAuditLogs.length === 0 ? (
                  <StandardTableEmpty
                    colSpan={6}
                    icon={<ScrollText size={20} />}
                    title="ไม่พบประวัติ Audit Log"
                    description="ระบบจะบันทึกทุกการผูกอุปกรณ์ การขอแก้เวลา และการอนุมัติ/ปฏิเสธไว้ที่นี่โดยอัตโนมัติ"
                  />
                ) : (
                  filteredAuditLogs.map((log) => {
                    const badge = getAuditActionBadge(log.actionType);
                    return (
                      <StandardTr key={log.id}>
                        <StandardTd nowrap className="tabular-nums text-[9.5px] md:text-[10.5px] text-brand-muted">
                          {new Date(log.createdAt).toLocaleString('th-TH')}
                        </StandardTd>
                        <StandardTd nowrap>
                          <span
                            className={`px-2 py-0.5 rounded-[6px] border text-[9.5px] md:text-[10.5px] font-semibold whitespace-nowrap shrink-0 ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                        </StandardTd>
                        <StandardTd>
                          <div className="font-semibold text-brand-dark">{log.actorName}</div>
                          <div className="text-[9.5px] md:text-[10.5px] text-brand-muted">{log.actorRole}</div>
                        </StandardTd>
                        <StandardTd className="font-semibold text-brand-dark">
                          {log.targetUserName}
                          {log.targetDate && (
                            <div className="text-[9.5px] md:text-[10.5px] text-brand-muted tabular-nums">
                              วันที่ {formatThaiNumericDate(log.targetDate)}
                            </div>
                          )}
                        </StandardTd>
                        <StandardTd className="text-[9.5px] md:text-[10.5px] tabular-nums">
                          {log.beforeValue || log.afterValue ? (
                            <div className="space-y-0.5">
                              {log.beforeValue && (
                                <div className="text-brand-muted">เดิม: {log.beforeValue}</div>
                              )}
                              {log.afterValue && (
                                <div className="font-semibold text-brand-dark">
                                  ใหม่: {log.afterValue}
                                </div>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </StandardTd>
                        <StandardTd className="max-w-[300px]">
                          <div className="text-brand-dark">{log.summary}</div>
                          {log.reason && (
                            <div className="text-[9.5px] md:text-[10.5px] text-brand-muted mt-0.5">
                              เหตุผล: {log.reason}
                            </div>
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
      )}

      {/* Review Confirmation Dialog (Replaces window.prompt/confirm cleanly) */}
      {reviewingTarget && (
        <div
          className="fixed inset-0 z-[140] bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-brand-border shadow-2xl max-w-md w-full overflow-hidden">
            <div
              className={`px-5 py-3.5 text-white flex items-center justify-between ${
                reviewingTarget.decision === 'approved' ? 'bg-brand-dark' : 'bg-rose-700'
              }`}
            >
              <h3 className="text-[14px] md:text-[15px] font-bold">
                {reviewingTarget.decision === 'approved' ? 'ยืนยันการอนุมัติ' : 'ยืนยันการปฏิเสธ'}
              </h3>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[11px] md:text-[12px] font-semibold text-brand-dark leading-relaxed">
                {reviewingTarget.title}
              </p>
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-brand-muted mb-1">
                  หมายเหตุผู้พิจารณา (ไม่บังคับ)
                </label>
                <input
                  type="text"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                  placeholder="เช่น ตรวจสอบกล้องวงจรปิดหน้าร้านแล้วตรงเวลาจริง..."
                  className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-brand-surface-subtle border border-brand-border text-[10px] md:text-[11px] text-brand-dark outline-none focus:border-brand-accent"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={processingReview}
                  onClick={() => setReviewingTarget(null)}
                  className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] border border-brand-border bg-white hover:bg-brand-canvas text-brand-muted text-[10px] md:text-[11px] font-medium cursor-pointer"
                >
                  {reviewingTarget.decision === 'approved' ? 'ปิด' : 'ยกเลิก'}
                </button>
                {reviewingTarget.decision === 'approved' ? (
                  <SaveButton
                    label="บันทึก"
                    isSaving={processingReview}
                    isDirty
                    onClick={handleConfirmReview}
                  />
                ) : (
                  <button
                    type="button"
                    disabled={processingReview}
                    onClick={handleConfirmReview}
                    className="min-h-[44px] md:min-h-0 md:h-[32px] px-4 rounded-[8px] bg-rose-600 hover:bg-rose-700 text-white text-[12px] md:text-[11px] font-[600] cursor-pointer disabled:opacity-45"
                  >
                    {processingReview ? 'กำลังบันทึก...' : 'ปฏิเสธคำขอ'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CorrectionAndDevicePanel;
