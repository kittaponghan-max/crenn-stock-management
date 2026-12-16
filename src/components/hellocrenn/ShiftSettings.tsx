import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  CalendarClock,
  Clock,
  Users,
  Search,
  Plus,
  Trash2,
  Pencil,
  Copy,
  RotateCcw,
  Shield,
  MapPin,
  ArrowRight,
  EyeOff,
  CheckCircle2,
  Sparkles,
  CalendarDays,
  X,
  Sliders,
  Camera,
  Smartphone,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { PagePermission, resolveChildPermission } from '../../utils/permissions';
import {
  BranchGeofenceConfig,
  DayOfWeekKey,
  EmployeeShiftAssignmentMode,
  EmployeeShiftConfig,
  HolidayOtOverride,
  OtMultiplier,
  OtRateTierRule,
  OtTierStartMode,
  OvertimeCalculationMode,
  OvertimeEdgeRule,
  ShiftScheduleType,
  ShiftTemplate,
} from '../../types/hellocrenn';
import {
  addMinutesToHHMM,
  ALL_DAY_KEYS,
  computeMinutesFromShiftStart,
  computeShiftWorkMinutes,
  createDefaultShiftTemplate,
  DAY_OF_WEEK_LIST,
  formatApplicableDaysSummary,
  formatDayOffSummary,
  getOtTypeLabel,
  normalizeApplicableDays,
  normalizeDayOffDays,
  normalizeDayOffOtRule,
  normalizeOtMultiplier,
  normalizeOtRateTiers,
  normalizeStaleCheckoutCutoffHours,
  OT_MULTIPLIER_OPTIONS,
  pickTemplateForDay,
} from '../../utils/gpsUtils';
import {
  PageHeaderBanner,
  SaveButton,
  useSaveState,
  StandardTableCard,
  StandardTable,
  StandardThead,
  StandardHeaderRow,
  StandardTh,
  StandardTbody,
  StandardTr,
  StandardTd,
  StandardTableEmpty,
  STANDARD_NATIVE_SELECT_CLASS,
  formatThaiNumericDate,
} from '../ui';

interface BranchStaffMember {
  id?: string;
  name: string;
  role: string;
  isManual?: boolean;
}

interface ShiftSettingsProps {
  config: BranchGeofenceConfig;
  canEdit: boolean;
  subTabPermissions?: {
    templates: PagePermission;
    employees: PagePermission;
    holidays: PagePermission;
  };
  onSaveConfig: (nextConfig: BranchGeofenceConfig) => Promise<void>;
  onOpenGeofenceSettings?: () => void;
}

type ShiftSubTab = 'templates' | 'employees' | 'holidays';
type TemplateModalTab = 'schedule' | 'overtime' | 'advanced';

export const ShiftSettings: React.FC<ShiftSettingsProps> = ({
  config,
  canEdit,
  subTabPermissions,
  onSaveConfig,
  onOpenGeofenceSettings,
}) => {
  const baseShiftPerm: PagePermission = canEdit ? 'edit' : 'read';
  const permTemplates = resolveChildPermission(
    baseShiftPerm,
    subTabPermissions?.templates ?? baseShiftPerm
  );
  const permEmployees = resolveChildPermission(
    baseShiftPerm,
    subTabPermissions?.employees ?? baseShiftPerm
  );
  const permHolidays = resolveChildPermission(
    baseShiftPerm,
    subTabPermissions?.holidays ?? baseShiftPerm
  );

  const visibleTabs = useMemo<ShiftSubTab[]>(() => {
    const list: ShiftSubTab[] = [];
    if (permTemplates !== 'hidden') list.push('templates');
    if (permEmployees !== 'hidden') list.push('employees');
    if (permHolidays !== 'hidden') list.push('holidays');
    return list;
  }, [permTemplates, permEmployees, permHolidays]);

  const canEditTemplates = permTemplates === 'edit';
  const canEditEmployees = permEmployees === 'edit';
  const canEditHolidays = permHolidays === 'edit';
  const canEditAnyShiftTab = canEditTemplates || canEditEmployees || canEditHolidays;

  const [draft, setDraft] = useState<BranchGeofenceConfig>(config);
  const [activeTab, setActiveTab] = useState<ShiftSubTab>(() => visibleTabs[0] || 'templates');
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0]);
    }
  }, [activeTab, visibleTabs]);

  // Templates tab state
  const [templateSearch, setTemplateSearch] = useState('');
  const [editingTemplate, setEditingTemplate] = useState<ShiftTemplate | null>(null);
  const [isNewTemplate, setIsNewTemplate] = useState(false);
  const [templateModalTab, setTemplateModalTab] = useState<TemplateModalTab>('schedule');

  // Employees tab state
  const [staffMembers, setStaffMembers] = useState<BranchStaffMember[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [empSearch, setEmpSearch] = useState('');
  const [showAddStaff, setShowAddStaff] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('Staff');
  const [bulkTemplateId, setBulkTemplateId] = useState<string>('');
  const [weeklyModalEmp, setWeeklyModalEmp] = useState<BranchStaffMember | null>(null);
  const [weeklyDraft, setWeeklyDraft] = useState<{
    weeklySchedule: Partial<Record<DayOfWeekKey, string>>;
    dayOffOtMultiplier: OtMultiplier;
  } | null>(null);
  const [modalSaveError, setModalSaveError] = useState<string | null>(null);
  const modalCloseTimerRef = useRef<number | null>(null);

  // Holiday override inputs
  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayLabel, setNewHolidayLabel] = useState('');
  const [newHolidayMult, setNewHolidayMult] = useState<OtMultiplier>(3);

  const { isDirty, setIsDirty, isSaving, justSaved, markDirty, runSave } = useSaveState({
    enableUnloadGuard: canEditAnyShiftTab,
  });

  const templateSave = useSaveState({ enableUnloadGuard: false });
  const weeklySave = useSaveState({ enableUnloadGuard: false });

  useEffect(() => {
    return () => {
      if (modalCloseTimerRef.current !== null) {
        window.clearTimeout(modalCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setDraft(config);
    setIsDirty(false);
  }, [config, setIsDirty]);

  // Load branch employees from Supabase app_users + LocalStorage fallback
  useEffect(() => {
    let isMounted = true;
    const branch = config.branch || 'Rayong';

    const loadBranchStaff = async () => {
      setLoadingStaff(true);
      const foundMap = new Map<string, BranchStaffMember>();

      const registerUser = (u: any) => {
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
            data.forEach(registerUser);
          }
        } catch (err) {
          console.warn('ShiftSettings load staff error:', err);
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
                .forEach(registerUser);
            }
          } catch {}
        });
      }

      if (isMounted) {
        setStaffMembers(Array.from(foundMap.values()));
        setLoadingStaff(false);
      }
    };

    loadBranchStaff();
    return () => {
      isMounted = false;
    };
  }, [config.branch]);

  const templates = useMemo<ShiftTemplate[]>(
    () => draft.shiftTemplates || [],
    [draft.shiftTemplates]
  );

  useEffect(() => {
    if (templates.length > 0 && !bulkTemplateId) {
      setBulkTemplateId(templates[0].id);
    }
  }, [templates, bulkTemplateId]);

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) => t.name.toLowerCase().includes(q));
  }, [templates, templateSearch]);

  // Combine loaded branch staff + any manual employees saved in employeeShifts
  const combinedEmployees = useMemo<BranchStaffMember[]>(() => {
    const map = new Map<string, BranchStaffMember>();
    staffMembers.forEach((m) => {
      map.set(m.name.trim().toLowerCase(), m);
    });
    const shiftEntries = Object.values(draft.employeeShifts ?? {}) as EmployeeShiftConfig[];
    shiftEntries.forEach((s) => {
      if (!s || !s.userName) return;
      const key = s.userName.trim().toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          id: s.userId,
          name: s.userName,
          role: s.userRole || 'Staff',
          isManual: true,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'th'));
  }, [staffMembers, draft.employeeShifts]);

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return combinedEmployees;
    return combinedEmployees.filter(
      (emp) => emp.name.toLowerCase().includes(q) || emp.role.toLowerCase().includes(q)
    );
  }, [combinedEmployees, empSearch]);

  // Count how many employees actively use each template
  const templateUsageCount = useMemo(() => {
    const counts: Record<string, number> = {};
    combinedEmployees.forEach((emp) => {
      const entry = getEmployeeEntry(emp);
      if (entry.ignored) return;
      const mode = resolveAssignmentMode(entry);
      if (mode === 'template') {
        const boundIds =
          entry.shiftTemplateIds && entry.shiftTemplateIds.length > 0
            ? entry.shiftTemplateIds
            : entry.shiftTemplateId
              ? [entry.shiftTemplateId]
              : [];
        new Set(boundIds).forEach((tid) => {
          if (tid && tid !== 'BRANCH_DEFAULT') {
            counts[tid] = (counts[tid] || 0) + 1;
          }
        });
      } else if (mode === 'weekly' && entry.weeklySchedule) {
        const usedIds = new Set(
          Object.values(entry.weeklySchedule).filter(
            (v): v is string => Boolean(v && v !== 'OFF' && v !== 'BRANCH_DEFAULT')
          )
        );
        usedIds.forEach((tid) => {
          counts[tid] = (counts[tid] || 0) + 1;
        });
      } else if (mode === 'branch_default' && templates[0]) {
        counts[templates[0].id] = (counts[templates[0].id] || 0) + 1;
      }
    });
    return counts;
  }, [combinedEmployees, draft.employeeShifts, templates]);

  function getEmployeeEntry(emp: BranchStaffMember): EmployeeShiftConfig {
    const shiftEntries = Object.values(draft.employeeShifts ?? {}) as EmployeeShiftConfig[];
    const existing =
      draft.employeeShifts?.[emp.name] ||
      shiftEntries.find(
        (s) => s && s.userName && s.userName.trim().toLowerCase() === emp.name.trim().toLowerCase()
      );
    if (existing) return existing;
    return {
      userId: emp.id,
      userName: emp.name,
      userRole: emp.role,
      shiftStartTime: draft.shiftStartTime,
      shiftEndTime: draft.shiftEndTime,
      graceMinutes: draft.graceMinutes,
      otStepMinutes: draft.otStepMinutes ?? 30,
      ignored: false,
      assignmentMode: 'branch_default',
    };
  }

  function resolveAssignmentMode(entry: EmployeeShiftConfig): EmployeeShiftAssignmentMode {
    if (entry.assignmentMode) return entry.assignmentMode;
    if (entry.weeklySchedule && Object.keys(entry.weeklySchedule).length > 0) return 'weekly';
    if ((entry.shiftTemplateIds && entry.shiftTemplateIds.length > 0) || entry.shiftTemplateId) {
      return 'template';
    }
    const isDiff =
      entry.shiftStartTime !== draft.shiftStartTime ||
      entry.shiftEndTime !== draft.shiftEndTime ||
      Number(entry.graceMinutes) !== Number(draft.graceMinutes) ||
      Number(entry.otStepMinutes) !== Number(draft.otStepMinutes ?? 30);
    return isDiff ? 'custom' : 'branch_default';
  }

  const updateBranchField = <K extends keyof BranchGeofenceConfig>(
    key: K,
    value: BranchGeofenceConfig[K]
  ) => {
    if (!canEditHolidays) return;
    setDraft((prev) => {
      const next: BranchGeofenceConfig = { ...prev, [key]: value };
      const dayOffKeyMap: Partial<Record<keyof BranchGeofenceConfig, keyof ShiftTemplate>> = {
        defaultDayOffOtRule: 'dayOffOtRule',
        defaultDayOffOtMultiplier: 'dayOffOtMultiplier',
        defaultDayOffOtMinMinutes: 'dayOffOtMinMinutes',
        defaultDayOffDeductBreak: 'dayOffDeductBreak',
      };
      const tplField = dayOffKeyMap[key];
      if (tplField && Array.isArray(prev.shiftTemplates) && prev.shiftTemplates.length > 0) {
        const primaryId =
          prev.shiftTemplates.find((t) => t.id === 'tpl_default')?.id || prev.shiftTemplates[0].id;
        next.shiftTemplates = prev.shiftTemplates.map((t) =>
          t.id === primaryId ? { ...t, [tplField]: value } : t
        );
      }
      return next;
    });
    markDirty();
  };

  // ─── TEMPLATE MODAL HANDLERS ───
  const openCreateTemplate = (scheduleType: ShiftScheduleType) => {
    if (!canEditTemplates) return;
    const isOt = scheduleType === 'overtime';
    const isFlex = scheduleType === 'flexible';
    const newTpl = createDefaultShiftTemplate({
      id: `tpl_${Date.now()}`,
      name: isOt
        ? 'กะล่วงเวลา (OT)'
        : isFlex
          ? 'กะยืดหยุ่น (Flexible)'
          : 'กะงานใหม่',
      scheduleType,
      checkInTime: draft.shiftStartTime || '08:00',
      checkOutTime: draft.shiftEndTime || '17:00',
      breakMinutes: isOt ? 0 : 60,
      graceMinutes: draft.graceMinutes ?? 15,
      isOvertimeSchedule: isOt,
      otCalculationMode: 'actual',
      otStepMinutes: draft.otStepMinutes ?? 30,
      otMultiplier: isOt ? 2 : draft.defaultOtMultiplier ?? 1.5,
      dayOffOtRule: normalizeDayOffOtRule(draft.defaultDayOffOtRule, 'count_all'),
      dayOffOtMultiplier: normalizeOtMultiplier(draft.defaultDayOffOtMultiplier, 2),
      dayOffOtMinMinutes: draft.defaultDayOffOtMinMinutes ?? 30,
      dayOffDeductBreak:
        typeof draft.defaultDayOffDeductBreak === 'boolean' ? draft.defaultDayOffDeductBreak : true,
      staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
        draft.staleCheckoutOtCutoffHours,
        2
      ),
    });
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);
    templateSave.setIsDirty(true);
    setEditingTemplate(newTpl);
    setIsNewTemplate(true);
    setTemplateModalTab('schedule');
  };

  const openEditTemplate = (tpl: ShiftTemplate) => {
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);
    templateSave.setIsDirty(false);
    setEditingTemplate({
      ...tpl,
      otTierEnabled: Boolean(tpl.otTierEnabled),
      otTierMode: tpl.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
      otRateTiers: normalizeOtRateTiers(tpl.otRateTiers, tpl.checkInTime, tpl.checkOutTime),
      staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
        tpl.staleCheckoutOtCutoffHours,
        draft.staleCheckoutOtCutoffHours ?? 2
      ),
    });
    setIsNewTemplate(false);
    setTemplateModalTab('schedule');
  };

  const handleDuplicateTemplate = (tpl: ShiftTemplate) => {
    if (!canEditTemplates) return;
    const clone: ShiftTemplate = {
      ...tpl,
      id: `tpl_${Date.now()}`,
      name: `${tpl.name} (สำเนา)`,
    };
    setDraft((prev) => ({
      ...prev,
      shiftTemplates: [...(prev.shiftTemplates || []), clone],
    }));
    markDirty();
  };

  const handleDeleteTemplate = (tpl: ShiftTemplate) => {
    if (!canEditTemplates) return;
    if ((draft.shiftTemplates || []).length <= 1) {
      setNotice('ต้องมีตารางเวลากะงานอย่างน้อย 1 รายการในสาขา');
      return;
    }
    setDraft((prev) => {
      const nextTemplates = (prev.shiftTemplates || []).filter((t) => t.id !== tpl.id);
      const fallbackId = nextTemplates[0]?.id;
      const nextEmpShifts: Record<string, EmployeeShiftConfig> = {};
      (Object.entries(prev.employeeShifts || {}) as Array<[string, EmployeeShiftConfig]>).forEach(
        ([k, emp]) => {
          const updated: EmployeeShiftConfig = { ...emp };
          if (Array.isArray(updated.shiftTemplateIds)) {
            const remainingIds = updated.shiftTemplateIds.filter((id) => id !== tpl.id);
            updated.shiftTemplateIds = remainingIds.length > 0 ? remainingIds : undefined;
            updated.shiftTemplateId = remainingIds[0];
            if (remainingIds.length === 0 && updated.assignmentMode === 'template') {
              updated.shiftTemplateId = fallbackId;
              updated.assignmentMode = 'branch_default';
            }
          } else if (updated.shiftTemplateId === tpl.id) {
            updated.shiftTemplateId = fallbackId;
            updated.assignmentMode = 'branch_default';
          }
          if (updated.weeklySchedule) {
            const nextWeekly: Partial<Record<DayOfWeekKey, string>> = {};
            (
              Object.entries(updated.weeklySchedule) as Array<
                [DayOfWeekKey, string | undefined]
              >
            ).forEach(([dk, val]) => {
              if (val) {
                nextWeekly[dk] = val === tpl.id ? 'BRANCH_DEFAULT' : val;
              }
            });
            updated.weeklySchedule = nextWeekly;
          }
          nextEmpShifts[k] = updated;
        }
      );
      return {
        ...prev,
        shiftTemplates: nextTemplates,
        employeeShifts: nextEmpShifts,
      };
    });
    markDirty();
  };

  const buildCleanedEmployeeShifts = (sourceDraft: BranchGeofenceConfig) => {
    const cleanedMap: Record<string, EmployeeShiftConfig> = {};
    const sourceEmpMap = sourceDraft.employeeShifts || {};
    const resolveFromDraft = (emp: BranchStaffMember): EmployeeShiftConfig => {
      const matchedKey = Object.keys(sourceEmpMap).find(
        (k) => k.trim().toLowerCase() === emp.name.trim().toLowerCase()
      );
      const existing = matchedKey ? sourceEmpMap[matchedKey] : undefined;
      return {
        userId: emp.id ?? existing?.userId,
        userName: emp.name,
        userRole: emp.role || existing?.userRole || 'Staff',
        shiftStartTime: existing?.shiftStartTime || sourceDraft.shiftStartTime || '08:00',
        shiftEndTime: existing?.shiftEndTime || sourceDraft.shiftEndTime || '17:00',
        graceMinutes: existing?.graceMinutes ?? sourceDraft.graceMinutes ?? 15,
        otStepMinutes: existing?.otStepMinutes ?? sourceDraft.otStepMinutes ?? 30,
        otMultiplier: existing?.otMultiplier,
        ignored: Boolean(existing?.ignored),
        requireSelfie: existing?.requireSelfie,
        bypassDeviceBinding: Boolean(existing?.bypassDeviceBinding),
        assignmentMode: existing?.assignmentMode,
        shiftTemplateId: existing?.shiftTemplateIds?.[0] || existing?.shiftTemplateId,
        shiftTemplateIds: existing?.shiftTemplateIds,
        weeklySchedule: existing?.weeklySchedule,
        dayOffDays: normalizeDayOffDays(existing?.dayOffDays),
        dayOffOtMultiplier: existing?.dayOffOtMultiplier,
      };
    };

    combinedEmployees.forEach((emp) => {
      const row = resolveFromDraft(emp);
      const mode = resolveAssignmentMode(row);
      const hasCustomData =
        emp.isManual ||
        Boolean(row.ignored) ||
        row.requireSelfie !== undefined ||
        Boolean(row.bypassDeviceBinding) ||
        mode !== 'branch_default' ||
        Boolean(row.otMultiplier) ||
        Boolean(row.dayOffOtMultiplier) ||
        Boolean(row.dayOffDays && row.dayOffDays.length > 0) ||
        Boolean(sourceEmpMap[emp.name]);
      if (hasCustomData) {
        cleanedMap[emp.name] = {
          ...row,
          userId: emp.id ?? row.userId,
          userName: emp.name,
          userRole: emp.role || row.userRole,
          assignmentMode: mode,
          dayOffDays: normalizeDayOffDays(row.dayOffDays),
          ignored: Boolean(row.ignored),
          requireSelfie:
            typeof row.requireSelfie === 'boolean' ? row.requireSelfie : undefined,
          bypassDeviceBinding: Boolean(row.bypassDeviceBinding),
        };
      }
    });
    return cleanedMap;
  };

  const closeTemplateModal = () => {
    if (templateSave.isSaving) return;
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);
    templateSave.setIsDirty(false);
    setEditingTemplate(null);
  };

  const handleSaveTemplateModal = async () => {
    if (!canEditTemplates || !editingTemplate || templateSave.isSaving) return;
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);

    const trimmedName = editingTemplate.name.trim() || 'กะงานมาตรฐาน';
    const computedWork =
      editingTemplate.scheduleType === 'flexible'
        ? Math.max(0, Number(editingTemplate.workMinutes) || 0)
        : computeShiftWorkMinutes(
            editingTemplate.checkInTime,
            editingTemplate.checkOutTime,
            editingTemplate.breakMinutes
          );
    const finalized: ShiftTemplate = {
      ...editingTemplate,
      name: trimmedName,
      workMinutes: computedWork,
      otTierEnabled: Boolean(editingTemplate.otTierEnabled),
      otTierMode: editingTemplate.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
      otRateTiers: normalizeOtRateTiers(
        editingTemplate.otRateTiers,
        editingTemplate.checkInTime,
        editingTemplate.checkOutTime
      ),
      applicableDays: normalizeApplicableDays(editingTemplate.applicableDays),
      requireMinDailyWorkForOt: Boolean(editingTemplate.requireMinDailyWorkForOt),
      minDailyWorkMinutesForOt: Number.isFinite(Number(editingTemplate.minDailyWorkMinutesForOt))
        ? Math.max(0, Number(editingTemplate.minDailyWorkMinutesForOt))
        : 480,
      dayOffOtRule: normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all'),
      dayOffOtMultiplier: normalizeOtMultiplier(editingTemplate.dayOffOtMultiplier, 2),
      dayOffOtMinMinutes: Number.isFinite(Number(editingTemplate.dayOffOtMinMinutes))
        ? Math.max(0, Number(editingTemplate.dayOffOtMinMinutes))
        : 30,
      dayOffDeductBreak:
        typeof editingTemplate.dayOffDeductBreak === 'boolean'
          ? editingTemplate.dayOffDeductBreak
          : true,
      staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
        editingTemplate.staleCheckoutOtCutoffHours,
        draft.staleCheckoutOtCutoffHours ?? 2
      ),
      isOvertimeSchedule:
        editingTemplate.isOvertimeSchedule || editingTemplate.scheduleType === 'overtime',
    };

    const currentList = draft.shiftTemplates || [];
    const exists = currentList.some((t) => t.id === finalized.id);
    const nextList = exists
      ? currentList.map((t) => (t.id === finalized.id ? finalized : t))
      : [...currentList, finalized];

    const isPrimary = finalized.id === 'tpl_default' || currentList[0]?.id === finalized.id;
    const nextEmpShifts: Record<string, EmployeeShiftConfig> = {
      ...(draft.employeeShifts || {}),
    };
    (Object.entries(nextEmpShifts) as Array<[string, EmployeeShiftConfig]>).forEach(
      ([k, emp]) => {
        if (emp.assignmentMode === 'template' && emp.shiftTemplateId === finalized.id) {
          nextEmpShifts[k] = {
            ...emp,
            shiftStartTime: finalized.checkInTime,
            shiftEndTime: finalized.checkOutTime,
            graceMinutes: finalized.graceMinutes,
            otStepMinutes: finalized.otStepMinutes,
          };
        }
      }
    );

    const nextDraft: BranchGeofenceConfig = {
      ...draft,
      ...(isPrimary
        ? {
            shiftStartTime: finalized.checkInTime,
            shiftEndTime: finalized.checkOutTime,
            graceMinutes: finalized.graceMinutes,
            otStepMinutes: finalized.otStepMinutes,
            defaultOtMultiplier: finalized.otMultiplier,
            defaultDayOffOtRule: finalized.dayOffOtRule,
            defaultDayOffOtMultiplier: finalized.dayOffOtMultiplier,
            defaultDayOffOtMinMinutes: finalized.dayOffOtMinMinutes,
            defaultDayOffDeductBreak: finalized.dayOffDeductBreak,
            staleCheckoutOtCutoffHours: finalized.staleCheckoutOtCutoffHours,
          }
        : {}),
      shiftTemplates: nextList,
      employeeShifts: nextEmpShifts,
    };

    try {
      await templateSave.runSave(async () => {
        setDraft(nextDraft);
        const cleanedMap = buildCleanedEmployeeShifts(nextDraft);
        await onSaveConfig({
          ...config,
          ...nextDraft,
          employeeShifts: cleanedMap,
          updatedAt: new Date().toISOString(),
        });
      });
      modalCloseTimerRef.current = window.setTimeout(() => {
        setEditingTemplate(null);
        setModalSaveError(null);
        modalCloseTimerRef.current = null;
      }, 650);
    } catch (err: any) {
      setModalSaveError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกตารางเวลา');
    }
  };

  const openWeeklyModal = (emp: BranchStaffMember) => {
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    const entry = getEmployeeEntry(emp);
    const syncedSchedule: Partial<Record<DayOfWeekKey, string>> = {
      ...(entry.weeklySchedule || {}),
    };
    (entry.dayOffDays || []).forEach((dk) => {
      syncedSchedule[dk] = 'OFF';
    });
    setModalSaveError(null);
    weeklySave.setIsDirty(false);
    setWeeklyDraft({
      weeklySchedule: syncedSchedule,
      dayOffOtMultiplier: normalizeOtMultiplier(
        entry.dayOffOtMultiplier ?? draft.defaultDayOffOtMultiplier,
        2
      ),
    });
    setWeeklyModalEmp(emp);
  };

  const closeWeeklyModal = () => {
    if (weeklySave.isSaving) return;
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);
    weeklySave.setIsDirty(false);
    setWeeklyDraft(null);
    setWeeklyModalEmp(null);
  };

  const handleSaveWeeklyModal = async () => {
    if (!canEditEmployees || !weeklyModalEmp || !weeklyDraft || weeklySave.isSaving) return;
    if (modalCloseTimerRef.current !== null) {
      window.clearTimeout(modalCloseTimerRef.current);
      modalCloseTimerRef.current = null;
    }
    setModalSaveError(null);

    const prevMap = { ...(draft.employeeShifts || {}) };
    const existingKey = Object.keys(prevMap).find(
      (k) => k.trim().toLowerCase() === weeklyModalEmp.name.trim().toLowerCase()
    );
    const currentEntry = getEmployeeEntry(weeklyModalEmp);
    const syncedOffDays = ALL_DAY_KEYS.filter((k) => weeklyDraft.weeklySchedule[k] === 'OFF');
    prevMap[existingKey || weeklyModalEmp.name] = {
      ...currentEntry,
      userId: weeklyModalEmp.id ?? currentEntry.userId,
      userName: weeklyModalEmp.name,
      userRole: weeklyModalEmp.role || currentEntry.userRole,
      assignmentMode: 'weekly',
      weeklySchedule: { ...weeklyDraft.weeklySchedule },
      dayOffDays: syncedOffDays.length > 0 ? syncedOffDays : undefined,
      dayOffOtMultiplier: weeklyDraft.dayOffOtMultiplier,
    };

    const nextDraft: BranchGeofenceConfig = {
      ...draft,
      employeeShifts: prevMap,
    };

    try {
      await weeklySave.runSave(async () => {
        setDraft(nextDraft);
        const cleanedMap = buildCleanedEmployeeShifts(nextDraft);
        await onSaveConfig({
          ...config,
          ...nextDraft,
          employeeShifts: cleanedMap,
          updatedAt: new Date().toISOString(),
        });
      });
      modalCloseTimerRef.current = window.setTimeout(() => {
        setWeeklyDraft(null);
        setWeeklyModalEmp(null);
        setModalSaveError(null);
        modalCloseTimerRef.current = null;
      }, 650);
    } catch (err: any) {
      setModalSaveError(err?.message || 'เกิดข้อผิดพลาดในการบันทึกตารางกะงานรายวัน');
    }
  };

  // ─── EMPLOYEE SHIFT ASSIGNMENT HANDLERS ───
  const mutateEmployeeShift = (
    emp: BranchStaffMember,
    updater: (current: EmployeeShiftConfig, prevConfig: BranchGeofenceConfig) => EmployeeShiftConfig
  ) => {
    if (!canEditEmployees) return;
    setDraft((prev) => {
      const prevMap = { ...(prev.employeeShifts || {}) };
      const existingKey = Object.keys(prevMap).find(
        (k) => k.trim().toLowerCase() === emp.name.trim().toLowerCase()
      );
      const currentEntry: EmployeeShiftConfig =
        (existingKey ? prevMap[existingKey] : undefined) || {
          userId: emp.id,
          userName: emp.name,
          userRole: emp.role,
          shiftStartTime: prev.shiftStartTime,
          shiftEndTime: prev.shiftEndTime,
          graceMinutes: prev.graceMinutes,
          otStepMinutes: prev.otStepMinutes ?? 30,
          ignored: false,
          assignmentMode: 'branch_default',
        };
      const updated = updater(currentEntry, prev);
      prevMap[existingKey || emp.name] = {
        ...updated,
        userId: emp.id ?? updated.userId,
        userName: emp.name,
        userRole: emp.role || updated.userRole,
      };
      return {
        ...prev,
        employeeShifts: prevMap,
      };
    });
    markDirty();
  };

  const getEffectiveEmployeeDayOffs = (
    entry: EmployeeShiftConfig,
    mode: EmployeeShiftAssignmentMode
  ): DayOfWeekKey[] => {
    const explicit = normalizeDayOffDays(entry.dayOffDays) || [];
    if (mode === 'weekly' && entry.weeklySchedule) {
      const weeklyOffs = ALL_DAY_KEYS.filter((k) => entry.weeklySchedule?.[k] === 'OFF');
      return ALL_DAY_KEYS.filter((k) => explicit.includes(k) || weeklyOffs.includes(k));
    }
    return explicit;
  };

  const toggleEmployeeDayOff = (emp: BranchStaffMember, dayKey: DayOfWeekKey) => {
    mutateEmployeeShift(emp, (cur, prevConfig) => {
      const mode = resolveAssignmentMode(cur);
      const currentOffs = getEffectiveEmployeeDayOffs(cur, mode);
      const isCurrentlyOff = currentOffs.includes(dayKey);
      const nextOffs = isCurrentlyOff
        ? currentOffs.filter((d) => d !== dayKey)
        : ALL_DAY_KEYS.filter((d) => d === dayKey || currentOffs.includes(d));

      let nextWeekly = cur.weeklySchedule ? { ...cur.weeklySchedule } : undefined;
      if (mode === 'weekly') {
        const fallbackTpl =
          cur.shiftTemplateIds?.[0] ||
          cur.shiftTemplateId ||
          prevConfig.shiftTemplates?.[0]?.id ||
          'BRANCH_DEFAULT';
        nextWeekly = { ...(nextWeekly || {}) };
        if (isCurrentlyOff) {
          if (!nextWeekly[dayKey] || nextWeekly[dayKey] === 'OFF') {
            nextWeekly[dayKey] = fallbackTpl;
          }
        } else {
          nextWeekly[dayKey] = 'OFF';
        }
      }

      return {
        ...cur,
        dayOffDays: nextOffs.length > 0 ? nextOffs : undefined,
        ...(nextWeekly ? { weeklySchedule: nextWeekly } : {}),
      };
    });
  };

  const handleEmployeeModeChange = (emp: BranchStaffMember, mode: EmployeeShiftAssignmentMode) => {
    mutateEmployeeShift(emp, (cur, prevConfig) => {
      if (mode === 'template') {
        const existingIds =
          cur.shiftTemplateIds && cur.shiftTemplateIds.length > 0
            ? cur.shiftTemplateIds.filter((id) => templates.some((t) => t.id === id))
            : cur.shiftTemplateId && templates.some((t) => t.id === cur.shiftTemplateId)
              ? [cur.shiftTemplateId]
              : templates[0]
                ? [templates[0].id]
                : [];
        const chosenTpl = templates.find((t) => t.id === existingIds[0]) || templates[0];
        return {
          ...cur,
          assignmentMode: 'template',
          shiftTemplateId: chosenTpl?.id,
          shiftTemplateIds: existingIds.length > 0 ? existingIds : chosenTpl ? [chosenTpl.id] : [],
          shiftStartTime: chosenTpl?.checkInTime || prevConfig.shiftStartTime,
          shiftEndTime: chosenTpl?.checkOutTime || prevConfig.shiftEndTime,
          graceMinutes: chosenTpl?.graceMinutes ?? prevConfig.graceMinutes,
          otStepMinutes: chosenTpl?.otStepMinutes ?? prevConfig.otStepMinutes,
        };
      }
      if (mode === 'weekly') {
        const defaultId = cur.shiftTemplateIds?.[0] || cur.shiftTemplateId || templates[0]?.id || 'BRANCH_DEFAULT';
        const existingWeekly = cur.weeklySchedule || {
          mon: defaultId,
          tue: defaultId,
          wed: defaultId,
          thu: defaultId,
          fri: defaultId,
          sat: defaultId,
          sun: 'OFF',
        };
        return {
          ...cur,
          assignmentMode: 'weekly',
          weeklySchedule: existingWeekly,
          dayOffOtMultiplier: cur.dayOffOtMultiplier ?? 2,
        };
      }
      if (mode === 'branch_default') {
        return {
          ...cur,
          assignmentMode: 'branch_default',
          shiftTemplateId: undefined,
          shiftTemplateIds: undefined,
          shiftStartTime: prevConfig.shiftStartTime,
          shiftEndTime: prevConfig.shiftEndTime,
          graceMinutes: prevConfig.graceMinutes,
          otStepMinutes: prevConfig.otStepMinutes ?? 30,
        };
      }
      return {
        ...cur,
        assignmentMode: 'custom',
      };
    });
  };

  const handleAssignEmployeeTemplate = (emp: BranchStaffMember, templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    mutateEmployeeShift(emp, (cur) => ({
      ...cur,
      assignmentMode: 'template',
      shiftTemplateId: tpl.id,
      shiftTemplateIds: [tpl.id],
      shiftStartTime: tpl.checkInTime,
      shiftEndTime: tpl.checkOutTime,
      graceMinutes: tpl.graceMinutes,
      otStepMinutes: tpl.otStepMinutes,
    }));
  };

  const handleAddEmployeeTemplate = (emp: BranchStaffMember, templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    mutateEmployeeShift(emp, (cur) => {
      const currentIds =
        cur.shiftTemplateIds && cur.shiftTemplateIds.length > 0
          ? cur.shiftTemplateIds.filter((id) => templates.some((t) => t.id === id))
          : cur.shiftTemplateId && templates.some((t) => t.id === cur.shiftTemplateId)
            ? [cur.shiftTemplateId]
            : [];
      const nextIds = currentIds.includes(tpl.id) ? currentIds : [...currentIds, tpl.id];
      const primary = templates.find((t) => t.id === nextIds[0]) || tpl;
      return {
        ...cur,
        assignmentMode: 'template',
        shiftTemplateIds: nextIds,
        shiftTemplateId: primary.id,
        shiftStartTime: primary.checkInTime,
        shiftEndTime: primary.checkOutTime,
        graceMinutes: primary.graceMinutes,
        otStepMinutes: primary.otStepMinutes,
      };
    });
  };

  const handleRemoveEmployeeTemplate = (emp: BranchStaffMember, templateId: string) => {
    mutateEmployeeShift(emp, (cur, prevConfig) => {
      const currentIds =
        cur.shiftTemplateIds && cur.shiftTemplateIds.length > 0
          ? cur.shiftTemplateIds.filter((id) => templates.some((t) => t.id === id))
          : cur.shiftTemplateId && templates.some((t) => t.id === cur.shiftTemplateId)
            ? [cur.shiftTemplateId]
            : [];
      const nextIds = currentIds.filter((id) => id !== templateId);
      if (nextIds.length === 0) {
        return {
          ...cur,
          assignmentMode: 'branch_default',
          shiftTemplateId: undefined,
          shiftTemplateIds: undefined,
          shiftStartTime: prevConfig.shiftStartTime,
          shiftEndTime: prevConfig.shiftEndTime,
          graceMinutes: prevConfig.graceMinutes,
          otStepMinutes: prevConfig.otStepMinutes ?? 30,
        };
      }
      const primary = templates.find((t) => t.id === nextIds[0]) || templates[0];
      return {
        ...cur,
        assignmentMode: 'template',
        shiftTemplateIds: nextIds,
        shiftTemplateId: primary?.id,
        shiftStartTime: primary?.checkInTime || prevConfig.shiftStartTime,
        shiftEndTime: primary?.checkOutTime || prevConfig.shiftEndTime,
        graceMinutes: primary?.graceMinutes ?? prevConfig.graceMinutes,
        otStepMinutes: primary?.otStepMinutes ?? prevConfig.otStepMinutes ?? 30,
      };
    });
  };

  const handleBulkAssignTemplate = () => {
    if (!canEditEmployees || !bulkTemplateId) return;
    const tpl = templates.find((t) => t.id === bulkTemplateId);
    if (!tpl) return;
    setDraft((prev) => {
      const nextMap = { ...(prev.employeeShifts || {}) };
      combinedEmployees.forEach((emp) => {
        const existingKey = Object.keys(nextMap).find(
          (k) => k.trim().toLowerCase() === emp.name.trim().toLowerCase()
        );
        const cur = (existingKey ? nextMap[existingKey] : undefined) || {
          userId: emp.id,
          userName: emp.name,
          userRole: emp.role,
          shiftStartTime: tpl.checkInTime,
          shiftEndTime: tpl.checkOutTime,
          graceMinutes: tpl.graceMinutes,
          otStepMinutes: tpl.otStepMinutes,
          ignored: false,
        };
        nextMap[existingKey || emp.name] = {
          ...cur,
          userId: emp.id ?? cur.userId,
          userName: emp.name,
          userRole: emp.role || cur.userRole,
          assignmentMode: 'template',
          shiftTemplateId: tpl.id,
          shiftTemplateIds: [tpl.id],
          shiftStartTime: tpl.checkInTime,
          shiftEndTime: tpl.checkOutTime,
          graceMinutes: tpl.graceMinutes,
          otStepMinutes: tpl.otStepMinutes,
        };
      });
      return { ...prev, employeeShifts: nextMap };
    });
    markDirty();
    setNotice(`กำหนดกะงาน "${tpl.name}" ให้พนักงานทั้งหมดเรียบร้อย (กดบันทึกเพื่อยืนยัน)`);
  };

  const resetAllEmployeesToBranchDefault = () => {
    if (!canEditEmployees) return;
    setDraft((prev) => {
      const nextMap: Record<string, EmployeeShiftConfig> = {};
      combinedEmployees.forEach((emp) => {
        const existing = getEmployeeEntry(emp);
        if (emp.isManual || existing.ignored || existing.requireSelfie !== undefined || existing.bypassDeviceBinding) {
          nextMap[emp.name] = {
            ...existing,
            userId: emp.id ?? existing.userId,
            userName: emp.name,
            userRole: emp.role || existing.userRole,
            assignmentMode: 'branch_default',
            shiftTemplateId: undefined,
            shiftTemplateIds: undefined,
            weeklySchedule: undefined,
            dayOffDays: undefined,
            otMultiplier: undefined,
            dayOffOtMultiplier: undefined,
            shiftStartTime: prev.shiftStartTime,
            shiftEndTime: prev.shiftEndTime,
            graceMinutes: prev.graceMinutes,
            otStepMinutes: prev.otStepMinutes ?? 30,
          };
        }
      });
      return { ...prev, employeeShifts: nextMap };
    });
    markDirty();
  };

  const resetSingleEmployee = (emp: BranchStaffMember) => {
    if (!canEditEmployees) return;
    setDraft((prev) => {
      const prevMap = { ...(prev.employeeShifts || {}) };
      const existingKey = Object.keys(prevMap).find(
        (k) => k.trim().toLowerCase() === emp.name.trim().toLowerCase()
      );
      if (emp.isManual && existingKey) {
        prevMap[existingKey] = {
          ...prevMap[existingKey],
          assignmentMode: 'branch_default',
          shiftTemplateId: undefined,
          shiftTemplateIds: undefined,
          weeklySchedule: undefined,
          dayOffDays: undefined,
          otMultiplier: undefined,
          dayOffOtMultiplier: undefined,
          shiftStartTime: prev.shiftStartTime,
          shiftEndTime: prev.shiftEndTime,
          graceMinutes: prev.graceMinutes,
          otStepMinutes: prev.otStepMinutes ?? 30,
          ignored: false,
          requireSelfie: undefined,
          bypassDeviceBinding: false,
        };
      } else if (existingKey) {
        delete prevMap[existingKey];
      }
      return { ...prev, employeeShifts: prevMap };
    });
    markDirty();
  };

  const removeManualEmployee = (emp: BranchStaffMember) => {
    if (!canEditEmployees || !emp.isManual) return;
    setDraft((prev) => {
      const prevMap = { ...(prev.employeeShifts || {}) };
      Object.keys(prevMap).forEach((k) => {
        if (k.trim().toLowerCase() === emp.name.trim().toLowerCase()) {
          delete prevMap[k];
        }
      });
      return { ...prev, employeeShifts: prevMap };
    });
    markDirty();
  };

  const handleAddManualEmployee = () => {
    if (!canEditEmployees) return;
    const trimmed = newStaffName.trim();
    if (!trimmed) return;
    const alreadyExists = combinedEmployees.some(
      (e) => e.name.trim().toLowerCase() === trimmed.toLowerCase()
    );
    if (alreadyExists) {
      setNotice(`มีรายชื่อพนักงาน "${trimmed}" อยู่ในรายการแล้ว`);
      return;
    }

    setDraft((prev) => ({
      ...prev,
      employeeShifts: {
        ...(prev.employeeShifts || {}),
        [trimmed]: {
          userName: trimmed,
          userRole: newStaffRole.trim() || 'Staff',
          shiftStartTime: prev.shiftStartTime,
          shiftEndTime: prev.shiftEndTime,
          graceMinutes: prev.graceMinutes,
          otStepMinutes: prev.otStepMinutes ?? 30,
          assignmentMode: 'branch_default',
        },
      },
    }));
    setNewStaffName('');
    setNewStaffRole('Staff');
    setShowAddStaff(false);
    markDirty();
  };

  // ─── HOLIDAY OT OVERRIDE HANDLERS ───
  const handleAddHoliday = () => {
    if (!canEditHolidays || !newHolidayDate) return;
    const exists = (draft.holidayOverrides || []).some((h) => h.date === newHolidayDate);
    if (exists) {
      setNotice(`วันที่ ${formatThaiNumericDate(newHolidayDate)} ถูกตั้งค่าไว้แล้ว`);
      return;
    }
    const item: HolidayOtOverride = {
      id: `hol_${Date.now()}`,
      date: newHolidayDate,
      label: newHolidayLabel.trim() || 'วันหยุดนักขัตฤกษ์ / วันพิเศษ',
      otMultiplier: newHolidayMult,
    };
    setDraft((prev) => ({
      ...prev,
      holidayOverrides: [...(prev.holidayOverrides || []), item].sort((a, b) =>
        a.date.localeCompare(b.date)
      ),
    }));
    setNewHolidayDate('');
    setNewHolidayLabel('');
    markDirty();
  };

  const handleRemoveHoliday = (id: string) => {
    if (!canEditHolidays) return;
    setDraft((prev) => ({
      ...prev,
      holidayOverrides: (prev.holidayOverrides || []).filter((h) => h.id !== id),
    }));
    markDirty();
  };

  // ─── SAVE ALL SHIFT & OT CONFIG ───
  const handleSave = async () => {
    if (!canEditAnyShiftTab || !isDirty) return;
    await runSave(async () => {
      const cleanedMap: Record<string, EmployeeShiftConfig> = {};
      combinedEmployees.forEach((emp) => {
        const row = getEmployeeEntry(emp);
        const mode = resolveAssignmentMode(row);
        const hasCustomData =
          emp.isManual ||
          Boolean(row.ignored) ||
          row.requireSelfie !== undefined ||
          Boolean(row.bypassDeviceBinding) ||
          mode !== 'branch_default' ||
          Boolean(row.otMultiplier) ||
          Boolean(row.dayOffOtMultiplier) ||
          Boolean(row.dayOffDays && row.dayOffDays.length > 0) ||
          Boolean(draft.employeeShifts?.[emp.name]);
        if (hasCustomData) {
          cleanedMap[emp.name] = {
            ...row,
            userId: emp.id ?? row.userId,
            userName: emp.name,
            userRole: emp.role || row.userRole,
            assignmentMode: mode,
            shiftTemplateId: row.shiftTemplateIds?.[0] || row.shiftTemplateId,
            shiftTemplateIds: row.shiftTemplateIds,
            dayOffDays: normalizeDayOffDays(row.dayOffDays),
            ignored: Boolean(row.ignored),
            requireSelfie:
              typeof row.requireSelfie === 'boolean' ? row.requireSelfie : undefined,
            bypassDeviceBinding: Boolean(row.bypassDeviceBinding),
          };
        }
      });

      await onSaveConfig({
        ...config,
        ...draft,
        employeeShifts: cleanedMap,
        updatedAt: new Date().toISOString(),
      });
    });
  };

  const ignoredCount = useMemo(
    () => combinedEmployees.filter((emp) => Boolean(getEmployeeEntry(emp).ignored)).length,
    [combinedEmployees, draft.employeeShifts]
  );

  const summarizeWeeklySchedule = (entry: EmployeeShiftConfig): string => {
    if (!entry.weeklySchedule) return 'ยังไม่จัดตาราง';
    const offDays = DAY_OF_WEEK_LIST.filter((d) => entry.weeklySchedule?.[d.key] === 'OFF').map(
      (d) => d.shortLabel
    );
    const tplNames = new Set<string>();
    DAY_OF_WEEK_LIST.forEach((d) => {
      const v = entry.weeklySchedule?.[d.key];
      if (v && v !== 'OFF' && v !== 'BRANCH_DEFAULT') {
        const found = templates.find((t) => t.id === v);
        if (found) tplNames.add(found.name);
      }
    });
    const parts: string[] = [];
    if (tplNames.size > 0) parts.push(Array.from(tplNames).join(' / '));
    if (offDays.length > 0) parts.push(`หยุด: ${offDays.join(', ')}`);
    return parts.join(' · ') || 'ใช้ค่าสาขา';
  };

  return (
    <div className="space-y-4">
      <PageHeaderBanner
        variant="sub"
        icon={<CalendarClock size={18} />}
        title="ตั้งค่าเวลากะงานและโอที (Shift & OT Settings)"
        branchLabel={draft.branchLabel}
        subtitle="จัดทำตารางเวลากะงาน ตั้งเกณฑ์ล่วงเวลา (1x / 1.5x / 2x / 3x) และผูกกะงานเข้ากับพนักงานแต่ละคนอย่างยืดหยุ่น"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenGeofenceSettings && (
              <button
                type="button"
                onClick={onOpenGeofenceSettings}
                className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <MapPin size={13} className="text-[#5A8A88]" />
                <span>ตั้งค่าพิกัดสาขา</span>
                <ArrowRight size={11} className="text-[#6B8F8E]" />
              </button>
            )}
            {canEditAnyShiftTab ? (
              <div className="flex flex-wrap items-center gap-2">
                {!((activeTab === 'templates' && canEditTemplates) ||
                  (activeTab === 'employees' && canEditEmployees) ||
                  (activeTab === 'holidays' && canEditHolidays)) && (
                  <div className="min-h-[38px] md:min-h-0 md:h-[32px] py-1 md:py-0 px-3 rounded-[8px] bg-[#F0F5F4] border border-[#D4E4E3] text-[#6B8F8E] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5">
                    <Shield size={13} className="shrink-0" />
                    <span>แท็บนี้ดูอย่างเดียว (Read-Only)</span>
                  </div>
                )}
                <SaveButton
                  isSaving={isSaving}
                  isDirty={isDirty}
                  justSaved={justSaved}
                  onClick={handleSave}
                  disabled={!isDirty}
                  label="บันทึกกะงาน & โอที"
                />
              </div>
            ) : (
              <div className="min-h-[38px] md:min-h-0 md:h-[32px] py-1 md:py-0 px-3 rounded-[8px] bg-[#F0F5F4] border border-[#D4E4E3] text-[#6B8F8E] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5">
                <Shield size={13} className="shrink-0" />
                <span>โหมดดูอย่างเดียว (เฉพาะ Admin / ผู้จัดการสาขา)</span>
              </div>
            )}
          </div>
        }
        toolbar={
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <div className="flex flex-wrap items-center gap-1 bg-[#F0F5F4] p-0.5 rounded-[9px] border border-[#D4E4E3]">
              {permTemplates !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('templates')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'templates'
                      ? 'bg-[#5A8A88] text-white shadow-xs'
                      : 'text-[#2D4A49] hover:bg-white'
                  }`}
                >
                  <Clock size={13} />
                  <span>1. ตารางเวลากะงาน ({templates.length})</span>
                </button>
              )}
              {permEmployees !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('employees')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'employees'
                      ? 'bg-[#5A8A88] text-white shadow-xs'
                      : 'text-[#2D4A49] hover:bg-white'
                  }`}
                >
                  <Users size={13} />
                  <span>2. ผูกกะงานพนักงาน ({combinedEmployees.length})</span>
                </button>
              )}
              {permHolidays !== 'hidden' && (
                <button
                  type="button"
                  onClick={() => setActiveTab('holidays')}
                  className={`min-h-[34px] md:min-h-0 py-1.5 px-3 rounded-[7px] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                    activeTab === 'holidays'
                      ? 'bg-[#5A8A88] text-white shadow-xs'
                      : 'text-[#2D4A49] hover:bg-white'
                  }`}
                >
                  <Sparkles size={13} />
                  <span>3. ชนิดโอที & วันหยุดพิเศษ</span>
                </button>
              )}
            </div>

            <div className="text-[10px] md:text-[11px] text-[#6B8F8E] flex items-center gap-2">
              <span>ค่าเริ่มต้นสาขา:</span>
              <span className="tabular-nums font-bold text-[#2D4A49]">
                {draft.shiftStartTime}–{draft.shiftEndTime} น.
              </span>
              <span className="px-1.5 py-0.5 rounded bg-[#E8F3F2] text-[#2D4A49] font-semibold text-[9.5px] md:text-[10.5px]">
                {getOtTypeLabel(draft.defaultOtMultiplier ?? 1.5)}
              </span>
            </div>
          </div>
        }
      />

      {notice && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#E8F3F2] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={15} className="text-[#5A8A88] shrink-0" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="min-h-[34px] md:min-h-0 px-2 text-[10px] md:text-[11px] underline cursor-pointer shrink-0"
          >
            ปิด
          </button>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TAB 1: SHIFT TEMPLATES LIST (Screenshot 1, 2, 3) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {activeTab === 'templates' && permTemplates !== 'hidden' && (
        <section className="bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 max-w-sm">
              <div className="relative flex-1">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none"
                />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="ค้นหาชื่อตารางเวลากะงาน..."
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>
            </div>

            {canEditTemplates && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openCreateTemplate('standard')}
                  className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#5A8A88] hover:bg-[#4A7876] text-white text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-xs"
                >
                  <Plus size={13} />
                  <span>เพิ่มตารางเวลา</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateTemplate('flexible')}
                  className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#E8F3F2] hover:bg-[#D8EAE8] border border-[#5A8A88] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus size={13} className="text-[#5A8A88]" />
                  <span>เพิ่มตารางเวลายืดหยุ่น</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateTemplate('overtime')}
                  className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-[10px] md:text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus size={13} />
                  <span>เพิ่มตารางเวลาล่วงเวลา</span>
                </button>
              </div>
            )}
          </div>

          <StandardTableCard>
            <StandardTable minWidthClassName="min-w-[820px]">
              <StandardThead>
                <StandardHeaderRow>
                  <StandardTh className="min-w-[210px]">ชื่อตารางเวลา (กะงาน)</StandardTh>
                  <StandardTh align="center">เช็คอิน</StandardTh>
                  <StandardTh align="center">เช็คเอาท์</StandardTh>
                  <StandardTh align="right">เวลาทำงาน</StandardTh>
                  <StandardTh align="right">เวลาพัก</StandardTh>
                  <StandardTh align="center">เกณฑ์ & ชนิด OT</StandardTh>
                  <StandardTh align="center">ผู้ใช้งาน</StandardTh>
                  <StandardTh align="right">จัดการ</StandardTh>
                </StandardHeaderRow>
              </StandardThead>
              <StandardTbody>
                {filteredTemplates.length === 0 ? (
                  <StandardTableEmpty
                    colSpan={8}
                    icon={<Clock size={20} />}
                    title="ไม่พบตารางเวลากะงาน"
                    description="กดปุ่ม + เพิ่มตารางเวลา เพื่อสร้างกะงานใหม่สำหรับสาขา"
                  />
                ) : (
                  filteredTemplates.map((tpl) => {
                    const empCount = templateUsageCount[tpl.id] || 0;
                    const otTypeLabel = getOtTypeLabel(tpl.otMultiplier);
                    return (
                      <StandardTr key={tpl.id}>
                        <StandardTd>
                          <div className="flex items-start gap-2.5">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                              style={{ backgroundColor: tpl.color || '#5A8A88' }}
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-[#2D4A49] leading-snug">
                                {tpl.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                                {tpl.isOvertimeSchedule || tpl.scheduleType === 'overtime' ? (
                                  <span className="inline-flex items-center whitespace-nowrap shrink-0 text-[9.5px] md:text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                    ตารางเวลาล่วงเวลา
                                  </span>
                                ) : tpl.scheduleType === 'flexible' ? (
                                  <span className="inline-flex items-center whitespace-nowrap shrink-0 text-[9.5px] md:text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                                    ยืดหยุ่น
                                  </span>
                                ) : (
                                  <span className="text-[9.5px] md:text-[10.5px] font-medium text-[#6B8F8E] whitespace-nowrap">
                                    กะปกติ · อนุโลมสาย {tpl.graceMinutes} น.
                                  </span>
                                )}
                                <span className="text-[9.5px] md:text-[10.5px] font-medium text-[#5A8A88] whitespace-nowrap inline-flex items-center gap-1">
                                  <CalendarDays size={11} className="shrink-0" />
                                  <span>{formatApplicableDaysSummary(tpl.applicableDays)}</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        </StandardTd>
                        <StandardTd align="center" numeric nowrap className="font-semibold text-[#2D4A49]">
                          {tpl.checkInTime}
                        </StandardTd>
                        <StandardTd align="center" numeric nowrap className="font-semibold text-[#2D4A49]">
                          {tpl.checkOutTime}
                        </StandardTd>
                        <StandardTd align="right" numeric nowrap>
                          <span className="font-semibold text-[#2D4A49] tabular-nums">
                            {tpl.workMinutes} น.
                          </span>
                          <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] ml-1">
                            ({(tpl.workMinutes / 60).toFixed(1)} ชม.)
                          </span>
                        </StandardTd>
                        <StandardTd align="right" numeric nowrap className="text-[#6B8F8E]">
                          {tpl.breakMinutes} น.
                        </StandardTd>
                        <StandardTd align="center" nowrap>
                          {(() => {
                            const tierMode: OtTierStartMode =
                              tpl.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time';
                            const activeTiers = tpl.otTierEnabled
                              ? normalizeOtRateTiers(
                                  tpl.otRateTiers,
                                  tpl.checkInTime,
                                  tpl.checkOutTime
                                ).filter((t) => t.enabled)
                              : [];
                            return (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                {activeTiers.length > 0 ? (
                                  <>
                                    <div className="flex flex-wrap items-center justify-center gap-1">
                                      {activeTiers.map((t) => (
                                        <span
                                          key={t.multiplier}
                                          className={`inline-flex items-center whitespace-nowrap shrink-0 text-[9px] md:text-[10px] font-bold px-1.5 py-0.5 rounded-[5px] border tabular-nums ${
                                            t.multiplier === 3
                                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                                              : t.multiplier === 2
                                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                                : t.multiplier === 1
                                                  ? 'bg-sky-50 text-sky-800 border-sky-200'
                                                  : 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                                          }`}
                                        >
                                          {t.multiplier}x{' '}
                                          {tierMode === 'clock_time'
                                            ? `@${t.startTime}`
                                            : `(${(t.startAfterMinutes / 60).toFixed(1).replace(/\.0$/, '')}h+)`}
                                        </span>
                                      ))}
                                    </div>
                                  </>
                                ) : (
                                  <span
                                    className={`inline-flex items-center whitespace-nowrap shrink-0 text-[9.5px] md:text-[10.5px] font-bold px-2 py-0.5 rounded-[6px] border ${
                                      tpl.otMultiplier === 3
                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                        : tpl.otMultiplier === 2
                                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                                          : tpl.otMultiplier === 1
                                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                                            : 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                                    }`}
                                  >
                                    {otTypeLabel}
                                  </span>
                                )}
                                <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] whitespace-nowrap">
                                  {tpl.otCalculationMode === 'actual'
                                    ? `ขั้นต่ำ ${tpl.lateOutMinOtMinutes} น. (ตามจริง)`
                                    : tpl.otStepMinutes > 0
                                      ? `ทุกๆ ${tpl.otStepMinutes} น.`
                                      : 'ปิด OT'}
                                </span>
                                {tpl.requireMinDailyWorkForOt && (
                                  <span className="text-[9.5px] md:text-[10.5px] font-semibold text-[#5A8A88] whitespace-nowrap tabular-nums">
                                    เกิน {((tpl.minDailyWorkMinutesForOt ?? 480) / 60).toFixed(1).replace(/\.0$/, '')} ชม./วัน
                                  </span>
                                )}
                                <span className="text-[9.5px] md:text-[10.5px] font-medium text-rose-700 whitespace-nowrap">
                                  {tpl.dayOffOtRule === 'ignore'
                                    ? 'วันหยุด: ปิด OT'
                                    : tpl.dayOffOtRule === 'excess_only'
                                      ? `วันหยุด: เกินชั่วโมง · ${getOtTypeLabel(tpl.dayOffOtMultiplier ?? 2)}`
                                      : `วันหยุด: ${getOtTypeLabel(tpl.dayOffOtMultiplier ?? 2)}`}
                                </span>
                                <span className="text-[9.5px] md:text-[10.5px] font-medium text-amber-700 whitespace-nowrap tabular-nums">
                                  หยุดนับ OT ลืมออก &gt;{' '}
                                  {normalizeStaleCheckoutCutoffHours(
                                    tpl.staleCheckoutOtCutoffHours,
                                    draft.staleCheckoutOtCutoffHours ?? 2
                                  )}{' '}
                                  ชม.
                                </span>
                              </div>
                            );
                          })()}
                        </StandardTd>
                        <StandardTd align="center" numeric nowrap>
                          <span className="inline-flex items-center whitespace-nowrap shrink-0 px-2 py-0.5 rounded-[6px] bg-[#F0F5F4] text-[#2D4A49] text-[9.5px] md:text-[10.5px] font-semibold">
                            {empCount} คน
                          </span>
                        </StandardTd>
                        <StandardTd align="right" nowrap>
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditTemplate(tpl)}
                              className="h-[28px] md:h-[26px] px-2.5 rounded-[6px] border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                              title="แก้ไขตารางเวลาและตั้งค่าโอที"
                            >
                              <Pencil size={11} className="text-[#5A8A88] shrink-0" />
                              <span>{canEditTemplates ? 'ตั้งค่า' : 'ดู'}</span>
                            </button>
                            {canEditTemplates && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleDuplicateTemplate(tpl)}
                                  className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] shrink-0 rounded-[6px] border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#5A8A88] inline-flex items-center justify-center cursor-pointer"
                                  title="คัดลอกตารางเวลา"
                                >
                                  <Copy size={11} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTemplate(tpl)}
                                  disabled={templates.length <= 1}
                                  className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] shrink-0 rounded-[6px] border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  title="ลบตารางเวลา"
                                >
                                  <Trash2 size={11} />
                                </button>
                              </>
                            )}
                          </div>
                        </StandardTd>
                      </StandardTr>
                    );
                  })
                )}
              </StandardTbody>
            </StandardTable>
          </StandardTableCard>
        </section>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TAB 2: FLEXIBLE EMPLOYEE SHIFT ASSIGNMENT */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {activeTab === 'employees' && permEmployees !== 'hidden' && (
        <section className="bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                <Users size={16} className="text-[#5A8A88]" />
                <span>
                  ผูกกะงานและอัตราโอทีรายบุคคล ({combinedEmployees.length} คน
                  {ignoredCount > 0 ? ` · Ignore ${ignoredCount} คน` : ''})
                </span>
              </h2>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                เลือกผูกกับตารางเวลากะงานที่สร้างไว้ กำหนดตารางสลับรายวัน (จันทร์–อาทิตย์) หรือกำหนดเวลาเฉพาะคนได้อย่างยืดหยุ่น
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[185px]">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[#6B8F8E] pointer-events-none"
                />
                <input
                  type="text"
                  value={empSearch}
                  onChange={(e) => setEmpSearch(e.target.value)}
                  placeholder="ค้นหาชื่อพนักงาน / ตำแหน่ง..."
                  className="w-full h-[38px] md:h-[32px] pl-8 pr-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>

              {canEditEmployees && (
                <>
                  <div className="flex items-center gap-1 bg-[#F8FCFC] border border-[#D4E4E3] rounded-[8px] p-0.5 max-w-full">
                    <select
                      value={bulkTemplateId}
                      onChange={(e) => setBulkTemplateId(e.target.value)}
                      className="h-[34px] md:h-[28px] px-2 rounded-[6px] bg-white text-[#2D4A49] text-[10px] md:text-[11px] outline-none min-w-0 max-w-[180px] sm:max-w-none"
                      aria-label="เลือกกะงานเพื่อกำหนดให้ทุกคน"
                    >
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.checkInTime}–{t.checkOutTime})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleBulkAssignTemplate}
                      className="h-[34px] md:h-[28px] px-2.5 rounded-[6px] bg-[#5A8A88] hover:bg-[#497573] text-white text-[10px] md:text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                      ใช้กับทุกคน
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={resetAllEmployeesToBranchDefault}
                    className="h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white hover:bg-[#F0F5F4] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    title="รีเซ็ตทุกคนให้ใช้ค่าเริ่มต้นสาขา"
                  >
                    <RotateCcw size={12} className="text-[#5A8A88]" />
                    <span>รีเซ็ตค่าสาขา</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAddStaff((prev) => !prev)}
                    className="h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-[#E8F3F2] hover:bg-[#D8EAE8] border border-[#5A8A88] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus size={13} className="text-[#5A8A88]" />
                    <span>เพิ่มพนักงาน</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {canEditEmployees && showAddStaff && (
            <div className="flex flex-wrap items-end gap-2.5 p-3 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3]">
              <div className="flex-1 min-w-[180px]">
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  ชื่อพนักงาน (ต้องตรงกับชื่อผู้ใช้เข้าระบบ)
                </label>
                <input
                  type="text"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="เช่น Mint, Somchai..."
                  className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>
              <div className="w-full sm:w-40">
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  ตำแหน่ง
                </label>
                <input
                  type="text"
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value)}
                  placeholder="เช่น Barista, Baker"
                  className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] outline-none focus:border-[#5A8A88]"
                />
              </div>
              <button
                type="button"
                onClick={handleAddManualEmployee}
                disabled={!newStaffName.trim()}
                className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[10px] md:text-[11px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
              >
                เพิ่มเข้ารายการ
              </button>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4] text-[10px] md:text-[11px] font-medium cursor-pointer"
              >
                ปิด
              </button>
            </div>
          )}

          <StandardTableCard>
            <StandardTable minWidthClassName="min-w-[920px]">
              <StandardThead>
                <StandardHeaderRow>
                  <StandardTh align="center" className="w-8">#</StandardTh>
                  <StandardTh className="min-w-[110px]">พนักงาน / ตำแหน่ง</StandardTh>
                  <StandardTh className="w-[150px]">รูปแบบกะงาน</StandardTh>
                  <StandardTh className="min-w-[235px]">รายละเอียดกะ / วันหยุด</StandardTh>
                  <StandardTh className="w-[126px]">ชนิด OT</StandardTh>
                  <StandardTh align="center" className="w-[140px]">ยืนยันตัวตน (Selfie / เครื่อง)</StandardTh>
                  {canEditEmployees && <StandardTh align="right" className="w-[126px]">จัดการ</StandardTh>}
                </StandardHeaderRow>
              </StandardThead>
              <StandardTbody>
                {loadingStaff ? (
                  <StandardTr>
                    <StandardTd colSpan={canEditEmployees ? 7 : 6} className="text-center py-6 text-[#6B8F8E]">
                      กำลังโหลดรายชื่อพนักงานในสาขา...
                    </StandardTd>
                  </StandardTr>
                ) : filteredEmployees.length === 0 ? (
                  <StandardTableEmpty
                    colSpan={canEditEmployees ? 7 : 6}
                    icon={<Users size={20} />}
                    title="ไม่พบรายชื่อพนักงาน"
                    description="ตรวจสอบคำค้นหา หรือกดปุ่มเพิ่มพนักงานเพื่อกำหนดกะงานรายบุคคล"
                  />
                ) : (
                  filteredEmployees.map((emp, idx) => {
                    const entry = getEmployeeEntry(emp);
                    const mode = resolveAssignmentMode(entry);
                    const isIgnored = Boolean(entry.ignored);
                    const matchedTpl =
                      templates.find((t) => t.id === entry.shiftTemplateId) || templates[0];

                    return (
                      <StandardTr
                        key={`${emp.name}-${idx}`}
                        className={isIgnored ? 'bg-slate-50/75 opacity-80' : undefined}
                      >
                        <StandardTd align="center" numeric nowrap className="text-[#6B8F8E]">
                          {idx + 1}
                        </StandardTd>
                        <StandardTd nowrap>
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`font-semibold ${
                                isIgnored ? 'text-slate-500 line-through' : 'text-[#2D4A49]'
                              }`}
                            >
                              {emp.name}
                            </span>
                            {isIgnored && (
                              <span className="inline-flex items-center whitespace-nowrap shrink-0 text-[9.5px] md:text-[10.5px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                                Ignore
                              </span>
                            )}
                          </div>
                          <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] leading-tight mt-0.5">
                            {emp.role}
                          </div>
                        </StandardTd>

                        <StandardTd>
                          <select
                            disabled={!canEditEmployees || isIgnored}
                            value={mode}
                            onChange={(e) =>
                              handleEmployeeModeChange(
                                emp,
                                e.target.value as EmployeeShiftAssignmentMode
                              )
                            }
                            className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-[146px]`}
                          >
                            <option value="branch_default">ค่าเริ่มต้นสาขา</option>
                            <option value="template">ผูกตารางกะงาน (หลายตาราง)</option>
                            <option value="weekly">จัดตารางรายวัน (จ.-อา.)</option>
                            <option value="custom">กำหนดเวลาเอง (Custom)</option>
                          </select>
                        </StandardTd>

                        <StandardTd>
                          {(() => {
                            const empDayOffs = getEffectiveEmployeeDayOffs(entry, mode);
                            const rawIds =
                              entry.shiftTemplateIds && entry.shiftTemplateIds.length > 0
                                ? entry.shiftTemplateIds
                                : entry.shiftTemplateId
                                  ? [entry.shiftTemplateId]
                                  : [];
                            const boundTemplates = rawIds
                              .map((id) => templates.find((t) => t.id === id))
                              .filter((t): t is ShiftTemplate => Boolean(t));
                            const effectiveBound =
                              boundTemplates.length > 0
                                ? boundTemplates
                                : matchedTpl
                                  ? [matchedTpl]
                                  : [];
                            const boundIdSet = new Set(effectiveBound.map((t) => t.id));
                            const availableToAdd = templates.filter((t) => !boundIdSet.has(t.id));
                            const overlapDays =
                              mode === 'template'
                                ? DAY_OF_WEEK_LIST.filter(
                                    (d) => pickTemplateForDay(effectiveBound, d.key).matchingCount > 1
                                  )
                                : [];

                            return (
                              <div className="space-y-1.5">
                                {mode === 'branch_default' && (
                                  <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums whitespace-nowrap">
                                    ใช้ค่าสาขา:{' '}
                                    <strong className="text-[#2D4A49] tabular-nums">
                                      {draft.shiftStartTime}–{draft.shiftEndTime}
                                    </strong>{' '}
                                    · สาย {draft.graceMinutes} น.
                                    {templates[0] && (
                                      <span className="ml-1 text-[#5A8A88]">
                                        · {formatApplicableDaysSummary(templates[0].applicableDays)}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {mode === 'template' && (
                                  <div className="space-y-1.5 min-w-[225px]">
                                    {effectiveBound.length <= 1 ? (
                                      <select
                                        disabled={!canEditEmployees || isIgnored}
                                        value={effectiveBound[0]?.id || ''}
                                        onChange={(e) => handleAssignEmployeeTemplate(emp, e.target.value)}
                                        className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-full max-w-[260px]`}
                                      >
                                        {templates.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            {t.name} ({t.checkInTime}–{t.checkOutTime} · {formatApplicableDaysSummary(t.applicableDays)} · {getOtTypeLabel(t.otMultiplier)})
                                          </option>
                                        ))}
                                      </select>
                                    ) : (
                                      <div className="flex flex-col gap-1">
                                        {effectiveBound.map((bt) => (
                                          <div
                                            key={bt.id}
                                            className="flex items-center justify-between gap-2 px-2 py-1 rounded-[7px] bg-[#F8FCFC] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px]"
                                          >
                                            <div className="flex items-center gap-1.5 min-w-0">
                                              <span
                                                className="w-2 h-2 rounded-full shrink-0"
                                                style={{ backgroundColor: bt.color || '#5A8A88' }}
                                              />
                                              <span className="font-bold text-[#2D4A49] truncate">
                                                {bt.name}
                                              </span>
                                              <span className="text-[#6B8F8E] tabular-nums whitespace-nowrap">
                                                ({bt.checkInTime}–{bt.checkOutTime} · {formatApplicableDaysSummary(bt.applicableDays)})
                                              </span>
                                            </div>
                                            {canEditEmployees && !isIgnored && (
                                              <button
                                                type="button"
                                                onClick={() => handleRemoveEmployeeTemplate(emp, bt.id)}
                                                className="w-5 h-5 rounded hover:bg-rose-50 text-[#6B8F8E] hover:text-rose-600 inline-flex items-center justify-center shrink-0 cursor-pointer"
                                                title={`ถอดตารางกะ "${bt.name}"`}
                                                aria-label={`ถอดตารางกะ ${bt.name}`}
                                              >
                                                <X size={11} />
                                              </button>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}

                                    {canEditEmployees && !isIgnored && availableToAdd.length > 0 && (
                                      <select
                                        value=""
                                        onChange={(e) => {
                                          if (e.target.value) {
                                            handleAddEmployeeTemplate(emp, e.target.value);
                                          }
                                        }}
                                        aria-label={`เพิ่มตารางกะงานให้ ${emp.name}`}
                                        className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-full max-w-[260px] border-dashed border-[#5A8A88]/70 bg-[#F8FCFC] text-[#5A8A88] font-semibold`}
                                      >
                                        <option value="">+ เพิ่มตารางกะงานอีก ({availableToAdd.length} ตาราง)...</option>
                                        {availableToAdd.map((t) => (
                                          <option key={t.id} value={t.id}>
                                            + {t.name} ({t.checkInTime}–{t.checkOutTime} · {formatApplicableDaysSummary(t.applicableDays)})
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                  </div>
                                )}

                                {mode === 'weekly' && (
                                  <div className="flex items-center justify-between gap-2">
                                    <span
                                      className="text-[9.5px] md:text-[10.5px] text-[#2D4A49] max-w-[140px] truncate"
                                      title={summarizeWeeklySchedule(entry)}
                                    >
                                      {summarizeWeeklySchedule(entry)}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={isIgnored}
                                      onClick={() => openWeeklyModal(emp)}
                                      className="h-[28px] md:h-[26px] px-2 rounded-[6px] bg-[#E8F3F2] hover:bg-[#D8EAE8] border border-[#5A8A88] text-[#2D4A49] text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 whitespace-nowrap shrink-0"
                                    >
                                      <CalendarDays size={11} className="text-[#5A8A88] shrink-0" />
                                      <span>จัดตาราง จ.-อา.</span>
                                    </button>
                                  </div>
                                )}

                                {mode === 'custom' && (
                                  <div className="flex flex-col gap-1">
                                    <div className="flex items-center gap-1 whitespace-nowrap">
                                      <input
                                        type="time"
                                        disabled={!canEditEmployees || isIgnored}
                                        value={entry.shiftStartTime}
                                        onChange={(e) =>
                                          mutateEmployeeShift(emp, (cur) => ({
                                            ...cur,
                                            assignmentMode: 'custom',
                                            shiftStartTime: e.target.value,
                                          }))
                                        }
                                        className="h-[26px] md:h-[28px] w-[88px] px-1.5 rounded-[6px] bg-[#F8FCFC] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] tabular-nums text-[#2D4A49]"
                                      />
                                      <span className="text-[#6B8F8E] text-[9.5px] md:text-[10.5px]">–</span>
                                      <input
                                        type="time"
                                        disabled={!canEditEmployees || isIgnored}
                                        value={entry.shiftEndTime}
                                        onChange={(e) =>
                                          mutateEmployeeShift(emp, (cur) => ({
                                            ...cur,
                                            assignmentMode: 'custom',
                                            shiftEndTime: e.target.value,
                                          }))
                                        }
                                        className="h-[26px] md:h-[28px] w-[88px] px-1.5 rounded-[6px] bg-[#F8FCFC] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] tabular-nums text-[#2D4A49]"
                                      />
                                    </div>
                                    <div className="flex items-center gap-2 text-[9.5px] md:text-[10.5px] text-[#6B8F8E] whitespace-nowrap">
                                      <label className="inline-flex items-center gap-1">
                                        <span>สาย</span>
                                        <input
                                          type="number"
                                          min={0}
                                          max={120}
                                          disabled={!canEditEmployees || isIgnored}
                                          value={entry.graceMinutes}
                                          onChange={(e) =>
                                            mutateEmployeeShift(emp, (cur) => ({
                                              ...cur,
                                              assignmentMode: 'custom',
                                              graceMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                            }))
                                          }
                                          className="h-[26px] md:h-[28px] w-[40px] px-1 text-center rounded-[5px] bg-[#F8FCFC] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] tabular-nums text-[#2D4A49]"
                                        />
                                        <span>น.</span>
                                      </label>
                                      <label className="inline-flex items-center gap-1">
                                        <span>OT ทุก</span>
                                        <input
                                          type="number"
                                          min={0}
                                          max={240}
                                          step={5}
                                          disabled={!canEditEmployees || isIgnored}
                                          value={entry.otStepMinutes}
                                          onChange={(e) =>
                                            mutateEmployeeShift(emp, (cur) => ({
                                              ...cur,
                                              assignmentMode: 'custom',
                                              otStepMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                            }))
                                          }
                                          className="h-[26px] md:h-[28px] w-[40px] px-1 text-center rounded-[5px] bg-[#F8FCFC] border border-[#D4E4E3] text-[9.5px] md:text-[10.5px] tabular-nums text-[#2D4A49]"
                                        />
                                        <span>น.</span>
                                      </label>
                                    </div>
                                  </div>
                                )}

                                {/* Interactive Per-Employee Day-Off Binding Bar (All Modes) */}
                                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                  <span className="text-[9px] md:text-[10px] font-semibold text-[#6B8F8E] mr-0.5 whitespace-nowrap">
                                    วันหยุด:
                                  </span>
                                  {DAY_OF_WEEK_LIST.map((d) => {
                                    const isBoundOff = empDayOffs.includes(d.key);
                                    const tplPick =
                                      mode === 'template'
                                        ? pickTemplateForDay(effectiveBound, d.key)
                                        : null;
                                    const branchDayExcluded =
                                      mode === 'branch_default' &&
                                      Boolean(templates[0]) &&
                                      !normalizeApplicableDays(templates[0].applicableDays).includes(d.key);
                                    const isUnscheduledOff =
                                      !isBoundOff &&
                                      ((tplPick && !tplPick.chosen) || branchDayExcluded);

                                    let btnStyle =
                                      'bg-white text-[#5A8A88] border-[#D4E4E3] hover:bg-[#F0F5F4]';
                                    if (isBoundOff) {
                                      btnStyle =
                                        'bg-rose-50 text-rose-700 border-rose-300 font-bold hover:bg-rose-100';
                                    } else if (isUnscheduledOff) {
                                      btnStyle =
                                        'bg-slate-100 text-slate-400 border-slate-200 border-dashed hover:border-rose-300 hover:text-rose-600';
                                    } else if (tplPick && tplPick.matchingCount > 1) {
                                      btnStyle =
                                        'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100';
                                    } else if (mode === 'template' && tplPick?.chosen) {
                                      btnStyle =
                                        'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3] hover:bg-[#D8EAE8]';
                                    }

                                    const dayTitle = isBoundOff
                                      ? `วัน${d.label}: วันหยุดพนักงาน (คลิกเพื่อยกเลิกวันหยุด)`
                                      : isUnscheduledOff
                                        ? `วัน${d.label}: ไม่มีกะในตารางวันนี้ · คลิกเพื่อผูกเป็นวันหยุดพนักงาน`
                                        : tplPick?.chosen
                                          ? `วัน${d.label}: ${tplPick.chosen.name} (${tplPick.chosen.checkInTime}–${tplPick.chosen.checkOutTime}) · คลิกเพื่อตั้งเป็นวันหยุด`
                                          : `วัน${d.label}: วันทำงาน · คลิกเพื่อผูกเป็นวันหยุดพนักงาน`;

                                    return (
                                      <button
                                        key={d.key}
                                        type="button"
                                        disabled={!canEditEmployees || isIgnored}
                                        onClick={() => toggleEmployeeDayOff(emp, d.key)}
                                        title={dayTitle}
                                        className={`h-[22px] min-w-[22px] px-1 rounded-[5px] border text-[9px] md:text-[10px] font-semibold tabular-nums whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${btnStyle}`}
                                      >
                                        {d.shortLabel.replace('.', '')}
                                      </button>
                                    );
                                  })}
                                  {empDayOffs.length > 0 && (
                                    <span className="text-[9px] md:text-[10px] font-semibold text-rose-700 whitespace-nowrap ml-0.5">
                                      หยุด {formatDayOffSummary(empDayOffs)}
                                    </span>
                                  )}
                                  {overlapDays.length > 0 && (
                                    <span className="text-[9px] md:text-[10px] text-amber-700 font-medium whitespace-nowrap">
                                      · ซ้อน {overlapDays.map((d) => d.shortLabel).join(', ')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </StandardTd>

                        <StandardTd>
                          {(() => {
                            const refTpl =
                              (entry.shiftTemplateId &&
                                templates.find((t) => t.id === entry.shiftTemplateId)) ||
                              templates[0];
                            const effectiveInheritedDayOffMult = normalizeOtMultiplier(
                              refTpl?.dayOffOtMultiplier ?? draft.defaultDayOffOtMultiplier,
                              2
                            );
                            return (
                              <div className="space-y-1">
                                <select
                                  disabled={!canEditEmployees || isIgnored}
                                  value={entry.otMultiplier ? String(entry.otMultiplier) : 'INHERIT'}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    mutateEmployeeShift(emp, (cur) => ({
                                      ...cur,
                                      otMultiplier:
                                        val === 'INHERIT' ? undefined : normalizeOtMultiplier(val),
                                    }));
                                  }}
                                  className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-[114px]`}
                                  aria-label={`ชนิด OT ปกติสำหรับ ${emp.name}`}
                                >
                                  <option value="INHERIT">ปกติ: ตามกะ / วัน</option>
                                  <option value="1">OT 1 เท่า (1 แรง)</option>
                                  <option value="1.5">OT 1.5 เท่า</option>
                                  <option value="2">OT 2 เท่า</option>
                                  <option value="3">OT 3 เท่า</option>
                                </select>
                                <select
                                  disabled={!canEditEmployees || isIgnored}
                                  value={
                                    entry.dayOffOtMultiplier
                                      ? String(entry.dayOffOtMultiplier)
                                      : 'INHERIT'
                                  }
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    mutateEmployeeShift(emp, (cur) => ({
                                      ...cur,
                                      dayOffOtMultiplier:
                                        val === 'INHERIT'
                                          ? undefined
                                          : normalizeOtMultiplier(val, 2),
                                    }));
                                  }}
                                  className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-[114px] ${
                                    entry.dayOffOtMultiplier
                                      ? 'border-rose-300 bg-rose-50/70 text-rose-800 font-semibold'
                                      : 'text-[#6B8F8E]'
                                  }`}
                                  title="อัตรา OT เมื่อมาทำงานในวันหยุดของพนักงาน"
                                  aria-label={`ชนิด OT วันหยุดสำหรับ ${emp.name}`}
                                >
                                  <option value="INHERIT">
                                    วันหยุด: ตามตั้งค่า ({effectiveInheritedDayOffMult}x)
                                  </option>
                                  <option value="1">วันหยุด: OT 1 เท่า (1 แรง)</option>
                                  <option value="1.5">วันหยุด: OT 1.5 เท่า</option>
                                  <option value="2">วันหยุด: OT 2 เท่า</option>
                                  <option value="3">วันหยุด: OT 3 เท่า</option>
                                </select>
                              </div>
                            );
                          })()}
                        </StandardTd>

                        <StandardTd align="center" nowrap>
                          {(() => {
                            const branchSelfieDefault =
                              typeof draft.requireSelfieDefault === 'boolean'
                                ? draft.requireSelfieDefault
                                : true;
                            const isSelfieCustom = typeof entry.requireSelfie === 'boolean';
                            const effectiveSelfie = isSelfieCustom
                              ? Boolean(entry.requireSelfie)
                              : branchSelfieDefault;
                            const selfieSelectVal = !isSelfieCustom
                              ? 'INHERIT'
                              : entry.requireSelfie
                                ? 'REQUIRED'
                                : 'OFF';
                            return (
                              <div className="inline-flex flex-col items-center gap-1">
                                <div className="inline-flex items-center gap-1">
                                  <Camera
                                    size={11}
                                    className={
                                      effectiveSelfie ? 'text-[#5A8A88]' : 'text-slate-400'
                                    }
                                  />
                                  <select
                                    disabled={!canEditEmployees || isIgnored}
                                    value={selfieSelectVal}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      mutateEmployeeShift(emp, (cur) => ({
                                        ...cur,
                                        requireSelfie:
                                          v === 'INHERIT'
                                            ? undefined
                                            : v === 'REQUIRED',
                                      }));
                                    }}
                                    className={`${STANDARD_NATIVE_SELECT_CLASS} h-[26px] md:h-[28px] text-[9.5px] md:text-[10.5px] w-[118px] ${
                                      isSelfieCustom
                                        ? effectiveSelfie
                                          ? 'border-[#5A8A88] bg-[#E8F3F2] font-semibold'
                                          : 'border-amber-300 bg-amber-50 text-amber-800 font-semibold'
                                        : ''
                                    }`}
                                    aria-label={`ตั้งค่าถ่าย Live Selfie สำหรับ ${emp.name}`}
                                  >
                                    <option value="INHERIT">
                                      ตามสาขา ({branchSelfieDefault ? 'บังคับ' : 'ไม่บังคับ'})
                                    </option>
                                    <option value="REQUIRED">บังคับ Live Selfie</option>
                                    <option value="OFF">ไม่ต้องถ่าย Selfie</option>
                                  </select>
                                </div>
                                <button
                                  type="button"
                                  disabled={!canEditEmployees || isIgnored}
                                  onClick={() =>
                                    mutateEmployeeShift(emp, (cur) => ({
                                      ...cur,
                                      bypassDeviceBinding: !cur.bypassDeviceBinding,
                                    }))
                                  }
                                  className={`h-[28px] md:h-[26px] px-2 rounded-[5px] border text-[9px] md:text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                    entry.bypassDeviceBinding
                                      ? 'border-sky-300 bg-sky-50 text-sky-800 font-semibold'
                                      : 'border-[#D4E4E3] bg-[#F8FCFC] text-[#6B8F8E] hover:text-[#2D4A49]'
                                  }`}
                                  title={
                                    entry.bypassDeviceBinding
                                      ? 'ยกเว้น Device Binding (สแกนได้ทุกเครื่อง)'
                                      : 'ผูกเครื่องตามค่าสาขา (คลิกเพื่อยกเว้นเฉพาะคน)'
                                  }
                                >
                                  <Smartphone size={10} />
                                  <span>
                                    {entry.bypassDeviceBinding ? 'ไม่จำกัดเครื่อง' : 'ผูกเครื่อง'}
                                  </span>
                                </button>
                              </div>
                            );
                          })()}
                        </StandardTd>

                        {canEditEmployees && (
                          <StandardTd align="right" nowrap>
                            <div className="inline-flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  mutateEmployeeShift(emp, (cur) => ({
                                    ...cur,
                                    ignored: !cur.ignored,
                                  }))
                                }
                                className={`h-[28px] md:h-[26px] px-2 rounded-[6px] border text-[9px] md:text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                                  isIgnored
                                    ? 'border-amber-300 bg-amber-50 text-amber-800'
                                    : 'border-[#D4E4E3] bg-white text-[#6B8F8E] hover:bg-[#F0F5F4] hover:text-[#2D4A49]'
                                }`}
                              >
                                <EyeOff size={11} className="shrink-0" />
                                <span>{isIgnored ? 'Ignored' : 'Ignore'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => resetSingleEmployee(emp)}
                                className="h-[28px] md:h-[26px] px-2 rounded-[6px] border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[9px] md:text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                title="รีเซ็ตกลับเป็นค่าสาขา"
                              >
                                <RotateCcw size={10} className="shrink-0" />
                                <span>รีเซ็ต</span>
                              </button>
                              {emp.isManual && (
                                <button
                                  type="button"
                                  onClick={() => removeManualEmployee(emp)}
                                  className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] shrink-0 rounded-[6px] border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                                  title="ลบรายชื่อที่เพิ่มเอง"
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          </StandardTd>
                        )}
                      </StandardTr>
                    );
                  })
                )}
              </StandardTbody>
            </StandardTable>
          </StandardTableCard>
        </section>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* TAB 3: OT MULTIPLIERS & HOLIDAY OVERRIDES */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {activeTab === 'holidays' && permHolidays !== 'hidden' && (
        <div className="space-y-4">
          <section className="bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] space-y-4">
            <div className="flex items-center justify-between border-b border-[#E8F3F2] pb-3">
              <div>
                <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                  ค่าเริ่มต้นกะงานและชนิดโอทีของสาขา
                </h2>
                <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                  ใช้เป็นค่าหลักสำหรับพนักงานที่เลือก &quot;ค่าเริ่มต้นสาขา&quot; และกำหนดอัตรา OT เริ่มต้น
                </p>
              </div>
              <Sliders size={18} className="text-[#5A8A88]" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  เข้างานมาตรฐาน
                </label>
                <input
                  type="time"
                  disabled={!canEditHolidays}
                  value={draft.shiftStartTime}
                  onChange={(e) => updateBranchField('shiftStartTime', e.target.value)}
                  className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  เลิกงานมาตรฐาน
                </label>
                <input
                  type="time"
                  disabled={!canEditHolidays}
                  value={draft.shiftEndTime}
                  onChange={(e) => updateBranchField('shiftEndTime', e.target.value)}
                  className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  อนุโลมสายได้ (นาที)
                </label>
                <input
                  type="number"
                  min={0}
                  max={120}
                  disabled={!canEditHolidays}
                  value={draft.graceMinutes}
                  onChange={(e) =>
                    updateBranchField('graceMinutes', Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                  className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  คิดโอทีทุกๆ (นาที)
                </label>
                <input
                  type="number"
                  min={0}
                  max={240}
                  step={5}
                  disabled={!canEditHolidays}
                  value={draft.otStepMinutes ?? 30}
                  onChange={(e) =>
                    updateBranchField('otStepMinutes', Math.max(0, parseInt(e.target.value, 10) || 0))
                  }
                  className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                  ชนิด OT เริ่มต้นสาขา
                </label>
                <select
                  disabled={!canEditHolidays}
                  value={String(draft.defaultOtMultiplier ?? 1.5)}
                  onChange={(e) =>
                    updateBranchField('defaultOtMultiplier', normalizeOtMultiplier(e.target.value))
                  }
                  className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                >
                  {OT_MULTIPLIER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={String(opt.value)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Branch Default Day-Off OT Rule */}
            <div className="p-3.5 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] space-y-3">
              <div>
                <h3 className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">
                  ค่าเริ่มต้นโอทีเมื่อมาทำงานในวันหยุดพนักงาน (Day-Off OT)
                </h3>
                <p className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] mt-0.5">
                  ใช้สำหรับพนักงานที่ผูกวันหยุดไว้ในหน้า &quot;ผูกกะงานพนักงาน&quot; และเลือก &quot;ค่าเริ่มต้นสาขา&quot; หรือ &quot;กำหนดเวลาเอง&quot;
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    รูปแบบการคิด OT วันหยุด
                  </label>
                  <select
                    disabled={!canEditHolidays}
                    value={normalizeDayOffOtRule(draft.defaultDayOffOtRule, 'count_all')}
                    onChange={(e) => {
                      const nextRule = normalizeDayOffOtRule(e.target.value, 'count_all');
                      updateBranchField('defaultDayOffOtRule', nextRule);
                    }}
                    className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                  >
                    <option value="count_all">นับชั่วโมงทำงานทั้งหมดเป็น OT</option>
                    <option value="excess_only">นับ OT เฉพาะส่วนที่เกินชั่วโมงปกติ</option>
                    <option value="ignore">ละเว้น (ไม่คิด OT อัตโนมัติ)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    อัตรา OT วันหยุดเริ่มต้นสาขา
                  </label>
                  <select
                    disabled={
                      !canEditHolidays ||
                      normalizeDayOffOtRule(draft.defaultDayOffOtRule, 'count_all') === 'ignore'
                    }
                    value={String(draft.defaultDayOffOtMultiplier ?? 2)}
                    onChange={(e) =>
                      updateBranchField(
                        'defaultDayOffOtMultiplier',
                        normalizeOtMultiplier(e.target.value, 2)
                      )
                    }
                    className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px] disabled:opacity-45`}
                  >
                    {OT_MULTIPLIER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    ระยะเวลาขั้นต่ำ OT วันหยุด (นาที)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    disabled={
                      !canEditHolidays ||
                      normalizeDayOffOtRule(draft.defaultDayOffOtRule, 'count_all') === 'ignore'
                    }
                    value={draft.defaultDayOffOtMinMinutes ?? 30}
                    onChange={(e) =>
                      updateBranchField(
                        'defaultDayOffOtMinMinutes',
                        Math.max(0, parseInt(e.target.value, 10) || 0)
                      )
                    }
                    className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-45"
                  />
                </div>
                <label className="flex items-center gap-2 h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={
                      !canEditHolidays ||
                      normalizeDayOffOtRule(draft.defaultDayOffOtRule, 'count_all') === 'ignore'
                    }
                    checked={
                      typeof draft.defaultDayOffDeductBreak === 'boolean'
                        ? draft.defaultDayOffDeductBreak
                        : true
                    }
                    onChange={(e) => updateBranchField('defaultDayOffDeductBreak', e.target.checked)}
                    className="w-4 h-4 accent-[#5A8A88]"
                  />
                  <span className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49] whitespace-nowrap">
                    หักเวลาพักในวันหยุด
                  </span>
                </label>
              </div>
            </div>

            {/* 4 OT Rate Overview Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
              {OT_MULTIPLIER_OPTIONS.map((opt) => (
                <div
                  key={opt.value}
                  className={`p-3.5 rounded-xl border ${
                    opt.value === 3
                      ? 'bg-rose-50/60 border-rose-200'
                      : opt.value === 2
                        ? 'bg-amber-50/60 border-amber-200'
                        : opt.value === 1
                          ? 'bg-sky-50/70 border-sky-200'
                          : 'bg-[#F8FCFC] border-[#D4E4E3]'
                  }`}
                >
                  <div className="font-bold text-[11px] md:text-[12px] text-[#2D4A49]">{opt.label}</div>
                  <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1">{opt.description}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Special Holiday OT Override List */}
          <section className="bg-white rounded-2xl border border-[#D4E4E3] p-5 shadow-[0_2px_8px_rgba(90,138,136,0.06)] space-y-4">
            <div className="border-b border-[#E8F3F2] pb-3">
              <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49]">
                กำหนดวันหยุดนักขัตฤกษ์ / วันพิเศษ (บังคับใช้อัตรา OT อัตโนมัติ)
              </h2>
              <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5">
                เมื่อพนักงานลงเวลาในวันที่กำหนดไว้ด้านล่าง ระบบจะคิดชั่วโมง OT ด้วยชนิดโอทีที่ตั้งไว้ของวันนั้นโดยอัตโนมัติ (เช่น 2 เท่า หรือ 3 เท่า)
              </p>
            </div>

            {canEditHolidays && (
              <div className="flex flex-wrap items-end gap-2.5 p-3 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3]">
                <div className="w-full sm:w-auto">
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    วันที่
                  </label>
                  <input
                    type="date"
                    value={newHolidayDate}
                    onChange={(e) => setNewHolidayDate(e.target.value)}
                    className="w-full sm:w-auto h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] text-[#2D4A49] tabular-nums"
                  />
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    ชื่อวันหยุด / เหตุผล
                  </label>
                  <input
                    type="text"
                    value={newHolidayLabel}
                    onChange={(e) => setNewHolidayLabel(e.target.value)}
                    placeholder="เช่น วันขึ้นปีใหม่, วันสงกรานต์, วันหยุดร้านประจำปี..."
                    className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] text-[#2D4A49]"
                  />
                </div>
                <div className="w-full sm:w-auto">
                  <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                    ชนิด OT ที่ใช้
                  </label>
                  <select
                    value={String(newHolidayMult)}
                    onChange={(e) => setNewHolidayMult(normalizeOtMultiplier(e.target.value, 3))}
                    className={`${STANDARD_NATIVE_SELECT_CLASS} w-full sm:w-auto h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                  >
                    {OT_MULTIPLIER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={String(opt.value)}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleAddHoliday}
                  disabled={!newHolidayDate}
                  className="w-full sm:w-auto min-h-[44px] md:min-h-0 md:h-[32px] px-3.5 rounded-[8px] bg-[#2D4A49] hover:bg-[#203635] text-white text-[12px] md:text-[11px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  + เพิ่มวันพิเศษ
                </button>
              </div>
            )}

            <StandardTableCard>
              <StandardTable minWidthClassName="min-w-[540px]">
                <StandardThead>
                  <StandardHeaderRow>
                    <StandardTh>วันที่</StandardTh>
                    <StandardTh>ชื่อวันหยุด / รายละเอียด</StandardTh>
                    <StandardTh align="center">ชนิด OT</StandardTh>
                    {canEditHolidays && <StandardTh align="right">ลบ</StandardTh>}
                  </StandardHeaderRow>
                </StandardThead>
                <StandardTbody>
                  {(draft.holidayOverrides || []).length === 0 ? (
                    <StandardTableEmpty
                      colSpan={canEditHolidays ? 4 : 3}
                      icon={<CalendarDays size={20} />}
                      title="ยังไม่มีรายการวันหยุดพิเศษ"
                      description="สามารถเพิ่มวันที่ต้องการคิด OT เป็น 2 เท่า หรือ 3 เท่า ได้ที่นี่"
                    />
                  ) : (
                    (draft.holidayOverrides || []).map((hol) => (
                      <StandardTr key={hol.id}>
                        <StandardTd numeric nowrap className="font-semibold">
                          {formatThaiNumericDate(hol.date)}
                        </StandardTd>
                        <StandardTd className="font-medium text-[#2D4A49]">{hol.label}</StandardTd>
                        <StandardTd align="center" nowrap>
                          <span
                            className={`inline-flex items-center whitespace-nowrap shrink-0 text-[9.5px] md:text-[10.5px] font-bold px-2.5 py-0.5 rounded-[6px] border ${
                              hol.otMultiplier === 3
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : hol.otMultiplier === 2
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : hol.otMultiplier === 1
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                            }`}
                          >
                            {getOtTypeLabel(hol.otMultiplier)}
                          </span>
                        </StandardTd>
                        {canEditHolidays && (
                          <StandardTd align="right" nowrap>
                            <button
                              type="button"
                              onClick={() => handleRemoveHoliday(hol.id)}
                              className="h-[28px] w-[28px] md:h-[26px] md:w-[26px] shrink-0 rounded-[6px] border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 size={11} />
                            </button>
                          </StandardTd>
                        )}
                      </StandardTr>
                    ))
                  )}
                </StandardTbody>
              </StandardTable>
            </StandardTableCard>
          </section>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* MODAL 1: ADD / EDIT SHIFT TEMPLATE (Screenshots 2 & 3) */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {editingTemplate && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
        >
          <div
            className="w-full max-w-2xl bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 bg-[#2D4A49] text-white flex items-center justify-between">
              <div>
                <h3 className="text-[14px] md:text-[15px] font-bold">
                  {isNewTemplate ? 'เพิ่มตารางเวลากะงานใหม่' : `แก้ไขตารางเวลา: ${editingTemplate.name}`}
                </h3>
                <p className="text-[10px] md:text-[11px] text-[#D4E4E3]">
                  ตั้งค่าเวลาเช็คอิน-เอาท์ หน้าต่างลงเวลา เกณฑ์ล่วงเวลา และชนิด OT (1x / 1.5x / 2x / 3x)
                </p>
              </div>
              <button
                type="button"
                onClick={closeTemplateModal}
                disabled={templateSave.isSaving}
                className="w-9 h-9 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
                title="ปิด"
                aria-label="ปิด"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Internal Tabs (matches Screenshot 2) */}
            <div className="px-5 pt-3 border-b border-[#E8F3F2] flex items-center gap-4 bg-[#F8FCFC] overflow-x-auto">
              {(
                [
                  { id: 'schedule', label: 'การตั้งค่ากฎ (ตารางเวลา)' },
                  { id: 'overtime', label: 'การตั้งค่าล่วงเวลา (OT)' },
                  { id: 'advanced', label: 'การตั้งค่าขั้นสูง' },
                ] as Array<{ id: TemplateModalTab; label: string }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplateModalTab(t.id)}
                  className={`min-h-[34px] md:min-h-0 pb-2.5 text-[10px] md:text-[11px] font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    templateModalTab === t.id
                      ? 'border-[#5A8A88] text-[#5A8A88]'
                      : 'border-transparent text-[#6B8F8E] hover:text-[#2D4A49]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Modal Body */}
            <div
              className="p-5 overflow-y-auto space-y-4"
              onChangeCapture={() => templateSave.markDirty()}
            >
              {templateModalTab === 'schedule' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * ชื่อตารางเวลา
                      </label>
                      <input
                        type="text"
                        disabled={!canEditTemplates}
                        value={editingTemplate.name}
                        onChange={(e) =>
                          setEditingTemplate((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                        }
                        placeholder="เช่น ทีมครัว จันทร์-เสาร์, ทีมบาร์ เสาร์..."
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] text-[#2D4A49] outline-none focus:border-[#5A8A88]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        รูปแบบตารางเวลา
                      </label>
                      <select
                        disabled={!canEditTemplates}
                        value={editingTemplate.scheduleType}
                        onChange={(e) => {
                          const st = e.target.value as ShiftScheduleType;
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  scheduleType: st,
                                  isOvertimeSchedule: st === 'overtime' ? true : prev.isOvertimeSchedule,
                                }
                              : prev
                          );
                        }}
                        className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                      >
                        <option value="standard">ตารางเวลาปกติ (Standard)</option>
                        <option value="flexible">ตารางเวลายืดหยุ่น (Flexible)</option>
                        <option value="overtime">ตารางเวลาล่วงเวลา (OT Schedule)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * เช็คอิน
                      </label>
                      <input
                        type="time"
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkInTime}
                        onChange={(e) =>
                          setEditingTemplate((prev) => {
                            if (!prev) return prev;
                            const nextIn = e.target.value;
                            return {
                              ...prev,
                              checkInTime: nextIn,
                              workMinutes:
                                prev.scheduleType === 'flexible'
                                  ? prev.workMinutes
                                  : computeShiftWorkMinutes(nextIn, prev.checkOutTime, prev.breakMinutes),
                            };
                          })
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * เช็คเอาท์
                      </label>
                      <input
                        type="time"
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkOutTime}
                        onChange={(e) =>
                          setEditingTemplate((prev) => {
                            if (!prev) return prev;
                            const nextOut = e.target.value;
                            return {
                              ...prev,
                              checkOutTime: nextOut,
                              workMinutes:
                                prev.scheduleType === 'flexible'
                                  ? prev.workMinutes
                                  : computeShiftWorkMinutes(prev.checkInTime, nextOut, prev.breakMinutes),
                            };
                          })
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        ช่วงเวลาพัก (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        disabled={!canEditTemplates}
                        value={editingTemplate.breakMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) => {
                            if (!prev) return prev;
                            const brk = Math.max(0, parseInt(e.target.value, 10) || 0);
                            return {
                              ...prev,
                              breakMinutes: brk,
                              workMinutes:
                                prev.scheduleType === 'flexible'
                                  ? prev.workMinutes
                                  : computeShiftWorkMinutes(prev.checkInTime, prev.checkOutTime, brk),
                            };
                          })
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        เวลาทำงานสุทธิ (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1440}
                        disabled={!canEditTemplates || editingTemplate.scheduleType !== 'flexible'}
                        value={
                          editingTemplate.scheduleType === 'flexible'
                            ? editingTemplate.workMinutes
                            : computeShiftWorkMinutes(
                                editingTemplate.checkInTime,
                                editingTemplate.checkOutTime,
                                editingTemplate.breakMinutes
                              )
                        }
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? { ...prev, workMinutes: Math.max(0, parseInt(e.target.value, 10) || 0) }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49] disabled:bg-[#F0F5F4]"
                      />
                    </div>
                  </div>

                  {/* Check-in / Check-out Scan Windows (from Screenshot 3) */}
                  <div className="pt-3 border-t border-[#E8F3F2] grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * ช่วงเวลาเช็คอินก่อนเริ่มงาน (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={480}
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkInBeforeMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  checkInBeforeMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * ช่วงเวลาเช็คอินหลังเริ่มงาน (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={480}
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkInAfterMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  checkInAfterMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * ช่วงเวลาเช็คเอาท์ก่อนเลิกงาน (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={480}
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkOutBeforeMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  checkOutBeforeMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        * ช่วงเวลาเช็คเอาท์หลังเลิกงาน (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={720}
                        disabled={!canEditTemplates}
                        value={editingTemplate.checkOutAfterMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  checkOutAfterMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                    </div>
                  </div>

                  {/* Applicable Days of Week Selector (Requirement 1) */}
                  <div className="p-3.5 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] block">
                          * วันทำงานที่ใช้ตารางเวลาและเกณฑ์นี้
                        </span>
                        <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E]">
                          ระบุวันที่ให้ตารางกะนี้มีผล เช่น จันทร์–ศุกร์ เท่านั้น หรือ เฉพาะวันเสาร์
                        </span>
                      </div>
                      {canEditTemplates && (
                        <div className="flex flex-wrap items-center gap-1">
                          {(
                            [
                              { label: 'จ.–ศ.', days: ['mon', 'tue', 'wed', 'thu', 'fri'] },
                              { label: 'จ.–ส.', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'] },
                              { label: 'ส.–อา.', days: ['sat', 'sun'] },
                              { label: 'ทุกวัน', days: ALL_DAY_KEYS },
                            ] as Array<{ label: string; days: DayOfWeekKey[] }>
                          ).map((preset) => {
                            const curDays = normalizeApplicableDays(editingTemplate.applicableDays);
                            const isSelectedPreset =
                              curDays.length === preset.days.length &&
                              preset.days.every((d) => curDays.includes(d));
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  templateSave.markDirty();
                                  setEditingTemplate((prev) =>
                                    prev ? { ...prev, applicableDays: [...preset.days] } : prev
                                  );
                                }}
                                className={`h-[26px] px-2 rounded-[6px] border text-[9.5px] md:text-[10.5px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                                  isSelectedPreset
                                    ? 'bg-[#5A8A88] text-white border-[#5A8A88]'
                                    : 'bg-white text-[#2D4A49] border-[#D4E4E3] hover:bg-[#E8F3F2]'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-7 gap-1.5">
                      {DAY_OF_WEEK_LIST.map((day) => {
                        const activeDays = normalizeApplicableDays(editingTemplate.applicableDays);
                        const isChecked = activeDays.includes(day.key);
                        return (
                          <button
                            key={day.key}
                            type="button"
                            disabled={!canEditTemplates}
                            title={`วัน${day.label}`}
                            onClick={() => {
                              templateSave.markDirty();
                              setEditingTemplate((prev) => {
                                if (!prev) return prev;
                                const current = normalizeApplicableDays(prev.applicableDays);
                                if (current.includes(day.key)) {
                                  if (current.length <= 1) return prev; // require at least 1 active day
                                  return {
                                    ...prev,
                                    applicableDays: current.filter((d) => d !== day.key),
                                  };
                                }
                                return {
                                  ...prev,
                                  applicableDays: ALL_DAY_KEYS.filter(
                                    (d) => d === day.key || current.includes(d)
                                  ),
                                };
                              });
                            }}
                            className={`h-[34px] md:h-[30px] rounded-[7px] border text-[10px] md:text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                              isChecked
                                ? 'bg-[#5A8A88] text-white border-[#5A8A88] shadow-2xs'
                                : 'bg-white text-[#6B8F8E] border-[#D4E4E3] hover:bg-[#F0F5F4]'
                            }`}
                          >
                            {day.shortLabel.replace('.', '')}
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-[9.5px] md:text-[10.5px] text-[#5A8A88] font-medium">
                      ใช้งาน {normalizeApplicableDays(editingTemplate.applicableDays).length} วัน/สัปดาห์:{' '}
                      <strong className="text-[#2D4A49]">
                        {formatApplicableDaysSummary(editingTemplate.applicableDays)}
                      </strong>
                    </p>
                  </div>

                  {/* Toggle: ตั้งเป็นตารางเวลาล่วงเวลา (Screenshot 3) */}
                  <label className="flex items-center justify-between p-3 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] cursor-pointer">
                    <div>
                      <span className="text-[11px] md:text-[12px] font-bold text-[#2D4A49] block">
                        * ตั้งเป็นตารางเวลาล่วงเวลา
                      </span>
                      <span className="text-[10px] md:text-[11px] text-[#6B8F8E]">
                        เมื่อเปิดใช้ ชั่วโมงการทำงานทั้งหมดในตารางเวลานี้จะถูกนับเป็นเวลาล่วงเวลา (OT)
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      disabled={!canEditTemplates}
                      checked={editingTemplate.isOvertimeSchedule}
                      onChange={(e) =>
                        setEditingTemplate((prev) =>
                          prev
                            ? {
                                ...prev,
                                isOvertimeSchedule: e.target.checked,
                                scheduleType: e.target.checked
                                  ? 'overtime'
                                  : prev.scheduleType === 'overtime'
                                    ? 'standard'
                                    : prev.scheduleType,
                              }
                            : prev
                        )
                      }
                      className="w-4 h-4 accent-[#5A8A88]"
                    />
                  </label>
                </div>
              )}

              {templateModalTab === 'overtime' && (() => {
                const currentTiers = normalizeOtRateTiers(
                  editingTemplate.otRateTiers,
                  editingTemplate.checkInTime,
                  editingTemplate.checkOutTime
                );
                const tierMode: OtTierStartMode =
                  editingTemplate.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time';
                const enabledTiers = currentTiers.filter((t) => t.enabled);
                const sortedPreviewTiers = [...enabledTiers].sort((a, b) =>
                  tierMode === 'clock_time'
                    ? computeMinutesFromShiftStart(editingTemplate.checkInTime, a.startTime) -
                      computeMinutesFromShiftStart(editingTemplate.checkInTime, b.startTime)
                    : a.startAfterMinutes - b.startAfterMinutes
                );
                const shiftSpanMins = computeShiftWorkMinutes(
                  editingTemplate.checkInTime,
                  editingTemplate.checkOutTime,
                  0
                );
                const hasPreCheckoutTier =
                  Boolean(editingTemplate.otTierEnabled) &&
                  tierMode === 'clock_time' &&
                  !editingTemplate.isOvertimeSchedule &&
                  editingTemplate.scheduleType === 'standard' &&
                  sortedPreviewTiers.some(
                    (t) =>
                      computeMinutesFromShiftStart(editingTemplate.checkInTime, t.startTime) <
                      shiftSpanMins
                  );

                const updateSingleTier = (
                  mult: OtMultiplier,
                  patch: Partial<OtRateTierRule>
                ) => {
                  templateSave.markDirty();
                  setEditingTemplate((prev) => {
                    if (!prev) return prev;
                    const base = normalizeOtRateTiers(
                      prev.otRateTiers,
                      prev.checkInTime,
                      prev.checkOutTime
                    );
                    const nextTiers = base.map((t) =>
                      t.multiplier === mult ? { ...t, ...patch } : t
                    );
                    return { ...prev, otRateTiers: nextTiers };
                  });
                };

                const applyShortFiveHourPreset = () => {
                  templateSave.markDirty();
                  setEditingTemplate((prev) => {
                    if (!prev) return prev;
                    const fiveHourEnd = addMinutesToHHMM(prev.checkInTime, 300);
                    const eightHourEnd = addMinutesToHHMM(prev.checkInTime, 480);
                    const tenHourEnd = addMinutesToHHMM(prev.checkInTime, 600);
                    return {
                      ...prev,
                      otTierEnabled: true,
                      otTierMode: 'clock_time',
                      otRateTiers: [
                        {
                          multiplier: 1,
                          enabled: true,
                          startTime: fiveHourEnd,
                          startAfterMinutes: 300,
                        },
                        {
                          multiplier: 1.5,
                          enabled: true,
                          startTime: eightHourEnd,
                          startAfterMinutes: 480,
                        },
                        {
                          multiplier: 2,
                          enabled: false,
                          startTime: tenHourEnd,
                          startAfterMinutes: 600,
                        },
                        {
                          multiplier: 3,
                          enabled: false,
                          startTime: '00:00',
                          startAfterMinutes: 720,
                        },
                      ],
                    };
                  });
                };

                return (
                <div className="space-y-4">
                  {/* OT Multiplier Selector (1x / 1.5x / 2x / 3x) */}
                  <div>
                    <label className="block text-[10px] md:text-[11px] font-bold text-[#2D4A49] mb-1.5">
                      * ชนิดอัตราโอทีหลัก (OT Multiplier) ของตารางเวลานี้
                      {editingTemplate.otTierEnabled && (
                        <span className="ml-1.5 font-normal text-[#6B8F8E]">
                          (ใช้เป็นค่าอ้างอิงเริ่มต้นเมื่อไม่ได้เข้าเงื่อนไขช่วงเวลาด้านล่าง)
                        </span>
                      )}
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {OT_MULTIPLIER_OPTIONS.map((opt) => {
                        const selected = editingTemplate.otMultiplier === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!canEditTemplates}
                            onClick={() => {
                              templateSave.markDirty();
                              setEditingTemplate((prev) =>
                                prev ? { ...prev, otMultiplier: opt.value } : prev
                              );
                            }}
                            className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                              selected
                                ? opt.value === 1
                                  ? 'bg-sky-50 border-sky-400 ring-1 ring-sky-400'
                                  : 'bg-[#E8F3F2] border-[#5A8A88] ring-1 ring-[#5A8A88]'
                                : 'bg-[#F8FCFC] border-[#D4E4E3] hover:bg-[#F0F5F4]'
                            }`}
                          >
                            <div className="text-[11px] md:text-[12px] font-bold text-[#2D4A49]">{opt.label}</div>
                            <div className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-0.5 leading-snug">
                              {opt.description}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Per-Tier Start Time Configuration (1x / 1.5x / 2x / 3x) */}
                  <div className="p-3.5 rounded-xl border border-[#5A8A88]/45 bg-[#F8FCFC] space-y-3">
                    <label className="flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] block">
                          กำหนดเวลาที่เริ่มคำนวณ OT แยกตามชนิดอัตรา (1 แรง / 1.5 แรง / 2 แรง / 3 แรง)
                        </span>
                        <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] block mt-0.5 leading-relaxed">
                          เช่น วันทำงาน 5 ชม. ({editingTemplate.checkInTime}–{addMinutesToHHMM(editingTemplate.checkInTime, 300)} น.) ให้ชั่วโมงที่ 6–8 คิด OT 1 แรง แล้วจึงเริ่ม 1.5 แรง / 2 แรง / 3 แรง ตามเวลาที่กำหนด
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        disabled={!canEditTemplates}
                        checked={Boolean(editingTemplate.otTierEnabled)}
                        onChange={(e) => {
                          templateSave.markDirty();
                          const nextEnabled = e.target.checked;
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  otTierEnabled: nextEnabled,
                                  otTierMode: prev.otTierMode || 'clock_time',
                                  otRateTiers: normalizeOtRateTiers(
                                    prev.otRateTiers,
                                    prev.checkInTime,
                                    prev.checkOutTime
                                  ),
                                }
                              : prev
                          );
                        }}
                        className="w-4 h-4 mt-0.5 accent-[#5A8A88] shrink-0"
                      />
                    </label>

                    {editingTemplate.otTierEnabled && (
                      <div className="pt-2.5 border-t border-[#D4E4E3]/80 space-y-3">
                        {/* Mode Toggle + Quick Preset */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded-[8px] border border-[#D4E4E3]">
                            {(
                              [
                                { id: 'clock_time', label: 'ระบุตามเวลาของกะ (HH:mm)' },
                                { id: 'worked_hours', label: 'ระบุตามชั่วโมงทำงานสะสม' },
                              ] as Array<{ id: OtTierStartMode; label: string }>
                            ).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                disabled={!canEditTemplates}
                                onClick={() => {
                                  templateSave.markDirty();
                                  setEditingTemplate((prev) =>
                                    prev ? { ...prev, otTierMode: m.id } : prev
                                  );
                                }}
                                className={`h-[28px] px-2.5 rounded-[6px] text-[9.5px] md:text-[10.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                  tierMode === m.id
                                    ? 'bg-[#5A8A88] text-white'
                                    : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                                }`}
                              >
                                {m.label}
                              </button>
                            ))}
                          </div>

                          {canEditTemplates && (
                            <button
                              type="button"
                              onClick={applyShortFiveHourPreset}
                              className="h-[28px] px-2.5 rounded-[7px] bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[9.5px] md:text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              ตัวอย่างกะ 5 ชม.: ชม. 6–8 (1x) → ชม. 9+ (1.5x)
                            </button>
                          )}
                        </div>

                        {/* 4 Tier Rows (1x, 1.5x, 2x, 3x) */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {currentTiers.map((tier) => {
                            const offsetFromStartMins = computeMinutesFromShiftStart(
                              editingTemplate.checkInTime,
                              tier.startTime
                            );
                            const offsetFromStartHrs = Number(
                              (offsetFromStartMins / 60).toFixed(2)
                            );
                            const badgeCls =
                              tier.multiplier === 3
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : tier.multiplier === 2
                                  ? 'bg-amber-50 text-amber-800 border-amber-200'
                                  : tier.multiplier === 1
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]';
                            return (
                              <div
                                key={tier.multiplier}
                                className={`p-2.5 rounded-xl border transition-colors ${
                                  tier.enabled
                                    ? 'bg-white border-[#5A8A88]/60 shadow-2xs'
                                    : 'bg-[#F0F5F4]/60 border-[#D4E4E3]/70 opacity-75'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <label className="inline-flex items-center gap-2 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      disabled={!canEditTemplates}
                                      checked={tier.enabled}
                                      onChange={(e) =>
                                        updateSingleTier(tier.multiplier, {
                                          enabled: e.target.checked,
                                        })
                                      }
                                      className="w-3.5 h-3.5 accent-[#5A8A88]"
                                    />
                                    <span
                                      className={`px-2 py-0.5 rounded-[6px] border text-[10px] md:text-[11px] font-bold whitespace-nowrap ${badgeCls}`}
                                    >
                                      {tier.multiplier === 1
                                        ? 'OT 1 แรง (1x)'
                                        : tier.multiplier === 1.5
                                          ? 'OT 1.5 แรง (1.5x)'
                                          : tier.multiplier === 2
                                            ? 'OT 2 แรง (2x)'
                                            : 'OT 3 แรง (3x)'}
                                    </span>
                                  </label>
                                  <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] font-medium">
                                    {tier.enabled ? 'เปิดใช้งาน' : 'ปิดไว้'}
                                  </span>
                                </div>

                                {tierMode === 'clock_time' ? (
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[9.5px] md:text-[10.5px] text-[#2D4A49] font-semibold whitespace-nowrap">
                                        เริ่มเวลา:
                                      </span>
                                      <input
                                        type="time"
                                        disabled={!canEditTemplates || !tier.enabled}
                                        value={tier.startTime}
                                        onChange={(e) => {
                                          const nextTime = e.target.value;
                                          const nextMins = Math.max(
                                            0,
                                            computeMinutesFromShiftStart(
                                              editingTemplate.checkInTime,
                                              nextTime
                                            )
                                          );
                                          updateSingleTier(tier.multiplier, {
                                            startTime: nextTime,
                                            startAfterMinutes: nextMins,
                                          });
                                        }}
                                        className="h-[34px] md:h-[30px] px-2 rounded-[7px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49] disabled:opacity-50"
                                      />
                                    </div>
                                    <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums text-right">
                                      {offsetFromStartMins >= 0
                                        ? `ครบ ${offsetFromStartHrs} ชม. (ชม. ที่ ${Math.floor(offsetFromStartHrs) + 1}+)`
                                        : 'ก่อนเข้ากะ'}
                                    </span>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-[9.5px] md:text-[10.5px] text-[#2D4A49] font-semibold whitespace-nowrap">
                                        ครบชั่วโมง:
                                      </span>
                                      <input
                                        type="number"
                                        min={0}
                                        max={24}
                                        step={0.5}
                                        disabled={!canEditTemplates || !tier.enabled}
                                        value={Number((tier.startAfterMinutes / 60).toFixed(2))}
                                        onChange={(e) => {
                                          const hrs = Math.max(
                                            0,
                                            Math.min(24, parseFloat(e.target.value) || 0)
                                          );
                                          const mins = Math.round(hrs * 60);
                                          updateSingleTier(tier.multiplier, {
                                            startAfterMinutes: mins,
                                            startTime: addMinutesToHHMM(
                                              editingTemplate.checkInTime,
                                              mins
                                            ),
                                          });
                                        }}
                                        className="w-20 h-[34px] md:h-[30px] px-2 rounded-[7px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49] disabled:opacity-50"
                                      />
                                      <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] whitespace-nowrap">
                                        ชม.
                                      </span>
                                    </div>
                                    <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] tabular-nums">
                                      ({tier.startAfterMinutes} น.)
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {/* Warning when a clock_time tier starts before configured checkOutTime on standard shift */}
                        {hasPreCheckoutTier && (
                          <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-[9.5px] md:text-[10.5px] text-amber-900">
                            <span>
                              เวลาเริ่ม OT บางระดับอยู่ก่อนเวลาเช็คเอาท์ของกะ ({editingTemplate.checkOutTime} น.) — ระบบจะเริ่มนับ OT หลังเวลาเช็คเอาท์ ({editingTemplate.checkOutTime} น.)
                            </span>
                            {canEditTemplates && sortedPreviewTiers[0] && (
                              <button
                                type="button"
                                onClick={() => {
                                  templateSave.markDirty();
                                  const nextOut = sortedPreviewTiers[0].startTime;
                                  setEditingTemplate((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          checkOutTime: nextOut,
                                          workMinutes: computeShiftWorkMinutes(
                                            prev.checkInTime,
                                            nextOut,
                                            prev.breakMinutes
                                          ),
                                        }
                                      : prev
                                  );
                                }}
                                className="h-[26px] px-2 rounded-[6px] bg-white border border-amber-300 text-amber-900 font-semibold hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                              >
                                ปรับเวลาเช็คเอาท์เป็น {sortedPreviewTiers[0].startTime} น.
                              </button>
                            )}
                          </div>
                        )}

                        {/* Live Shift OT Timeline Preview */}
                        {sortedPreviewTiers.length > 0 && (
                          <div className="p-2.5 rounded-lg bg-white border border-[#D4E4E3] space-y-1.5">
                            <span className="text-[9.5px] md:text-[10.5px] font-bold text-[#2D4A49] block">
                              ลำดับช่วงเวลา OT ของกะงานนี้:
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 text-[9.5px] md:text-[10.5px] tabular-nums">
                              {!editingTemplate.isOvertimeSchedule && (
                                <span className="px-2 py-0.5 rounded bg-[#F0F5F4] text-[#2D4A49] border border-[#D4E4E3] font-medium">
                                  เวลากะปกติ: {editingTemplate.checkInTime}–{editingTemplate.checkOutTime} น.
                                </span>
                              )}
                              {sortedPreviewTiers.map((t, idx) => {
                                const nextT = sortedPreviewTiers[idx + 1];
                                const rangeLabel =
                                  tierMode === 'clock_time'
                                    ? nextT
                                      ? `${t.startTime}–${nextT.startTime} น.`
                                      : `ตั้งแต่ ${t.startTime} น. เป็นต้นไป`
                                    : nextT
                                      ? `ชม. ที่ ${(t.startAfterMinutes / 60).toFixed(1).replace(/\.0$/, '')}–${(nextT.startAfterMinutes / 60).toFixed(1).replace(/\.0$/, '')}`
                                      : `ตั้งแต่ครบ ${(t.startAfterMinutes / 60).toFixed(1).replace(/\.0$/, '')} ชม. เป็นต้นไป`;
                                const chipCls =
                                  t.multiplier === 3
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : t.multiplier === 2
                                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                                      : t.multiplier === 1
                                        ? 'bg-sky-50 text-sky-800 border-sky-200'
                                        : 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]';
                                return (
                                  <span
                                    key={t.multiplier}
                                    className={`px-2 py-0.5 rounded border font-bold whitespace-nowrap ${chipCls}`}
                                  >
                                    {getOtTypeLabel(t.multiplier)} ({rangeLabel})
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Early Check-in OT (matches Screenshot 2) */}
                  <div className="p-3.5 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          * เข้าเร็วกว่ากำหนด
                        </label>
                        <select
                          disabled={!canEditTemplates}
                          value={editingTemplate.earlyInRule}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev ? { ...prev, earlyInRule: e.target.value as OvertimeEdgeRule } : prev
                            )
                          }
                          className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                        >
                          <option value="ignore">ละเว้น</option>
                          <option value="count_ot">คำนวณเป็นล่วงเวลา</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          เกณฑ์เข้าเร็วกว่ากำหนด (นาที)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          disabled={!canEditTemplates || editingTemplate.earlyInRule === 'ignore'}
                          value={editingTemplate.earlyInThresholdMinutes}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    earlyInThresholdMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  }
                                : prev
                            )
                          }
                          className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums disabled:opacity-45"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          ระยะเวลาล่วงเวลาขั้นต่ำ (นาที)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          disabled={!canEditTemplates || editingTemplate.earlyInRule === 'ignore'}
                          value={editingTemplate.earlyInMinOtMinutes}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    earlyInMinOtMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  }
                                : prev
                            )
                          }
                          className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums disabled:opacity-45"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Late Check-out OT (matches Screenshot 2) */}
                  <div className="p-3.5 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          * ออกช้ากว่ากำหนด
                        </label>
                        <select
                          disabled={!canEditTemplates}
                          value={editingTemplate.lateOutRule}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev ? { ...prev, lateOutRule: e.target.value as OvertimeEdgeRule } : prev
                            )
                          }
                          className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                        >
                          <option value="ignore">ละเว้น</option>
                          <option value="count_ot">คำนวณเป็นล่วงเวลา</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          เกณฑ์ออกช้ากว่ากำหนด (นาที)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          disabled={!canEditTemplates || editingTemplate.lateOutRule === 'ignore'}
                          value={editingTemplate.lateOutThresholdMinutes}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lateOutThresholdMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  }
                                : prev
                            )
                          }
                          className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums disabled:opacity-45"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          ระยะเวลาล่วงเวลาขั้นต่ำ (นาที)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          disabled={!canEditTemplates || editingTemplate.lateOutRule === 'ignore'}
                          value={editingTemplate.lateOutMinOtMinutes}
                          onChange={(e) =>
                            setEditingTemplate((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    lateOutMinOtMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  }
                                : prev
                            )
                          }
                          className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums disabled:opacity-45"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Daily Actual Net Work Hours Threshold Check (Requirement 3) */}
                  <div className="p-3.5 rounded-xl border border-[#D4E4E3] bg-[#F8FCFC] space-y-2.5">
                    <label className="flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] block">
                          ตรวจสอบชั่วโมงทำงานจริงของวันนั้นก่อนนับ OT (ไม่รวมเวลาพัก)
                        </span>
                        <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] block mt-0.5 leading-relaxed">
                          คำนวณจากเวลาเข้า–ออกงานจริงของวันนั้น หักเวลาพัก ({editingTemplate.breakMinutes} นาที) ว่าทำงานเกินเกณฑ์ที่กำหนดแล้วหรือไม่ หากเกินจึงนับเป็น OT เฉพาะส่วนที่เกิน
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        disabled={!canEditTemplates}
                        checked={Boolean(editingTemplate.requireMinDailyWorkForOt)}
                        onChange={(e) => {
                          templateSave.markDirty();
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  requireMinDailyWorkForOt: e.target.checked,
                                  minDailyWorkMinutesForOt: prev.minDailyWorkMinutesForOt ?? 480,
                                }
                              : prev
                          );
                        }}
                        className="w-4 h-4 mt-0.5 accent-[#5A8A88] shrink-0"
                      />
                    </label>

                    {editingTemplate.requireMinDailyWorkForOt && (
                      <div className="pt-2.5 border-t border-[#E8F3F2] grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                        <div>
                          <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                            เกณฑ์ทำงานจริงขั้นต่ำ (ชั่วโมง/วัน · ไม่รวมพัก)
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min={0}
                              max={24}
                              step={0.5}
                              disabled={!canEditTemplates}
                              value={Number(
                                ((editingTemplate.minDailyWorkMinutesForOt ?? 480) / 60).toFixed(2)
                              )}
                              onChange={(e) => {
                                const hrs = Math.max(0, Math.min(24, parseFloat(e.target.value) || 0));
                                templateSave.markDirty();
                                setEditingTemplate((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        minDailyWorkMinutesForOt: Math.round(hrs * 60),
                                      }
                                    : prev
                                );
                              }}
                              className="w-24 h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                            />
                            <span className="text-[10px] md:text-[11px] text-[#6B8F8E] tabular-nums whitespace-nowrap">
                              ชม. ({editingTemplate.minDailyWorkMinutesForOt ?? 480} นาที)
                            </span>
                            {canEditTemplates &&
                              (editingTemplate.minDailyWorkMinutesForOt ?? 480) !== 480 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    templateSave.markDirty();
                                    setEditingTemplate((prev) =>
                                      prev ? { ...prev, minDailyWorkMinutesForOt: 480 } : prev
                                    );
                                  }}
                                  className="h-[28px] px-2 rounded-[6px] bg-[#E8F3F2] hover:bg-[#D8EAE8] text-[#2D4A49] text-[9.5px] md:text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
                                >
                                  8 ชม.
                                </button>
                              )}
                          </div>
                        </div>

                        <div className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] leading-snug">
                          {editingTemplate.earlyInRule === 'ignore' &&
                          editingTemplate.lateOutRule === 'ignore' ? (
                            <span className="text-amber-700 font-semibold">
                              หมายเหตุ: กรุณาเลือก &quot;คำนวณเป็นล่วงเวลา&quot; ในหัวข้อเข้าเร็วหรือออกช้ากว่ากำหนดด้วย
                            </span>
                          ) : (
                            <span>
                              เช่น มาสาย 30 น. แล้วออกช้า 1 ชม. → ทำงานจริง{' '}
                              {((editingTemplate.minDailyWorkMinutesForOt ?? 480) / 60 + 0.5)
                                .toFixed(1)
                                .replace(/\.0$/, '')}{' '}
                              ชม. → นับ OT เพียง 30 น.
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Day-Off OT Configuration (การทำงานในวันหยุดพนักงาน) */}
                  <div className="p-3.5 rounded-xl border border-rose-200/80 bg-rose-50/40 space-y-3">
                    <div>
                      <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] block">
                        การทำงานในวันหยุดประจำสัปดาห์ / วันหยุดพนักงาน (Day-Off OT)
                      </span>
                      <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] block mt-0.5 leading-relaxed">
                        กำหนดวิธีคิด OT และอัตราคูณเมื่อพนักงานมาสแกนทำงานตรงกับวันที่ผูกเป็น &quot;วันหยุดพนักงาน&quot; หรือวันนอกตารางกะงาน
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          * การคิด OT ในวันหยุด
                        </label>
                        <select
                          disabled={!canEditTemplates}
                          value={normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all')}
                          onChange={(e) => {
                            templateSave.markDirty();
                            const nextRule = normalizeDayOffOtRule(e.target.value, 'count_all');
                            setEditingTemplate((prev) =>
                              prev ? { ...prev, dayOffOtRule: nextRule } : prev
                            );
                          }}
                          className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                        >
                          <option value="count_all">นับชั่วโมงทำงานทั้งหมดเป็น OT</option>
                          <option value="excess_only">นับ OT เฉพาะส่วนที่เกินชั่วโมงปกติ</option>
                          <option value="ignore">ละเว้น (ไม่คิด OT)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          * ชนิดอัตราโอทีในวันหยุด
                        </label>
                        <select
                          disabled={
                            !canEditTemplates ||
                            normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all') === 'ignore'
                          }
                          value={String(editingTemplate.dayOffOtMultiplier ?? 2)}
                          onChange={(e) => {
                            templateSave.markDirty();
                            const nextMult = normalizeOtMultiplier(e.target.value, 2);
                            setEditingTemplate((prev) =>
                              prev ? { ...prev, dayOffOtMultiplier: nextMult } : prev
                            );
                          }}
                          className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px] disabled:opacity-45`}
                        >
                          {OT_MULTIPLIER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={String(opt.value)}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          ระยะเวลาขั้นต่ำในวันหยุด (นาที)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={240}
                          disabled={
                            !canEditTemplates ||
                            normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all') === 'ignore'
                          }
                          value={editingTemplate.dayOffOtMinMinutes ?? 30}
                          onChange={(e) => {
                            templateSave.markDirty();
                            setEditingTemplate((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    dayOffOtMinMinutes: Math.max(0, parseInt(e.target.value, 10) || 0),
                                  }
                                : prev
                            );
                          }}
                          className="w-full h-[38px] md:h-[32px] px-2.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums disabled:opacity-45"
                        />
                      </div>
                    </div>

                    <label className="flex items-center justify-between gap-3 pt-2 border-t border-rose-200/60 cursor-pointer">
                      <span className="text-[9.5px] md:text-[10.5px] text-[#2D4A49]">
                        หักเวลาพักระหว่างวัน ({editingTemplate.breakMinutes} นาที) เมื่อทำงานในวันหยุด (โหมดนับทั้งหมดจะหักเมื่อทำเกิน 5 ชม.)
                      </span>
                      <input
                        type="checkbox"
                        disabled={
                          !canEditTemplates ||
                          normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all') === 'ignore'
                        }
                        checked={
                          typeof editingTemplate.dayOffDeductBreak === 'boolean'
                            ? editingTemplate.dayOffDeductBreak
                            : true
                        }
                        onChange={(e) => {
                          templateSave.markDirty();
                          setEditingTemplate((prev) =>
                            prev ? { ...prev, dayOffDeductBreak: e.target.checked } : prev
                          );
                        }}
                        className="w-4 h-4 accent-[#5A8A88] shrink-0"
                      />
                    </label>
                  </div>

                  {/* Rounding Mode (Actual vs Step) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        วิธีคำนวณเวลาล่วงเวลา
                      </label>
                      <select
                        disabled={!canEditTemplates}
                        value={editingTemplate.otCalculationMode}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  otCalculationMode: e.target.value as OvertimeCalculationMode,
                                }
                              : prev
                          )
                        }
                        className={`${STANDARD_NATIVE_SELECT_CLASS} w-full h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                      >
                        <option value="actual">แสดงตามเวลาจริงเมื่อถึงขั้นต่ำ</option>
                        <option value="step">ปัดรอบลงทุกๆ X นาที</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        คิดโอทีทุกๆ กี่นาที (โหมดปัดรอบ / 0 = ปิด OT)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={240}
                        step={5}
                        disabled={!canEditTemplates}
                        value={editingTemplate.otStepMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? { ...prev, otStepMinutes: Math.max(0, parseInt(e.target.value, 10) || 0) }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Stale Check-out OT Cutoff Guardrail */}
                  <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/45 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] block">
                          ป้องกัน OT ไหลค้างเมื่อพนักงานลืมสแกนออก (Stale Check-out OT Cutoff)
                        </span>
                        <span className="text-[9.5px] md:text-[10.5px] text-[#6B8F8E] block mt-0.5 leading-relaxed">
                          หากพนักงานในตารางกะนี้สแกนเข้าแล้วลืมสแกนออกเกินระยะเวลานี้หลังเลิกกะ ระบบจะหยุดนับ OT สะสมอัตโนมัติและขึ้นสถานะ &quot;ค้างสแกนออก&quot; เพื่อให้ Admin กด Check-out แทนได้ทันที
                        </span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-white border border-amber-200 text-amber-800 text-[10px] md:text-[11px] font-bold tabular-nums whitespace-nowrap shrink-0 self-start sm:self-center">
                        หยุดนับหลังเลิกกะ{' '}
                        {normalizeStaleCheckoutCutoffHours(
                          editingTemplate.staleCheckoutOtCutoffHours,
                          draft.staleCheckoutOtCutoffHours ?? 2
                        )}{' '}
                        ชม.
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                      <div className="w-full sm:w-52">
                        <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                          หยุดนับ OT เมื่อเลยเวลาเลิกกะเกิน (ชั่วโมง)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={24}
                          step={0.5}
                          disabled={!canEditTemplates}
                          value={normalizeStaleCheckoutCutoffHours(
                            editingTemplate.staleCheckoutOtCutoffHours,
                            draft.staleCheckoutOtCutoffHours ?? 2
                          )}
                          onChange={(e) => {
                            templateSave.markDirty();
                            const val = normalizeStaleCheckoutCutoffHours(e.target.value, 2);
                            setEditingTemplate((prev) =>
                              prev ? { ...prev, staleCheckoutOtCutoffHours: val } : prev
                            );
                          }}
                          className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-white border border-[#D4E4E3] text-[#2D4A49] text-[10px] md:text-[11px] tabular-nums outline-none focus:border-[#5A8A88] disabled:opacity-55"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {[
                          { value: 0, label: '0 ชม. (หยุดทันที)' },
                          { value: 1, label: '1 ชม.' },
                          { value: 2, label: '2 ชม. (แนะนำ)' },
                          { value: 3, label: '3 ชม.' },
                          { value: 4, label: '4 ชม.' },
                        ].map((preset) => {
                          const currentVal = normalizeStaleCheckoutCutoffHours(
                            editingTemplate.staleCheckoutOtCutoffHours,
                            draft.staleCheckoutOtCutoffHours ?? 2
                          );
                          const active = currentVal === preset.value;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              disabled={!canEditTemplates}
                              onClick={() => {
                                templateSave.markDirty();
                                setEditingTemplate((prev) =>
                                  prev
                                    ? { ...prev, staleCheckoutOtCutoffHours: preset.value }
                                    : prev
                                );
                              }}
                              className={`h-[34px] md:h-[32px] px-2.5 rounded-[8px] border text-[10px] md:text-[11px] font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                active
                                  ? 'bg-[#2D4A49] text-white border-[#2D4A49]'
                                  : 'bg-white hover:bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Explanatory Box matching Screenshot 2 */}
                  <div className="p-3 rounded-xl bg-[#F0F5F4] border border-[#D4E4E3] text-[10px] md:text-[11px] text-[#6B8F8E] space-y-1 leading-relaxed">
                    <p className="font-semibold text-[#2D4A49]">
                      {editingTemplate.otCalculationMode === 'actual'
                        ? `ตัวอย่าง (โหมดเวลาจริง · ขั้นต่ำ ${editingTemplate.lateOutMinOtMinutes} นาที · ${getOtTypeLabel(editingTemplate.otMultiplier)}):`
                        : `ตัวอย่าง (โหมดปัดรอบทุก ${editingTemplate.otStepMinutes} นาที · ${getOtTypeLabel(editingTemplate.otMultiplier)}):`}
                    </p>
                    {editingTemplate.otCalculationMode === 'actual' ? (
                      <>
                        <p>
                          1) หากลงเวลาล่วงเวลาจริงคือ {Math.max(0, editingTemplate.lateOutMinOtMinutes - 1)} นาที จะไม่คำนวณล่วงเวลา
                        </p>
                        <p>
                          2) หากลงเวลาล่วงเวลาจริงคือ {editingTemplate.lateOutMinOtMinutes} นาที จะคำนวณล่วงเวลาเป็น {editingTemplate.lateOutMinOtMinutes} นาที
                        </p>
                        <p>
                          3) หากลงเวลาล่วงเวลาจริงคือ {editingTemplate.lateOutMinOtMinutes + 2} นาที จะคำนวณล่วงเวลาเป็น {editingTemplate.lateOutMinOtMinutes + 2} นาที ({getOtTypeLabel(editingTemplate.otMultiplier)})
                        </p>
                      </>
                    ) : (
                      <p>
                        หากลงเวลาเกิน {Math.max(editingTemplate.lateOutMinOtMinutes, editingTemplate.otStepMinutes)} นาที ระบบจะปัดลงเป็นรอบทุกๆ {editingTemplate.otStepMinutes} นาที ({getOtTypeLabel(editingTemplate.otMultiplier)})
                      </p>
                    )}
                    {editingTemplate.requireMinDailyWorkForOt && (
                      <p className="text-[#2D4A49] font-medium pt-0.5">
                        * เงื่อนไขชั่วโมงจริง: ต้องมีชั่วโมงทำงานสุทธิ (หักพัก {editingTemplate.breakMinutes} น.) เกิน{' '}
                        {((editingTemplate.minDailyWorkMinutesForOt ?? 480) / 60).toFixed(1).replace(/\.0$/, '')} ชม. ก่อน จึงจะนำส่วนที่เกินมาคิด OT
                      </p>
                    )}
                    <p className="text-rose-800 font-medium pt-0.5">
                      * OT วันหยุด:{' '}
                      {normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all') === 'ignore'
                        ? 'ละเว้น (ไม่คำนวณ OT อัตโนมัติในวันหยุด)'
                        : normalizeDayOffOtRule(editingTemplate.dayOffOtRule, 'count_all') ===
                            'excess_only'
                          ? `นับเฉพาะชั่วโมงที่เกินงานปกติ (${getOtTypeLabel(editingTemplate.dayOffOtMultiplier ?? 2)} · ขั้นต่ำ ${editingTemplate.dayOffOtMinMinutes ?? 30} น.)`
                          : `นับชั่วโมงทำงานทั้งหมดในวันหยุด (${getOtTypeLabel(editingTemplate.dayOffOtMultiplier ?? 2)} · ขั้นต่ำ ${editingTemplate.dayOffOtMinMinutes ?? 30} น.)`}
                    </p>
                  </div>
                </div>
                );
              })()}

              {templateModalTab === 'advanced' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        อนุโลมสายได้ (นาที)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={120}
                        disabled={!canEditTemplates}
                        value={editingTemplate.graceMinutes}
                        onChange={(e) =>
                          setEditingTemplate((prev) =>
                            prev
                              ? { ...prev, graceMinutes: Math.max(0, parseInt(e.target.value, 10) || 0) }
                              : prev
                          )
                        }
                        className="w-full h-[38px] md:h-[32px] px-3 rounded-[8px] bg-[#F8FCFC] border border-[#D4E4E3] text-[10px] md:text-[11px] tabular-nums text-[#2D4A49]"
                      />
                      <p className="text-[10px] md:text-[11px] text-[#6B8F8E] mt-1">
                        หากสแกนเข้างานเกินเวลาเช็คอิน + นาทีอนุโลมสาย ระบบจะบันทึกสถานะเป็น &quot;มาสาย&quot;
                      </p>
                    </div>
                    <div>
                      <label className="block text-[10px] md:text-[11px] font-semibold text-[#2D4A49] mb-1">
                        สีป้ายกำกับตารางเวลา
                      </label>
                      <div className="flex items-center gap-2 pt-1">
                        {['#5A8A88', '#2D4A49', '#0EA5E9', '#D97706', '#E11D48', '#7C3AED'].map(
                          (clr) => (
                            <button
                              key={clr}
                              type="button"
                              disabled={!canEditTemplates}
                              onClick={() => {
                                templateSave.markDirty();
                                setEditingTemplate((prev) => (prev ? { ...prev, color: clr } : prev));
                              }}
                              className={`w-7 h-7 rounded-full border-2 cursor-pointer transition-transform ${
                                editingTemplate.color === clr
                                  ? 'border-slate-900 scale-110'
                                  : 'border-white shadow-xs'
                              }`}
                              style={{ backgroundColor: clr }}
                            />
                          )
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {modalSaveError && (
              <div className="mx-5 mb-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[10px] md:text-[11px] font-medium">
                {modalSaveError}
              </div>
            )}

            {/* Modal Footer */}
            <div className="px-5 py-3 bg-[#F8FCFC] border-t border-[#E8F3F2] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeTemplateModal}
                disabled={templateSave.isSaving}
                className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4] transition-colors cursor-pointer disabled:opacity-50"
              >
                ปิด
              </button>
              {canEditTemplates && (
                <SaveButton
                  onClick={() => {
                    void handleSaveTemplateModal();
                  }}
                  isSaving={templateSave.isSaving}
                  isDirty={templateSave.isDirty}
                  justSaved={templateSave.justSaved}
                  disabled={!editingTemplate.name.trim()}
                  label="บันทึก"
                  savingLabel="กำลังบันทึก..."
                  savedLabel="บันทึกสำเร็จ"
                  dirtyTooltip="มีการแก้ไขตารางเวลาที่ยังไม่ได้บันทึก"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {/* MODAL 2: WEEKLY SCHEDULE (MON - SUN) FOR AN EMPLOYEE */}
      {/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */}
      {weeklyModalEmp && weeklyDraft && (() => {
        const empEntry = getEmployeeEntry(weeklyModalEmp);
        const weekly = weeklyDraft.weeklySchedule || {};
        const defaultTplId = templates[0]?.id || 'BRANCH_DEFAULT';

        const applyQuickWeek = (mode: 'mon_fri' | 'mon_sat') => {
          const targetTpl = empEntry.shiftTemplateId || defaultTplId;
          setWeeklyDraft((prev) =>
            prev
              ? {
                  ...prev,
                  weeklySchedule: {
                    mon: targetTpl,
                    tue: targetTpl,
                    wed: targetTpl,
                    thu: targetTpl,
                    fri: targetTpl,
                    sat: mode === 'mon_sat' ? targetTpl : 'OFF',
                    sun: 'OFF',
                  },
                }
              : prev
          );
          weeklySave.markDirty();
        };

        return (
          <div
            className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4"
          >
            <div
              className="w-full max-w-lg bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="px-5 py-3.5 bg-[#2D4A49] text-white flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] md:text-[15px] font-bold">
                    จัดตารางกะงานรายวัน (จ.–อา.) · {weeklyModalEmp.name}
                  </h3>
                  <p className="text-[10px] md:text-[11px] text-[#D4E4E3]">
                    {weeklyModalEmp.role} — กำหนดกะงานแยกแต่ละวัน หรือตั้งวันหยุดประจำสัปดาห์
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeWeeklyModal}
                  disabled={weeklySave.isSaving}
                  className="w-9 h-9 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0"
                  title="ปิด"
                  aria-label="ปิด"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-3">
                {canEditEmployees && (
                  <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-[#E8F3F2]">
                    <span className="text-[10px] md:text-[11px] font-semibold text-[#6B8F8E]">ตั้งค่าด่วน:</span>
                    <button
                      type="button"
                      onClick={() => applyQuickWeek('mon_fri')}
                      className="h-[32px] md:h-[28px] px-2.5 rounded-[6px] bg-[#E8F3F2] hover:bg-[#D8EAE8] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold cursor-pointer"
                    >
                      จันทร์–ศุกร์ (หยุด ส.-อา.)
                    </button>
                    <button
                      type="button"
                      onClick={() => applyQuickWeek('mon_sat')}
                      className="h-[32px] md:h-[28px] px-2.5 rounded-[6px] bg-[#E8F3F2] hover:bg-[#D8EAE8] text-[#2D4A49] text-[10px] md:text-[11px] font-semibold cursor-pointer"
                    >
                      จันทร์–เสาร์ (หยุด อา.)
                    </button>
                  </div>
                )}

                <div className="space-y-2">
                  {DAY_OF_WEEK_LIST.map((day) => {
                    const currentVal = weekly[day.key] || defaultTplId;
                    return (
                      <div
                        key={day.key}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 p-2.5 rounded-xl bg-[#F8FCFC] border border-[#D4E4E3]"
                      >
                        <span className="text-[10px] md:text-[11px] font-bold text-[#2D4A49] sm:w-24 shrink-0">
                          วัน{day.label}
                        </span>
                        <select
                          disabled={!canEditEmployees}
                          value={currentVal}
                          onChange={(e) => {
                            const val = e.target.value;
                            setWeeklyDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    weeklySchedule: {
                                      ...(prev.weeklySchedule || {}),
                                      [day.key]: val,
                                    },
                                  }
                                : prev
                            );
                            weeklySave.markDirty();
                          }}
                          className={`${STANDARD_NATIVE_SELECT_CLASS} w-full sm:flex-1 h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                        >
                          <option value="OFF">วันหยุดประจำสัปดาห์ (OFF — หากมาทำคิดเป็น OT)</option>
                          <option value="BRANCH_DEFAULT">ใช้ค่าเริ่มต้นสาขา ({draft.shiftStartTime}–{draft.shiftEndTime})</option>
                          {templates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.checkInTime}–{t.checkOutTime} · {getOtTypeLabel(t.otMultiplier)})
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-3 border-t border-[#E8F3F2] flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
                  <span className="text-[10px] md:text-[11px] font-semibold text-[#2D4A49]">
                    ชนิด OT หากมาทำงานในวันหยุด (OFF):
                  </span>
                  <select
                    disabled={!canEditEmployees}
                    value={String(weeklyDraft.dayOffOtMultiplier ?? 2)}
                    onChange={(e) => {
                      const nextMult = normalizeOtMultiplier(e.target.value, 2);
                      setWeeklyDraft((prev) =>
                        prev ? { ...prev, dayOffOtMultiplier: nextMult } : prev
                      );
                      weeklySave.markDirty();
                    }}
                    className={`${STANDARD_NATIVE_SELECT_CLASS} w-full sm:w-auto h-[38px] md:h-[32px] text-[10px] md:text-[11px]`}
                  >
                    <option value="1">OT 1 เท่า (1 แรง)</option>
                    <option value="1.5">OT 1.5 เท่า</option>
                    <option value="2">OT 2 เท่า</option>
                    <option value="3">OT 3 เท่า</option>
                  </select>
                </div>
              </div>

              {modalSaveError && (
                <div className="mx-5 mb-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[10px] md:text-[11px] font-medium">
                  {modalSaveError}
                </div>
              )}

              <div className="px-5 py-3 bg-[#F8FCFC] border-t border-[#E8F3F2] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={closeWeeklyModal}
                  disabled={weeklySave.isSaving}
                  className="h-[38px] md:h-[32px] px-3.5 rounded-[8px] bg-white border border-[#D4E4E3] text-[10px] md:text-[11px] font-medium text-[#6B8F8E] hover:text-[#2D4A49] hover:bg-[#F0F5F4] transition-colors cursor-pointer disabled:opacity-50"
                >
                  ปิด
                </button>
                {canEditEmployees && (
                  <SaveButton
                    onClick={() => {
                      void handleSaveWeeklyModal();
                    }}
                    isSaving={weeklySave.isSaving}
                    isDirty={weeklySave.isDirty}
                    justSaved={weeklySave.justSaved}
                    label="บันทึก"
                    savingLabel="กำลังบันทึก..."
                    savedLabel="บันทึกสำเร็จ"
                    dirtyTooltip="มีการแก้ไขตารางกะงานที่ยังไม่ได้บันทึก"
                  />
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};

export default ShiftSettings;
