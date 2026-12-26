import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Clock,
  Edit3,
  Landmark,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { BranchGeofenceConfig } from '../../types/hellocrenn';
import {
  DEFAULT_MONTHLY_WORK_PLAN,
  DEFAULT_WEEKLY_HOURS,
  PaySnapAllowanceCalcMode,
  PaySnapAllowanceItem,
  PaySnapEmployeeDirectoryRow,
  PaySnapEmployeeProfile,
  PaySnapMonthlyWorkPlan,
  PaySnapPayType,
  PaySnapWeekdayKey,
  PaySnapWorkHoursMode,
  WEEKDAY_META,
  extractWeeklyHoursFromGeofence,
  formatTHB,
  getAllowanceItemMonthlyEstimate,
  getEffectiveMonthlyBaseHours,
  getEmployeeHourlyRate,
  getGroupedDailyRates,
  getPlanEffectiveDaysOff,
  getPlanTotalDays,
  getPlanTotalHours,
  normalizeMonthlyWorkPlan,
  normalizeOtherAllowanceItems,
  normalizeWeeklyScheduleHours,
  planToWeeklyScheduleHours,
  sumOtherAllowanceItems,
} from '../../utils/paysnap';
import { SaveButton, useSaveState } from '../ui/SaveButton';
import { formatThaiNumericDate } from '../ui';

interface PaySnapCompensationViewProps {
  branch: string;
  employees: PaySnapEmployeeDirectoryRow[];
  profiles: PaySnapEmployeeProfile[];
  defaultWorkingDaysPerMonth?: number;
  hoursPerDay?: number;
  geofenceConfig?: BranchGeofenceConfig | null;
  isReadOnly?: boolean;
  onSaveProfiles: (
    nextProfiles: PaySnapEmployeeProfile[]
  ) => Promise<{ savedToDb: boolean; sqlMissing?: boolean; error?: string }>;
  onDirtyChange?: (dirty: boolean) => void;
}

const makeEmptyProfile = (
  branch: string,
  emp: PaySnapEmployeeDirectoryRow
): PaySnapEmployeeProfile => ({
  branch,
  userId: emp.id,
  userName: emp.name,
  payType: emp.employmentStatus === 'Part Time' ? 'hourly' : 'monthly',
  baseSalary: 0,
  workingDaysPerMonth: null,
  workHoursMode: 'uniform',
  weeklyScheduleHours: { ...DEFAULT_WEEKLY_HOURS },
  monthlyWorkPlan: { ...DEFAULT_MONTHLY_WORK_PLAN, daysOff: [...DEFAULT_MONTHLY_WORK_PLAN.daysOff] },
  monthlyBaseHours: null,
  positionAllowance: 0,
  diligenceBonus: 0,
  lunchAllowance: 0,
  otherAllowance: 0,
  otherAllowanceItems: [],
  ssoEnabled: emp.employmentStatus !== 'Part Time',
  ssoCustomAmount: null,
  taxWithholding: 0,
  bankName: '',
  bankAccount: '',
  isActive: true,
  notes: '',
});

const payTypeLabel = (t: PaySnapPayType) =>
  t === 'monthly' ? 'รายเดือน' : t === 'daily' ? 'รายวัน' : 'รายชั่วโมง';

const getEffectiveWorkDays = (
  profile: PaySnapEmployeeProfile,
  defaultWorkDays: number
): number => {
  if (profile.workingDaysPerMonth && profile.workingDaysPerMonth > 0) {
    return profile.workingDaysPerMonth;
  }
  return defaultWorkDays > 0 ? defaultWorkDays : 30;
};

const getDailyWage = (
  profile: PaySnapEmployeeProfile,
  defaultWorkDays: number,
  hoursPerDay: number
): number => {
  const days = getEffectiveWorkDays(profile, defaultWorkDays);
  if (profile.payType === 'monthly') return days > 0 ? profile.baseSalary / days : 0;
  if (profile.payType === 'daily') return profile.baseSalary;
  return profile.baseSalary * (hoursPerDay > 0 ? hoursPerDay : 8);
};

const getDailyDiligence = (
  profile: PaySnapEmployeeProfile,
  defaultWorkDays: number
): number => {
  const days = getEffectiveWorkDays(profile, defaultWorkDays);
  return days > 0 ? profile.diligenceBonus / days : 0;
};

export const PaySnapCompensationView: React.FC<PaySnapCompensationViewProps> = ({
  branch,
  employees,
  profiles,
  defaultWorkingDaysPerMonth = 30,
  hoursPerDay = 8,
  geofenceConfig = null,
  isReadOnly = false,
  onSaveProfiles,
  onDirtyChange,
}) => {
  const [draftProfiles, setDraftProfiles] = useState<PaySnapEmployeeProfile[]>(profiles);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'configured' | 'unconfigured'>('all');
  const [editing, setEditing] = useState<{
    emp: PaySnapEmployeeDirectoryRow;
    profile: PaySnapEmployeeProfile;
  } | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(
    null
  );
  const { isDirty, isSaving, justSaved, markDirty, setIsDirty, runSave } = useSaveState({
    enableUnloadGuard: true,
  });

  useEffect(() => {
    setDraftProfiles(profiles);
    setIsDirty(false);
  }, [profiles, setIsDirty]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const profileMap = useMemo(() => {
    const map = new Map<string, PaySnapEmployeeProfile>();
    draftProfiles.forEach((p) => map.set(p.userName.trim().toLowerCase(), p));
    return map;
  }, [draftProfiles]);

  const configuredCount = useMemo(
    () =>
      employees.filter((e) => {
        const p = profileMap.get(e.name.trim().toLowerCase());
        return p && p.baseSalary > 0;
      }).length,
    [employees, profileMap]
  );

  const unconfiguredCount = Math.max(0, employees.length - configuredCount);

  const mergedRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .map((emp) => ({
        emp,
        profile: profileMap.get(emp.name.trim().toLowerCase()) || makeEmptyProfile(branch, emp),
        hasSaved: profileMap.has(emp.name.trim().toLowerCase()),
      }))
      .filter((row) => {
        const isConfigured = row.profile.baseSalary > 0;
        if (statusFilter === 'configured' && !isConfigured) return false;
        if (statusFilter === 'unconfigured' && isConfigured) return false;
        if (!q) return true;
        return (
          row.emp.name.toLowerCase().includes(q) ||
          row.emp.role.toLowerCase().includes(q) ||
          (row.emp.employmentStatus || '').toLowerCase().includes(q)
        );
      });
  }, [employees, profileMap, branch, search, statusFilter]);

  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [hourlyCalcInput, setHourlyCalcInput] = useState<string>('');

  const openEditModal = (emp: PaySnapEmployeeDirectoryRow, profile: PaySnapEmployeeProfile) => {
    const items = normalizeOtherAllowanceItems(profile.otherAllowanceItems, profile.otherAllowance);
    const mode: PaySnapWorkHoursMode = profile.workHoursMode === 'weekly' ? 'weekly' : 'uniform';
    const plan = normalizeMonthlyWorkPlan(
      profile.monthlyWorkPlan,
      profile.weeklyScheduleHours || null
    );
    const weekly =
      mode === 'weekly'
        ? planToWeeklyScheduleHours(plan)
        : normalizeWeeklyScheduleHours(profile.weeklyScheduleHours || DEFAULT_WEEKLY_HOURS);
    setSyncNotice(null);
    setHourlyCalcInput('');
    setEditing({
      emp,
      profile: {
        ...profile,
        workHoursMode: mode,
        monthlyWorkPlan: plan,
        weeklyScheduleHours: weekly,
        monthlyBaseHours:
          profile.monthlyBaseHours && Number(profile.monthlyBaseHours) > 0
            ? Number(profile.monthlyBaseHours)
            : null,
        lunchAllowance: Number(profile.lunchAllowance) || 0,
        otherAllowanceItems: items,
        otherAllowance: sumOtherAllowanceItems(items, profile.otherAllowance),
      },
    });
  };

  const updatePlan = (patch: Partial<PaySnapMonthlyWorkPlan>) => {
    if (!editing) return;
    setSyncNotice(null);
    const curPlan = normalizeMonthlyWorkPlan(
      editing.profile.monthlyWorkPlan,
      editing.profile.weeklyScheduleHours || null
    );
    const nextPlan: PaySnapMonthlyWorkPlan = { ...curPlan, ...patch };
    const nextWeekly = planToWeeklyScheduleHours(nextPlan);
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        workHoursMode: 'weekly',
        monthlyWorkPlan: nextPlan,
        weeklyScheduleHours: nextWeekly,
      },
    });
  };

  const toggleDayOffChip = (dayKey: PaySnapWeekdayKey) => {
    if (!editing) return;
    setSyncNotice(null);
    const curPlan = normalizeMonthlyWorkPlan(
      editing.profile.monthlyWorkPlan,
      editing.profile.weeklyScheduleHours || null
    );
    const offSet = new Set<PaySnapWeekdayKey>(getPlanEffectiveDaysOff(curPlan));
    const isCurrentlyOff = offSet.has(dayKey);

    let nextPlan: PaySnapMonthlyWorkPlan = { ...curPlan };
    if (isCurrentlyOff) {
      offSet.delete(dayKey);
      if (dayKey === 'sat') {
        if (nextPlan.satDays <= 0) nextPlan.satDays = 4;
        if (nextPlan.satHours <= 0) nextPlan.satHours = 5;
      } else if (dayKey === 'sun') {
        if (nextPlan.sunDays <= 0) nextPlan.sunDays = 4;
        if (nextPlan.sunHours <= 0) nextPlan.sunHours = 8;
      } else {
        if (nextPlan.weekdayDays <= 0) nextPlan.weekdayDays = 22;
        if (nextPlan.weekdayHours <= 0) nextPlan.weekdayHours = 8;
      }
    } else {
      offSet.add(dayKey);
      if (dayKey === 'sat') {
        nextPlan.satDays = 0;
      } else if (dayKey === 'sun') {
        nextPlan.sunDays = 0;
      }
    }
    nextPlan.daysOff = Array.from(offSet);
    const nextWeekly = planToWeeklyScheduleHours(nextPlan);
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        workHoursMode: 'weekly',
        monthlyWorkPlan: nextPlan,
        weeklyScheduleHours: nextWeekly,
      },
    });
  };

  const applyPlanPreset = (preset: PaySnapMonthlyWorkPlan) => {
    if (!editing) return;
    setSyncNotice(null);
    const clean = { ...preset, daysOff: [...preset.daysOff] };
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        workHoursMode: 'weekly',
        monthlyWorkPlan: clean,
        weeklyScheduleHours: planToWeeklyScheduleHours(clean),
      },
    });
  };

  const handleSyncFromHelloCrenn = () => {
    if (!editing || !geofenceConfig) return;
    const extracted = extractWeeklyHoursFromGeofence(geofenceConfig, editing.emp.name);
    const nextPlan = normalizeMonthlyWorkPlan(null, extracted);
    const nextTotalDays = getPlanTotalDays(nextPlan);
    const nextTotalHours = getPlanTotalHours(nextPlan);
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        workHoursMode: 'weekly',
        monthlyWorkPlan: nextPlan,
        weeklyScheduleHours: planToWeeklyScheduleHours(nextPlan),
      },
    });
    setSyncNotice(
      `ดึงตารางกะจาก Hello, Crenn แล้ว (≈ ${nextTotalDays} วัน / ${nextTotalHours} ชม. ต่อเดือน)`
    );
  };

  const addOtherItem = () => {
    if (!editing) return;
    const newItem: PaySnapAllowanceItem = {
      id: `oth_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: '',
      amount: 0,
      dailyAmount: 0,
      calcMode: 'daily',
      detail: '',
    };
    const effDaysNow = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
    const nextItems = [...(editing.profile.otherAllowanceItems || []), newItem];
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        otherAllowanceItems: nextItems,
        otherAllowance: sumOtherAllowanceItems(nextItems, 0, effDaysNow),
      },
    });
  };

  const updateOtherItem = (id: string, patch: Partial<PaySnapAllowanceItem>) => {
    if (!editing) return;
    const effDaysNow = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
    const nextItems = (editing.profile.otherAllowanceItems || []).map((it) => {
      if (it.id !== id) return it;
      const merged: PaySnapAllowanceItem = { ...it, ...patch };
      if (merged.calcMode === 'daily') {
        const dAmt = Math.max(0, Number(merged.dailyAmount) || 0);
        merged.dailyAmount = dAmt;
        merged.amount = Math.round(dAmt * effDaysNow * 100) / 100;
      } else {
        merged.amount = Math.max(0, Number(merged.amount) || 0);
      }
      return merged;
    });
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        otherAllowanceItems: nextItems,
        otherAllowance: sumOtherAllowanceItems(nextItems, 0, effDaysNow),
      },
    });
  };

  const switchOtherItemMode = (id: string, nextMode: PaySnapAllowanceCalcMode) => {
    if (!editing) return;
    const effDaysNow = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
    const nextItems = (editing.profile.otherAllowanceItems || []).map((it) => {
      if (it.id !== id) return it;
      const curMode: PaySnapAllowanceCalcMode = it.calcMode === 'daily' ? 'daily' : 'monthly';
      if (curMode === nextMode) return it;
      if (nextMode === 'daily') {
        const derivedDaily =
          effDaysNow > 0 && Number(it.amount) > 0
            ? Math.round((Number(it.amount) / effDaysNow) * 100) / 100
            : Math.max(0, Number(it.dailyAmount) || 0);
        return {
          ...it,
          calcMode: 'daily' as const,
          dailyAmount: derivedDaily,
          amount: Math.round(derivedDaily * effDaysNow * 100) / 100,
        };
      }
      const derivedMonthly =
        it.calcMode === 'daily' && Number(it.dailyAmount) > 0
          ? Math.round(Number(it.dailyAmount) * effDaysNow * 100) / 100
          : Math.max(0, Number(it.amount) || 0);
      return {
        ...it,
        calcMode: 'monthly' as const,
        amount: derivedMonthly,
      };
    });
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        otherAllowanceItems: nextItems,
        otherAllowance: sumOtherAllowanceItems(nextItems, 0, effDaysNow),
      },
    });
  };

  const removeOtherItem = (id: string) => {
    if (!editing) return;
    const effDaysNow = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
    const nextItems = (editing.profile.otherAllowanceItems || []).filter((it) => it.id !== id);
    setEditing({
      ...editing,
      profile: {
        ...editing.profile,
        otherAllowanceItems: nextItems,
        otherAllowance: sumOtherAllowanceItems(nextItems, 0, effDaysNow),
      },
    });
  };

  const applyModalEdit = () => {
    if (!editing || isReadOnly) return;
    const effDaysNow = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
    const cleanItems = (editing.profile.otherAllowanceItems || [])
      .filter(
        (it) =>
          it.label.trim() !== '' ||
          (it.detail || '').trim() !== '' ||
          Number(it.amount) > 0 ||
          Number(it.dailyAmount) > 0
      )
      .map((it) => {
        if (it.calcMode === 'daily') {
          const dAmt = Math.max(0, Number(it.dailyAmount) || 0);
          return {
            ...it,
            calcMode: 'daily' as const,
            dailyAmount: dAmt,
            amount: Math.round(dAmt * effDaysNow * 100) / 100,
          };
        }
        return {
          ...it,
          calcMode: 'monthly' as const,
          amount: Math.max(0, Number(it.amount) || 0),
        };
      });
    const otherTotal = sumOtherAllowanceItems(cleanItems, 0, effDaysNow);
    const mode: PaySnapWorkHoursMode =
      editing.profile.workHoursMode === 'weekly' ? 'weekly' : 'uniform';
    const plan = normalizeMonthlyWorkPlan(
      editing.profile.monthlyWorkPlan,
      editing.profile.weeklyScheduleHours || null
    );
    const nextProfile: PaySnapEmployeeProfile = {
      ...editing.profile,
      branch,
      userName: editing.emp.name,
      workHoursMode: mode,
      monthlyWorkPlan: mode === 'weekly' ? plan : editing.profile.monthlyWorkPlan || null,
      weeklyScheduleHours:
        mode === 'weekly'
          ? planToWeeklyScheduleHours(plan)
          : normalizeWeeklyScheduleHours(editing.profile.weeklyScheduleHours || DEFAULT_WEEKLY_HOURS),
      monthlyBaseHours:
        editing.profile.monthlyBaseHours && Number(editing.profile.monthlyBaseHours) > 0
          ? Number(editing.profile.monthlyBaseHours)
          : null,
      lunchAllowance: Math.max(0, Number(editing.profile.lunchAllowance) || 0),
      otherAllowanceItems: cleanItems,
      otherAllowance: otherTotal,
    };
    const nextList = draftProfiles.filter(
      (p) => p.userName.trim().toLowerCase() !== editing.emp.name.trim().toLowerCase()
    );
    nextList.push(nextProfile);
    setDraftProfiles(nextList);
    setEditing(null);
    markDirty();
    setFeedback(null);
  };

  const handleSaveAll = async () => {
    if (isReadOnly) return;
    setFeedback(null);
    await runSave(async () => {
      const res = await onSaveProfiles(draftProfiles);
      if (res.sqlMissing) {
        setFeedback({
          type: 'warn',
          text: 'บันทึกในเครื่องแล้ว (กรุณารัน setup_paysnap.sql หรือ verify_and_fix_all_supabase.sql เวอร์ชันล่าสุดบน Supabase เพื่อเพิ่มคอลัมน์ใหม่)',
        });
      } else if (res.error) {
        setFeedback({ type: 'err', text: `บันทึกไม่สำเร็จ: ${res.error}` });
        throw new Error(res.error);
      } else {
        setFeedback({
          type: 'ok',
          text: res.savedToDb
            ? 'บันทึกฐานเงินเดือนพนักงานขึ้น Supabase สำเร็จ'
            : 'บันทึกในเครื่องเรียบร้อย (Offline Mode)',
        });
      }
    });
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-xs p-4 md:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[14px] md:text-[15px] font-bold text-[#2D4A49] flex items-center gap-2">
              <Users size={18} className="text-[#5A8A88]" />
              <span>ฐานเงินเดือนและสวัสดิการพนักงาน ({branch})</span>
            </h2>
            <p className="text-[10.5px] md:text-[11px] text-[#6B8F8E] mt-0.5 tabular-nums">
              ตั้งค่าแล้ว {configuredCount} / {employees.length} คน · วันฐานสาขา {defaultWorkingDaysPerMonth} วัน/เดือน · ดึงรายชื่อสดจาก User Security Settings
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B8F8E]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหาชื่อหรือตำแหน่ง..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] text-[11px] focus:outline-none focus:border-[#5A8A88]"
              />
            </div>
            {!isReadOnly && (
              <SaveButton
                onClick={handleSaveAll}
                isSaving={isSaving}
                isDirty={isDirty}
                justSaved={justSaved}
                label="บันทึกทั้งหมด"
              />
            )}
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-[#EDF4F3]">
          <div className="inline-flex rounded-lg bg-[#F0F5F4] p-0.5 border border-[#D4E4E3] text-[10.5px] font-semibold">
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`px-3 py-1 rounded-[7px] cursor-pointer transition-colors tabular-nums ${
                statusFilter === 'all'
                  ? 'bg-white text-[#2D4A49] shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49]'
              }`}
            >
              ทั้งหมด ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('configured')}
              className={`px-3 py-1 rounded-[7px] cursor-pointer transition-colors tabular-nums ${
                statusFilter === 'configured'
                  ? 'bg-white text-[#2D4A49] shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49]'
              }`}
            >
              ตั้งค่าแล้ว ({configuredCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('unconfigured')}
              className={`px-3 py-1 rounded-[7px] cursor-pointer transition-colors tabular-nums ${
                statusFilter === 'unconfigured'
                  ? 'bg-white text-amber-800 shadow-xs'
                  : 'text-[#6B8F8E] hover:text-[#2D4A49]'
              }`}
            >
              ยังไม่ตั้งฐาน ({unconfiguredCount})
            </button>
          </div>
        </div>
      </div>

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
            <AlertCircle size={14} className="shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Employee Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 items-stretch">
        {mergedRows.map(({ emp, profile }) => {
          const isConfigured = profile.baseSalary > 0;
          const effDays = getEffectiveWorkDays(profile, defaultWorkingDaysPerMonth);
          const dailyWage = getDailyWage(profile, defaultWorkingDaysPerMonth, hoursPerDay);
          const dailyDiligence = getDailyDiligence(profile, defaultWorkingDaysPerMonth);
          const otherItemsArr = Array.isArray(profile.otherAllowanceItems)
            ? profile.otherAllowanceItems
            : [];
          const otherTotal = sumOtherAllowanceItems(
            otherItemsArr,
            profile.otherAllowance,
            effDays
          );
          const lunchDailyRate = Math.max(0, Number(profile.lunchAllowance) || 0);
          const lunchAmt = Math.round(lunchDailyRate * effDays * 100) / 100;
          const diligenceAmt = Number(profile.diligenceBonus) || 0;
          const positionAmt = Number(profile.positionAllowance) || 0;
          const monthlyBaseEst =
            profile.payType === 'monthly' ? profile.baseSalary : dailyWage * effDays;
          const monthlyPackageTotal =
            monthlyBaseEst + diligenceAmt + lunchAmt + otherTotal + positionAmt;

          const isWeekly = profile.workHoursMode === 'weekly';
          const plan = normalizeMonthlyWorkPlan(
            profile.monthlyWorkPlan,
            profile.weeklyScheduleHours || null
          );
          const sched = isWeekly
            ? planToWeeklyScheduleHours(plan)
            : normalizeWeeklyScheduleHours(
                profile.weeklyScheduleHours || DEFAULT_WEEKLY_HOURS
              );
          const planDays = getPlanTotalDays(plan);
          const daysOffLabels = getPlanEffectiveDaysOff(plan)
            .map((k) => WEEKDAY_META.find((m) => m.key === k)?.shortTh)
            .filter(Boolean)
            .join(', ');
          const monthlyBaseHrs = getEffectiveMonthlyBaseHours(
            profile,
            defaultWorkingDaysPerMonth,
            hoursPerDay
          );
          const empHourly = getEmployeeHourlyRate(
            profile,
            defaultWorkingDaysPerMonth,
            hoursPerDay
          );
          const rateGroups = isWeekly ? getGroupedDailyRates(sched, empHourly) : [];
          const initialChar = emp.name.trim().charAt(0).toUpperCase() || 'U';
          const formattedStart = emp.startDate ? formatThaiNumericDate(emp.startDate) : null;
          const scheduleLabel = isWeekly
            ? `${planDays} วัน/ด.${daysOffLabels ? ` · หยุด ${daysOffLabels}` : ''}`
            : `ฐาน ${effDays} วัน/ด.`;
          const ssoText = profile.ssoEnabled
            ? profile.ssoCustomAmount != null
              ? `SSO ${formatTHB(profile.ssoCustomAmount, false)} ฿`
              : 'SSO อัตโนมัติ'
            : 'ไม่หัก SSO';
          const bankText =
            profile.bankName || profile.bankAccount
              ? `${profile.bankName} ${profile.bankAccount}`.trim()
              : '';
          const visibleOtherItems = otherItemsArr.slice(0, 3);
          const extraOtherCount = Math.max(0, otherItemsArr.length - visibleOtherItems.length);
          const hasAnyExtra = lunchAmt > 0 || otherItemsArr.length > 0 || positionAmt > 0;

          return (
            <div
              key={emp.name}
              className={`bg-white rounded-2xl border overflow-hidden flex flex-col transition-all shadow-[0_2px_10px_rgba(45,74,73,0.04)] hover:shadow-[0_6px_18px_rgba(45,74,73,0.08)] ${
                !profile.isActive
                  ? 'border-slate-200 opacity-65'
                  : isConfigured
                    ? 'border-[#D4E4E3] hover:border-[#5A8A88]/70'
                    : 'border-[#E7DFC6] hover:border-amber-300'
              }`}
            >
              {/* Subtle Top Status Accent Bar */}
              <div
                className={`h-1 w-full ${
                  !profile.isActive
                    ? 'bg-slate-200'
                    : isConfigured
                      ? 'bg-[#5A8A88]'
                      : 'bg-amber-300'
                }`}
              />

              <div className="p-4 flex flex-col flex-1 gap-3">
                {/* Header: Avatar + Identity + Edit Action */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-[14px] font-extrabold shrink-0 border ${
                        !profile.isActive
                          ? 'bg-slate-100 text-slate-500 border-slate-200'
                          : isConfigured
                            ? 'bg-[#E8F3F2] text-[#2D4A49] border-[#D4E4E3]'
                            : 'bg-amber-50 text-amber-800 border-amber-200/80'
                      }`}
                    >
                      {initialChar}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-[13.5px] font-bold text-[#2D4A49] truncate leading-tight">
                          {emp.name}
                        </h3>
                        {!profile.isActive ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold whitespace-nowrap">
                            ไม่นำมาคำนวณ
                          </span>
                        ) : !isConfigured ? (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/80 font-semibold whitespace-nowrap">
                            ยังไม่ตั้งฐาน
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[10px] text-[#6B8F8E] mt-0.5 truncate tabular-nums">
                        {emp.role} · {emp.employmentStatus || 'Full Time'}
                        {formattedStart ? ` · เริ่ม ${formattedStart}` : ''}
                      </p>
                    </div>
                  </div>

                  {!isReadOnly && (
                    <button
                      type="button"
                      onClick={() => openEditModal(emp, profile)}
                      className="h-8 w-8 rounded-lg bg-[#F0F5F4] hover:bg-[#E8F3F2] border border-[#D4E4E3]/80 text-[#2D4A49] flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="แก้ไขฐานเงินเดือน"
                      aria-label={`แก้ไขฐานเงินเดือน ${emp.name}`}
                    >
                      <Edit3 size={14} />
                    </button>
                  )}
                </div>

                {/* Body: Configured Breakdown vs Clean Unconfigured State */}
                {isConfigured ? (
                  <div className="flex flex-col gap-2.5 flex-1">
                    {/* Hero Estimated Monthly Package */}
                    <div className="rounded-xl bg-[#F4F9F8] border border-[#DCEAE9] px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[9.5px] font-semibold text-[#5A8A88]">
                          รวมประมาณการ/เดือน
                        </div>
                        <div className="text-[9.5px] text-[#6B8F8E] truncate tabular-nums mt-0.5">
                          ฐาน {formatTHB(monthlyBaseEst, false)}
                          {diligenceAmt > 0 ? ` + ขยัน ${formatTHB(diligenceAmt, false)}` : ''}
                          {lunchAmt + otherTotal + positionAmt > 0
                            ? ` + เพิ่ม ${formatTHB(lunchAmt + otherTotal + positionAmt, false)}`
                            : ''}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[17px] font-extrabold text-[#2D4A49] tabular-nums leading-none">
                          {formatTHB(monthlyPackageTotal, false)}
                        </span>
                        <span className="text-[10.5px] font-bold text-[#5A8A88] ml-1">฿</span>
                      </div>
                    </div>

                    {/* 2-Column Core Wage Tiles */}
                    <div className="grid grid-cols-2 gap-2">
                      {/* Tile 1: Base Wage */}
                      <div className="rounded-xl bg-[#F9FCFC] border border-[#E6F0EF] p-2.5 space-y-1">
                        <div className="flex items-center justify-between gap-1 text-[9.5px] text-[#6B8F8E]">
                          <span>ฐานเงินเดือน</span>
                          <span className="text-[#5A8A88] font-medium">
                            {payTypeLabel(profile.payType)}
                          </span>
                        </div>
                        <div className="text-[13px] font-bold text-[#2D4A49] tabular-nums leading-tight">
                          {formatTHB(profile.baseSalary, profile.payType !== 'monthly')} ฿
                        </div>
                        {isWeekly ? (
                          <div className="text-[9px] text-[#5A8A88] tabular-nums leading-snug">
                            <div className="font-semibold">
                              {formatTHB(empHourly, true)} ฿/ชม. · {formatTHB(monthlyBaseHrs, false)} ชม./ด.
                            </div>
                            {rateGroups.length > 0 && (
                              <div className="text-[#6B8F8E] mt-0.5">
                                {rateGroups
                                  .map((g) => `${g.dayLabels} ${g.hours}ชม.=${formatTHB(g.dailyRate, false)}฿`)
                                  .join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-[9px] text-[#5A8A88] tabular-nums">
                            ≈ {formatTHB(dailyWage, true)} ฿/วัน
                          </div>
                        )}
                      </div>

                      {/* Tile 2: Diligence Bonus */}
                      <div className="rounded-xl bg-[#F9FCFC] border border-[#E6F0EF] p-2.5 space-y-1">
                        <div className="text-[9.5px] text-[#6B8F8E]">เบี้ยขยัน</div>
                        <div
                          className={`text-[13px] font-bold tabular-nums leading-tight ${
                            diligenceAmt > 0 ? 'text-[#2D4A49]' : 'text-[#A3B6B5]'
                          }`}
                        >
                          {diligenceAmt > 0 ? `${formatTHB(diligenceAmt, false)} ฿` : '—'}
                        </div>
                        <div className="text-[9px] text-[#5A8A88] tabular-nums">
                          {diligenceAmt > 0
                            ? `≈ ${formatTHB(dailyDiligence, true)} ฿/วัน (÷ ${effDays})`
                            : 'ไม่ได้ตั้งเบี้ยขยัน'}
                        </div>
                      </div>
                    </div>

                    {/* Allowances Breakdown Tile */}
                    <div className="rounded-xl bg-[#F9FCFC] border border-[#E6F0EF] px-2.5 py-2 space-y-1.5 text-[10px]">
                      <div className="flex items-center justify-between text-[9.5px] text-[#6B8F8E]">
                        <span className="font-semibold">อาหารกลางวัน / ค่าอื่นๆ</span>
                        {hasAnyExtra && (
                          <span className="font-bold text-[#2D4A49] tabular-nums">
                            รวม≈ {formatTHB(lunchAmt + otherTotal + positionAmt, false)} ฿
                          </span>
                        )}
                      </div>

                      {!hasAnyExtra ? (
                        <div className="text-[9.5px] text-[#9FB2B1]">ไม่มีรายการค่าอาหารหรือค่าอื่นๆ</div>
                      ) : (
                        <div className="space-y-1">
                          {positionAmt > 0 && (
                            <div className="flex items-center justify-between gap-2 tabular-nums">
                              <span className="text-[#2D4A49] truncate">ค่าตำแหน่ง</span>
                              <span className="font-semibold text-[#2D4A49] shrink-0">
                                {formatTHB(positionAmt, false)} ฿/ด.
                              </span>
                            </div>
                          )}
                          {lunchAmt > 0 && (
                            <div className="flex items-baseline justify-between gap-2 tabular-nums">
                              <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                                <span className="text-[#2D4A49] font-medium truncate">
                                  ค่าช่วยอาหารกลางวัน
                                </span>
                                <span className="text-[9px] text-[#5A8A88] whitespace-nowrap">
                                  {formatTHB(lunchDailyRate, true)} ฿/วัน
                                </span>
                              </div>
                              <span className="font-semibold text-[#2D4A49] shrink-0 whitespace-nowrap">
                                ≈ {formatTHB(lunchAmt, false)} ฿
                              </span>
                            </div>
                          )}
                          {visibleOtherItems.map((it) => {
                            const isDaily = it.calcMode === 'daily';
                            const itemEst = getAllowanceItemMonthlyEstimate(it, effDays);
                            return (
                              <div
                                key={it.id}
                                className="flex items-baseline justify-between gap-2 tabular-nums"
                              >
                                <div className="min-w-0 flex items-baseline gap-1.5 flex-wrap">
                                  <span className="text-[#2D4A49] font-medium truncate">
                                    {it.label || 'ค่าอื่นๆ'}
                                  </span>
                                  <span className="text-[9px] text-[#5A8A88] whitespace-nowrap">
                                    {isDaily
                                      ? `${formatTHB(Number(it.dailyAmount) || 0, true)} ฿/วัน`
                                      : 'เหมา/ด.'}
                                  </span>
                                </div>
                                <span className="font-semibold text-[#2D4A49] shrink-0 whitespace-nowrap">
                                  {isDaily ? '≈ ' : ''}
                                  {formatTHB(itemEst, false)} ฿
                                </span>
                              </div>
                            );
                          })}
                          {extraOtherCount > 0 && (
                            <div className="text-[9px] text-[#6B8F8E]">
                              + อีก {extraOtherCount} รายการย่อย
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 rounded-xl border border-dashed border-amber-200 bg-amber-50/40 px-4 py-5 flex flex-col items-center justify-center text-center gap-2">
                    <div className="text-[11px] font-semibold text-amber-900">
                      ยังไม่ได้ตั้งค่าฐานเงินเดือน
                    </div>
                    <div className="text-[9.5px] text-amber-800/80 tabular-nums">
                      แผนปัจจุบัน: {scheduleLabel} · {ssoText}
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => openEditModal(emp, profile)}
                        className="mt-1 inline-flex items-center gap-1 h-8 px-3.5 rounded-lg bg-[#2D4A49] hover:bg-[#3A5F5E] text-white text-[10.5px] font-semibold cursor-pointer transition-colors"
                      >
                        <Plus size={13} />
                        <span>ตั้งค่าเงินเดือน</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Compact Footer Meta Strip */}
                <div className="mt-auto pt-2.5 border-t border-[#EDF4F3] flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[9.5px] text-[#6B8F8E] tabular-nums">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Clock size={11} className="text-[#5A8A88] shrink-0" />
                    <span>{scheduleLabel}</span>
                  </span>
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <ShieldCheck size={11} className="text-[#5A8A88] shrink-0" />
                      <span>{ssoText}</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 truncate max-w-[140px] ${
                        bankText ? 'text-[#2D4A49] font-medium' : 'text-[#A3B6B5]'
                      }`}
                      title={bankText || 'ยังไม่ระบุบัญชีธนาคาร'}
                    >
                      <Landmark size={11} className="shrink-0" />
                      <span className="truncate">{bankText || 'ไม่ระบุบัญชี'}</span>
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {mergedRows.length === 0 && (
        <div className="bg-white rounded-2xl border border-[#D4E4E3] p-8 text-center text-[11.5px] text-[#6B8F8E]">
          {statusFilter !== 'all'
            ? 'ไม่พบรายชื่อพนักงานในตัวกรองที่เลือก'
            : 'ไม่พบรายชื่อพนักงานที่ตรงกับคำค้นหา'}
        </div>
      )}

      {/* Edit Employee Compensation Modal (No backdrop/Escape close per §12) */}
      {editing && (() => {
        const effDays = getEffectiveWorkDays(editing.profile, defaultWorkingDaysPerMonth);
        const dailyWage = getDailyWage(editing.profile, defaultWorkingDaysPerMonth, hoursPerDay);
        const dailyDiligence = getDailyDiligence(editing.profile, defaultWorkingDaysPerMonth);
        const otherItems = editing.profile.otherAllowanceItems || [];
        const otherTotal = sumOtherAllowanceItems(otherItems, 0, effDays);
        const otherDailyRateSum = otherItems
          .filter((it) => it.calcMode === 'daily')
          .reduce((sum, it) => sum + (Math.max(0, Number(it.dailyAmount) || 0)), 0);
        const isWeeklyMode = editing.profile.workHoursMode === 'weekly';
        const plan = normalizeMonthlyWorkPlan(
          editing.profile.monthlyWorkPlan,
          editing.profile.weeklyScheduleHours || null
        );
        const planTotalDays = getPlanTotalDays(plan);
        const planTotalHours = getPlanTotalHours(plan);
        const effectiveDaysOff = getPlanEffectiveDaysOff(plan);
        const daysOffLabels = effectiveDaysOff
          .map((k) => WEEKDAY_META.find((m) => m.key === k)?.shortTh)
          .filter(Boolean)
          .join(', ');
        const sched = planToWeeklyScheduleHours(plan);
        const effMonthlyHours = getEffectiveMonthlyBaseHours(
          editing.profile,
          defaultWorkingDaysPerMonth,
          hoursPerDay
        );
        const empHourlyRate = getEmployeeHourlyRate(
          editing.profile,
          defaultWorkingDaysPerMonth,
          hoursPerDay
        );
        const weekdayHrsTotal = Math.round(plan.weekdayDays * plan.weekdayHours * 100) / 100;
        const satHrsTotal = Math.round(plan.satDays * plan.satHours * 100) / 100;
        const sunHrsTotal = Math.round(plan.sunDays * plan.sunHours * 100) / 100;
        const hourlyCalcNum = Math.max(0, Number(hourlyCalcInput) || 0);
        const hourlyCalcMonthlySalary = Math.round(hourlyCalcNum * effMonthlyHours * 100) / 100;

        return (
          <div className="fixed inset-0 z-50 bg-[#1B3130]/50 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-[#D4E4E3] shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
              <div className="bg-[#2D4A49] text-white px-5 py-3.5 flex items-center justify-between">
                <div>
                  <h3 className="text-[14px] font-bold">ตั้งค่าค่าจ้าง: {editing.emp.name}</h3>
                  <p className="text-[10.5px] text-[#D4E4E3]">
                    {editing.emp.role} · {editing.emp.employmentStatus || 'Full Time'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="p-1.5 rounded-lg hover:bg-white/10 text-white cursor-pointer"
                  title="ปิด"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4 text-[11px]">
                {/* Section 1: Wage & Normal Working Hours Basis */}
                <div className="rounded-xl border border-[#D4E4E3] bg-[#F8FBFB] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                      <Calculator size={14} className="text-[#5A8A88]" />
                      <span>โครงสร้างค่าจ้างและฐานชั่วโมงทำงานปกติ</span>
                    </span>
                    <select
                      value={editing.profile.payType}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: {
                            ...editing.profile,
                            payType: e.target.value as PaySnapPayType,
                          },
                        })
                      }
                      className="h-8 px-2.5 rounded-lg border border-[#D4E4E3] bg-white text-[11px] font-semibold text-[#2D4A49]"
                    >
                      <option value="monthly">รายเดือน (Monthly)</option>
                      <option value="daily">รายวัน (Daily)</option>
                      <option value="hourly">รายชั่วโมง (Hourly)</option>
                    </select>
                  </div>

                  {/* Work Hours Mode Toggle */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 bg-[#E8F3F2] p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setSyncNotice(null);
                        setEditing({
                          ...editing,
                          profile: { ...editing.profile, workHoursMode: 'uniform' },
                        });
                      }}
                      className={`h-8 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                        !isWeeklyMode
                          ? 'bg-white text-[#2D4A49] shadow-xs'
                          : 'text-[#5A8A88] hover:text-[#2D4A49]'
                      }`}
                    >
                      ชั่วโมงเท่ากันทุกวัน (Uniform)
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          profile: {
                            ...editing.profile,
                            workHoursMode: 'weekly',
                            monthlyWorkPlan: plan,
                            weeklyScheduleHours: sched,
                          },
                        })
                      }
                      className={`h-8 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                        isWeeklyMode
                          ? 'bg-white text-[#2D4A49] shadow-xs'
                          : 'text-[#5A8A88] hover:text-[#2D4A49]'
                      }`}
                    >
                      แยกตามวันทำงาน/เดือน (จ.–ศ. / ส. / อา.)
                    </button>
                  </div>

                  {/* Uniform Mode Row */}
                  {!isWeeklyMode ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block font-semibold text-[#2D4A49] mb-1">
                          1.{' '}
                          {editing.profile.payType === 'monthly'
                            ? 'ฐานเงินเดือน (฿)'
                            : editing.profile.payType === 'daily'
                              ? 'ค่าแรง/วัน (฿)'
                              : 'ค่าแรง/ชั่วโมง (฿)'}
                        </label>
                        <input
                          type="number"
                          min={0}
                          step={editing.profile.payType === 'hourly' ? 1 : 100}
                          value={editing.profile.baseSalary}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              profile: {
                                ...editing.profile,
                                baseSalary: Math.max(0, Number(e.target.value) || 0),
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#2D4A49] mb-1">
                          2. วันฐาน/เดือน{' '}
                          <span className="font-normal text-[#6B8F8E]">
                            (ว่าง = {defaultWorkingDaysPerMonth})
                          </span>
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={31}
                          step={0.5}
                          value={editing.profile.workingDaysPerMonth ?? ''}
                          placeholder={`ค่าสาขา (${defaultWorkingDaysPerMonth})`}
                          onChange={(e) =>
                            setEditing({
                              ...editing,
                              profile: {
                                ...editing.profile,
                                workingDaysPerMonth:
                                  e.target.value === ''
                                    ? null
                                    : Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                              },
                            })
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-[#5A8A88] mb-1">
                          3. ค่าแรงรายวัน (คำนวณอัตโนมัติ)
                        </label>
                        <div className="w-full h-9 px-2.5 rounded-lg border border-[#5A8A88]/40 bg-[#E8F3F2] flex items-center justify-between tabular-nums">
                          <span className="font-bold text-[#2D4A49] text-[12px]">
                            {formatTHB(dailyWage, true)} ฿/วัน
                          </span>
                          <span className="text-[9.5px] text-[#5A8A88]">
                            {editing.profile.payType === 'monthly'
                              ? `÷ ${effDays}`
                              : editing.profile.payType === 'hourly'
                                ? `× ${hoursPerDay}ชม.`
                                : 'คงที่'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Monthly Work Plan Editor (Mon–Fri, Sat, Sun + Days Off + Two-Way Salary Calc) */
                    <div className="space-y-3">
                      {/* Top row: 1. Base Salary | 2. Working days for diligence | Optional monthly hours override */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block font-semibold text-[#2D4A49] mb-1">
                            1.{' '}
                            {editing.profile.payType === 'monthly'
                              ? 'ฐานเงินเดือน (฿)'
                              : editing.profile.payType === 'daily'
                                ? 'ค่าแรง/วัน (฿)'
                                : 'ค่าแรง/ชั่วโมง (฿)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            step={editing.profile.payType === 'hourly' ? 1 : 100}
                            value={editing.profile.baseSalary}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                profile: {
                                  ...editing.profile,
                                  baseSalary: Math.max(0, Number(e.target.value) || 0),
                                },
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-[#2D4A49] mb-1">
                            2. วันฐาน/เดือน{' '}
                            <span className="font-normal text-[#6B8F8E]">
                              (เบี้ยขยัน · ว่าง={defaultWorkingDaysPerMonth})
                            </span>
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={31}
                            step={0.5}
                            value={editing.profile.workingDaysPerMonth ?? ''}
                            placeholder={`ค่าสาขา (${defaultWorkingDaysPerMonth})`}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                profile: {
                                  ...editing.profile,
                                  workingDaysPerMonth:
                                    e.target.value === ''
                                      ? null
                                      : Math.min(31, Math.max(1, Number(e.target.value) || 1)),
                                },
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                          />
                        </div>

                        <div>
                          <label className="block font-semibold text-[#2D4A49] mb-1">
                            ฐาน ชม.ปกติ/เดือน{' '}
                            <span className="font-normal text-[#6B8F8E]">
                              (ว่าง={planTotalHours})
                            </span>
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={400}
                            step={0.5}
                            value={editing.profile.monthlyBaseHours ?? ''}
                            placeholder={`อัตโนมัติ (${planTotalHours} ชม.)`}
                            onChange={(e) =>
                              setEditing({
                                ...editing,
                                profile: {
                                  ...editing.profile,
                                  monthlyBaseHours:
                                    e.target.value === ''
                                      ? null
                                      : Math.min(400, Math.max(1, Number(e.target.value) || 1)),
                                },
                              })
                            }
                            className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                          />
                        </div>
                      </div>

                      {/* Monthly Day-Group Plan Card */}
                      <div className="rounded-xl border border-[#D4E4E3] bg-white p-3 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[10.5px] font-bold text-[#2D4A49] flex items-center gap-1.5">
                            <Clock size={13} className="text-[#5A8A88]" />
                            <span>ระบุจำนวนวันทำงานต่อเดือนและชั่วโมง/วัน (ไม่รวมพัก)</span>
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                applyPlanPreset({
                                  weekdayDays: 22,
                                  weekdayHours: 8,
                                  satDays: 4,
                                  satHours: 5,
                                  sunDays: 0,
                                  sunHours: 0,
                                  daysOff: ['sun'],
                                })
                              }
                              className="px-2 py-1 rounded-md bg-[#F0F5F4] hover:bg-[#D4E4E3] text-[#2D4A49] text-[9.5px] font-semibold cursor-pointer"
                            >
                              จ.–ศ. 22ว.(8ชม.) + ส. 4ว.(5ชม.)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyPlanPreset({
                                  weekdayDays: 22,
                                  weekdayHours: 8,
                                  satDays: 0,
                                  satHours: 0,
                                  sunDays: 0,
                                  sunHours: 0,
                                  daysOff: ['sat', 'sun'],
                                })
                              }
                              className="px-2 py-1 rounded-md bg-[#F0F5F4] hover:bg-[#D4E4E3] text-[#2D4A49] text-[9.5px] font-semibold cursor-pointer"
                            >
                              จ.–ศ. 22ว.(8ชม.)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                applyPlanPreset({
                                  weekdayDays: 22,
                                  weekdayHours: 8,
                                  satDays: 4,
                                  satHours: 8,
                                  sunDays: 0,
                                  sunHours: 0,
                                  daysOff: ['sun'],
                                })
                              }
                              className="px-2 py-1 rounded-md bg-[#F0F5F4] hover:bg-[#D4E4E3] text-[#2D4A49] text-[9.5px] font-semibold cursor-pointer"
                            >
                              จ.–ส. 26ว.(8ชม.)
                            </button>
                            {geofenceConfig && (
                              <button
                                type="button"
                                onClick={handleSyncFromHelloCrenn}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#2D4A49] hover:bg-[#203635] text-white text-[9.5px] font-semibold cursor-pointer"
                              >
                                <RefreshCw size={10} />
                                <span>ดึงจาก Hello, Crenn</span>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 3-Row Breakdown Table */}
                        <div className="space-y-1.5">
                          <div className="hidden sm:grid grid-cols-12 gap-2 px-2 text-[9.5px] font-semibold text-[#6B8F8E]">
                            <div className="col-span-4">กลุ่มวันทำงาน</div>
                            <div className="col-span-3 text-center">จำนวนวัน/เดือน</div>
                            <div className="col-span-3 text-center">ชม./วัน (ไม่รวมพัก)</div>
                            <div className="col-span-2 text-right">รวม ชม./เดือน</div>
                          </div>

                          {/* Row 1: Mon-Fri */}
                          <div className="grid grid-cols-12 gap-2 items-center rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-2.5 py-2">
                            <div className="col-span-12 sm:col-span-4 font-bold text-[#2D4A49] text-[10.5px]">
                              วันปกติ (จ.–ศ.)
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={31}
                                step={0.5}
                                value={plan.weekdayDays}
                                onChange={(e) =>
                                  updatePlan({
                                    weekdayDays: Math.min(31, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">วัน</span>
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={24}
                                step={0.5}
                                value={plan.weekdayHours}
                                onChange={(e) =>
                                  updatePlan({
                                    weekdayHours: Math.min(24, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">ชม.</span>
                            </div>
                            <div className="col-span-2 text-right font-bold text-[#2D4A49] tabular-nums text-[11px]">
                              {formatTHB(weekdayHrsTotal, false)}
                            </div>
                          </div>

                          {/* Row 2: Saturday */}
                          <div className="grid grid-cols-12 gap-2 items-center rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-2.5 py-2">
                            <div className="col-span-12 sm:col-span-4 font-bold text-[#2D4A49] text-[10.5px]">
                              วันเสาร์ (ส.)
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={31}
                                step={0.5}
                                value={plan.satDays}
                                onChange={(e) => {
                                  const d = Math.min(31, Math.max(0, Number(e.target.value) || 0));
                                  const nextOff = new Set<PaySnapWeekdayKey>(plan.daysOff || []);
                                  if (d > 0) nextOff.delete('sat');
                                  else nextOff.add('sat');
                                  updatePlan({ satDays: d, daysOff: Array.from(nextOff) });
                                }}
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">วัน</span>
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={24}
                                step={0.5}
                                value={plan.satHours}
                                onChange={(e) =>
                                  updatePlan({
                                    satHours: Math.min(24, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">ชม.</span>
                            </div>
                            <div className="col-span-2 text-right font-bold text-[#2D4A49] tabular-nums text-[11px]">
                              {formatTHB(satHrsTotal, false)}
                            </div>
                          </div>

                          {/* Row 3: Sunday */}
                          <div className="grid grid-cols-12 gap-2 items-center rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-2.5 py-2">
                            <div className="col-span-12 sm:col-span-4 font-bold text-[#2D4A49] text-[10.5px]">
                              วันอาทิตย์ (อา.)
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={31}
                                step={0.5}
                                value={plan.sunDays}
                                onChange={(e) => {
                                  const d = Math.min(31, Math.max(0, Number(e.target.value) || 0));
                                  const nextOff = new Set<PaySnapWeekdayKey>(plan.daysOff || []);
                                  if (d > 0) nextOff.delete('sun');
                                  else nextOff.add('sun');
                                  updatePlan({ sunDays: d, daysOff: Array.from(nextOff) });
                                }}
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">วัน</span>
                            </div>
                            <div className="col-span-5 sm:col-span-3 flex items-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={24}
                                step={0.5}
                                value={plan.sunHours}
                                onChange={(e) =>
                                  updatePlan({
                                    sunHours: Math.min(24, Math.max(0, Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full h-8 px-2 rounded-md border border-[#D4E4E3] bg-white text-center tabular-nums font-bold text-[#2D4A49]"
                              />
                              <span className="text-[9.5px] text-[#6B8F8E] shrink-0">ชม.</span>
                            </div>
                            <div className="col-span-2 text-right font-bold text-[#2D4A49] tabular-nums text-[11px]">
                              {formatTHB(sunHrsTotal, false)}
                            </div>
                          </div>
                        </div>

                        {/* Weekly Days-Off Picker */}
                        <div className="rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-[10px] font-bold text-[#2D4A49]">
                              วันหยุดประจำสัปดาห์ (กดเลือกวันที่หยุด)
                            </div>
                            <div className="text-[9.5px] text-[#6B8F8E]">
                              {daysOffLabels ? `หยุดประจำ: ${daysOffLabels}` : 'ไม่มีวันหยุดประจำที่เลือกไว้'}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            {WEEKDAY_META.map(({ key, shortTh, fullTh }) => {
                              const isOff = effectiveDaysOff.includes(key);
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  title={`${fullTh}: ${isOff ? 'วันหยุด' : 'วันทำงาน'}`}
                                  onClick={() => toggleDayOffChip(key)}
                                  className={`h-7 min-w-[34px] px-1.5 rounded-md border text-[10px] font-bold transition cursor-pointer ${
                                    isOff
                                      ? 'border-rose-200 bg-rose-50 text-rose-700 line-through'
                                      : 'border-[#5A8A88]/40 bg-[#E8F3F2] text-[#2D4A49]'
                                  }`}
                                >
                                  {shortTh}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {syncNotice && (
                          <div className="text-[10px] text-emerald-700 font-medium flex items-center gap-1">
                            <CheckCircle2 size={12} />
                            <span>{syncNotice}</span>
                          </div>
                        )}

                        {/* Live Summary KPIs */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div className="rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-2.5 py-1.5 tabular-nums">
                            <div className="text-[9px] text-[#6B8F8E]">รวมวันทำงานฐาน/เดือน</div>
                            <div className="text-[12px] font-bold text-[#2D4A49]">
                              {formatTHB(planTotalDays, false)} วัน{' '}
                              <span className="text-[9.5px] font-normal text-[#6B8F8E]">
                                ({plan.weekdayDays}+{plan.satDays}+{plan.sunDays})
                              </span>
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#5A8A88]/40 bg-[#E8F3F2] px-2.5 py-1.5 tabular-nums">
                            <div className="text-[9px] text-[#5A8A88]">รวม ชม.ปกติ/เดือน (ใช้คำนวณจริง)</div>
                            <div className="text-[12px] font-bold text-[#2D4A49]">
                              {formatTHB(effMonthlyHours, true)} ชม.
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#5A8A88]/40 bg-[#E8F3F2] px-2.5 py-1.5 tabular-nums">
                            <div className="text-[9px] text-[#5A8A88]">ค่าแรงปกติ/ชั่วโมง (ฐานคิด OT)</div>
                            <div className="text-[12px] font-bold text-[#2D4A49]">
                              {formatTHB(empHourlyRate, true)} ฿/ชม.
                            </div>
                          </div>
                        </div>

                        {/* Breakdown per Group as Daily Rate & Monthly Contribution */}
                        <div className="rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] px-2.5 py-2 space-y-1.5">
                          <div className="text-[9.5px] font-semibold text-[#6B8F8E]">
                            3. ค่าแรงแยกตามประเภทวัน (ใช้หักขาด/ลาตามชั่วโมงจริงของวันนั้น)
                          </div>
                          <div className="flex flex-wrap gap-1.5 text-[10.5px] tabular-nums">
                            {plan.weekdayDays > 0 && plan.weekdayHours > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#D4E4E3] font-semibold text-[#2D4A49]">
                                <span className="text-[#5A8A88]">
                                  จ.–ศ. ({plan.weekdayHours} ชม.):
                                </span>
                                <span>{formatTHB(plan.weekdayHours * empHourlyRate, true)} ฿/วัน</span>
                                <span className="text-[9.5px] font-normal text-[#6B8F8E]">
                                  × {plan.weekdayDays}ว. = {formatTHB(weekdayHrsTotal * empHourlyRate, true)} ฿
                                </span>
                              </span>
                            )}
                            {plan.satDays > 0 && plan.satHours > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#D4E4E3] font-semibold text-[#2D4A49]">
                                <span className="text-[#5A8A88]">
                                  เสาร์ ({plan.satHours} ชม.):
                                </span>
                                <span>{formatTHB(plan.satHours * empHourlyRate, true)} ฿/วัน</span>
                                <span className="text-[9.5px] font-normal text-[#6B8F8E]">
                                  × {plan.satDays}ว. = {formatTHB(satHrsTotal * empHourlyRate, true)} ฿
                                </span>
                              </span>
                            )}
                            {plan.sunDays > 0 && plan.sunHours > 0 && (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-[#D4E4E3] font-semibold text-[#2D4A49]">
                                <span className="text-[#5A8A88]">
                                  อาทิตย์ ({plan.sunHours} ชม.):
                                </span>
                                <span>{formatTHB(plan.sunHours * empHourlyRate, true)} ฿/วัน</span>
                                <span className="text-[9.5px] font-normal text-[#6B8F8E]">
                                  × {plan.sunDays}ว. = {formatTHB(sunHrsTotal * empHourlyRate, true)} ฿
                                </span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Optional Reverse Helper: Calculate Base Salary from Hourly Rate */}
                        {editing.profile.payType === 'monthly' && (
                          <div className="rounded-lg border border-dashed border-[#5A8A88]/50 bg-[#F4FAFA] px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[10px] text-[#2D4A49]">
                              <strong className="font-semibold">เครื่องช่วยคำนวณฐานเงินเดือนจากอัตรา ฿/ชม.:</strong>{' '}
                              <span className="text-[#6B8F8E]">
                                ใส่อัตราต่อชั่วโมงเพื่อคูณกับ {formatTHB(effMonthlyHours, true)} ชม.
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min={0}
                                step={1}
                                value={hourlyCalcInput}
                                placeholder="เช่น 60"
                                onChange={(e) => setHourlyCalcInput(e.target.value)}
                                className="w-24 h-7 px-2 rounded-md border border-[#D4E4E3] bg-white text-right tabular-nums font-semibold text-[#2D4A49]"
                              />
                              <span className="text-[10px] text-[#6B8F8E]">฿/ชม.</span>
                              <button
                                type="button"
                                disabled={hourlyCalcNum <= 0 || effMonthlyHours <= 0}
                                onClick={() =>
                                  setEditing({
                                    ...editing,
                                    profile: {
                                      ...editing.profile,
                                      baseSalary: hourlyCalcMonthlySalary,
                                    },
                                  })
                                }
                                className="h-7 px-2.5 rounded-md bg-[#2D4A49] hover:bg-[#203635] disabled:opacity-40 text-white text-[10px] font-semibold cursor-pointer tabular-nums whitespace-nowrap"
                              >
                                {hourlyCalcNum > 0
                                  ? `ใช้ ${formatTHB(hourlyCalcMonthlySalary, true)} ฿`
                                  : 'ใช้เป็นฐานเงินเดือน'}
                              </button>
                            </div>
                          </div>
                        )}

                        <p className="text-[9.5px] text-[#6B8F8E] leading-relaxed">
                          ฐาน ชม.ปกติ/เดือน = (จ.–ศ. × ชม.) + (เสาร์ × ชม.) + (อาทิตย์ × ชม.) · ค่า OT ใช้ฐาน{' '}
                          <strong className="text-[#2D4A49]">฿/ชม. ปกติ</strong> คูณตัวคูณ OT และดึงชั่วโมง OT จาก{' '}
                          <strong className="text-[#2D4A49]">Hello, Crenn</strong> (แนะนำตั้งกะวันเสาร์เป็น 5 ชม. + พัก 1 ชม. ใน Hello, Crenn เพื่อให้เวลาเลิกงานและ OT ตรงกันอัตโนมัติ)
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Row: 4. ฐานเบี้ยขยัน | 5. เบี้ยขยันต่อวัน (Auto) | 6. ค่าช่วยอาหารกลางวัน */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <div>
                      <label className="block font-semibold text-[#2D4A49] mb-1">
                        4. ฐานเบี้ยขยัน (฿)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={editing.profile.diligenceBonus}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            profile: {
                              ...editing.profile,
                              diligenceBonus: Math.max(0, Number(e.target.value) || 0),
                            },
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-[#5A8A88] mb-1">
                        5. เบี้ยขยัน ต่อวัน (คำนวณอัตโนมัติ)
                      </label>
                      <div className="w-full h-9 px-2.5 rounded-lg border border-[#5A8A88]/40 bg-[#E8F3F2] flex items-center justify-between tabular-nums">
                        <span className="font-bold text-[#2D4A49] text-[12px]">
                          {formatTHB(dailyDiligence, true)} ฿/วัน
                        </span>
                        <span className="text-[9.5px] text-[#5A8A88]">÷ {effDays}</span>
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-[#2D4A49] mb-1">
                        6. ค่าช่วยอาหารกลางวัน (฿/วัน)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={editing.profile.lunchAllowance}
                        onChange={(e) =>
                          setEditing({
                            ...editing,
                            profile: {
                              ...editing.profile,
                              lunchAllowance: Math.max(0, Number(e.target.value) || 0),
                            },
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-white tabular-nums font-semibold text-[#2D4A49]"
                      />
                      <div className="text-[9.5px] text-[#5A8A88] tabular-nums mt-1 leading-snug">
                        ≈ <strong>{formatTHB((Number(editing.profile.lunchAllowance) || 0) * effDays, true)} ฿/เดือน</strong>{' '}
                        (× {effDays} วันฐาน · คิดตามวันมาทำงานจริง)
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 2: 7. ค่าอื่นๆ (รายการย่อยเพิ่มและระบุรายเดือน/รายวันได้) */}
                <div className="rounded-xl border border-[#D4E4E3] bg-white p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[11.5px] font-bold text-[#2D4A49]">
                        7. ค่าอื่นๆ (รายการย่อย)
                      </span>
                      <span className="text-[10.5px] font-bold text-[#5A8A88] tabular-nums">
                        รวม≈ {formatTHB(otherTotal, true)} ฿/เดือน
                      </span>
                      {otherDailyRateSum > 0 && (
                        <span className="text-[9.5px] font-semibold text-[#2D4A49] bg-[#E8F3F2] border border-[#D4E4E3] rounded-md px-1.5 py-0.5 tabular-nums">
                          รายวัน {formatTHB(otherDailyRateSum, true)} ฿/วัน
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={addOtherItem}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg bg-[#E8F3F2] hover:bg-[#D4E4E3] text-[#2D4A49] text-[10.5px] font-semibold cursor-pointer"
                    >
                      <Plus size={13} />
                      <span>เพิ่มรายการย่อย</span>
                    </button>
                  </div>

                  {otherItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-[#D4E4E3] bg-[#F8FBFB] px-3 py-3 text-center text-[10.5px] text-[#6B8F8E]">
                      ยังไม่มีรายการค่าอื่นๆ กด &ldquo;เพิ่มรายการย่อย&rdquo; เพื่อระบุ เช่น ค่าเดินทาง ค่าโทรศัพท์ ค่าตำแหน่ง (เลือกคิดรายเดือนเหมา หรือรายวันตามวันมาทำงานจริงได้)
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {otherItems.map((item, idx) => {
                        const isDaily = item.calcMode === 'daily';
                        const monthlyEst = getAllowanceItemMonthlyEstimate(item, effDays);
                        const dailyRate = isDaily
                          ? Math.max(0, Number(item.dailyAmount) || 0)
                          : effDays > 0
                            ? Math.max(0, Number(item.amount) || 0) / effDays
                            : 0;
                        return (
                          <div
                            key={item.id}
                            className="rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] p-2.5 space-y-2"
                          >
                            {/* Row header: label index + calculation mode toggle + delete */}
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[10px] font-bold text-[#2D4A49]">
                                  รายการ #{idx + 1}
                                </span>
                                <div className="inline-flex rounded-md border border-[#D4E4E3] bg-white p-0.5 text-[9.5px] font-semibold">
                                  <button
                                    type="button"
                                    onClick={() => switchOtherItemMode(item.id, 'daily')}
                                    className={`px-2 py-0.5 rounded-[5px] cursor-pointer transition-colors ${
                                      isDaily
                                        ? 'bg-[#2D4A49] text-white'
                                        : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                                    }`}
                                  >
                                    ต่อวัน (ตามวันทำงานจริง)
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => switchOtherItemMode(item.id, 'monthly')}
                                    className={`px-2 py-0.5 rounded-[5px] cursor-pointer transition-colors ${
                                      !isDaily
                                        ? 'bg-[#2D4A49] text-white'
                                        : 'text-[#6B8F8E] hover:text-[#2D4A49]'
                                    }`}
                                  >
                                    เหมาต่อเดือน
                                  </button>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeOtherItem(item.id)}
                                className="p-1 rounded-md text-rose-500 hover:bg-rose-50 cursor-pointer"
                                title="ลบรายการนี้"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>

                            {/* Inputs row */}
                            <div className="grid grid-cols-12 gap-2 items-start">
                              <div className="col-span-12 sm:col-span-4">
                                <label className="block text-[9.5px] text-[#6B8F8E] mb-0.5">
                                  ชื่อรายการ
                                </label>
                                <input
                                  type="text"
                                  value={item.label}
                                  placeholder="เช่น ค่าเดินทาง / ค่ากะ / ค่าตำแหน่ง"
                                  onChange={(e) => updateOtherItem(item.id, { label: e.target.value })}
                                  className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px]"
                                />
                              </div>
                              <div className="col-span-6 sm:col-span-3">
                                <label className="block text-[9.5px] text-[#6B8F8E] mb-0.5">
                                  {isDaily ? 'จำนวนต่อวัน (฿/วัน)' : 'จำนวนต่อเดือน (฿)'}
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  step="any"
                                  value={isDaily ? item.dailyAmount ?? 0 : item.amount}
                                  onChange={(e) => {
                                    const val = Math.max(0, Number(e.target.value) || 0);
                                    if (isDaily) {
                                      updateOtherItem(item.id, { dailyAmount: val });
                                    } else {
                                      updateOtherItem(item.id, { amount: val });
                                    }
                                  }}
                                  className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px] tabular-nums font-semibold text-[#2D4A49]"
                                />
                              </div>
                              <div className="col-span-6 sm:col-span-5">
                                <label className="block text-[9.5px] text-[#6B8F8E] mb-0.5">
                                  รายละเอียดเพิ่มเติม
                                </label>
                                <input
                                  type="text"
                                  value={item.detail || ''}
                                  placeholder="ระบุเงื่อนไขหรือหมายเหตุ"
                                  onChange={(e) => updateOtherItem(item.id, { detail: e.target.value })}
                                  className="w-full h-8 px-2 rounded border border-[#D4E4E3] bg-white text-[11px]"
                                />
                              </div>
                            </div>

                            {/* Live per-day / monthly preview */}
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[9.5px] text-[#5A8A88] tabular-nums bg-[#E8F3F2]/60 rounded-md px-2.5 py-1">
                              {isDaily ? (
                                <>
                                  <span>
                                    ประมาณรายเดือน: <strong>{formatTHB(dailyRate, true)} ฿/วัน</strong> ×{' '}
                                    {effDays} วันฐาน = <strong>{formatTHB(monthlyEst, true)} ฿</strong>
                                  </span>
                                  <span className="text-[#2D4A49] font-medium">
                                    คำนวณจริงตามจำนวนวันที่มาทำงานจาก Hello, Crenn
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span>
                                    เฉลี่ยต่อวัน: <strong>≈ {formatTHB(dailyRate, true)} ฿/วัน</strong>{' '}
                                    (÷ {effDays} วันฐาน)
                                  </span>
                                  <span>จ่ายเต็มจำนวนตามรอบเดือน (ไม่หักตามวันมาทำงาน)</span>
                                </>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Summary Bar */}
                <div className="rounded-xl bg-[#E8F3F2] border border-[#5A8A88]/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#2D4A49] tabular-nums">
                  <span className="font-semibold">
                    สรุปยอดรายเดือนรวมเบื้องต้น (ไม่รวม OT/หักสาย-ขาด):
                  </span>
                  <strong className="text-[12.5px]">
                    {formatTHB(
                      (editing.profile.payType === 'monthly'
                        ? editing.profile.baseSalary
                        : dailyWage * effDays) +
                        editing.profile.diligenceBonus +
                        (Number(editing.profile.lunchAllowance) || 0) * effDays +
                        otherTotal +
                        (editing.profile.positionAllowance || 0),
                      true
                    )}{' '}
                    ฿
                  </strong>
                </div>

                {/* Legacy Position Allowance preservation (only if previously set > 0) */}
                {(editing.profile.positionAllowance || 0) > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="text-amber-900">
                      ค่าตำแหน่งเดิมที่บันทึกไว้: <strong className="tabular-nums">{formatTHB(editing.profile.positionAllowance, false)} ฿</strong>
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={editing.profile.positionAllowance}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: {
                            ...editing.profile,
                            positionAllowance: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-24 h-7 px-2 rounded border border-amber-300 bg-white text-right tabular-nums"
                    />
                  </div>
                )}

                {/* SSO & Tax */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end pt-1">
                  <label className="flex items-center gap-2 h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editing.profile.ssoEnabled}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: { ...editing.profile, ssoEnabled: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-[#5A8A88]"
                    />
                    <span className="font-semibold text-[#2D4A49]">หัก SSO</span>
                  </label>

                  <div>
                    <label className="block font-semibold text-[#2D4A49] mb-1">
                      SSO คงที่ <span className="font-normal text-[#6B8F8E]">(ว่าง=อัตโนมัติ)</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!editing.profile.ssoEnabled}
                      value={editing.profile.ssoCustomAmount ?? ''}
                      placeholder="อัตโนมัติ"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: {
                            ...editing.profile,
                            ssoCustomAmount:
                              e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                          },
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums disabled:opacity-50"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-[#2D4A49] mb-1">ภาษี ณ ที่จ่าย (฿)</label>
                    <input
                      type="number"
                      min={0}
                      value={editing.profile.taxWithholding}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: {
                            ...editing.profile,
                            taxWithholding: Math.max(0, Number(e.target.value) || 0),
                          },
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                    />
                  </div>
                </div>

                {/* Bank Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-[#2D4A49] mb-1">ธนาคาร</label>
                    <input
                      type="text"
                      value={editing.profile.bankName}
                      placeholder="เช่น กสิกรไทย / ไทยพาณิชย์"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: { ...editing.profile, bankName: e.target.value },
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB]"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-[#2D4A49] mb-1">เลขบัญชี</label>
                    <input
                      type="text"
                      value={editing.profile.bankAccount}
                      placeholder="xxx-x-xxxxx-x"
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          profile: { ...editing.profile, bankAccount: e.target.value },
                        })
                      }
                      className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB] tabular-nums"
                    />
                  </div>
                </div>

                <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F8FBFB] border border-[#D4E4E3] cursor-pointer">
                  <span className="font-semibold text-[#2D4A49]">
                    นำพนักงานคนนี้มารวมในรอบคำนวณเงินเดือน
                  </span>
                  <input
                    type="checkbox"
                    checked={editing.profile.isActive}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: { ...editing.profile, isActive: e.target.checked },
                      })
                    }
                    className="w-4 h-4 accent-[#5A8A88]"
                  />
                </label>

                <div>
                  <label className="block font-semibold text-[#2D4A49] mb-1">หมายเหตุ</label>
                  <input
                    type="text"
                    value={editing.profile.notes}
                    placeholder="เงื่อนไขพิเศษหรือหมายเหตุเพิ่มเติม"
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        profile: { ...editing.profile, notes: e.target.value },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D4E4E3] bg-[#F8FBFB]"
                  />
                </div>
              </div>

              <div className="px-5 py-3 border-t border-[#D4E4E3] bg-[#F8FBFB] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="h-8 px-4 rounded-lg border border-[#D4E4E3] bg-white hover:bg-[#F0F5F4] text-[#2D4A49] text-[11px] font-semibold cursor-pointer"
                >
                  ปิด
                </button>
                <button
                  type="button"
                  onClick={applyModalEdit}
                  className="h-8 px-4 rounded-lg bg-[#2D4A49] hover:bg-[#203635] text-white text-[11px] font-semibold cursor-pointer"
                >
                  นำไปใช้ (รอกดบันทึกทั้งหมด)
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
