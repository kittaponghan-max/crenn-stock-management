import { supabase } from '../lib/supabase';
import {
  AttendanceRecord,
  BranchGeofenceConfig,
  OtBreakdownMap,
  OtMultiplier,
} from '../types/hellocrenn';
import {
  fetchAttendanceRecordsByDateRange,
  fetchBranchAttendanceState,
  fetchCorrectionRequests,
  fetchShiftSwapRequests,
} from './attendanceSecurity';
import {
  ALL_OT_MULTIPLIERS,
  getOrderedOtBreakdownEntries,
  resolveEmployeeShift,
} from './gpsUtils';
import {
  CanonicalLeaveType,
  LEAVE_TYPE_ORDER,
  LEAVE_TYPE_STYLES,
  resolveCanonicalLeaveType,
} from './leaveTypeStyles';

export type PaySnapCycleType = 'monthly' | 'semi_monthly';
export type PaySnapLateDeductionMode =
  | 'none'
  | 'per_minute'
  | 'tiered'
  | 'lose_diligence'
  | 'both';
export type PaySnapPayType = 'monthly' | 'daily' | 'hourly';
export type PaySnapRunStatus = 'draft' | 'locked' | 'paid';
export type PaySnapOtRateBasis = 'hourly_from_base' | 'fixed_hourly';

export interface PaySnapLateTier {
  minMinutes: number;
  maxMinutes: number | null; // null = มากกว่า minMinutes ทั้งหมด
  amount: number;
  unit: 'per_time' | 'per_minute';
}

export interface PaySnapLeavePayRule {
  paid: boolean;
  payPercent: number; // 0..100
  cancelDiligence: boolean;
}

export interface PaySnapRule {
  id?: string;
  branch: string;
  cycleType: PaySnapCycleType;
  cutoffDay: number; // 1..28 หรือ 31 = สิ้นเดือน
  payDay: number; // 1..28 หรือ 31 = สิ้นเดือน
  workingDaysPerMonth: number;
  hoursPerDay: number;
  lateDeductionMode: PaySnapLateDeductionMode;
  lateGraceMinutes: number; // 0 = ใช้ graceMinutes จากกะงาน Hello, Crenn
  latePerMinuteRate: number; // 0 = คำนวณอัตโนมัติจาก (ฐานเงินเดือน/วันทำงาน/ชม./60)
  lateTiers: PaySnapLateTier[];
  lateCancelDiligenceMinutes: number; // 0 = ไม่ใช้
  lateCancelDiligenceCount: number; // 0 = ไม่ใช้
  absentDeductionEnabled: boolean;
  absentMultiplier: number; // 1 = หัก 1 เท่าของค่าแรงวันนั้น
  absentCancelDiligence: boolean;
  leavePayRules: Record<CanonicalLeaveType, PaySnapLeavePayRule>;
  ssoEnabled: boolean;
  ssoRatePct: number;
  ssoMaxAmount: number;
  ssoMinWage: number;
  otEnabled: boolean;
  otRateBasis: PaySnapOtRateBasis;
  otFixedHourlyRate: number;
  defaultOtMultipliers: Record<string, number>;
  updatedBy?: string;
  updatedAt?: string;
}

export type PaySnapAllowanceCalcMode = 'monthly' | 'daily';

export interface PaySnapAllowanceItem {
  id: string;
  label: string;
  amount: number; // รายเดือน (฿/เดือน) — กรณี 'daily' จะซิงค์เป็น dailyAmount × วันฐาน/เดือน เพื่อแสดงยอดประมาณรายเดือน
  dailyAmount?: number; // รายวัน (฿/วัน) — คูณกับวันมาทำงานจริงตอนคำนวณรอบจ่ายเงินเดือน
  calcMode?: PaySnapAllowanceCalcMode; // 'monthly' (เหมาจ่ายรายเดือน) | 'daily' (คิดตามวันมาทำงานจริง)
  detail?: string;
}

export type PaySnapWorkHoursMode = 'uniform' | 'weekly';
export type PaySnapWeekdayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';
export type PaySnapWeekdayHours = Record<PaySnapWeekdayKey, number>;

export const WEEKDAY_META: Array<{ key: PaySnapWeekdayKey; shortTh: string; fullTh: string }> = [
  { key: 'mon', shortTh: 'จ.', fullTh: 'จันทร์' },
  { key: 'tue', shortTh: 'อ.', fullTh: 'อังคาร' },
  { key: 'wed', shortTh: 'พ.', fullTh: 'พุธ' },
  { key: 'thu', shortTh: 'พฤ.', fullTh: 'พฤหัสบดี' },
  { key: 'fri', shortTh: 'ศ.', fullTh: 'ศุกร์' },
  { key: 'sat', shortTh: 'ส.', fullTh: 'เสาร์' },
  { key: 'sun', shortTh: 'อา.', fullTh: 'อาทิตย์' },
];

export const DEFAULT_WEEKLY_HOURS: PaySnapWeekdayHours = {
  mon: 8,
  tue: 8,
  wed: 8,
  thu: 8,
  fri: 8,
  sat: 5,
  sun: 0,
};

export interface PaySnapMonthlyWorkPlan {
  weekdayDays: number; // เช่น 22 วัน/เดือน (จ.–ศ.)
  weekdayHours: number; // เช่น 8 ชม./วัน (ไม่รวมพัก)
  satDays: number; // เช่น 4 วัน/เดือน (เสาร์)
  satHours: number; // เช่น 5 ชม./วัน (ไม่รวมพัก)
  sunDays: number; // เช่น 0 วัน/เดือน (อาทิตย์)
  sunHours: number; // เช่น 0 ชม./วัน (ไม่รวมพัก)
  daysOff: PaySnapWeekdayKey[]; // วันหยุดประจำ เช่น ['sun']
}

export const DEFAULT_MONTHLY_WORK_PLAN: PaySnapMonthlyWorkPlan = {
  weekdayDays: 22,
  weekdayHours: 8,
  satDays: 4,
  satHours: 5,
  sunDays: 0,
  sunHours: 0,
  daysOff: ['sun'],
};

export interface PaySnapEmployeeProfile {
  id?: string;
  branch: string;
  userId?: string;
  userName: string;
  payType: PaySnapPayType;
  baseSalary: number;
  workingDaysPerMonth?: number | null; // null/undefined = ใช้ค่าจากกฎสาขา
  workHoursMode?: PaySnapWorkHoursMode; // 'uniform' | 'weekly'
  weeklyScheduleHours?: PaySnapWeekdayHours | null; // ชม.ทำงานปกติรายวัน (ไม่รวมพัก)
  monthlyWorkPlan?: PaySnapMonthlyWorkPlan | null; // แผนวันทำงาน/เดือน (จ.–ศ., ส., อา., วันหยุด)
  monthlyBaseHours?: number | null; // ฐานชม.ปกติ/เดือน (null = คำนวณอัตโนมัติ)
  positionAllowance: number;
  diligenceBonus: number;
  lunchAllowance: number; // ค่าช่วยอาหารกลางวันต่อวัน (฿/วัน) — คูณกับวันมาทำงานจริงตอนคำนวณรอบจ่ายเงินเดือน
  otherAllowance: number; // ผลรวมของ otherAllowanceItems (ซิงค์อัตโนมัติ)
  otherAllowanceItems: PaySnapAllowanceItem[];
  ssoEnabled: boolean;
  ssoCustomAmount: number | null;
  taxWithholding: number;
  bankName: string;
  bankAccount: string;
  isActive: boolean;
  notes: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const normalizeWeeklyScheduleHours = (
  raw: any,
  fallback: PaySnapWeekdayHours = DEFAULT_WEEKLY_HOURS
): PaySnapWeekdayHours => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {} as PaySnapWeekdayHours;
  for (const { key } of WEEKDAY_META) {
    const val = Number(src[key]);
    out[key] = Number.isFinite(val) ? safeRound2(Math.min(24, Math.max(0, val))) : fallback[key];
  }
  return out;
};

export const getWeekdayKeyFromDate = (d: Date): PaySnapWeekdayKey => {
  const map: PaySnapWeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[d.getDay()] || 'mon';
};

export const getWeeklyTotalHours = (
  schedule?: Partial<PaySnapWeekdayHours> | null
): number => {
  if (!schedule) return 0;
  return safeRound2(
    WEEKDAY_META.reduce((sum, { key }) => sum + Math.max(0, Number(schedule[key]) || 0), 0)
  );
};

export const getWeeklyWorkingDaysCount = (
  schedule?: Partial<PaySnapWeekdayHours> | null
): number => {
  if (!schedule) return 0;
  return WEEKDAY_META.filter(({ key }) => (Number(schedule[key]) || 0) > 0).length;
};

const VALID_WEEKDAY_KEYS = new Set<PaySnapWeekdayKey>([
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);
const MON_TO_FRI_KEYS: PaySnapWeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export const normalizeMonthlyWorkPlan = (
  raw: any,
  fallbackSchedule?: PaySnapWeekdayHours | null
): PaySnapMonthlyWorkPlan => {
  if (raw && typeof raw === 'object') {
    const clampDays = (v: any, def: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? safeRound2(Math.min(31, Math.max(0, n))) : def;
    };
    const clampHrs = (v: any, def: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? safeRound2(Math.min(24, Math.max(0, n))) : def;
    };
    const rawDaysOff = Array.isArray(raw.daysOff) ? raw.daysOff : [];
    const daysOff = Array.from(
      new Set<PaySnapWeekdayKey>(
        rawDaysOff.filter((k: any): k is PaySnapWeekdayKey => VALID_WEEKDAY_KEYS.has(k))
      )
    );
    return {
      weekdayDays: clampDays(raw.weekdayDays, DEFAULT_MONTHLY_WORK_PLAN.weekdayDays),
      weekdayHours: clampHrs(raw.weekdayHours, DEFAULT_MONTHLY_WORK_PLAN.weekdayHours),
      satDays: clampDays(raw.satDays, DEFAULT_MONTHLY_WORK_PLAN.satDays),
      satHours: clampHrs(raw.satHours, DEFAULT_MONTHLY_WORK_PLAN.satHours),
      sunDays: clampDays(raw.sunDays, DEFAULT_MONTHLY_WORK_PLAN.sunDays),
      sunHours: clampHrs(raw.sunHours, DEFAULT_MONTHLY_WORK_PLAN.sunHours),
      daysOff,
    };
  }

  if (fallbackSchedule) {
    const sched = normalizeWeeklyScheduleHours(fallbackSchedule);
    const activeWeekdays = MON_TO_FRI_KEYS.filter((k) => sched[k] > 0);
    const avgWeekdayHrs =
      activeWeekdays.length > 0
        ? safeRound2(
            activeWeekdays.reduce((sum, k) => sum + sched[k], 0) / activeWeekdays.length
          )
        : 0;
    const daysOff = WEEKDAY_META.filter(({ key }) => sched[key] <= 0).map(({ key }) => key);
    return {
      weekdayDays: safeRound2((activeWeekdays.length / 5) * 22),
      weekdayHours: avgWeekdayHrs || DEFAULT_MONTHLY_WORK_PLAN.weekdayHours,
      satDays: sched.sat > 0 ? 4 : 0,
      satHours: sched.sat > 0 ? sched.sat : 0,
      sunDays: sched.sun > 0 ? 4 : 0,
      sunHours: sched.sun > 0 ? sched.sun : 0,
      daysOff,
    };
  }

  return { ...DEFAULT_MONTHLY_WORK_PLAN, daysOff: [...DEFAULT_MONTHLY_WORK_PLAN.daysOff] };
};

export const getPlanTotalDays = (plan: PaySnapMonthlyWorkPlan): number =>
  safeRound2(
    Math.max(0, Number(plan.weekdayDays) || 0) +
      Math.max(0, Number(plan.satDays) || 0) +
      Math.max(0, Number(plan.sunDays) || 0)
  );

export const getPlanTotalHours = (plan: PaySnapMonthlyWorkPlan): number =>
  safeRound2(
    Math.max(0, Number(plan.weekdayDays) || 0) * Math.max(0, Number(plan.weekdayHours) || 0) +
      Math.max(0, Number(plan.satDays) || 0) * Math.max(0, Number(plan.satHours) || 0) +
      Math.max(0, Number(plan.sunDays) || 0) * Math.max(0, Number(plan.sunHours) || 0)
  );

export const planToWeeklyScheduleHours = (
  plan: PaySnapMonthlyWorkPlan
): PaySnapWeekdayHours => {
  const offSet = new Set(plan.daysOff || []);
  const weekdayActive = plan.weekdayDays > 0 && plan.weekdayHours > 0;
  const satActive = plan.satDays > 0 && plan.satHours > 0 && !offSet.has('sat');
  const sunActive = plan.sunDays > 0 && plan.sunHours > 0 && !offSet.has('sun');

  return {
    mon: !offSet.has('mon') && weekdayActive ? safeRound2(plan.weekdayHours) : 0,
    tue: !offSet.has('tue') && weekdayActive ? safeRound2(plan.weekdayHours) : 0,
    wed: !offSet.has('wed') && weekdayActive ? safeRound2(plan.weekdayHours) : 0,
    thu: !offSet.has('thu') && weekdayActive ? safeRound2(plan.weekdayHours) : 0,
    fri: !offSet.has('fri') && weekdayActive ? safeRound2(plan.weekdayHours) : 0,
    sat: satActive ? safeRound2(plan.satHours) : 0,
    sun: sunActive ? safeRound2(plan.sunHours) : 0,
  };
};

export const getPlanEffectiveDaysOff = (plan: PaySnapMonthlyWorkPlan): PaySnapWeekdayKey[] => {
  const off = new Set<PaySnapWeekdayKey>(plan.daysOff || []);
  if (plan.weekdayDays <= 0 || plan.weekdayHours <= 0) {
    MON_TO_FRI_KEYS.forEach((k) => off.add(k));
  }
  if (plan.satDays <= 0 || plan.satHours <= 0) off.add('sat');
  if (plan.sunDays <= 0 || plan.sunHours <= 0) off.add('sun');
  return WEEKDAY_META.map((m) => m.key).filter((k) => off.has(k));
};

export const getEffectiveMonthlyBaseHours = (
  profile: Pick<
    PaySnapEmployeeProfile,
    | 'workingDaysPerMonth'
    | 'workHoursMode'
    | 'weeklyScheduleHours'
    | 'monthlyWorkPlan'
    | 'monthlyBaseHours'
  > | null | undefined,
  defaultWorkDays: number,
  defaultHoursPerDay: number
): number => {
  if (profile?.monthlyBaseHours && Number(profile.monthlyBaseHours) > 0) {
    return safeRound2(Number(profile.monthlyBaseHours));
  }
  const effDays =
    profile?.workingDaysPerMonth && Number(profile.workingDaysPerMonth) > 0
      ? Number(profile.workingDaysPerMonth)
      : defaultWorkDays > 0
        ? defaultWorkDays
        : 30;
  const effHours = defaultHoursPerDay > 0 ? defaultHoursPerDay : 8;
  if (profile?.workHoursMode === 'weekly') {
    if (profile.monthlyWorkPlan) {
      const planHours = getPlanTotalHours(profile.monthlyWorkPlan);
      if (planHours > 0) return planHours;
    }
    const weeklyTotal = getWeeklyTotalHours(profile.weeklyScheduleHours);
    if (weeklyTotal > 0) {
      return safeRound2((weeklyTotal * 52) / 12);
    }
  }
  return safeRound2(effDays * effHours);
};

export const getEmployeeHourlyRate = (
  profile: Pick<
    PaySnapEmployeeProfile,
    | 'payType'
    | 'baseSalary'
    | 'workingDaysPerMonth'
    | 'workHoursMode'
    | 'weeklyScheduleHours'
    | 'monthlyWorkPlan'
    | 'monthlyBaseHours'
  > | null | undefined,
  defaultWorkDays: number,
  defaultHoursPerDay: number
): number => {
  const baseSalary = Math.max(0, Number(profile?.baseSalary) || 0);
  const payType: PaySnapPayType = profile?.payType || 'monthly';
  const effHours = defaultHoursPerDay > 0 ? defaultHoursPerDay : 8;

  if (payType === 'hourly') return baseSalary;
  if (payType === 'daily') return baseSalary / effHours;

  const isWeeklyOrCustomHours =
    profile?.workHoursMode === 'weekly' ||
    Boolean(profile?.monthlyBaseHours && Number(profile.monthlyBaseHours) > 0);
  if (isWeeklyOrCustomHours) {
    const monthlyHours = getEffectiveMonthlyBaseHours(profile, defaultWorkDays, effHours);
    return monthlyHours > 0 ? baseSalary / monthlyHours : 0;
  }

  const effDays =
    profile?.workingDaysPerMonth && Number(profile.workingDaysPerMonth) > 0
      ? Number(profile.workingDaysPerMonth)
      : defaultWorkDays > 0
        ? defaultWorkDays
        : 30;
  return effDays > 0 && effHours > 0 ? baseSalary / effDays / effHours : 0;
};

export const getEmployeeDayHours = (
  profile: Pick<PaySnapEmployeeProfile, 'workHoursMode' | 'weeklyScheduleHours'> | null | undefined,
  defaultHoursPerDay: number,
  dateObj: Date
): number => {
  if (profile?.workHoursMode === 'weekly' && profile.weeklyScheduleHours) {
    const sched = normalizeWeeklyScheduleHours(profile.weeklyScheduleHours);
    return Math.max(0, Number(sched[getWeekdayKeyFromDate(dateObj)]) || 0);
  }
  return defaultHoursPerDay > 0 ? defaultHoursPerDay : 8;
};

export const getGroupedDailyRates = (
  schedule: PaySnapWeekdayHours,
  hourlyRate: number
): Array<{ hours: number; dayLabels: string; dailyRate: number }> => {
  const groups = new Map<number, number[]>();
  WEEKDAY_META.forEach(({ key }, idx) => {
    const h = safeRound2(Math.max(0, Number(schedule[key]) || 0));
    if (h <= 0) return;
    const arr = groups.get(h) || [];
    arr.push(idx);
    groups.set(h, arr);
  });

  const formatIndices = (indices: number[]) => {
    const parts: string[] = [];
    let start = indices[0];
    let prev = indices[0];
    for (let i = 1; i <= indices.length; i++) {
      const cur = indices[i];
      if (cur === prev + 1) {
        prev = cur;
      } else {
        if (start === prev) parts.push(WEEKDAY_META[start].shortTh);
        else if (prev === start + 1)
          parts.push(`${WEEKDAY_META[start].shortTh}, ${WEEKDAY_META[prev].shortTh}`);
        else parts.push(`${WEEKDAY_META[start].shortTh}–${WEEKDAY_META[prev].shortTh}`);
        start = cur;
        prev = cur;
      }
    }
    return parts.join(', ');
  };

  return Array.from(groups.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([hours, indices]) => ({
      hours,
      dayLabels: formatIndices(indices),
      dailyRate: safeRound2(hours * hourlyRate),
    }));
};

export const extractWeeklyHoursFromGeofence = (
  config: BranchGeofenceConfig | null | undefined,
  userName: string
): PaySnapWeekdayHours => {
  const out = { ...DEFAULT_WEEKLY_HOURS };
  if (!config) return out;
  // Fixed reference week: Mon 2026-12-07 .. Sun 2026-12-13
  WEEKDAY_META.forEach(({ key }, idx) => {
    const d = new Date(2026, 11, 7 + idx, 12, 0, 0, 0);
    const shift = resolveEmployeeShift(config, userName, d);
    if (shift.isDayOff || shift.ignored) {
      out[key] = 0;
    } else {
      const workMins = Number(shift.workMinutes) || 0;
      out[key] = workMins > 0 ? safeRound2(workMins / 60) : 0;
    }
  });
  return out;
};

export const normalizeOtherAllowanceItems = (
  raw: any,
  legacyAmount = 0
): PaySnapAllowanceItem[] => {
  if (Array.isArray(raw) && raw.length > 0) {
    return raw
      .filter((item) => item && typeof item === 'object')
      .map((item, idx) => {
        const calcMode: PaySnapAllowanceCalcMode =
          item.calcMode === 'daily' ? 'daily' : 'monthly';
        const dailyAmt = Math.max(0, Number(item.dailyAmount) || 0);
        const monthlyAmt = Math.max(0, Number(item.amount) || 0);
        return {
          id: String(item.id || `oth_${idx + 1}`),
          label: String(item.label || ''),
          amount: monthlyAmt,
          dailyAmount: calcMode === 'daily' ? dailyAmt : item.dailyAmount !== undefined ? dailyAmt : undefined,
          calcMode,
          detail: item.detail ? String(item.detail) : '',
        };
      });
  }
  const legacy = Math.max(0, Number(legacyAmount) || 0);
  if (legacy > 0) {
    return [
      {
        id: 'legacy_other_1',
        label: 'ค่าอื่นๆ (ข้อมูลเดิม)',
        amount: legacy,
        calcMode: 'monthly',
        detail: '',
      },
    ];
  }
  return [];
};

export const getAllowanceItemMonthlyEstimate = (
  item: PaySnapAllowanceItem,
  effectiveWorkDays?: number
): number => {
  if (item.calcMode === 'daily') {
    const daily = Math.max(0, Number(item.dailyAmount) || 0);
    if (effectiveWorkDays !== undefined && effectiveWorkDays > 0) {
      return safeRound2(daily * effectiveWorkDays);
    }
    return safeRound2(Math.max(0, Number(item.amount) || 0));
  }
  return safeRound2(Math.max(0, Number(item.amount) || 0));
};

export const getAllowanceItemDailyRate = (
  item: PaySnapAllowanceItem,
  effectiveWorkDays: number
): number => {
  if (item.calcMode === 'daily') {
    return safeRound2(Math.max(0, Number(item.dailyAmount) || 0));
  }
  const monthly = Math.max(0, Number(item.amount) || 0);
  return effectiveWorkDays > 0 ? safeRound2(monthly / effectiveWorkDays) : 0;
};

export const sumOtherAllowanceItems = (
  items?: PaySnapAllowanceItem[] | null,
  fallbackTotal = 0,
  effectiveWorkDays?: number
): number => {
  if (Array.isArray(items) && items.length > 0) {
    return safeRound2(
      items.reduce(
        (sum, it) => sum + getAllowanceItemMonthlyEstimate(it, effectiveWorkDays),
        0
      )
    );
  }
  return safeRound2(Math.max(0, Number(fallbackTotal) || 0));
};

export const computeOtherAllowanceForPayroll = (
  items?: PaySnapAllowanceItem[] | null,
  fallbackTotal = 0,
  workedDays = 0
): {
  total: number;
  monthlyFixedTotal: number;
  dailyTotal: number;
  dailyRateSum: number;
  hasDailyItems: boolean;
} => {
  if (!Array.isArray(items) || items.length === 0) {
    const fallback = safeRound2(Math.max(0, Number(fallbackTotal) || 0));
    return {
      total: fallback,
      monthlyFixedTotal: fallback,
      dailyTotal: 0,
      dailyRateSum: 0,
      hasDailyItems: false,
    };
  }
  let monthlyFixedTotal = 0;
  let dailyRateSum = 0;
  let hasDailyItems = false;
  for (const it of items) {
    if (!it) continue;
    if (it.calcMode === 'daily') {
      const rate = Math.max(0, Number(it.dailyAmount) || 0);
      dailyRateSum += rate;
      if (rate > 0 || (it.label || '').trim() !== '') {
        hasDailyItems = true;
      }
    } else {
      monthlyFixedTotal += Math.max(0, Number(it.amount) || 0);
    }
  }
  const dailyTotal = safeRound2(dailyRateSum * Math.max(0, workedDays));
  monthlyFixedTotal = safeRound2(monthlyFixedTotal);
  return {
    total: safeRound2(monthlyFixedTotal + dailyTotal),
    monthlyFixedTotal,
    dailyTotal,
    dailyRateSum: safeRound2(dailyRateSum),
    hasDailyItems,
  };
};

export interface PaySnapEmployeeDirectoryRow {
  id?: string;
  name: string;
  role: string;
  branch: string;
  employmentStatus?: string;
  startDate?: string;
  birthDate?: string;
}

export type PaySnapDayKind =
  | 'worked'
  | 'late'
  | 'missing_checkout'
  | 'absent'
  | 'paid_leave'
  | 'unpaid_leave'
  | 'day_off'
  | 'holiday_worked'
  | 'future'
  | 'before_start';

export interface PaySnapDailyDetail {
  date: string; // YYYY-MM-DD
  kind: PaySnapDayKind;
  shiftName?: string;
  normalHours?: number; // ชั่วโมงการทำงานปกติของวันนั้น (ไม่รวมพัก)
  checkInTime?: string;
  checkOutTime?: string;
  workedMinutes: number;
  lateMinutes: number;
  otMinutes: number;
  otBreakdown?: OtBreakdownMap;
  leaveType?: CanonicalLeaveType;
  leaveLabel?: string;
  note?: string;
}

export interface PaySnapItem {
  id: string;
  runId: string;
  branch: string;
  userName: string;
  userRole: string;
  employmentStatus: string;
  payType: PaySnapPayType;
  baseRate: number;
  scheduledDays: number;
  workedDays: number;
  workedHours: number;
  absentDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  lateCount: number;
  lateMinutes: number;
  missingCheckoutCount: number;
  otMinutesTotal: number;
  otBreakdown: OtBreakdownMap;
  basePayAmount: number;
  otPayAmount: number;
  allowanceAmount: number;
  diligenceBonusAmount: number;
  diligenceLostReason?: string;
  manualAddition: number;
  manualAdditionNote?: string;
  lateDeduction: number;
  absentDeduction: number;
  unpaidLeaveDeduction: number;
  ssoDeduction: number;
  taxDeduction: number;
  manualDeduction: number;
  manualDeductionNote?: string;
  grossPay: number;
  totalDeductions: number;
  netPay: number;
  dailyDetails: PaySnapDailyDetail[];
  snapshotAt?: string;
}

export interface PaySnapRun {
  id: string;
  branch: string;
  periodKey: string;
  periodLabel: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  payDate?: string; // YYYY-MM-DD
  status: PaySnapRunStatus;
  totalEmployees: number;
  totalGross: number;
  totalDeductions: number;
  totalNet: number;
  rulesSnapshot?: Partial<PaySnapRule>;
  summaryMeta?: Record<string, any>;
  createdBy?: string;
  createdAt?: string;
  lockedBy?: string;
  lockedAt?: string;
  paidBy?: string;
  paidAt?: string;
  updatedAt?: string;
}

export interface PaySnapPreCheckIssue {
  id: string;
  severity: 'warning' | 'info' | 'critical';
  category:
    | 'missing_checkout'
    | 'pending_leave'
    | 'pending_correction'
    | 'pending_swap'
    | 'missing_salary'
    | 'ignored_shift';
  title: string;
  detail: string;
  userName?: string;
  date?: string;
}

export interface PaySnapPeriodOption {
  periodKey: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  payDate: string;
}

export interface PaySnapLiveBundle {
  employees: PaySnapEmployeeDirectoryRow[];
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  leaveRequests: Array<{
    id: string;
    userName: string;
    leaveType: string;
    leaveTypeName: string;
    fromDate: string;
    toDate: string;
    totalDays: number;
    status: string;
    description?: string;
  }>;
  pendingCorrections: Array<{
    id: string;
    userName: string;
    targetDate: string;
    type: string;
    status: string;
  }>;
  pendingSwaps: Array<{
    id: string;
    requesterName: string;
    targetName?: string;
    requesterDate: string;
    status: string;
  }>;
  dbConnected: boolean;
}

// =========================================================================
// Defaults & Helpers
// =========================================================================

export const DEFAULT_LEAVE_PAY_RULES: Record<CanonicalLeaveType, PaySnapLeavePayRule> = {
  vacation: { paid: true, payPercent: 100, cancelDiligence: false },
  sick: { paid: true, payPercent: 100, cancelDiligence: false },
  personal: { paid: false, payPercent: 0, cancelDiligence: true },
  birthday: { paid: true, payPercent: 100, cancelDiligence: false },
  maternity: { paid: true, payPercent: 100, cancelDiligence: false },
  other: { paid: false, payPercent: 0, cancelDiligence: false },
};

export const DEFAULT_LATE_TIERS: PaySnapLateTier[] = [
  { minMinutes: 1, maxMinutes: 15, amount: 0, unit: 'per_time' },
  { minMinutes: 16, maxMinutes: 30, amount: 50, unit: 'per_time' },
  { minMinutes: 31, maxMinutes: 60, amount: 100, unit: 'per_time' },
  { minMinutes: 61, maxMinutes: null, amount: 200, unit: 'per_time' },
];

export const createDefaultPaySnapRule = (branch: string): PaySnapRule => ({
  branch,
  cycleType: 'monthly',
  cutoffDay: 25,
  payDay: 30,
  workingDaysPerMonth: 30,
  hoursPerDay: 8,
  lateDeductionMode: 'per_minute',
  lateGraceMinutes: 0,
  latePerMinuteRate: 0,
  lateTiers: DEFAULT_LATE_TIERS.map((t) => ({ ...t })),
  lateCancelDiligenceMinutes: 0,
  lateCancelDiligenceCount: 3,
  absentDeductionEnabled: true,
  absentMultiplier: 1,
  absentCancelDiligence: true,
  leavePayRules: Object.fromEntries(
    LEAVE_TYPE_ORDER.map((k) => [k, { ...DEFAULT_LEAVE_PAY_RULES[k] }])
  ) as Record<CanonicalLeaveType, PaySnapLeavePayRule>,
  ssoEnabled: true,
  ssoRatePct: 5,
  ssoMaxAmount: 750,
  ssoMinWage: 1650,
  otEnabled: true,
  otRateBasis: 'hourly_from_base',
  otFixedHourlyRate: 0,
  defaultOtMultipliers: { '1': 1, '1.5': 1.5, '2': 2, '3': 3 },
});

export const safeRound2 = (n: number): number =>
  Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;

export const formatTHB = (val?: number | null, showDecimals = true): string => {
  const num = Number.isFinite(Number(val)) ? Number(val) : 0;
  return num.toLocaleString('th-TH', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  });
};

export const toYMD = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const parseYMD = (ymd: string): Date => {
  const [y, m, d] = (ymd || '').slice(0, 10).split('-').map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1, 12, 0, 0, 0);
};

const TH_MONTH_SHORT = [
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

export const formatThaiShortDate = (ymd: string): string => {
  if (!ymd) return '-';
  const d = parseYMD(ymd);
  const buddhistYear = d.getFullYear() + 543;
  return `${d.getDate()} ${TH_MONTH_SHORT[d.getMonth()]} ${buddhistYear}`;
};

const lastDayOfMonth = (year: number, monthIndex0: number): number =>
  new Date(year, monthIndex0 + 1, 0).getDate();

const clampDay = (year: number, monthIndex0: number, day: number): number => {
  if (day >= 29) return lastDayOfMonth(year, monthIndex0);
  return Math.min(Math.max(1, day), lastDayOfMonth(year, monthIndex0));
};

/**
 * Generates recent selectable payroll periods driven by branch cutoff cycle rules.
 */
export const generatePaySnapPeriods = (
  rule: Pick<PaySnapRule, 'cycleType' | 'cutoffDay' | 'payDay'>,
  monthsBack = 8,
  monthsForward = 1
): PaySnapPeriodOption[] => {
  const now = new Date();
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();
  const results: PaySnapPeriodOption[] = [];

  for (let offset = monthsForward; offset >= -monthsBack; offset--) {
    const ref = new Date(baseYear, baseMonth + offset, 1);
    const y = ref.getFullYear();
    const m = ref.getMonth();
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`;

    if (rule.cycleType === 'semi_monthly') {
      const endH2 = lastDayOfMonth(y, m);
      const startH2 = `${ym}-16`;
      const endH2Str = `${ym}-${String(endH2).padStart(2, '0')}`;
      const payH2Day = clampDay(y, m, rule.payDay >= 28 ? 31 : Math.max(16, rule.payDay));
      results.push({
        periodKey: `${ym}-H2`,
        periodLabel: `ครึ่งหลัง ${TH_MONTH_SHORT[m]} ${y + 543} (16–${endH2})`,
        periodStart: startH2,
        periodEnd: endH2Str,
        payDate: `${ym}-${String(payH2Day).padStart(2, '0')}`,
      });

      const startH1 = `${ym}-01`;
      const endH1Str = `${ym}-15`;
      results.push({
        periodKey: `${ym}-H1`,
        periodLabel: `ครึ่งแรก ${TH_MONTH_SHORT[m]} ${y + 543} (1–15)`,
        periodStart: startH1,
        periodEnd: endH1Str,
        payDate: `${ym}-20`,
      });
    } else {
      const cutoff = rule.cutoffDay >= 29 ? 31 : Math.min(Math.max(1, rule.cutoffDay), 28);
      let startDate: Date;
      let endDate: Date;

      if (cutoff >= 29) {
        startDate = new Date(y, m, 1);
        endDate = new Date(y, m, lastDayOfMonth(y, m));
      } else {
        const prevRef = new Date(y, m - 1, 1);
        const startDay = cutoff + 1;
        const clampedPrevStart = Math.min(
          startDay,
          lastDayOfMonth(prevRef.getFullYear(), prevRef.getMonth())
        );
        startDate = new Date(prevRef.getFullYear(), prevRef.getMonth(), clampedPrevStart);
        endDate = new Date(y, m, clampDay(y, m, cutoff));
      }

      const startStr = toYMD(startDate);
      const endStr = toYMD(endDate);
      const payDayNum = clampDay(y, m, rule.payDay);
      const payDateStr = `${ym}-${String(payDayNum).padStart(2, '0')}`;

      results.push({
        periodKey: ym,
        periodLabel: `${TH_MONTH_SHORT[m]} ${y + 543} (${formatThaiShortDate(startStr).replace(
          ` ${y + 543}`,
          ''
        )} – ${formatThaiShortDate(endStr)})`,
        periodStart: startStr,
        periodEnd: endStr,
        payDate: payDateStr,
      });
    }
  }

  return results;
};

export const listDatesBetween = (startYMD: string, endYMD: string): string[] => {
  const out: string[] = [];
  const cur = parseYMD(startYMD);
  const end = parseYMD(endYMD);
  let safety = 0;
  while (cur <= end && safety < 65) {
    out.push(toYMD(cur));
    cur.setDate(cur.getDate() + 1);
    safety++;
  }
  return out;
};

const parseHHMMToMinutes = (hhmm?: string): number | null => {
  if (!hhmm || !/^\d{1,2}:\d{2}/.test(hhmm)) return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
};

const isMissingTableError = (err: any): boolean => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('Could not find the table')
  );
};

// =========================================================================
// localStorage Fallback Keys
// =========================================================================
const lsRuleKey = (branch: string) => `paysnap-rules-${branch}`;
const lsProfilesKey = (branch: string) => `paysnap-profiles-${branch}`;
const lsRunsKey = (branch: string) => `paysnap-runs-${branch}`;
const lsItemsKey = (branch: string, runId: string) => `paysnap-items-${branch}-${runId}`;

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: any) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn('PaySnap localStorage write error:', e);
  }
};

// =========================================================================
// Row Mappers (DB snake_case <-> TS camelCase)
// =========================================================================

const normalizeLeavePayRules = (raw: any): Record<CanonicalLeaveType, PaySnapLeavePayRule> => {
  const src = raw && typeof raw === 'object' ? raw : {};
  const result = {} as Record<CanonicalLeaveType, PaySnapLeavePayRule>;
  for (const key of LEAVE_TYPE_ORDER) {
    const def = DEFAULT_LEAVE_PAY_RULES[key];
    const item = src[key] && typeof src[key] === 'object' ? src[key] : {};
    result[key] = {
      paid: typeof item.paid === 'boolean' ? item.paid : def.paid,
      payPercent: Number.isFinite(Number(item.payPercent))
        ? Math.min(100, Math.max(0, Number(item.payPercent)))
        : def.payPercent,
      cancelDiligence:
        typeof item.cancelDiligence === 'boolean'
          ? item.cancelDiligence
          : def.cancelDiligence,
    };
  }
  return result;
};

const rowToRule = (row: any, branch: string): PaySnapRule => {
  const def = createDefaultPaySnapRule(branch);
  if (!row) return def;
  return {
    id: row.id,
    branch: row.branch || branch,
    cycleType: row.cycle_type === 'semi_monthly' ? 'semi_monthly' : 'monthly',
    cutoffDay: Number.isFinite(Number(row.cutoff_day)) ? Number(row.cutoff_day) : def.cutoffDay,
    payDay: Number.isFinite(Number(row.pay_day)) ? Number(row.pay_day) : def.payDay,
    workingDaysPerMonth:
      Number(row.working_days_per_month) > 0
        ? Number(row.working_days_per_month)
        : def.workingDaysPerMonth,
    hoursPerDay: Number(row.hours_per_day) > 0 ? Number(row.hours_per_day) : def.hoursPerDay,
    lateDeductionMode: ['none', 'per_minute', 'tiered', 'lose_diligence', 'both'].includes(
      row.late_deduction_mode
    )
      ? row.late_deduction_mode
      : def.lateDeductionMode,
    lateGraceMinutes: Math.max(0, Number(row.late_grace_minutes) || 0),
    latePerMinuteRate: Math.max(0, Number(row.late_per_minute_rate) || 0),
    lateTiers:
      Array.isArray(row.late_tiers) && row.late_tiers.length > 0
        ? row.late_tiers.map((t: any) => ({
            minMinutes: Math.max(0, Number(t.minMinutes) || 0),
            maxMinutes:
              t.maxMinutes === null || t.maxMinutes === undefined || t.maxMinutes === ''
                ? null
                : Math.max(0, Number(t.maxMinutes)),
            amount: Math.max(0, Number(t.amount) || 0),
            unit: t.unit === 'per_minute' ? 'per_minute' : 'per_time',
          }))
        : def.lateTiers,
    lateCancelDiligenceMinutes: Math.max(0, Number(row.late_cancel_diligence_minutes) || 0),
    lateCancelDiligenceCount: Math.max(0, Number(row.late_cancel_diligence_count) || 0),
    absentDeductionEnabled:
      typeof row.absent_deduction_enabled === 'boolean'
        ? row.absent_deduction_enabled
        : def.absentDeductionEnabled,
    absentMultiplier: Number(row.absent_multiplier) > 0 ? Number(row.absent_multiplier) : 1,
    absentCancelDiligence:
      typeof row.absent_cancel_diligence === 'boolean'
        ? row.absent_cancel_diligence
        : def.absentCancelDiligence,
    leavePayRules: normalizeLeavePayRules(row.leave_pay_rules),
    ssoEnabled: typeof row.sso_enabled === 'boolean' ? row.sso_enabled : def.ssoEnabled,
    ssoRatePct: Number.isFinite(Number(row.sso_rate_pct))
      ? Math.max(0, Number(row.sso_rate_pct))
      : def.ssoRatePct,
    ssoMaxAmount: Number.isFinite(Number(row.sso_max_amount))
      ? Math.max(0, Number(row.sso_max_amount))
      : def.ssoMaxAmount,
    ssoMinWage: Number.isFinite(Number(row.sso_min_wage))
      ? Math.max(0, Number(row.sso_min_wage))
      : def.ssoMinWage,
    otEnabled: typeof row.ot_enabled === 'boolean' ? row.ot_enabled : def.otEnabled,
    otRateBasis:
      row.ot_rate_basis === 'fixed_hourly' ? 'fixed_hourly' : 'hourly_from_base',
    otFixedHourlyRate: Math.max(0, Number(row.ot_fixed_hourly_rate) || 0),
    defaultOtMultipliers:
      row.default_ot_multipliers && typeof row.default_ot_multipliers === 'object'
        ? row.default_ot_multipliers
        : def.defaultOtMultipliers,
    updatedBy: row.updated_by,
    updatedAt: row.updated_at,
  };
};

const ruleToRow = (rule: PaySnapRule, updatedBy?: string) => ({
  branch: rule.branch,
  cycle_type: rule.cycleType,
  cutoff_day: Math.min(31, Math.max(1, Math.round(rule.cutoffDay))),
  pay_day: Math.min(31, Math.max(1, Math.round(rule.payDay))),
  working_days_per_month: Math.max(1, Number(rule.workingDaysPerMonth) || 30),
  hours_per_day: Math.max(1, Number(rule.hoursPerDay) || 8),
  late_deduction_mode: rule.lateDeductionMode,
  late_grace_minutes: Math.max(0, Math.round(Number(rule.lateGraceMinutes) || 0)),
  late_per_minute_rate: Math.max(0, Number(rule.latePerMinuteRate) || 0),
  late_tiers: rule.lateTiers || [],
  late_cancel_diligence_minutes: Math.max(
    0,
    Math.round(Number(rule.lateCancelDiligenceMinutes) || 0)
  ),
  late_cancel_diligence_count: Math.max(
    0,
    Math.round(Number(rule.lateCancelDiligenceCount) || 0)
  ),
  absent_deduction_enabled: Boolean(rule.absentDeductionEnabled),
  absent_multiplier: Math.max(0, Number(rule.absentMultiplier) || 1),
  absent_cancel_diligence: Boolean(rule.absentCancelDiligence),
  leave_pay_rules: rule.leavePayRules,
  sso_enabled: Boolean(rule.ssoEnabled),
  sso_rate_pct: Math.max(0, Number(rule.ssoRatePct) || 0),
  sso_max_amount: Math.max(0, Number(rule.ssoMaxAmount) || 0),
  sso_min_wage: Math.max(0, Number(rule.ssoMinWage) || 0),
  ot_enabled: Boolean(rule.otEnabled),
  ot_rate_basis: rule.otRateBasis,
  ot_fixed_hourly_rate: Math.max(0, Number(rule.otFixedHourlyRate) || 0),
  default_ot_multipliers: rule.defaultOtMultipliers,
  updated_by: updatedBy || rule.updatedBy || 'Admin',
  updated_at: new Date().toISOString(),
});

const rowToProfile = (row: any): PaySnapEmployeeProfile => {
  const legacyOther = Math.max(0, Number(row.other_allowance) || 0);
  const items = normalizeOtherAllowanceItems(row.other_allowance_items, legacyOther);
  const otherTotal = items.length > 0 ? sumOtherAllowanceItems(items, legacyOther) : legacyOther;
  const rawWorkDays = row.working_days_per_month;
  const rawMonthlyHours = row.monthly_base_hours;
  const workHoursMode: PaySnapWorkHoursMode =
    row.work_hours_mode === 'weekly' ? 'weekly' : 'uniform';
  const weeklyScheduleHours = row.weekly_schedule_hours
    ? normalizeWeeklyScheduleHours(row.weekly_schedule_hours)
    : null;
  const monthlyWorkPlan = row.monthly_work_plan
    ? normalizeMonthlyWorkPlan(row.monthly_work_plan, weeklyScheduleHours)
    : weeklyScheduleHours && workHoursMode === 'weekly'
      ? normalizeMonthlyWorkPlan(null, weeklyScheduleHours)
      : null;
  return {
    id: row.id,
    branch: row.branch,
    userId: row.user_id || undefined,
    userName: row.user_name,
    payType:
      row.pay_type === 'daily' || row.pay_type === 'hourly' ? row.pay_type : 'monthly',
    baseSalary: Math.max(0, Number(row.base_salary) || 0),
    workingDaysPerMonth:
      rawWorkDays === null || rawWorkDays === undefined || rawWorkDays === ''
        ? null
        : Math.max(1, Number(rawWorkDays) || 30),
    workHoursMode,
    weeklyScheduleHours,
    monthlyWorkPlan,
    monthlyBaseHours:
      rawMonthlyHours === null || rawMonthlyHours === undefined || rawMonthlyHours === ''
        ? null
        : Number(rawMonthlyHours) > 0
          ? safeRound2(Number(rawMonthlyHours))
          : null,
    positionAllowance: Math.max(0, Number(row.position_allowance) || 0),
    diligenceBonus: Math.max(0, Number(row.diligence_bonus) || 0),
    lunchAllowance: Math.max(0, Number(row.lunch_allowance) || 0),
    otherAllowance: otherTotal,
    otherAllowanceItems: items,
    ssoEnabled: typeof row.sso_enabled === 'boolean' ? row.sso_enabled : true,
    ssoCustomAmount:
      row.sso_custom_amount === null || row.sso_custom_amount === undefined
        ? null
        : Math.max(0, Number(row.sso_custom_amount)),
    taxWithholding: Math.max(0, Number(row.tax_withholding) || 0),
    bankName: row.bank_name || '',
    bankAccount: row.bank_account || '',
    isActive: typeof row.is_active === 'boolean' ? row.is_active : true,
    notes: row.notes || '',
    updatedBy: row.updated_by || undefined,
    updatedAt: row.updated_at || undefined,
  };
};

const profileToRow = (p: PaySnapEmployeeProfile, updatedBy?: string) => {
  const effDaysForSave =
    p.workingDaysPerMonth && p.workingDaysPerMonth > 0
      ? Number(p.workingDaysPerMonth)
      : p.workHoursMode === 'weekly' && p.monthlyWorkPlan
        ? getPlanTotalDays(normalizeMonthlyWorkPlan(p.monthlyWorkPlan, p.weeklyScheduleHours || null))
        : 26;
  const cleanItems = Array.isArray(p.otherAllowanceItems)
    ? p.otherAllowanceItems.map((it, idx) => {
        const calcMode: PaySnapAllowanceCalcMode =
          it.calcMode === 'daily' ? 'daily' : 'monthly';
        const dailyAmt = Math.max(0, Number(it.dailyAmount) || 0);
        const monthlyAmt =
          calcMode === 'daily'
            ? safeRound2(dailyAmt * Math.max(1, effDaysForSave))
            : Math.max(0, Number(it.amount) || 0);
        return {
          id: it.id || `oth_${Date.now()}_${idx}`,
          label: (it.label || '').trim(),
          amount: monthlyAmt,
          dailyAmount: calcMode === 'daily' ? dailyAmt : undefined,
          calcMode,
          detail: (it.detail || '').trim(),
        };
      })
    : [];
  const otherTotal =
    cleanItems.length > 0
      ? sumOtherAllowanceItems(cleanItems, p.otherAllowance, effDaysForSave)
      : Math.max(0, Number(p.otherAllowance) || 0);
  const workHoursMode: PaySnapWorkHoursMode =
    p.workHoursMode === 'weekly' ? 'weekly' : 'uniform';
  const plan =
    workHoursMode === 'weekly' || p.monthlyWorkPlan
      ? normalizeMonthlyWorkPlan(p.monthlyWorkPlan, p.weeklyScheduleHours || null)
      : null;
  const weeklyHours =
    plan && workHoursMode === 'weekly'
      ? planToWeeklyScheduleHours(plan)
      : workHoursMode === 'weekly' || p.weeklyScheduleHours
        ? normalizeWeeklyScheduleHours(p.weeklyScheduleHours || DEFAULT_WEEKLY_HOURS)
        : null;

  return {
    id: p.id || `ps_emp_${p.branch}_${encodeURIComponent(p.userName)}`,
    branch: p.branch,
    user_id: p.userId || null,
    user_name: p.userName,
    pay_type: p.payType,
    base_salary: Math.max(0, Number(p.baseSalary) || 0),
    working_days_per_month:
      p.workingDaysPerMonth === null || p.workingDaysPerMonth === undefined
        ? null
        : Math.max(1, Number(p.workingDaysPerMonth) || 30),
    work_hours_mode: workHoursMode,
    weekly_schedule_hours: weeklyHours,
    monthly_work_plan: plan,
    monthly_base_hours:
      p.monthlyBaseHours === null || p.monthlyBaseHours === undefined || Number(p.monthlyBaseHours) <= 0
        ? null
        : safeRound2(Number(p.monthlyBaseHours)),
    position_allowance: Math.max(0, Number(p.positionAllowance) || 0),
    diligence_bonus: Math.max(0, Number(p.diligenceBonus) || 0),
    lunch_allowance: Math.max(0, Number(p.lunchAllowance) || 0),
    other_allowance: otherTotal,
    other_allowance_items: cleanItems,
    sso_enabled: Boolean(p.ssoEnabled),
    sso_custom_amount:
      p.ssoCustomAmount === null || p.ssoCustomAmount === undefined
        ? null
        : Math.max(0, Number(p.ssoCustomAmount)),
    tax_withholding: Math.max(0, Number(p.taxWithholding) || 0),
    bank_name: p.bankName || '',
    bank_account: p.bankAccount || '',
    is_active: Boolean(p.isActive),
    notes: p.notes || '',
    updated_by: updatedBy || p.updatedBy || 'Admin',
    updated_at: new Date().toISOString(),
  };
};

const rowToRun = (row: any): PaySnapRun => ({
  id: row.id,
  branch: row.branch,
  periodKey: row.period_key,
  periodLabel: row.period_label,
  periodStart: String(row.period_start || '').slice(0, 10),
  periodEnd: String(row.period_end || '').slice(0, 10),
  payDate: row.pay_date ? String(row.pay_date).slice(0, 10) : undefined,
  status:
    row.status === 'locked' || row.status === 'paid' ? row.status : 'draft',
  totalEmployees: Number(row.total_employees) || 0,
  totalGross: Number(row.total_gross) || 0,
  totalDeductions: Number(row.total_deductions) || 0,
  totalNet: Number(row.total_net) || 0,
  rulesSnapshot: row.rules_snapshot || undefined,
  summaryMeta: row.summary_meta || undefined,
  createdBy: row.created_by || undefined,
  createdAt: row.created_at || undefined,
  lockedBy: row.locked_by || undefined,
  lockedAt: row.locked_at || undefined,
  paidBy: row.paid_by || undefined,
  paidAt: row.paid_at || undefined,
  updatedAt: row.updated_at || undefined,
});

const rowToItem = (row: any): PaySnapItem => ({
  id: row.id,
  runId: row.run_id,
  branch: row.branch,
  userName: row.user_name,
  userRole: row.user_role || '',
  employmentStatus: row.employment_status || '',
  payType:
    row.pay_type === 'daily' || row.pay_type === 'hourly' ? row.pay_type : 'monthly',
  baseRate: Number(row.base_rate) || 0,
  scheduledDays: Number(row.scheduled_days) || 0,
  workedDays: Number(row.worked_days) || 0,
  workedHours: Number(row.worked_hours) || 0,
  absentDays: Number(row.absent_days) || 0,
  paidLeaveDays: Number(row.paid_leave_days) || 0,
  unpaidLeaveDays: Number(row.unpaid_leave_days) || 0,
  lateCount: Number(row.late_count) || 0,
  lateMinutes: Number(row.late_minutes) || 0,
  missingCheckoutCount: Number(row.missing_checkout_count) || 0,
  otMinutesTotal: Number(row.ot_minutes_total) || 0,
  otBreakdown: (row.ot_breakdown && typeof row.ot_breakdown === 'object'
    ? row.ot_breakdown
    : {}) as OtBreakdownMap,
  basePayAmount: Number(row.base_pay_amount) || 0,
  otPayAmount: Number(row.ot_pay_amount) || 0,
  allowanceAmount: Number(row.allowance_amount) || 0,
  diligenceBonusAmount: Number(row.diligence_bonus_amount) || 0,
  diligenceLostReason: row.diligence_lost_reason || undefined,
  manualAddition: Number(row.manual_addition) || 0,
  manualAdditionNote: row.manual_addition_note || undefined,
  lateDeduction: Number(row.late_deduction) || 0,
  absentDeduction: Number(row.absent_deduction) || 0,
  unpaidLeaveDeduction: Number(row.unpaid_leave_deduction) || 0,
  ssoDeduction: Number(row.sso_deduction) || 0,
  taxDeduction: Number(row.tax_deduction) || 0,
  manualDeduction: Number(row.manual_deduction) || 0,
  manualDeductionNote: row.manual_deduction_note || undefined,
  grossPay: Number(row.gross_pay) || 0,
  totalDeductions: Number(row.total_deductions) || 0,
  netPay: Number(row.net_pay) || 0,
  dailyDetails: Array.isArray(row.daily_details) ? row.daily_details : [],
  snapshotAt: row.snapshot_at || undefined,
});

const itemToRow = (it: PaySnapItem) => ({
  id: it.id,
  run_id: it.runId,
  branch: it.branch,
  user_name: it.userName,
  user_role: it.userRole,
  employment_status: it.employmentStatus,
  pay_type: it.payType,
  base_rate: safeRound2(it.baseRate),
  scheduled_days: safeRound2(it.scheduledDays),
  worked_days: safeRound2(it.workedDays),
  worked_hours: safeRound2(it.workedHours),
  absent_days: safeRound2(it.absentDays),
  paid_leave_days: safeRound2(it.paidLeaveDays),
  unpaid_leave_days: safeRound2(it.unpaidLeaveDays),
  late_count: Math.max(0, Math.round(it.lateCount)),
  late_minutes: Math.max(0, Math.round(it.lateMinutes)),
  missing_checkout_count: Math.max(0, Math.round(it.missingCheckoutCount)),
  ot_minutes_total: Math.max(0, Math.round(it.otMinutesTotal)),
  ot_breakdown: it.otBreakdown || {},
  base_pay_amount: safeRound2(it.basePayAmount),
  ot_pay_amount: safeRound2(it.otPayAmount),
  allowance_amount: safeRound2(it.allowanceAmount),
  diligence_bonus_amount: safeRound2(it.diligenceBonusAmount),
  diligence_lost_reason: it.diligenceLostReason || null,
  manual_addition: safeRound2(it.manualAddition),
  manual_addition_note: it.manualAdditionNote || null,
  late_deduction: safeRound2(it.lateDeduction),
  absent_deduction: safeRound2(it.absentDeduction),
  unpaid_leave_deduction: safeRound2(it.unpaidLeaveDeduction),
  sso_deduction: safeRound2(it.ssoDeduction),
  tax_deduction: safeRound2(it.taxDeduction),
  manual_deduction: safeRound2(it.manualDeduction),
  manual_deduction_note: it.manualDeductionNote || null,
  gross_pay: safeRound2(it.grossPay),
  total_deductions: safeRound2(it.totalDeductions),
  net_pay: safeRound2(it.netPay),
  daily_details: it.dailyDetails || [],
  snapshot_at: new Date().toISOString(),
});

// =========================================================================
// Supabase CRUD + Graceful localStorage Fallback
// =========================================================================

export const fetchPaySnapRule = async (
  branch: string
): Promise<{ rule: PaySnapRule; sqlReady: boolean }> => {
  const local = readJson<PaySnapRule | null>(lsRuleKey(branch), null);
  const fallback = local
    ? {
        ...createDefaultPaySnapRule(branch),
        ...local,
        leavePayRules: normalizeLeavePayRules(local.leavePayRules),
      }
    : createDefaultPaySnapRule(branch);

  if (!supabase) return { rule: fallback, sqlReady: false };

  try {
    const { data, error } = await supabase
      .from('paysnap_rules')
      .select('*')
      .eq('branch', branch)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) return { rule: fallback, sqlReady: false };
      console.warn('fetchPaySnapRule error:', error);
      return { rule: fallback, sqlReady: true };
    }

    if (data) {
      const mapped = rowToRule(data, branch);
      writeJson(lsRuleKey(branch), mapped);
      return { rule: mapped, sqlReady: true };
    }
    return { rule: fallback, sqlReady: true };
  } catch (err) {
    console.warn('fetchPaySnapRule exception:', err);
    return { rule: fallback, sqlReady: false };
  }
};

export const savePaySnapRule = async (
  rule: PaySnapRule,
  updatedBy: string
): Promise<{ rule: PaySnapRule; savedToDb: boolean; sqlMissing?: boolean; error?: string }> => {
  const nextRule: PaySnapRule = {
    ...rule,
    updatedBy,
    updatedAt: new Date().toISOString(),
  };
  writeJson(lsRuleKey(rule.branch), nextRule);

  if (!supabase) {
    return { rule: nextRule, savedToDb: false };
  }

  try {
    const payload = ruleToRow(nextRule, updatedBy);
    const { data, error } = await supabase
      .from('paysnap_rules')
      .upsert(payload, { onConflict: 'branch' })
      .select('*')
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return { rule: nextRule, savedToDb: false, sqlMissing: true };
      }
      return { rule: nextRule, savedToDb: false, error: error.message };
    }
    const mapped = data ? rowToRule(data, rule.branch) : nextRule;
    writeJson(lsRuleKey(rule.branch), mapped);
    return { rule: mapped, savedToDb: true };
  } catch (err: any) {
    return { rule: nextRule, savedToDb: false, error: err?.message || 'Unknown error' };
  }
};

export const fetchPaySnapProfiles = async (
  branch: string
): Promise<{ profiles: PaySnapEmployeeProfile[]; sqlReady: boolean }> => {
  const local = readJson<PaySnapEmployeeProfile[]>(lsProfilesKey(branch), []);
  if (!supabase) return { profiles: local, sqlReady: false };

  try {
    const { data, error } = await supabase
      .from('paysnap_employee_profiles')
      .select('*')
      .eq('branch', branch)
      .order('user_name', { ascending: true });

    if (error) {
      if (isMissingTableError(error)) return { profiles: local, sqlReady: false };
      console.warn('fetchPaySnapProfiles error:', error);
      return { profiles: local, sqlReady: true };
    }
    const mapped = (data || []).map(rowToProfile);
    writeJson(lsProfilesKey(branch), mapped);
    return { profiles: mapped, sqlReady: true };
  } catch {
    return { profiles: local, sqlReady: false };
  }
};

export const savePaySnapProfiles = async (
  branch: string,
  profiles: PaySnapEmployeeProfile[],
  updatedBy: string
): Promise<{ savedToDb: boolean; sqlMissing?: boolean; error?: string }> => {
  const stamped = profiles.map((p) => ({
    ...p,
    branch,
    id: p.id || `ps_emp_${branch}_${encodeURIComponent(p.userName)}`,
    updatedBy,
    updatedAt: new Date().toISOString(),
  }));
  writeJson(lsProfilesKey(branch), stamped);

  if (!supabase) return { savedToDb: false };
  if (stamped.length === 0) return { savedToDb: true };

  try {
    const rows = stamped.map((p) => profileToRow(p, updatedBy));
    const { error } = await supabase
      .from('paysnap_employee_profiles')
      .upsert(rows, { onConflict: 'branch,user_name' });

    if (error) {
      const errCode = String(error.code || '');
      const errMsg = String(error.message || '');
      if (
        isMissingTableError(error) ||
        errCode === 'PGRST204' ||
        errCode === '42703' ||
        errMsg.includes('column') ||
        errMsg.includes('schema cache')
      ) {
        return { savedToDb: false, sqlMissing: true };
      }
      return { savedToDb: false, error: error.message };
    }
    return { savedToDb: true };
  } catch (err: any) {
    return { savedToDb: false, error: err?.message || 'Unknown error' };
  }
};

export const fetchPaySnapRuns = async (
  branch: string
): Promise<{ runs: PaySnapRun[]; sqlReady: boolean }> => {
  const local = readJson<PaySnapRun[]>(lsRunsKey(branch), []);
  if (!supabase) return { runs: local, sqlReady: false };

  try {
    const { data, error } = await supabase
      .from('paysnap_runs')
      .select('*')
      .eq('branch', branch)
      .order('period_start', { ascending: false })
      .limit(48);

    if (error) {
      if (isMissingTableError(error)) return { runs: local, sqlReady: false };
      console.warn('fetchPaySnapRuns error:', error);
      return { runs: local, sqlReady: true };
    }

    const mapped = (data || []).map(rowToRun);
    writeJson(lsRunsKey(branch), mapped);
    return { runs: mapped, sqlReady: true };
  } catch {
    return { runs: local, sqlReady: false };
  }
};

export const fetchPaySnapItems = async (
  branch: string,
  runId: string
): Promise<PaySnapItem[]> => {
  const local = readJson<PaySnapItem[]>(lsItemsKey(branch, runId), []);
  if (!supabase) return local;

  try {
    const { data, error } = await supabase
      .from('paysnap_items')
      .select('*')
      .eq('run_id', runId)
      .order('user_name', { ascending: true });

    if (error || !Array.isArray(data)) return local;
    const mapped = data.map(rowToItem);
    writeJson(lsItemsKey(branch, runId), mapped);
    return mapped;
  } catch {
    return local;
  }
};

export const savePaySnapRunWithItems = async (
  run: PaySnapRun,
  items: PaySnapItem[],
  actorName: string
): Promise<{
  run: PaySnapRun;
  items: PaySnapItem[];
  savedToDb: boolean;
  sqlMissing?: boolean;
  error?: string;
}> => {
  const totalGross = safeRound2(items.reduce((s, it) => s + it.grossPay, 0));
  const totalDeductions = safeRound2(items.reduce((s, it) => s + it.totalDeductions, 0));
  const totalNet = safeRound2(items.reduce((s, it) => s + it.netPay, 0));

  const nextRun: PaySnapRun = {
    ...run,
    totalEmployees: items.length,
    totalGross,
    totalDeductions,
    totalNet,
    createdBy: run.createdBy || actorName,
    createdAt: run.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const nextItems = items.map((it) => ({
    ...it,
    runId: nextRun.id,
    branch: nextRun.branch,
  }));

  // Save localStorage cache
  const localRuns = readJson<PaySnapRun[]>(lsRunsKey(nextRun.branch), []).filter(
    (r) => r.periodKey !== nextRun.periodKey && r.id !== nextRun.id
  );
  writeJson(
    lsRunsKey(nextRun.branch),
    [nextRun, ...localRuns].sort((a, b) => b.periodStart.localeCompare(a.periodStart))
  );
  writeJson(lsItemsKey(nextRun.branch, nextRun.id), nextItems);

  if (!supabase) return { run: nextRun, items: nextItems, savedToDb: false };

  try {
    const runPayload = {
      id: nextRun.id,
      branch: nextRun.branch,
      period_key: nextRun.periodKey,
      period_label: nextRun.periodLabel,
      period_start: nextRun.periodStart,
      period_end: nextRun.periodEnd,
      pay_date: nextRun.payDate || null,
      status: nextRun.status,
      total_employees: nextRun.totalEmployees,
      total_gross: nextRun.totalGross,
      total_deductions: nextRun.totalDeductions,
      total_net: nextRun.totalNet,
      rules_snapshot: nextRun.rulesSnapshot || {},
      summary_meta: nextRun.summaryMeta || {},
      created_by: nextRun.createdBy || actorName,
      locked_by: nextRun.lockedBy || null,
      locked_at: nextRun.lockedAt || null,
      paid_by: nextRun.paidBy || null,
      paid_at: nextRun.paidAt || null,
      updated_at: nextRun.updatedAt,
    };

    const { error: runErr } = await supabase
      .from('paysnap_runs')
      .upsert(runPayload, { onConflict: 'branch,period_key' });

    if (runErr) {
      if (isMissingTableError(runErr)) {
        return { run: nextRun, items: nextItems, savedToDb: false, sqlMissing: true };
      }
      return { run: nextRun, items: nextItems, savedToDb: false, error: runErr.message };
    }

    if (nextItems.length > 0) {
      const { error: itemsErr } = await supabase
        .from('paysnap_items')
        .upsert(nextItems.map(itemToRow), { onConflict: 'run_id,user_name' });
      if (itemsErr) {
        return { run: nextRun, items: nextItems, savedToDb: false, error: itemsErr.message };
      }
    }

    return { run: nextRun, items: nextItems, savedToDb: true };
  } catch (err: any) {
    return {
      run: nextRun,
      items: nextItems,
      savedToDb: false,
      error: err?.message || 'Unknown error',
    };
  }
};

// =========================================================================
// Live Data Pull from Hello, Crenn + Leave Portal + app_users
// =========================================================================

export const fetchPaySnapLiveBundle = async (
  branch: string,
  periodStart: string,
  periodEnd: string
): Promise<PaySnapLiveBundle> => {
  const [attState, rangeRes, corrections, swaps] = await Promise.all([
    fetchBranchAttendanceState(branch),
    fetchAttendanceRecordsByDateRange(branch, periodStart, periodEnd),
    fetchCorrectionRequests(branch).catch(() => []),
    fetchShiftSwapRequests(branch).catch(() => []),
  ]);

  let employees: PaySnapEmployeeDirectoryRow[] = [];
  let leaveRequests: PaySnapLiveBundle['leaveRequests'] = [];

  if (supabase) {
    const [usersRes, leaveRes] = await Promise.all([
      supabase
        .from('app_users')
        .select('id, name, role, branch, employment_status, start_date, birth_date')
        .eq('branch', branch)
        .order('name', { ascending: true }),
      supabase
        .from('leave_requests')
        .select('id, user_name, leave_type, leave_type_name, from_date, to_date, total_days, status, description')
        .eq('branch', branch)
        .lte('from_date', periodEnd)
        .gte('to_date', periodStart),
    ]);

    if (!usersRes.error && Array.isArray(usersRes.data)) {
      employees = usersRes.data.map((u: any) => ({
        id: u.id,
        name: u.name,
        role: u.role || 'Staff',
        branch: u.branch || branch,
        employmentStatus: u.employment_status || 'Full Time',
        startDate: u.start_date ? String(u.start_date).slice(0, 10) : undefined,
        birthDate: u.birth_date ? String(u.birth_date).slice(0, 10) : undefined,
      }));
    }

    if (!leaveRes.error && Array.isArray(leaveRes.data)) {
      leaveRequests = leaveRes.data.map((l: any) => ({
        id: String(l.id),
        userName: String(l.user_name || ''),
        leaveType: String(l.leave_type || ''),
        leaveTypeName: String(l.leave_type_name || ''),
        fromDate: String(l.from_date || '').slice(0, 10),
        toDate: String(l.to_date || '').slice(0, 10),
        totalDays: Number(l.total_days) || 0,
        status: String(l.status || 'Pending'),
        description: l.description || undefined,
      }));
    }
  }

  // Fallback employees from localStorage if offline / empty
  if (employees.length === 0) {
    try {
      const localUsers = JSON.parse(localStorage.getItem('appUsers') || '[]');
      if (Array.isArray(localUsers)) {
        employees = localUsers
          .filter((u: any) => !u.branch || u.branch === branch)
          .map((u: any) => ({
            id: u.id,
            name: u.name,
            role: u.role || 'Staff',
            branch: u.branch || branch,
            employmentStatus: u.employmentStatus || u.employment_status || 'Full Time',
            startDate: (u.startDate || u.start_date || '').slice(0, 10) || undefined,
          }));
      }
    } catch {
      // ignore
    }
  }

  // Deduplicate by name (case-insensitive)
  const seen = new Set<string>();
  const uniqueEmployees = employees.filter((e) => {
    const key = e.name.trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  const pendingCorrections = (corrections || [])
    .filter(
      (c: any) =>
        String(c.status).toLowerCase() === 'pending' &&
        c.targetDate >= periodStart &&
        c.targetDate <= periodEnd
    )
    .map((c: any) => ({
      id: c.id,
      userName: c.userName,
      targetDate: c.targetDate,
      type: c.type,
      status: c.status,
    }));

  const pendingSwaps = (swaps || [])
    .filter((s: any) => {
      const st = String(s.status || '').toLowerCase();
      return (
        (st.includes('pending') || st === 'awaiting_manager' || st === 'awaiting_peer') &&
        (s.requesterDate >= periodStart && s.requesterDate <= periodEnd)
      );
    })
    .map((s: any) => ({
      id: s.id,
      requesterName: s.requesterName,
      targetName: s.targetName,
      requesterDate: s.requesterDate,
      status: s.status,
    }));

  const resolvedAttendance =
    rangeRes.dbConnected || rangeRes.records.length > 0
      ? rangeRes.records
      : attState.attendanceRecords.filter(
          (r) => r.date >= periodStart && r.date <= periodEnd
        );

  return {
    employees: uniqueEmployees,
    geofenceConfig: attState.geofenceConfig,
    attendanceRecords: resolvedAttendance,
    leaveRequests,
    pendingCorrections,
    pendingSwaps,
    dbConnected: attState.dbConnected || rangeRes.dbConnected,
  };
};

// =========================================================================
// Payroll Calculation Engine (Pure Function)
// =========================================================================

const computeLateDeductionForDay = (
  lateMinutes: number,
  hourlyRate: number,
  rule: PaySnapRule
): number => {
  if (lateMinutes <= 0) return 0;
  if (rule.lateDeductionMode === 'none' || rule.lateDeductionMode === 'lose_diligence') {
    return 0;
  }

  let perMinAmt = 0;
  if (rule.lateDeductionMode === 'per_minute' || rule.lateDeductionMode === 'both') {
    const rate = rule.latePerMinuteRate > 0 ? rule.latePerMinuteRate : hourlyRate / 60;
    perMinAmt = lateMinutes * rate;
  }

  let tierAmt = 0;
  if (rule.lateDeductionMode === 'tiered') {
    const matched = (rule.lateTiers || []).find((t) => {
      const minOk = lateMinutes >= t.minMinutes;
      const maxOk = t.maxMinutes === null || lateMinutes <= t.maxMinutes;
      return minOk && maxOk;
    });
    if (matched) {
      tierAmt = matched.unit === 'per_minute' ? lateMinutes * matched.amount : matched.amount;
    }
  }

  return safeRound2(perMinAmt + tierAmt);
};

export const recalcPaySnapItemTotals = (
  item: PaySnapItem
): PaySnapItem => {
  const grossPay = safeRound2(
    item.basePayAmount +
      item.otPayAmount +
      item.allowanceAmount +
      item.diligenceBonusAmount +
      item.manualAddition
  );
  const totalDeductions = safeRound2(
    item.lateDeduction +
      item.absentDeduction +
      item.unpaidLeaveDeduction +
      item.ssoDeduction +
      item.taxDeduction +
      item.manualDeduction
  );
  const netPay = safeRound2(Math.max(0, grossPay - totalDeductions));
  return {
    ...item,
    grossPay,
    totalDeductions,
    netPay,
  };
};

export const computePayrollDraft = (params: {
  branch: string;
  runId: string;
  period: PaySnapPeriodOption;
  rule: PaySnapRule;
  profiles: PaySnapEmployeeProfile[];
  bundle: PaySnapLiveBundle;
  existingItems?: PaySnapItem[];
}): {
  items: PaySnapItem[];
  preCheckIssues: PaySnapPreCheckIssue[];
} => {
  const { branch, runId, period, rule, profiles, bundle, existingItems = [] } = params;
  const todayYMD = toYMD(new Date());
  const dates = listDatesBetween(period.periodStart, period.periodEnd);
  const preCheckIssues: PaySnapPreCheckIssue[] = [];

  const profileMap = new Map<string, PaySnapEmployeeProfile>();
  profiles.forEach((p) => profileMap.set(p.userName.trim().toLowerCase(), p));

  const existingManualMap = new Map<string, PaySnapItem>();
  existingItems.forEach((it) => existingManualMap.set(it.userName.trim().toLowerCase(), it));

  // Pre-check: Pending Leave Requests
  bundle.leaveRequests
    .filter((l) => String(l.status).toLowerCase() === 'pending')
    .forEach((l) => {
      preCheckIssues.push({
        id: `pending_leave_${l.id}`,
        severity: 'warning',
        category: 'pending_leave',
        title: `คำขอลาหยุดรออนุมัติ: ${l.userName}`,
        detail: `${l.leaveTypeName || l.leaveType} (${l.fromDate} – ${l.toDate}, ${l.totalDays} วัน)`,
        userName: l.userName,
        date: l.fromDate,
      });
    });

  // Pre-check: Pending Attendance Corrections
  bundle.pendingCorrections.forEach((c) => {
    preCheckIssues.push({
      id: `pending_corr_${c.id}`,
      severity: 'warning',
      category: 'pending_correction',
      title: `คำขอแก้เวลารออนุมัติ: ${c.userName}`,
      detail: `วันที่ ${c.targetDate} (${c.type === 'check_in' ? 'เข้างาน' : 'ออกงาน'})`,
      userName: c.userName,
      date: c.targetDate,
    });
  });

  // Pre-check: Pending Shift Swaps
  bundle.pendingSwaps.forEach((s) => {
    preCheckIssues.push({
      id: `pending_swap_${s.id}`,
      severity: 'info',
      category: 'pending_swap',
      title: `คำขอสลับกะรออนุมัติ: ${s.requesterName}`,
      detail: `วันที่ ${s.requesterDate}${s.targetName ? ` กับ ${s.targetName}` : ''}`,
      userName: s.requesterName,
      date: s.requesterDate,
    });
  });

  // Group attendance records by user|date
  const attByUserDate = new Map<string, { checkIn?: AttendanceRecord; checkOut?: AttendanceRecord }>();
  bundle.attendanceRecords.forEach((rec) => {
    const key = `${rec.userName.trim().toLowerCase()}|${rec.date}`;
    const entry = attByUserDate.get(key) || {};
    if (rec.type === 'check_in') {
      if (!entry.checkIn || rec.recordedAt < entry.checkIn.recordedAt) entry.checkIn = rec;
    } else if (rec.type === 'check_out') {
      if (!entry.checkOut || rec.recordedAt > entry.checkOut.recordedAt) entry.checkOut = rec;
    }
    attByUserDate.set(key, entry);
  });

  // Approved leaves map
  const approvedLeaves = bundle.leaveRequests.filter(
    (l) => String(l.status).toLowerCase() === 'approved'
  );

  const items: PaySnapItem[] = [];

  for (const emp of bundle.employees) {
    const empKey = emp.name.trim().toLowerCase();
    const profile = profileMap.get(empKey);
    if (profile && !profile.isActive) continue;

    const payType: PaySnapPayType = profile?.payType || 'monthly';
    const baseRate = profile?.baseSalary || 0;
    const positionAllowance = profile?.positionAllowance || 0;
    const lunchAllowance = profile?.lunchAllowance || 0;
    const configuredDiligence = profile?.diligenceBonus || 0;

    if (!profile || baseRate <= 0) {
      preCheckIssues.push({
        id: `missing_salary_${emp.name}`,
        severity: 'warning',
        category: 'missing_salary',
        title: `ยังไม่ได้ตั้งฐานเงินเดือน: ${emp.name}`,
        detail: `กรุณากำหนดฐานเงินเดือน/ค่าแรงในแท็บ "ฐานเงินเดือน"`,
        userName: emp.name,
      });
    }

    const workDaysMonth =
      profile?.workingDaysPerMonth && profile.workingDaysPerMonth > 0
        ? profile.workingDaysPerMonth
        : rule.workingDaysPerMonth > 0
          ? rule.workingDaysPerMonth
          : 30;
    const hoursPerDay = rule.hoursPerDay > 0 ? rule.hoursPerDay : 8;
    const isWeeklyHoursMode =
      profile?.workHoursMode === 'weekly' ||
      Boolean(profile?.monthlyBaseHours && Number(profile.monthlyBaseHours) > 0);

    const dailyRate =
      payType === 'monthly'
        ? baseRate / workDaysMonth
        : payType === 'daily'
          ? baseRate
          : baseRate * hoursPerDay;

    const hourlyRate = getEmployeeHourlyRate(
      {
        payType,
        baseSalary: baseRate,
        workingDaysPerMonth: profile?.workingDaysPerMonth,
        workHoursMode: profile?.workHoursMode,
        weeklyScheduleHours: profile?.weeklyScheduleHours,
        monthlyWorkPlan: profile?.monthlyWorkPlan,
        monthlyBaseHours: profile?.monthlyBaseHours,
      },
      workDaysMonth,
      hoursPerDay
    );

    const otHourlyBase =
      rule.otRateBasis === 'fixed_hourly' && rule.otFixedHourlyRate > 0
        ? rule.otFixedHourlyRate
        : hourlyRate;

    const dailyDetails: PaySnapDailyDetail[] = [];
    let scheduledDays = 0;
    let workedDays = 0;
    let workedMinutesTotal = 0;
    let absentDays = 0;
    let absentHoursTotal = 0;
    let paidLeaveDays = 0;
    let paidLeaveHoursTotal = 0;
    let paidLeavePayFactor = 0; // sum of (fraction * payPercent/100)
    let paidLeavePayHours = 0;
    let unpaidLeaveDays = 0;
    let unpaidLeaveHoursTotal = 0;
    let lateCount = 0;
    let lateMinutesTotal = 0;
    let missingCheckoutCount = 0;
    let otMinutesTotal = 0;
    const otBreakdown: OtBreakdownMap = {};
    let lateDeduction = 0;
    let diligenceCancelReasons: string[] = [];

    for (const dateStr of dates) {
      const dateObj = parseYMD(dateStr);
      const shift = resolveEmployeeShift(bundle.geofenceConfig, emp.name, dateObj);
      const att = attByUserDate.get(`${empKey}|${dateStr}`);
      const hasCheckIn = Boolean(att?.checkIn);
      const hasCheckOut = Boolean(att?.checkOut);
      const isFuture = dateStr > todayYMD;
      const beforeStart = Boolean(emp.startDate && dateStr < emp.startDate);

      // Find approved leave covering this date
      const leave = approvedLeaves.find(
        (l) =>
          l.userName.trim().toLowerCase() === empKey &&
          l.fromDate <= dateStr &&
          l.toDate >= dateStr
      );

      if (beforeStart) {
        dailyDetails.push({
          date: dateStr,
          kind: 'before_start',
          workedMinutes: 0,
          lateMinutes: 0,
          otMinutes: 0,
          note: 'ยังไม่เริ่มงาน',
        });
        continue;
      }

      if (shift.ignored) {
        // Ignored shift monitoring: count worked only if checked in, never absent
        if (hasCheckIn) {
          let workedMin = hoursPerDay * 60;
          if (hasCheckOut && att?.checkIn && att?.checkOut) {
            const diff = Math.round(
              (new Date(att.checkOut.recordedAt).getTime() -
                new Date(att.checkIn.recordedAt).getTime()) /
                60000
            );
            workedMin = Math.max(0, diff - (shift.breakMinutes || 0));
          }
          workedDays += 1;
          workedMinutesTotal += workedMin;
          dailyDetails.push({
            date: dateStr,
            kind: 'worked',
            shiftName: shift.shiftName,
            checkInTime: att?.checkIn?.timeDisplay,
            checkOutTime: att?.checkOut?.timeDisplay,
            workedMinutes: workedMin,
            lateMinutes: 0,
            otMinutes: 0,
            note: 'ยกเว้นติดตามกะ',
          });
        }
        continue;
      }

      // Compute OT on this day from check-out record
      const recOtMin = Math.max(0, Number(att?.checkOut?.otMinutes) || 0);
      const recOtBreakdown: OtBreakdownMap = att?.checkOut?.otBreakdown || {};
      const recOtMult: OtMultiplier = (att?.checkOut?.otMultiplier || shift.otMultiplier || 1.5) as OtMultiplier;

      const addOtToSummary = () => {
        if (recOtMin <= 0) return;
        otMinutesTotal += recOtMin;
        const entries = getOrderedOtBreakdownEntries(recOtBreakdown);
        if (entries.length > 0) {
          entries.forEach((e) => {
            otBreakdown[e.multiplier] = (otBreakdown[e.multiplier] || 0) + e.minutes;
          });
        } else {
          otBreakdown[recOtMult] = (otBreakdown[recOtMult] || 0) + recOtMin;
        }
      };

      // Day off / Holiday override
      if (shift.isDayOff || shift.isHolidayOverride) {
        if (hasCheckIn) {
          let workedMin = hoursPerDay * 60;
          if (hasCheckOut && att?.checkIn && att?.checkOut) {
            const diff = Math.round(
              (new Date(att.checkOut.recordedAt).getTime() -
                new Date(att.checkIn.recordedAt).getTime()) /
                60000
            );
            workedMin = Math.max(0, diff - (shift.dayOffDeductBreak ? shift.breakMinutes || 0 : 0));
          }
          workedDays += 1;
          workedMinutesTotal += workedMin;
          addOtToSummary();
          dailyDetails.push({
            date: dateStr,
            kind: 'holiday_worked',
            shiftName: shift.shiftName,
            checkInTime: att?.checkIn?.timeDisplay,
            checkOutTime: att?.checkOut?.timeDisplay,
            workedMinutes: workedMin,
            lateMinutes: 0,
            otMinutes: recOtMin,
            otBreakdown: recOtBreakdown,
            note: shift.holidayLabel || 'ทำงานวันหยุด',
          });
        } else {
          dailyDetails.push({
            date: dateStr,
            kind: 'day_off',
            shiftName: shift.shiftName,
            workedMinutes: 0,
            lateMinutes: 0,
            otMinutes: 0,
            note: shift.holidayLabel || 'วันหยุดประจำสัปดาห์',
          });
        }
        continue;
      }

      // Scheduled working day
      scheduledDays += 1;
      const profileDayHours =
        profile?.workHoursMode === 'weekly'
          ? getEmployeeDayHours(profile, hoursPerDay, dateObj)
          : hoursPerDay;
      const dayHours =
        profile?.workHoursMode === 'weekly'
          ? profileDayHours > 0
            ? profileDayHours
            : shift.workMinutes > 0
              ? safeRound2(shift.workMinutes / 60)
              : hoursPerDay
          : hoursPerDay;

      if (leave) {
        const canonType = resolveCanonicalLeaveType(leave.leaveType, leave.leaveTypeName);
        const lRule = rule.leavePayRules[canonType] || DEFAULT_LEAVE_PAY_RULES[canonType];
        const lStyle = LEAVE_TYPE_STYLES[canonType];

        if (lRule.cancelDiligence) {
          diligenceCancelReasons.push(`${lStyle.shortLabelTh} (${dateStr})`);
        }

        if (lRule.paid && lRule.payPercent > 0) {
          paidLeaveDays += 1;
          paidLeaveHoursTotal += dayHours;
          paidLeavePayFactor += lRule.payPercent / 100;
          paidLeavePayHours += dayHours * (lRule.payPercent / 100);
          dailyDetails.push({
            date: dateStr,
            kind: 'paid_leave',
            shiftName: shift.shiftName,
            normalHours: dayHours,
            workedMinutes: 0,
            lateMinutes: 0,
            otMinutes: 0,
            leaveType: canonType,
            leaveLabel: `${lStyle.shortLabelTh} (${lRule.payPercent}%)`,
          });
        } else {
          unpaidLeaveDays += 1;
          unpaidLeaveHoursTotal += dayHours;
          dailyDetails.push({
            date: dateStr,
            kind: 'unpaid_leave',
            shiftName: shift.shiftName,
            normalHours: dayHours,
            workedMinutes: 0,
            lateMinutes: 0,
            otMinutes: 0,
            leaveType: canonType,
            leaveLabel: `${lStyle.shortLabelTh} (ไม่รับค่าจ้าง)`,
          });
        }
        continue;
      }

      if (isFuture && !hasCheckIn) {
        dailyDetails.push({
          date: dateStr,
          kind: 'future',
          shiftName: shift.shiftName,
          normalHours: dayHours,
          workedMinutes: 0,
          lateMinutes: 0,
          otMinutes: 0,
        });
        continue;
      }

      if (!hasCheckIn) {
        // Past or today without check-in on scheduled work day
        if (dateStr < todayYMD) {
          absentDays += 1;
          absentHoursTotal += dayHours;
          if (rule.absentCancelDiligence) {
            diligenceCancelReasons.push(`ขาดงาน (${dateStr})`);
          }
          dailyDetails.push({
            date: dateStr,
            kind: 'absent',
            shiftName: shift.shiftName,
            normalHours: dayHours,
            workedMinutes: 0,
            lateMinutes: 0,
            otMinutes: 0,
            note: 'ไม่พบการลงเวลาเข้างาน',
          });
        } else {
          dailyDetails.push({
            date: dateStr,
            kind: 'future',
            shiftName: shift.shiftName,
            normalHours: dayHours,
            workedMinutes: 0,
            lateMinutes: 0,
            otMinutes: 0,
            note: 'วันนี้ (ยังไม่มีเช็คอิน)',
          });
        }
        continue;
      }

      // Checked in! Evaluate late & worked minutes & missing check-out
      const effGrace =
        rule.lateGraceMinutes > 0 ? rule.lateGraceMinutes : shift.graceMinutes || 0;
      const shiftStartMin = parseHHMMToMinutes(shift.shiftStartTime);
      const checkInMin = parseHHMMToMinutes(att?.checkIn?.timeDisplay);
      let lateMin = 0;
      if (shiftStartMin !== null && checkInMin !== null) {
        const diff = checkInMin - shiftStartMin;
        if (diff > effGrace) {
          lateMin = diff - effGrace;
        }
      } else if (att?.checkIn?.status === 'late') {
        lateMin = 15; // fallback if timeDisplay unparseable
      }

      if (lateMin > 0) {
        lateCount += 1;
        lateMinutesTotal += lateMin;
        lateDeduction += computeLateDeductionForDay(lateMin, hourlyRate, rule);
      }

      let workedMin = Math.max(0, (shift.workMinutes || dayHours * 60) - lateMin);
      const missingOut = !hasCheckOut && dateStr < todayYMD;
      if (missingOut) {
        missingCheckoutCount += 1;
        preCheckIssues.push({
          id: `missing_out_${emp.name}_${dateStr}`,
          severity: 'warning',
          category: 'missing_checkout',
          title: `ลืมสแกนออกงาน: ${emp.name}`,
          detail: `วันที่ ${dateStr} (เข้างาน ${att?.checkIn?.timeDisplay || '-'})`,
          userName: emp.name,
          date: dateStr,
        });
      } else if (hasCheckOut && att?.checkIn && att?.checkOut) {
        const diff = Math.round(
          (new Date(att.checkOut.recordedAt).getTime() -
            new Date(att.checkIn.recordedAt).getTime()) /
            60000
        );
        workedMin = Math.max(0, diff - (shift.breakMinutes || 0));
      }

      workedDays += 1;
      workedMinutesTotal += workedMin;
      addOtToSummary();

      dailyDetails.push({
        date: dateStr,
        kind: missingOut ? 'missing_checkout' : lateMin > 0 ? 'late' : 'worked',
        shiftName: shift.shiftName,
        normalHours: dayHours,
        checkInTime: att?.checkIn?.timeDisplay,
        checkOutTime: att?.checkOut?.timeDisplay,
        workedMinutes: workedMin,
        lateMinutes: lateMin,
        otMinutes: recOtMin,
        otBreakdown: recOtBreakdown,
        note: missingOut ? 'ลืมสแกนออกงาน' : undefined,
      });
    }

    // Diligence bonus evaluation
    let diligenceBonusAmount = configuredDiligence;
    let diligenceLostReason: string | undefined;
    if (configuredDiligence > 0) {
      if (
        rule.lateCancelDiligenceMinutes > 0 &&
        lateMinutesTotal >= rule.lateCancelDiligenceMinutes
      ) {
        diligenceCancelReasons.push(
          `สายสะสม ${lateMinutesTotal} นาที (เกณฑ์ ${rule.lateCancelDiligenceMinutes} น.)`
        );
      }
      if (
        rule.lateCancelDiligenceCount > 0 &&
        lateCount >= rule.lateCancelDiligenceCount &&
        (rule.lateDeductionMode === 'lose_diligence' || rule.lateDeductionMode === 'both')
      ) {
        diligenceCancelReasons.push(
          `สาย ${lateCount} ครั้ง (เกณฑ์ ${rule.lateCancelDiligenceCount} ครั้ง)`
        );
      }
      if (diligenceCancelReasons.length > 0) {
        diligenceBonusAmount = 0;
        diligenceLostReason = Array.from(new Set(diligenceCancelReasons)).slice(0, 2).join(', ');
      }
    }

    // Base pay calculation
    const workedHours = safeRound2(workedMinutesTotal / 60);
    let basePayAmount = 0;
    let absentDeduction = 0;
    let unpaidLeaveDeduction = 0;

    if (payType === 'monthly') {
      basePayAmount = rule.cycleType === 'semi_monthly' ? safeRound2(baseRate / 2) : baseRate;
      if (isWeeklyHoursMode) {
        if (rule.absentDeductionEnabled && absentHoursTotal > 0) {
          absentDeduction = safeRound2(absentHoursTotal * hourlyRate * rule.absentMultiplier);
        }
        if (unpaidLeaveHoursTotal > 0) {
          unpaidLeaveDeduction = safeRound2(unpaidLeaveHoursTotal * hourlyRate);
        }
        // Partial paid leave deduction based on exact scheduled day hours
        if (paidLeaveHoursTotal > paidLeavePayHours) {
          unpaidLeaveDeduction = safeRound2(
            unpaidLeaveDeduction + (paidLeaveHoursTotal - paidLeavePayHours) * hourlyRate
          );
        }
      } else {
        if (rule.absentDeductionEnabled && absentDays > 0) {
          absentDeduction = safeRound2(absentDays * dailyRate * rule.absentMultiplier);
        }
        if (unpaidLeaveDays > 0) {
          unpaidLeaveDeduction = safeRound2(unpaidLeaveDays * dailyRate);
        }
        // Partial paid leave deduction if payPercent < 100
        if (paidLeaveDays > paidLeavePayFactor) {
          unpaidLeaveDeduction = safeRound2(
            unpaidLeaveDeduction + (paidLeaveDays - paidLeavePayFactor) * dailyRate
          );
        }
      }
    } else if (payType === 'daily') {
      basePayAmount = safeRound2((workedDays + paidLeavePayFactor) * baseRate);
      absentDeduction = 0;
      unpaidLeaveDeduction = 0;
    } else {
      // hourly
      const leavePaidHrs = isWeeklyHoursMode
        ? paidLeavePayHours
        : paidLeavePayFactor * hoursPerDay;
      basePayAmount = safeRound2((workedHours + leavePaidHrs) * baseRate);
      absentDeduction = 0;
      unpaidLeaveDeduction = 0;
    }

    // OT pay calculation
    let otPayAmount = 0;
    if (rule.otEnabled && otMinutesTotal > 0) {
      ALL_OT_MULTIPLIERS.forEach((m) => {
        const mins = Math.max(0, Number(otBreakdown[m]) || 0);
        if (mins <= 0) return;
        const mult = Number(rule.defaultOtMultipliers?.[String(m)]) || m;
        otPayAmount += (mins / 60) * otHourlyBase * mult;
      });
      otPayAmount = safeRound2(otPayAmount);
    }

    // SSO deduction
    let ssoDeduction = 0;
    const empSsoEnabled = rule.ssoEnabled && (profile ? profile.ssoEnabled : true);
    if (empSsoEnabled) {
      if (profile && profile.ssoCustomAmount !== null && profile.ssoCustomAmount !== undefined) {
        ssoDeduction = safeRound2(profile.ssoCustomAmount);
      } else if (basePayAmount >= rule.ssoMinWage) {
        const rawSso = basePayAmount * ((rule.ssoRatePct || 5) / 100);
        const cap = rule.cycleType === 'semi_monthly' ? rule.ssoMaxAmount / 2 : rule.ssoMaxAmount;
        ssoDeduction = safeRound2(Math.min(rawSso, cap));
      }
    }

    // Preserve manual adjustments from existing draft item if present
    const prev = existingManualMap.get(empKey);
    const manualAddition = prev?.manualAddition || 0;
    const manualAdditionNote = prev?.manualAdditionNote || '';
    const manualDeduction = prev?.manualDeduction || 0;
    const manualDeductionNote = prev?.manualDeductionNote || '';

    const item = recalcPaySnapItemTotals({
      id: prev?.id || `ps_it_${runId}_${encodeURIComponent(emp.name)}`,
      runId,
      branch,
      userName: emp.name,
      userRole: emp.role,
      employmentStatus: emp.employmentStatus || 'Full Time',
      payType,
      baseRate,
      scheduledDays,
      workedDays,
      workedHours,
      absentDays,
      paidLeaveDays,
      unpaidLeaveDays,
      lateCount,
      lateMinutes: lateMinutesTotal,
      missingCheckoutCount,
      otMinutesTotal,
      otBreakdown,
      basePayAmount,
      otPayAmount,
      allowanceAmount: safeRound2(
        positionAllowance +
          safeRound2(Math.max(0, lunchAllowance) * Math.max(0, workedDays)) +
          (profile
            ? computeOtherAllowanceForPayroll(
                profile.otherAllowanceItems,
                profile.otherAllowance,
                workedDays
              ).total
            : 0)
      ),
      diligenceBonusAmount,
      diligenceLostReason,
      manualAddition,
      manualAdditionNote,
      lateDeduction: safeRound2(lateDeduction),
      absentDeduction,
      unpaidLeaveDeduction,
      ssoDeduction,
      taxDeduction: safeRound2(profile?.taxWithholding || 0),
      manualDeduction,
      manualDeductionNote,
      grossPay: 0,
      totalDeductions: 0,
      netPay: 0,
      dailyDetails,
      snapshotAt: new Date().toISOString(),
    });

    items.push(item);
  }

  // Sort by role priority-ish / name
  items.sort((a, b) => a.userName.localeCompare(b.userName, 'th'));

  return { items, preCheckIssues };
};

// =========================================================================
// CSV Export (UTF-8 BOM for Thai Excel compatibility)
// =========================================================================

export const exportPaySnapRunCsv = (run: PaySnapRun, items: PaySnapItem[]) => {
  const headers = [
    'สาขา',
    'รอบจ่าย',
    'ชื่อพนักงาน',
    'ตำแหน่ง',
    'ประเภทการจ้าง',
    'รูปแบบค่าจ้าง',
    'ฐานอัตรา',
    'วันทำงานตามตาราง',
    'วันมาทำงาน',
    'ชม.ทำงานจริง',
    'วันขาด',
    'วันลาได้ค่าจ้าง',
    'วันลาไม่รับค่าจ้าง',
    'มาสาย(ครั้ง)',
    'มาสาย(นาที)',
    'OT(ชม.)',
    'ค่าจ้างฐาน',
    'ค่า OT',
    'ค่าตำแหน่ง/อื่นๆ',
    'เบี้ยขยัน',
    'เงินเพิ่มอื่นๆ',
    'หักมาสาย',
    'หักขาดงาน',
    'หักลาไม่รับค่าจ้าง',
    'ประกันสังคม',
    'ภาษีหัก ณ ที่จ่าย',
    'หักอื่นๆ',
    'รายรับรวม',
    'รายหักรวม',
    'สุทธิรับจริง',
    'หมายเหตุเงินเพิ่ม',
    'หมายเหตุหัก',
  ];

  const esc = (v: any) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = items.map((it) =>
    [
      run.branch,
      run.periodLabel,
      it.userName,
      it.userRole,
      it.employmentStatus,
      it.payType === 'monthly' ? 'รายเดือน' : it.payType === 'daily' ? 'รายวัน' : 'รายชั่วโมง',
      it.baseRate.toFixed(2),
      it.scheduledDays,
      it.workedDays,
      it.workedHours.toFixed(2),
      it.absentDays,
      it.paidLeaveDays,
      it.unpaidLeaveDays,
      it.lateCount,
      it.lateMinutes,
      (it.otMinutesTotal / 60).toFixed(2),
      it.basePayAmount.toFixed(2),
      it.otPayAmount.toFixed(2),
      it.allowanceAmount.toFixed(2),
      it.diligenceBonusAmount.toFixed(2),
      it.manualAddition.toFixed(2),
      it.lateDeduction.toFixed(2),
      it.absentDeduction.toFixed(2),
      it.unpaidLeaveDeduction.toFixed(2),
      it.ssoDeduction.toFixed(2),
      it.taxDeduction.toFixed(2),
      it.manualDeduction.toFixed(2),
      it.grossPay.toFixed(2),
      it.totalDeductions.toFixed(2),
      it.netPay.toFixed(2),
      it.manualAdditionNote || '',
      it.manualDeductionNote || '',
    ]
      .map(esc)
      .join(',')
  );

  const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `PaySnap_${run.branch}_${run.periodKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// =========================================================================
// Thai Baht Text Converter (สำหรับใบแจ้งเงินเดือน / Payment Slip)
// =========================================================================

const THAI_NUM_WORDS = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const THAI_PLACE_WORDS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];

const integerGroupToThai = (numStr: string): string => {
  const len = numStr.length;
  let out = '';
  for (let i = 0; i < len; i += 1) {
    const digit = Number(numStr[i]);
    const pos = len - i - 1;
    if (digit === 0) continue;
    if (pos === 0 && digit === 1 && len > 1 && numStr[len - 2] !== '0') {
      out += 'เอ็ด';
    } else if (pos === 1 && digit === 2) {
      out += 'ยี่สิบ';
    } else if (pos === 1 && digit === 1) {
      out += 'สิบ';
    } else {
      out += THAI_NUM_WORDS[digit] + THAI_PLACE_WORDS[pos];
    }
  }
  return out;
};

const integerToThai = (n: number): string => {
  if (n <= 0) return 'ศูนย์';
  const s = String(Math.floor(n));
  if (s.length <= 6) return integerGroupToThai(s);
  const head = s.slice(0, s.length - 6);
  const tail = s.slice(s.length - 6);
  return `${integerToThai(Number(head))}ล้าน${integerGroupToThai(tail)}`;
};

export const numberToThaiBahtText = (amount: number): string => {
  const valid = Number.isFinite(amount) ? amount : 0;
  const isNegative = valid < 0;
  const abs = Math.round(Math.abs(valid) * 100);
  const baht = Math.floor(abs / 100);
  const satang = abs % 100;
  const prefix = isNegative ? 'ลบ' : '';
  if (baht === 0 && satang === 0) return 'ศูนย์บาทถ้วน';
  const bahtPart = baht > 0 ? `${integerToThai(baht)}บาท` : '';
  const satangPart = satang > 0 ? `${integerToThai(satang)}สตางค์` : 'ถ้วน';
  return `${prefix}${bahtPart}${satangPart}`;
};

