import {
  AttendanceStatus,
  AttendanceType,
  BranchGeofenceConfig,
  DayOfWeekKey,
  DayOffOtRule,
  EmployeeShiftConfig,
  HolidayOtOverride,
  OtBreakdownMap,
  OtMultiplier,
  OtRateTierRule,
  OtTierStartMode,
  ShiftDateOverride,
  ShiftOverrideKind,
  ShiftTemplate,
} from '../types/hellocrenn';

const EARTH_RADIUS_METERS = 6371000;

const toRadians = (deg: number): number => (deg * Math.PI) / 180;

export const DAY_OF_WEEK_LIST: Array<{
  key: DayOfWeekKey;
  shortLabel: string;
  label: string;
  jsDay: number;
}> = [
  { key: 'mon', shortLabel: 'จ.', label: 'จันทร์', jsDay: 1 },
  { key: 'tue', shortLabel: 'อ.', label: 'อังคาร', jsDay: 2 },
  { key: 'wed', shortLabel: 'พ.', label: 'พุธ', jsDay: 3 },
  { key: 'thu', shortLabel: 'พฤ.', label: 'พฤหัสบดี', jsDay: 4 },
  { key: 'fri', shortLabel: 'ศ.', label: 'ศุกร์', jsDay: 5 },
  { key: 'sat', shortLabel: 'ส.', label: 'เสาร์', jsDay: 6 },
  { key: 'sun', shortLabel: 'อา.', label: 'อาทิตย์', jsDay: 0 },
];

export const ALL_DAY_KEYS: DayOfWeekKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const normalizeApplicableDays = (rawDays: any): DayOfWeekKey[] => {
  if (!Array.isArray(rawDays)) return [...ALL_DAY_KEYS];
  const validSet = new Set<DayOfWeekKey>();
  rawDays.forEach((d) => {
    if (typeof d === 'string' && ALL_DAY_KEYS.includes(d as DayOfWeekKey)) {
      validSet.add(d as DayOfWeekKey);
    }
  });
  const ordered = ALL_DAY_KEYS.filter((k) => validSet.has(k));
  return ordered.length > 0 ? ordered : [...ALL_DAY_KEYS];
};

export const normalizeDayOffDays = (rawDays: any): DayOfWeekKey[] | undefined => {
  if (!Array.isArray(rawDays)) return undefined;
  const validSet = new Set<DayOfWeekKey>();
  rawDays.forEach((d) => {
    if (typeof d === 'string' && ALL_DAY_KEYS.includes(d as DayOfWeekKey)) {
      validSet.add(d as DayOfWeekKey);
    }
  });
  const ordered = ALL_DAY_KEYS.filter((k) => validSet.has(k));
  return ordered.length > 0 ? ordered : undefined;
};

export const normalizeDayOffOtRule = (
  val: any,
  fallback: DayOffOtRule = 'count_all'
): DayOffOtRule => {
  if (val === 'count_all' || val === 'excess_only' || val === 'ignore') return val;
  return fallback;
};

export const formatDayOffSummary = (days?: DayOfWeekKey[]): string => {
  const norm = normalizeDayOffDays(days);
  if (!norm || norm.length === 0) return '';
  return norm.map((k) => DAY_OF_WEEK_LIST.find((d) => d.key === k)?.shortLabel || k).join(', ');
};

export const formatApplicableDaysSummary = (days?: DayOfWeekKey[]): string => {
  const norm = normalizeApplicableDays(days);
  if (norm.length === 7) return 'ทุกวัน (จ.–อา.)';
  const joined = norm.join(',');
  if (joined === 'mon,tue,wed,thu,fri') return 'จันทร์–ศุกร์';
  if (joined === 'mon,tue,wed,thu,fri,sat') return 'จันทร์–เสาร์';
  if (joined === 'sat,sun') return 'เสาร์–อาทิตย์';
  const labels = norm.map((k) => DAY_OF_WEEK_LIST.find((d) => d.key === k)?.shortLabel || k);
  return norm.length === 1 ? `เฉพาะ ${labels[0]}` : labels.join(', ');
};

export const pickTemplateForDay = (
  boundTemplates: ShiftTemplate[],
  dayKey: DayOfWeekKey
): { chosen: ShiftTemplate | null; matchingCount: number } => {
  const matching = boundTemplates.filter((t) =>
    normalizeApplicableDays(t.applicableDays).includes(dayKey)
  );
  if (matching.length === 0) return { chosen: null, matchingCount: 0 };
  if (matching.length === 1) return { chosen: matching[0], matchingCount: 1 };
  const sorted = [...matching].sort((a, b) => {
    const daysDiff =
      normalizeApplicableDays(a.applicableDays).length -
      normalizeApplicableDays(b.applicableDays).length;
    if (daysDiff !== 0) return daysDiff;
    const aOt = a.isOvertimeSchedule || a.scheduleType === 'overtime' ? 1 : 0;
    const bOt = b.isOvertimeSchedule || b.scheduleType === 'overtime' ? 1 : 0;
    return aOt - bOt;
  });
  return { chosen: sorted[0], matchingCount: matching.length };
};

export const ALL_OT_MULTIPLIERS: OtMultiplier[] = [1, 1.5, 2, 3];

export const OT_MULTIPLIER_OPTIONS: Array<{
  value: OtMultiplier;
  shortLabel: string;
  label: string;
  description: string;
}> = [
  {
    value: 1,
    shortLabel: '1 เท่า (1 แรง)',
    label: 'OT 1 เท่า (1 แรง)',
    description: 'ล่วงเวลาอัตราปกติ 1 แรง (เช่น ชั่วโมงที่ 6–8 ของวันทำงาน 5 ชม.)',
  },
  {
    value: 1.5,
    shortLabel: '1.5 เท่า',
    label: 'OT 1.5 เท่า',
    description: 'ล่วงเวลาในวันทำงานปกติ (หลังครบชั่วโมงปกติ / หลังเลิกงาน)',
  },
  {
    value: 2,
    shortLabel: '2 เท่า',
    label: 'OT 2 เท่า',
    description: 'ทำงานในวันหยุดประจำสัปดาห์ / วันหยุดพิเศษ',
  },
  {
    value: 3,
    shortLabel: '3 เท่า',
    label: 'OT 3 เท่า',
    description: 'ล่วงเวลาในวันหยุดประจำสัปดาห์ / วันหยุดนักขัตฤกษ์',
  },
];

export const normalizeOtMultiplier = (val: any, fallback: OtMultiplier = 1.5): OtMultiplier => {
  const num = Number(val);
  if (num === 1 || num === 1.5 || num === 2 || num === 3) return num;
  return fallback;
};

export const getDayOfWeekKey = (date: Date = new Date()): DayOfWeekKey => {
  const d = date.getDay();
  switch (d) {
    case 1:
      return 'mon';
    case 2:
      return 'tue';
    case 3:
      return 'wed';
    case 4:
      return 'thu';
    case 5:
      return 'fri';
    case 6:
      return 'sat';
    default:
      return 'sun';
  }
};

const toDateYMD = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const getOtTypeLabel = (multiplier?: number | null): string => {
  const norm = normalizeOtMultiplier(multiplier, 1.5);
  if (norm === 1) return 'OT 1 เท่า';
  if (norm === 2) return 'OT 2 เท่า';
  if (norm === 3) return 'OT 3 เท่า';
  return 'OT 1.5 เท่า';
};

export const getOtTypeShortBadge = (multiplier?: number | null): string => {
  const norm = normalizeOtMultiplier(multiplier, 1.5);
  return `${norm}x`;
};

const parseHHMMToMinutes = (hhmm: string): number => {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr) || 0;
  const m = Number(mStr) || 0;
  return h * 60 + m;
};

export const addMinutesToHHMM = (hhmm: string, deltaMinutes: number): string => {
  const base = parseHHMMToMinutes(hhmm || '08:00');
  const wrapped = ((base + Math.round(deltaMinutes)) % 1440 + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export const computeMinutesFromShiftStart = (shiftStartTime: string, targetTime: string): number => {
  const start = parseHHMMToMinutes(shiftStartTime || '08:00');
  const target = parseHHMMToMinutes(targetTime || '08:00');
  if (target < start && (start >= 720 || target <= Math.max(0, start - 240))) {
    return target + 1440 - start;
  }
  return target - start;
};

export const computeShiftWorkMinutes = (
  checkInTime: string,
  checkOutTime: string,
  breakMinutes: number = 60
): number => {
  const start = parseHHMMToMinutes(checkInTime || '08:00');
  let end = parseHHMMToMinutes(checkOutTime || '17:00');
  if (end <= start) end += 24 * 60; // overnight shift support
  const gross = end - start;
  return Math.max(0, gross - Math.max(0, Number(breakMinutes) || 0));
};

export const createDefaultOtRateTiers = (
  checkInTime: string = '08:00',
  checkOutTime: string = '17:00'
): OtRateTierRule[] => {
  const shiftOut = /^\d{2}:\d{2}$/.test(checkOutTime) ? checkOutTime : '17:00';
  const shiftIn = /^\d{2}:\d{2}$/.test(checkInTime) ? checkInTime : '08:00';
  const shiftSpanMins = Math.max(60, computeShiftWorkMinutes(shiftIn, shiftOut, 0));
  const isShortShift = shiftSpanMins <= 360; // e.g., <= 6h shift such as 5h shift
  return [
    {
      multiplier: 1,
      enabled: isShortShift,
      startTime: shiftOut,
      startAfterMinutes: isShortShift ? shiftSpanMins : 300,
    },
    {
      multiplier: 1.5,
      enabled: true,
      startTime: isShortShift ? addMinutesToHHMM(shiftOut, 180) : shiftOut,
      startAfterMinutes: 480,
    },
    {
      multiplier: 2,
      enabled: false,
      startTime: isShortShift ? addMinutesToHHMM(shiftOut, 300) : addMinutesToHHMM(shiftOut, 240),
      startAfterMinutes: 600,
    },
    {
      multiplier: 3,
      enabled: false,
      startTime: '00:00',
      startAfterMinutes: 720,
    },
  ];
};

export const normalizeOtRateTiers = (
  rawTiers: any,
  checkInTime: string = '08:00',
  checkOutTime: string = '17:00'
): OtRateTierRule[] => {
  const defaults = createDefaultOtRateTiers(checkInTime, checkOutTime);
  const rawArr = Array.isArray(rawTiers) ? rawTiers : [];
  return defaults.map((def) => {
    const found = rawArr.find((r: any) => Number(r?.multiplier) === def.multiplier);
    if (!found || typeof found !== 'object') return def;
    const startTime =
      typeof found.startTime === 'string' && /^\d{2}:\d{2}$/.test(found.startTime)
        ? found.startTime
        : def.startTime;
    const startAfterRaw = Number(found.startAfterMinutes);
    return {
      multiplier: def.multiplier,
      enabled: Boolean(found.enabled),
      startTime,
      startAfterMinutes:
        Number.isFinite(startAfterRaw) && startAfterRaw >= 0
          ? Math.round(startAfterRaw)
          : def.startAfterMinutes,
    };
  });
};

export const createDefaultShiftTemplate = (overrides?: Partial<ShiftTemplate>): ShiftTemplate => {
  const checkInTime = overrides?.checkInTime || '08:00';
  const checkOutTime = overrides?.checkOutTime || '17:00';
  const breakMinutes = overrides?.breakMinutes ?? 60;
  const workMinutes =
    overrides?.workMinutes ?? computeShiftWorkMinutes(checkInTime, checkOutTime, breakMinutes);

  return {
    id: overrides?.id || 'tpl_default',
    name: overrides?.name || 'Default (ค่ามาตรฐานสาขา)',
    scheduleType: overrides?.scheduleType || 'standard',
    checkInTime,
    checkOutTime,
    breakMinutes,
    workMinutes,
    graceMinutes: overrides?.graceMinutes ?? 15,
    checkInBeforeMinutes: overrides?.checkInBeforeMinutes ?? 60,
    checkInAfterMinutes: overrides?.checkInAfterMinutes ?? 60,
    checkOutBeforeMinutes: overrides?.checkOutBeforeMinutes ?? 5,
    checkOutAfterMinutes: overrides?.checkOutAfterMinutes ?? 240,
    isOvertimeSchedule: Boolean(overrides?.isOvertimeSchedule),
    earlyInRule: overrides?.earlyInRule || 'ignore',
    earlyInThresholdMinutes: overrides?.earlyInThresholdMinutes ?? 0,
    earlyInMinOtMinutes: overrides?.earlyInMinOtMinutes ?? 30,
    lateOutRule: overrides?.lateOutRule || 'count_ot',
    lateOutThresholdMinutes: overrides?.lateOutThresholdMinutes ?? 0,
    lateOutMinOtMinutes: overrides?.lateOutMinOtMinutes ?? 30,
    otCalculationMode: overrides?.otCalculationMode || 'step',
    otStepMinutes: overrides?.otStepMinutes ?? 30,
    otMultiplier: normalizeOtMultiplier(overrides?.otMultiplier, 1.5),
    otTierEnabled: Boolean(overrides?.otTierEnabled),
    otTierMode: overrides?.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
    otRateTiers: normalizeOtRateTiers(overrides?.otRateTiers, checkInTime, checkOutTime),
    applicableDays: normalizeApplicableDays(overrides?.applicableDays),
    requireMinDailyWorkForOt: Boolean(overrides?.requireMinDailyWorkForOt),
    minDailyWorkMinutesForOt: Number.isFinite(Number(overrides?.minDailyWorkMinutesForOt))
      ? Math.max(0, Number(overrides?.minDailyWorkMinutesForOt))
      : 480,
    dayOffOtRule: normalizeDayOffOtRule(overrides?.dayOffOtRule, 'count_all'),
    dayOffOtMultiplier: normalizeOtMultiplier(overrides?.dayOffOtMultiplier, 2),
    dayOffOtMinMinutes: Number.isFinite(Number(overrides?.dayOffOtMinMinutes))
      ? Math.max(0, Number(overrides?.dayOffOtMinMinutes))
      : 30,
    dayOffDeductBreak:
      typeof overrides?.dayOffDeductBreak === 'boolean' ? overrides.dayOffDeductBreak : true,
    staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
      overrides?.staleCheckoutOtCutoffHours,
      2
    ),
    color: overrides?.color || '#5A8A88',
  };
};

export const normalizeShiftTemplate = (
  raw: any,
  fallbackDefaults?: {
    checkInTime?: string;
    checkOutTime?: string;
    graceMinutes?: number;
    otStepMinutes?: number;
    otMultiplier?: OtMultiplier;
    dayOffOtRule?: DayOffOtRule;
    dayOffOtMultiplier?: OtMultiplier;
    dayOffOtMinMinutes?: number;
    dayOffDeductBreak?: boolean;
    staleCheckoutOtCutoffHours?: number;
  }
): ShiftTemplate => {
  const checkInTime =
    typeof raw?.checkInTime === 'string' && /^\d{2}:\d{2}$/.test(raw.checkInTime)
      ? raw.checkInTime
      : fallbackDefaults?.checkInTime || '08:00';
  const checkOutTime =
    typeof raw?.checkOutTime === 'string' && /^\d{2}:\d{2}$/.test(raw.checkOutTime)
      ? raw.checkOutTime
      : fallbackDefaults?.checkOutTime || '17:00';
  const breakMinutes = Number.isFinite(Number(raw?.breakMinutes))
    ? Math.max(0, Number(raw.breakMinutes))
    : 60;
  const computedWork = computeShiftWorkMinutes(checkInTime, checkOutTime, breakMinutes);
  const workMinutes =
    raw?.scheduleType === 'flexible' && Number.isFinite(Number(raw?.workMinutes))
      ? Math.max(0, Number(raw.workMinutes))
      : computedWork;

  return {
    id: typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : `tpl_${Date.now()}`,
    name: typeof raw?.name === 'string' && raw.name.trim() ? raw.name.trim() : 'กะงานมาตรฐาน',
    scheduleType:
      raw?.scheduleType === 'flexible' || raw?.scheduleType === 'overtime'
        ? raw.scheduleType
        : 'standard',
    checkInTime,
    checkOutTime,
    breakMinutes,
    workMinutes,
    graceMinutes: Number.isFinite(Number(raw?.graceMinutes))
      ? Math.max(0, Number(raw.graceMinutes))
      : fallbackDefaults?.graceMinutes ?? 15,
    checkInBeforeMinutes: Number.isFinite(Number(raw?.checkInBeforeMinutes))
      ? Math.max(0, Number(raw.checkInBeforeMinutes))
      : 60,
    checkInAfterMinutes: Number.isFinite(Number(raw?.checkInAfterMinutes))
      ? Math.max(0, Number(raw.checkInAfterMinutes))
      : 60,
    checkOutBeforeMinutes: Number.isFinite(Number(raw?.checkOutBeforeMinutes))
      ? Math.max(0, Number(raw.checkOutBeforeMinutes))
      : 5,
    checkOutAfterMinutes: Number.isFinite(Number(raw?.checkOutAfterMinutes))
      ? Math.max(0, Number(raw.checkOutAfterMinutes))
      : 240,
    isOvertimeSchedule: Boolean(raw?.isOvertimeSchedule || raw?.scheduleType === 'overtime'),
    earlyInRule: raw?.earlyInRule === 'count_ot' ? 'count_ot' : 'ignore',
    earlyInThresholdMinutes: Number.isFinite(Number(raw?.earlyInThresholdMinutes))
      ? Math.max(0, Number(raw.earlyInThresholdMinutes))
      : 0,
    earlyInMinOtMinutes: Number.isFinite(Number(raw?.earlyInMinOtMinutes))
      ? Math.max(0, Number(raw.earlyInMinOtMinutes))
      : 30,
    lateOutRule: raw?.lateOutRule === 'ignore' ? 'ignore' : 'count_ot',
    lateOutThresholdMinutes: Number.isFinite(Number(raw?.lateOutThresholdMinutes))
      ? Math.max(0, Number(raw.lateOutThresholdMinutes))
      : 0,
    lateOutMinOtMinutes: Number.isFinite(Number(raw?.lateOutMinOtMinutes))
      ? Math.max(0, Number(raw.lateOutMinOtMinutes))
      : 30,
    otCalculationMode: raw?.otCalculationMode === 'actual' ? 'actual' : 'step',
    otStepMinutes: Number.isFinite(Number(raw?.otStepMinutes))
      ? Math.max(0, Number(raw.otStepMinutes))
      : fallbackDefaults?.otStepMinutes ?? 30,
    otMultiplier: normalizeOtMultiplier(raw?.otMultiplier, fallbackDefaults?.otMultiplier ?? 1.5),
    otTierEnabled: Boolean(raw?.otTierEnabled),
    otTierMode: raw?.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
    otRateTiers: normalizeOtRateTiers(raw?.otRateTiers, checkInTime, checkOutTime),
    applicableDays: normalizeApplicableDays(raw?.applicableDays),
    requireMinDailyWorkForOt: Boolean(raw?.requireMinDailyWorkForOt),
    minDailyWorkMinutesForOt: Number.isFinite(Number(raw?.minDailyWorkMinutesForOt))
      ? Math.max(0, Number(raw?.minDailyWorkMinutesForOt))
      : 480,
    dayOffOtRule: normalizeDayOffOtRule(
      raw?.dayOffOtRule,
      fallbackDefaults?.dayOffOtRule ?? 'count_all'
    ),
    dayOffOtMultiplier: normalizeOtMultiplier(
      raw?.dayOffOtMultiplier,
      fallbackDefaults?.dayOffOtMultiplier ?? 2
    ),
    dayOffOtMinMinutes: Number.isFinite(Number(raw?.dayOffOtMinMinutes))
      ? Math.max(0, Number(raw.dayOffOtMinMinutes))
      : fallbackDefaults?.dayOffOtMinMinutes ?? 30,
    dayOffDeductBreak:
      typeof raw?.dayOffDeductBreak === 'boolean'
        ? raw.dayOffDeductBreak
        : fallbackDefaults?.dayOffDeductBreak ?? true,
    staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
      raw?.staleCheckoutOtCutoffHours,
      fallbackDefaults?.staleCheckoutOtCutoffHours ?? 2
    ),
    color: typeof raw?.color === 'string' && raw.color.trim() ? raw.color : '#5A8A88',
  };
};

/**
 * Computes great-circle distance in meters between two WGS84 coordinates (Haversine formula).
 */
export const calculateHaversineDistanceMeters = (
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number => {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
};

export const formatDistanceMeters = (meters: number | null | undefined): string => {
  if (meters === null || meters === undefined || Number.isNaN(meters)) return '—';
  if (meters < 1000) return `${Math.round(meters)} ม.`;
  return `${(meters / 1000).toFixed(2)} กม.`;
};

export const getDefaultGeofenceConfig = (branch: string): BranchGeofenceConfig => {
  const isBangkok = branch === 'Bangkok';
  return {
    branch,
    branchLabel: isBangkok ? 'สาขากรุงเทพฯ (Bangkok)' : 'สาขาระยอง (Rayong)',
    // Default branch reference points; Admin can update via "ใช้พิกัดปัจจุบันของฉัน"
    latitude: isBangkok ? 13.756331 : 12.681396,
    longitude: isBangkok ? 100.501765 : 101.281626,
    radiusMeters: 100,
    maxAccuracyMeters: 200,
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    graceMinutes: 15,
    otStepMinutes: 30,
    defaultOtMultiplier: 1.5,
    defaultDayOffOtRule: 'count_all',
    defaultDayOffOtMultiplier: 2,
    defaultDayOffOtMinMinutes: 30,
    defaultDayOffDeductBreak: true,
    shiftTemplates: [
      createDefaultShiftTemplate({
        id: 'tpl_default',
        name: 'Default (ค่ามาตรฐานสาขา)',
        checkInTime: '08:00',
        checkOutTime: '17:00',
        breakMinutes: 60,
        graceMinutes: 15,
        otStepMinutes: 30,
        otMultiplier: 1.5,
        dayOffOtRule: 'count_all',
        dayOffOtMultiplier: 2,
        dayOffOtMinMinutes: 30,
        dayOffDeductBreak: true,
      }),
    ],
    holidayOverrides: [],
    employeeShifts: {},
    autoCheckinEnabled: true,
    autoCheckoutEnabled: false,
    requireSelfieDefault: true,
    deviceBindingEnabled: true,
    staleCheckoutOtCutoffHours: 2,
    isConfigured: false,
  };
};

const normalizeEmployeeShiftEntry = (
  raw: any,
  keyName: string,
  defaults: {
    shiftStartTime: string;
    shiftEndTime: string;
    graceMinutes: number;
    otStepMinutes: number;
  }
): EmployeeShiftConfig => {
  const grace = Number(raw?.graceMinutes);
  const otStep = Number(raw?.otStepMinutes);

  let weeklySchedule: Partial<Record<DayOfWeekKey, string>> | undefined = undefined;
  if (raw?.weeklySchedule && typeof raw.weeklySchedule === 'object') {
    const cleanWeekly: Partial<Record<DayOfWeekKey, string>> = {};
    DAY_OF_WEEK_LIST.forEach((d) => {
      const v = raw.weeklySchedule[d.key];
      if (typeof v === 'string' && v.trim()) {
        cleanWeekly[d.key] = v.trim();
      }
    });
    if (Object.keys(cleanWeekly).length > 0) {
      weeklySchedule = cleanWeekly;
    }
  }

  let shiftTemplateIds: string[] | undefined = undefined;
  if (Array.isArray(raw?.shiftTemplateIds)) {
    const cleaned = Array.from(
      new Set<string>(
        raw.shiftTemplateIds
          .filter(
            (v: any): v is string =>
              typeof v === 'string' && v.trim() !== '' && v.trim() !== 'BRANCH_DEFAULT'
          )
          .map((v: string) => v.trim())
      )
    );
    if (cleaned.length > 0) shiftTemplateIds = cleaned;
  }

  const legacyTplId =
    typeof raw?.shiftTemplateId === 'string' &&
    raw.shiftTemplateId.trim() &&
    raw.shiftTemplateId.trim() !== 'BRANCH_DEFAULT'
      ? raw.shiftTemplateId.trim()
      : undefined;

  if (!shiftTemplateIds && legacyTplId) {
    shiftTemplateIds = [legacyTplId];
  }
  const primaryTemplateId = shiftTemplateIds?.[0] || legacyTplId;

  const assignmentMode =
    raw?.assignmentMode === 'template' ||
    raw?.assignmentMode === 'weekly' ||
    raw?.assignmentMode === 'custom' ||
    raw?.assignmentMode === 'branch_default'
      ? raw.assignmentMode
      : weeklySchedule
        ? 'weekly'
        : primaryTemplateId
          ? 'template'
          : undefined;

  return {
    userId: typeof raw?.userId === 'string' ? raw.userId : undefined,
    userName:
      typeof raw?.userName === 'string' && raw.userName.trim()
        ? raw.userName.trim()
        : keyName,
    userRole: typeof raw?.userRole === 'string' ? raw.userRole : undefined,
    shiftStartTime:
      typeof raw?.shiftStartTime === 'string' && /^\d{2}:\d{2}$/.test(raw.shiftStartTime)
        ? raw.shiftStartTime
        : defaults.shiftStartTime,
    shiftEndTime:
      typeof raw?.shiftEndTime === 'string' && /^\d{2}:\d{2}$/.test(raw.shiftEndTime)
        ? raw.shiftEndTime
        : defaults.shiftEndTime,
    graceMinutes:
      Number.isFinite(grace) && grace >= 0 ? grace : defaults.graceMinutes,
    otStepMinutes:
      Number.isFinite(otStep) && otStep >= 0 ? otStep : defaults.otStepMinutes,
    ignored: Boolean(raw?.ignored),
    assignmentMode,
    shiftTemplateId: primaryTemplateId,
    shiftTemplateIds,
    weeklySchedule,
    dayOffDays: normalizeDayOffDays(raw?.dayOffDays),
    otMultiplier:
      raw?.otMultiplier !== undefined && raw?.otMultiplier !== null
        ? normalizeOtMultiplier(raw.otMultiplier)
        : undefined,
    dayOffOtMultiplier:
      raw?.dayOffOtMultiplier !== undefined && raw?.dayOffOtMultiplier !== null
        ? normalizeOtMultiplier(raw.dayOffOtMultiplier, 2)
        : undefined,
    requireSelfie:
      typeof raw?.requireSelfie === 'boolean' ? raw.requireSelfie : undefined,
    bypassDeviceBinding: Boolean(raw?.bypassDeviceBinding),
  };
};

export const normalizeGeofenceConfig = (
  raw: any,
  branch: string
): BranchGeofenceConfig => {
  const base = getDefaultGeofenceConfig(branch);
  if (!raw || typeof raw !== 'object') return base;

  const lat = Number(raw.latitude);
  const lng = Number(raw.longitude);
  const rad = Number(raw.radiusMeters);
  const maxAcc = Number(raw.maxAccuracyMeters);
  const grace = Number(raw.graceMinutes);
  const otStep = Number(raw.otStepMinutes);

  const shiftStartTime =
    typeof raw.shiftStartTime === 'string' && /^\d{2}:\d{2}$/.test(raw.shiftStartTime)
      ? raw.shiftStartTime
      : base.shiftStartTime;
  const shiftEndTime =
    typeof raw.shiftEndTime === 'string' && /^\d{2}:\d{2}$/.test(raw.shiftEndTime)
      ? raw.shiftEndTime
      : base.shiftEndTime;
  const graceMinutes =
    Number.isFinite(grace) && grace >= 0 ? grace : base.graceMinutes;
  const otStepMinutes =
    Number.isFinite(otStep) && otStep >= 0 ? otStep : base.otStepMinutes;
  const defaultOtMultiplier = normalizeOtMultiplier(raw.defaultOtMultiplier, 1.5);
  const defaultDayOffOtRule = normalizeDayOffOtRule(raw.defaultDayOffOtRule, 'count_all');
  const defaultDayOffOtMultiplier = normalizeOtMultiplier(raw.defaultDayOffOtMultiplier, 2);
  const defaultDayOffOtMinMinutes = Number.isFinite(Number(raw.defaultDayOffOtMinMinutes))
    ? Math.max(0, Number(raw.defaultDayOffOtMinMinutes))
    : 30;
  const defaultDayOffDeductBreak =
    typeof raw.defaultDayOffDeductBreak === 'boolean' ? raw.defaultDayOffDeductBreak : true;
  const staleCheckoutOtCutoffHours = normalizeStaleCheckoutCutoffHours(
    raw.staleCheckoutOtCutoffHours,
    2
  );

  let shiftTemplates: ShiftTemplate[] = [];
  if (Array.isArray(raw.shiftTemplates) && raw.shiftTemplates.length > 0) {
    shiftTemplates = raw.shiftTemplates
      .filter((t: any) => t && typeof t === 'object')
      .map((t: any) =>
        normalizeShiftTemplate(t, {
          checkInTime: shiftStartTime,
          checkOutTime: shiftEndTime,
          graceMinutes,
          otStepMinutes,
          otMultiplier: defaultOtMultiplier,
          dayOffOtRule: defaultDayOffOtRule,
          dayOffOtMultiplier: defaultDayOffOtMultiplier,
          dayOffOtMinMinutes: defaultDayOffOtMinMinutes,
          dayOffDeductBreak: defaultDayOffDeductBreak,
          staleCheckoutOtCutoffHours,
        })
      );
  }
  if (shiftTemplates.length === 0) {
    shiftTemplates = [
      createDefaultShiftTemplate({
        id: 'tpl_default',
        name: 'Default (ค่ามาตรฐานสาขา)',
        checkInTime: shiftStartTime,
        checkOutTime: shiftEndTime,
        breakMinutes: 60,
        graceMinutes,
        otStepMinutes,
        otMultiplier: defaultOtMultiplier,
        dayOffOtRule: defaultDayOffOtRule,
        dayOffOtMultiplier: defaultDayOffOtMultiplier,
        dayOffOtMinMinutes: defaultDayOffOtMinMinutes,
        dayOffDeductBreak: defaultDayOffDeductBreak,
        staleCheckoutOtCutoffHours,
      }),
    ];
  }

  const holidayOverrides: HolidayOtOverride[] = Array.isArray(raw.holidayOverrides)
    ? raw.holidayOverrides
        .filter((h: any) => h && typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.date))
        .map((h: any, idx: number) => ({
          id: typeof h.id === 'string' && h.id.trim() ? h.id : `hol_${idx}_${h.date}`,
          date: h.date,
          label: typeof h.label === 'string' && h.label.trim() ? h.label.trim() : 'วันหยุดพิเศษ',
          otMultiplier: normalizeOtMultiplier(h.otMultiplier, 3),
        }))
    : [];

  const shiftOverrides: ShiftDateOverride[] = Array.isArray(raw.shiftOverrides)
    ? raw.shiftOverrides
        .filter(
          (o: any) =>
            o &&
            typeof o.targetDate === 'string' &&
            /^\d{4}-\d{2}-\d{2}$/.test(o.targetDate) &&
            typeof o.userName === 'string' &&
            o.userName.trim() &&
            (o.overrideKind === 'work_day' ||
              o.overrideKind === 'day_off' ||
              o.overrideKind === 'shift_template')
        )
        .map((o: any, idx: number) => ({
          id: typeof o.id === 'string' && o.id.trim() ? o.id : `ovr_${idx}_${o.targetDate}`,
          branch: typeof o.branch === 'string' && o.branch.trim() ? o.branch : branch,
          userName: o.userName.trim(),
          targetDate: o.targetDate,
          overrideKind: o.overrideKind as ShiftOverrideKind,
          shiftTemplateId:
            typeof o.shiftTemplateId === 'string' && o.shiftTemplateId.trim()
              ? o.shiftTemplateId.trim()
              : undefined,
          shiftStartTime:
            typeof o.shiftStartTime === 'string' && /^\d{2}:\d{2}$/.test(o.shiftStartTime)
              ? o.shiftStartTime
              : undefined,
          shiftEndTime:
            typeof o.shiftEndTime === 'string' && /^\d{2}:\d{2}$/.test(o.shiftEndTime)
              ? o.shiftEndTime
              : undefined,
          label: typeof o.label === 'string' && o.label.trim() ? o.label.trim() : undefined,
          sourceSwapId:
            typeof o.sourceSwapId === 'string' && o.sourceSwapId.trim()
              ? o.sourceSwapId.trim()
              : undefined,
          createdBy: typeof o.createdBy === 'string' ? o.createdBy : undefined,
          createdAt:
            typeof o.createdAt === 'string' && o.createdAt ? o.createdAt : new Date().toISOString(),
        }))
    : [];

  const normalizedShifts: Record<string, EmployeeShiftConfig> = {};
  if (raw.employeeShifts && typeof raw.employeeShifts === 'object' && !Array.isArray(raw.employeeShifts)) {
    Object.entries(raw.employeeShifts).forEach(([k, val]) => {
      if (!k || !val || typeof val !== 'object') return;
      const entry = normalizeEmployeeShiftEntry(val, k, {
        shiftStartTime,
        shiftEndTime,
        graceMinutes,
        otStepMinutes,
      });
      normalizedShifts[entry.userName] = entry;
    });
  }

  return {
    branch: raw.branch || branch,
    branchLabel:
      typeof raw.branchLabel === 'string' && raw.branchLabel.trim()
        ? raw.branchLabel
        : base.branchLabel,
    latitude: Number.isFinite(lat) ? lat : base.latitude,
    longitude: Number.isFinite(lng) ? lng : base.longitude,
    radiusMeters: Number.isFinite(rad) && rad >= 10 ? rad : base.radiusMeters,
    maxAccuracyMeters:
      Number.isFinite(maxAcc) && maxAcc >= 20 ? maxAcc : base.maxAccuracyMeters,
    shiftStartTime,
    shiftEndTime,
    graceMinutes,
    otStepMinutes,
    defaultOtMultiplier,
    defaultDayOffOtRule,
    defaultDayOffOtMultiplier,
    defaultDayOffOtMinMinutes,
    defaultDayOffDeductBreak,
    shiftTemplates,
    holidayOverrides,
    shiftOverrides,
    employeeShifts: normalizedShifts,
    autoCheckinEnabled:
      typeof raw.autoCheckinEnabled === 'boolean'
        ? raw.autoCheckinEnabled
        : base.autoCheckinEnabled,
    autoCheckoutEnabled:
      typeof raw.autoCheckoutEnabled === 'boolean'
        ? raw.autoCheckoutEnabled
        : base.autoCheckoutEnabled,
    requireSelfieDefault:
      typeof raw.requireSelfieDefault === 'boolean'
        ? raw.requireSelfieDefault
        : base.requireSelfieDefault,
    deviceBindingEnabled:
      typeof raw.deviceBindingEnabled === 'boolean'
        ? raw.deviceBindingEnabled
        : base.deviceBindingEnabled,
    staleCheckoutOtCutoffHours,
    isConfigured: typeof raw.isConfigured === 'boolean' ? raw.isConfigured : true,
    updatedBy: raw.updatedBy,
    updatedAt: raw.updatedAt,
  };
};

export interface ResolvedEmployeeShift {
  shiftStartTime: string;
  shiftEndTime: string;
  graceMinutes: number;
  otStepMinutes: number;
  otMultiplier: OtMultiplier;
  otTierEnabled: boolean;
  otTierMode: OtTierStartMode;
  otRateTiers: OtRateTierRule[];
  empHasExplicitOtMultiplier?: boolean;
  shiftName: string;
  shiftTemplateId?: string;
  scheduleType: 'standard' | 'flexible' | 'overtime';
  breakMinutes: number;
  workMinutes: number;
  earlyInRule: 'ignore' | 'count_ot';
  earlyInThresholdMinutes: number;
  earlyInMinOtMinutes: number;
  lateOutRule: 'ignore' | 'count_ot';
  lateOutThresholdMinutes: number;
  lateOutMinOtMinutes: number;
  otCalculationMode: 'step' | 'actual';
  requireMinDailyWorkForOt: boolean;
  minDailyWorkMinutesForOt: number;
  dayOffOtRule: DayOffOtRule;
  dayOffOtMinMinutes: number;
  dayOffDeductBreak: boolean;
  staleCheckoutOtCutoffHours: number;
  isOvertimeSchedule: boolean;
  isDayOff: boolean;
  isHolidayOverride: boolean;
  holidayLabel?: string;
  isSwapOverride?: boolean;
  swapKind?: ShiftOverrideKind;
  swapLabel?: string;
  isCustom: boolean;
  ignored: boolean;
  requireSelfie: boolean;
  bypassDeviceBinding: boolean;
}

/**
 * Resolves effective shift & OT settings for a specific employee on a given date,
 * supporting weekly schedules, multiple reusable shift templates per employee matched by applicableDays,
 * per-employee bound days off across all assignment modes, custom per-employee overrides,
 * and Day-Off / holiday OT multiplier overrides while remaining 100% compatible with legacy entries.
 */
export const resolveEmployeeShift = (
  config: BranchGeofenceConfig,
  userName?: string,
  targetDate: Date = new Date()
): ResolvedEmployeeShift => {
  const defaultTemplate =
    config.shiftTemplates?.find((t) => t.id === 'tpl_default') || config.shiftTemplates?.[0];
  const baseMultiplier = normalizeOtMultiplier(
    config.defaultOtMultiplier ?? defaultTemplate?.otMultiplier,
    1.5
  );
  const branchDayOffRule = normalizeDayOffOtRule(
    config.defaultDayOffOtRule ?? defaultTemplate?.dayOffOtRule,
    'count_all'
  );
  const branchDayOffMultiplier = normalizeOtMultiplier(
    config.defaultDayOffOtMultiplier ?? defaultTemplate?.dayOffOtMultiplier,
    2
  );
  const branchDayOffMinMinutes = Number.isFinite(
    Number(config.defaultDayOffOtMinMinutes ?? defaultTemplate?.dayOffOtMinMinutes)
  )
    ? Math.max(0, Number(config.defaultDayOffOtMinMinutes ?? defaultTemplate?.dayOffOtMinMinutes))
    : 30;
  const branchDayOffDeductBreak =
    typeof (config.defaultDayOffDeductBreak ?? defaultTemplate?.dayOffDeductBreak) === 'boolean'
      ? Boolean(config.defaultDayOffDeductBreak ?? defaultTemplate?.dayOffDeductBreak)
      : true;
  const branchSelfieDefault =
    typeof config.requireSelfieDefault === 'boolean' ? config.requireSelfieDefault : true;
  const branchStaleCutoffHours = normalizeStaleCheckoutCutoffHours(
    config.staleCheckoutOtCutoffHours ?? defaultTemplate?.staleCheckoutOtCutoffHours,
    2
  );

  const dateYMD = toDateYMD(targetDate);
  const dayKey = getDayOfWeekKey(targetDate);
  const holidayOverride = config.holidayOverrides?.find((h) => h.date === dateYMD);

  const buildFromTemplate = (
    tpl: ShiftTemplate,
    opts: {
      isCustom: boolean;
      ignored: boolean;
      empOtMultiplier?: OtMultiplier;
      isDayOff?: boolean;
      requireSelfie?: boolean;
      bypassDeviceBinding?: boolean;
    }
  ): ResolvedEmployeeShift => {
    const resolvedMultiplier = holidayOverride
      ? holidayOverride.otMultiplier
      : opts.empOtMultiplier
        ? normalizeOtMultiplier(opts.empOtMultiplier, tpl.otMultiplier)
        : normalizeOtMultiplier(tpl.otMultiplier, baseMultiplier);
    const hasExplicitEmpOverride = Boolean(!holidayOverride && !opts.isDayOff && opts.empOtMultiplier);
    const useTiers = Boolean(
      tpl.otTierEnabled && !holidayOverride && !opts.isDayOff && !hasExplicitEmpOverride
    );

    return {
      shiftStartTime: tpl.checkInTime,
      shiftEndTime: tpl.checkOutTime,
      graceMinutes: tpl.graceMinutes,
      otStepMinutes: tpl.otStepMinutes,
      otMultiplier: resolvedMultiplier,
      otTierEnabled: useTiers,
      otTierMode: tpl.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
      otRateTiers: normalizeOtRateTiers(tpl.otRateTiers, tpl.checkInTime, tpl.checkOutTime),
      empHasExplicitOtMultiplier: hasExplicitEmpOverride,
      shiftName: holidayOverride ? `${tpl.name} (${holidayOverride.label})` : tpl.name,
      shiftTemplateId: tpl.id,
      scheduleType: tpl.scheduleType,
      breakMinutes: tpl.breakMinutes,
      workMinutes: tpl.workMinutes,
      earlyInRule: tpl.earlyInRule,
      earlyInThresholdMinutes: tpl.earlyInThresholdMinutes,
      earlyInMinOtMinutes: tpl.earlyInMinOtMinutes,
      lateOutRule: tpl.lateOutRule,
      lateOutThresholdMinutes: tpl.lateOutThresholdMinutes,
      lateOutMinOtMinutes: tpl.lateOutMinOtMinutes,
      otCalculationMode: tpl.otCalculationMode,
      requireMinDailyWorkForOt: Boolean(tpl.requireMinDailyWorkForOt),
      minDailyWorkMinutesForOt: Number.isFinite(Number(tpl.minDailyWorkMinutesForOt))
        ? Math.max(0, Number(tpl.minDailyWorkMinutesForOt))
        : 480,
      dayOffOtRule: normalizeDayOffOtRule(tpl.dayOffOtRule, branchDayOffRule),
      dayOffOtMinMinutes: Number.isFinite(Number(tpl.dayOffOtMinMinutes))
        ? Math.max(0, Number(tpl.dayOffOtMinMinutes))
        : branchDayOffMinMinutes,
      dayOffDeductBreak:
        typeof tpl.dayOffDeductBreak === 'boolean'
          ? tpl.dayOffDeductBreak
          : branchDayOffDeductBreak,
      staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
        tpl.staleCheckoutOtCutoffHours,
        branchStaleCutoffHours
      ),
      isOvertimeSchedule: tpl.isOvertimeSchedule || tpl.scheduleType === 'overtime',
      isDayOff: Boolean(opts.isDayOff),
      isHolidayOverride: Boolean(holidayOverride),
      holidayLabel: holidayOverride?.label,
      isCustom: opts.isCustom,
      ignored: opts.ignored,
      requireSelfie:
        typeof opts.requireSelfie === 'boolean' ? opts.requireSelfie : branchSelfieDefault,
      bypassDeviceBinding: Boolean(opts.bypassDeviceBinding),
    };
  };

  const defaultDayExcluded =
    Boolean(defaultTemplate) &&
    !normalizeApplicableDays(defaultTemplate!.applicableDays).includes(dayKey);

  const fallbackStart = config.shiftStartTime || defaultTemplate?.checkInTime || '08:00';
  const fallbackEnd = config.shiftEndTime || defaultTemplate?.checkOutTime || '17:00';
  const fallback: ResolvedEmployeeShift = {
    shiftStartTime: fallbackStart,
    shiftEndTime: fallbackEnd,
    graceMinutes: config.graceMinutes ?? defaultTemplate?.graceMinutes ?? 15,
    otStepMinutes: config.otStepMinutes ?? defaultTemplate?.otStepMinutes ?? 30,
    otMultiplier: holidayOverride
      ? holidayOverride.otMultiplier
      : defaultDayExcluded
        ? branchDayOffMultiplier
        : baseMultiplier,
    otTierEnabled: Boolean(
      !holidayOverride && !defaultDayExcluded && defaultTemplate?.otTierEnabled
    ),
    otTierMode:
      defaultTemplate?.otTierMode === 'worked_hours' ? 'worked_hours' : 'clock_time',
    otRateTiers: normalizeOtRateTiers(
      defaultTemplate?.otRateTiers,
      fallbackStart,
      fallbackEnd
    ),
    shiftName: holidayOverride
      ? `${defaultDayExcluded ? 'วันหยุด' : defaultTemplate?.name || 'กะมาตรฐานสาขา'} (${holidayOverride.label})`
      : defaultDayExcluded
        ? 'วันหยุดตามตารางสาขา (ทำงานคิด OT)'
        : defaultTemplate?.name || 'กะมาตรฐานสาขา',
    shiftTemplateId: defaultTemplate?.id,
    scheduleType: defaultTemplate?.scheduleType || 'standard',
    breakMinutes: defaultTemplate?.breakMinutes ?? 60,
    workMinutes:
      defaultTemplate?.workMinutes ??
      computeShiftWorkMinutes(fallbackStart, fallbackEnd, 60),
    earlyInRule: defaultTemplate?.earlyInRule || 'ignore',
    earlyInThresholdMinutes: defaultTemplate?.earlyInThresholdMinutes ?? 0,
    earlyInMinOtMinutes: defaultTemplate?.earlyInMinOtMinutes ?? 30,
    lateOutRule: defaultTemplate?.lateOutRule || 'count_ot',
    lateOutThresholdMinutes: defaultTemplate?.lateOutThresholdMinutes ?? 0,
    lateOutMinOtMinutes: defaultTemplate?.lateOutMinOtMinutes ?? 30,
    otCalculationMode: defaultTemplate?.otCalculationMode || 'step',
    requireMinDailyWorkForOt: defaultDayExcluded
      ? false
      : Boolean(defaultTemplate?.requireMinDailyWorkForOt),
    minDailyWorkMinutesForOt: Number.isFinite(Number(defaultTemplate?.minDailyWorkMinutesForOt))
      ? Math.max(0, Number(defaultTemplate?.minDailyWorkMinutesForOt))
      : 480,
    dayOffOtRule: branchDayOffRule,
    dayOffOtMinMinutes: branchDayOffMinMinutes,
    dayOffDeductBreak: branchDayOffDeductBreak,
    staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
      defaultTemplate?.staleCheckoutOtCutoffHours,
      branchStaleCutoffHours
    ),
    isOvertimeSchedule:
      (defaultDayExcluded && branchDayOffRule !== 'ignore') ||
      Boolean(defaultTemplate?.isOvertimeSchedule),
    isDayOff: defaultDayExcluded,
    isHolidayOverride: Boolean(holidayOverride),
    holidayLabel: holidayOverride?.label,
    isCustom: false,
    ignored: false,
    requireSelfie: branchSelfieDefault,
    bypassDeviceBinding: false,
  };

  const target = userName ? userName.trim().toLowerCase() : '';
  const matched =
    target && config.employeeShifts
      ? config.employeeShifts[userName!] ||
        Object.values(config.employeeShifts).find(
          (s) => s.userName.trim().toLowerCase() === target
        )
      : undefined;

  const matchedShiftOverride =
    target && Array.isArray(config.shiftOverrides)
      ? config.shiftOverrides.find(
          (o) => o.targetDate === dateYMD && o.userName.trim().toLowerCase() === target
        )
      : undefined;

  if (!matched && !matchedShiftOverride) return fallback;

  const isIgnored = Boolean(matched?.ignored);
  const empRequireSelfie =
    typeof matched?.requireSelfie === 'boolean' ? matched.requireSelfie : branchSelfieDefault;
  const empBypassBinding = Boolean(matched?.bypassDeviceBinding);
  const templates = config.shiftTemplates || [];
  const empDayOffDays = matched ? normalizeDayOffDays(matched.dayOffDays) || [] : [];
  const isExplicitEmployeeDayOff = empDayOffDays.includes(dayKey);

  const buildDayOffShift = (
    label: string,
    refTpl?: ShiftTemplate,
    customOpts?: {
      shiftStartTime?: string;
      shiftEndTime?: string;
      otStepMinutes?: number;
      graceMinutes?: number;
    }
  ): ResolvedEmployeeShift => {
    const rule = normalizeDayOffOtRule(refTpl?.dayOffOtRule, branchDayOffRule);
    const minMins = Number.isFinite(Number(refTpl?.dayOffOtMinMinutes))
      ? Math.max(0, Number(refTpl!.dayOffOtMinMinutes))
      : branchDayOffMinMinutes;
    const deductBreak =
      typeof refTpl?.dayOffDeductBreak === 'boolean'
        ? refTpl.dayOffDeductBreak
        : branchDayOffDeductBreak;
    const offRate = holidayOverride
      ? holidayOverride.otMultiplier
      : matched?.dayOffOtMultiplier
        ? normalizeOtMultiplier(matched.dayOffOtMultiplier, 2)
        : refTpl?.dayOffOtMultiplier
          ? normalizeOtMultiplier(refTpl.dayOffOtMultiplier, 2)
          : branchDayOffMultiplier;

    const startTime = customOpts?.shiftStartTime || refTpl?.checkInTime || fallback.shiftStartTime;
    const endTime = customOpts?.shiftEndTime || refTpl?.checkOutTime || fallback.shiftEndTime;
    const breakMins = refTpl?.breakMinutes ?? fallback.breakMinutes;

    return {
      ...fallback,
      shiftStartTime: startTime,
      shiftEndTime: endTime,
      graceMinutes: customOpts?.graceMinutes ?? refTpl?.graceMinutes ?? fallback.graceMinutes,
      otStepMinutes: customOpts?.otStepMinutes ?? refTpl?.otStepMinutes ?? fallback.otStepMinutes,
      otCalculationMode: refTpl?.otCalculationMode ?? fallback.otCalculationMode,
      breakMinutes: breakMins,
      workMinutes: computeShiftWorkMinutes(startTime, endTime, breakMins),
      otMultiplier: offRate,
      shiftName: holidayOverride
        ? `วันหยุด (${holidayOverride.label})`
        : rule === 'ignore'
          ? label.replace(' (ทำงานคิด OT)', ' (ไม่คิด OT)')
          : label,
      shiftTemplateId: refTpl?.id ?? fallback.shiftTemplateId,
      requireMinDailyWorkForOt: Boolean(refTpl?.requireMinDailyWorkForOt),
      minDailyWorkMinutesForOt: Number.isFinite(Number(refTpl?.minDailyWorkMinutesForOt))
        ? Math.max(0, Number(refTpl!.minDailyWorkMinutesForOt))
        : fallback.minDailyWorkMinutesForOt,
      dayOffOtRule: rule,
      dayOffOtMinMinutes: minMins,
      dayOffDeductBreak: deductBreak,
      staleCheckoutOtCutoffHours: normalizeStaleCheckoutCutoffHours(
        refTpl?.staleCheckoutOtCutoffHours,
        branchStaleCutoffHours
      ),
      isOvertimeSchedule: rule !== 'ignore',
      isDayOff: true,
      isHolidayOverride: Boolean(holidayOverride),
      holidayLabel: holidayOverride?.label,
      isCustom: true,
      ignored: isIgnored,
      requireSelfie: empRequireSelfie,
      bypassDeviceBinding: empBypassBinding,
    };
  };

  // Layer 2 Priority: Approved Date-Specific Shift / Day-Off Swap Override
  if (matchedShiftOverride) {
    const pickEmployeeWorkingTemplate = (): ShiftTemplate | undefined => {
      if (matchedShiftOverride.shiftTemplateId) {
        const explicitTpl = templates.find((t) => t.id === matchedShiftOverride.shiftTemplateId);
        if (explicitTpl) return explicitTpl;
      }
      if (matched?.assignmentMode === 'weekly' && matched.weeklySchedule) {
        const dayAssign = matched.weeklySchedule[dayKey];
        if (dayAssign && dayAssign !== 'OFF' && dayAssign !== 'BRANCH_DEFAULT') {
          const found = templates.find((t) => t.id === dayAssign);
          if (found) return found;
        }
        const firstId = Object.values(matched.weeklySchedule).find(
          (v) => v && v !== 'OFF' && v !== 'BRANCH_DEFAULT'
        );
        if (firstId) {
          const found = templates.find((t) => t.id === firstId);
          if (found) return found;
        }
      }
      const empBoundIds =
        matched?.shiftTemplateIds && matched.shiftTemplateIds.length > 0
          ? matched.shiftTemplateIds
          : matched?.shiftTemplateId && matched.shiftTemplateId !== 'BRANCH_DEFAULT'
            ? [matched.shiftTemplateId]
            : [];
      if (empBoundIds.length > 0) {
        const found = templates.find((t) => t.id === empBoundIds[0]);
        if (found) return found;
      }
      return defaultTemplate;
    };

    const targetTpl = pickEmployeeWorkingTemplate();
    if (matchedShiftOverride.overrideKind === 'day_off') {
      const swapDayOff = buildDayOffShift(
        matchedShiftOverride.label || 'วันหยุดสลับเวร (ทำงานคิด OT)',
        targetTpl
      );
      return {
        ...swapDayOff,
        isSwapOverride: true,
        swapKind: 'day_off',
        swapLabel: matchedShiftOverride.label || 'วันหยุดสลับเวร',
      };
    }

    // overrideKind === 'work_day' | 'shift_template' -> Normal scheduled working shift (regular OT rules, NOT day-off 2x!)
    const swapTag = matchedShiftOverride.label || 'สลับเวร';
    if (!matchedShiftOverride.shiftTemplateId && matched?.assignmentMode === 'custom') {
      const resolvedStart = matched.shiftStartTime || fallback.shiftStartTime;
      const resolvedEnd = matched.shiftEndTime || fallback.shiftEndTime;
      const resolvedGrace =
        typeof matched.graceMinutes === 'number' && matched.graceMinutes >= 0
          ? matched.graceMinutes
          : fallback.graceMinutes;
      const resolvedStep =
        typeof matched.otStepMinutes === 'number' && matched.otStepMinutes >= 0
          ? matched.otStepMinutes
          : fallback.otStepMinutes;
      return {
        ...fallback,
        shiftStartTime: resolvedStart,
        shiftEndTime: resolvedEnd,
        graceMinutes: resolvedGrace,
        otStepMinutes: resolvedStep,
        otMultiplier: holidayOverride
          ? holidayOverride.otMultiplier
          : matched.otMultiplier
            ? normalizeOtMultiplier(matched.otMultiplier, fallback.otMultiplier)
            : fallback.otMultiplier,
        otTierEnabled: false,
        empHasExplicitOtMultiplier: Boolean(matched.otMultiplier),
        shiftName: `กะกำหนดเอง (${swapTag})`,
        workMinutes: computeShiftWorkMinutes(resolvedStart, resolvedEnd, fallback.breakMinutes),
        isDayOff: false,
        isOvertimeSchedule: false,
        isSwapOverride: true,
        swapKind: matchedShiftOverride.overrideKind,
        swapLabel: swapTag,
        isCustom: true,
        ignored: isIgnored,
        requireSelfie: empRequireSelfie,
        bypassDeviceBinding: empBypassBinding,
      };
    }

    if (targetTpl) {
      const built = buildFromTemplate(targetTpl, {
        isCustom: true,
        ignored: isIgnored,
        empOtMultiplier: matched?.otMultiplier,
        isDayOff: false,
        requireSelfie: empRequireSelfie,
        bypassDeviceBinding: empBypassBinding,
      });
      return {
        ...built,
        shiftName: `${targetTpl.name} (${swapTag})`,
        isDayOff: false,
        isOvertimeSchedule: Boolean(targetTpl.isOvertimeSchedule || targetTpl.scheduleType === 'overtime'),
        isSwapOverride: true,
        swapKind: matchedShiftOverride.overrideKind,
        swapLabel: swapTag,
      };
    }

    return {
      ...fallback,
      shiftStartTime: matchedShiftOverride.shiftStartTime || fallback.shiftStartTime,
      shiftEndTime: matchedShiftOverride.shiftEndTime || fallback.shiftEndTime,
      otMultiplier: holidayOverride
        ? holidayOverride.otMultiplier
        : matched?.otMultiplier
          ? normalizeOtMultiplier(matched.otMultiplier, fallback.otMultiplier)
          : fallback.otMultiplier,
      shiftName: `${fallback.shiftName} (${swapTag})`,
      isDayOff: false,
      isOvertimeSchedule: false,
      isSwapOverride: true,
      swapKind: matchedShiftOverride.overrideKind,
      swapLabel: swapTag,
      isCustom: true,
      ignored: isIgnored,
      requireSelfie: empRequireSelfie,
      bypassDeviceBinding: empBypassBinding,
    };
  }

  if (!matched) return fallback;

  // 1. Weekly schedule mode (e.g., Mon-Fri Bar shift, Sat Bar shift, Sun OFF)
  if (matched.assignmentMode === 'weekly' && matched.weeklySchedule) {
    const assigned = matched.weeklySchedule[dayKey];
    const weeklyFirstTplId = Object.values(matched.weeklySchedule).find(
      (v) => v && v !== 'OFF' && v !== 'BRANCH_DEFAULT'
    );
    const refWeeklyTpl =
      (assigned && assigned !== 'OFF' && assigned !== 'BRANCH_DEFAULT'
        ? templates.find((t) => t.id === assigned)
        : undefined) ||
      (weeklyFirstTplId ? templates.find((t) => t.id === weeklyFirstTplId) : undefined) ||
      defaultTemplate;

    if (assigned === 'OFF' || isExplicitEmployeeDayOff) {
      return buildDayOffShift('วันหยุดประจำสัปดาห์ (ทำงานคิด OT)', refWeeklyTpl);
    }
    if (assigned && assigned !== 'BRANCH_DEFAULT') {
      const dayTpl = templates.find((t) => t.id === assigned);
      if (dayTpl) {
        return buildFromTemplate(dayTpl, {
          isCustom: true,
          ignored: isIgnored,
          empOtMultiplier: matched.otMultiplier,
          requireSelfie: empRequireSelfie,
          bypassDeviceBinding: empBypassBinding,
        });
      }
    }
  }

  // 2. Template assignment mode (supports 1 or MULTIPLE shift templates per employee, matched by applicableDays)
  const boundIds =
    matched.shiftTemplateIds && matched.shiftTemplateIds.length > 0
      ? matched.shiftTemplateIds
      : matched.shiftTemplateId && matched.shiftTemplateId !== 'BRANCH_DEFAULT'
        ? [matched.shiftTemplateId]
        : [];

  if (
    (matched.assignmentMode === 'template' || (!matched.assignmentMode && boundIds.length > 0)) &&
    boundIds.length > 0
  ) {
    const boundTemplates = boundIds
      .map((id) => templates.find((t) => t.id === id))
      .filter((t): t is ShiftTemplate => Boolean(t));

    if (boundTemplates.length > 0) {
      const { chosen } = pickTemplateForDay(boundTemplates, dayKey);
      const refTpl = chosen || boundTemplates[0] || defaultTemplate;
      if (isExplicitEmployeeDayOff) {
        return buildDayOffShift('วันหยุดประจำตัวพนักงาน (ทำงานคิด OT)', refTpl);
      }
      if (chosen) {
        return buildFromTemplate(chosen, {
          isCustom:
            boundTemplates.length > 1 ||
            chosen.id !== defaultTemplate?.id ||
            Boolean(matched.otMultiplier),
          ignored: isIgnored,
          empOtMultiplier: matched.otMultiplier,
          requireSelfie: empRequireSelfie,
          bypassDeviceBinding: empBypassBinding,
        });
      }
      // None of the employee's bound shift templates include this day of week -> Day Off
      return buildDayOffShift('วันหยุดตามตารางกะที่ผูกไว้ (ทำงานคิด OT)', refTpl);
    }
  }

  // 3. Branch default mode with optional OT multiplier & employee Day-Off binding
  if (matched.assignmentMode === 'branch_default' || !matched.assignmentMode) {
    if (isExplicitEmployeeDayOff) {
      return buildDayOffShift('วันหยุดประจำตัวพนักงาน (ทำงานคิด OT)', defaultTemplate);
    }
    if (defaultDayExcluded) {
      return buildDayOffShift('วันหยุดตามตารางสาขา (ทำงานคิด OT)', defaultTemplate);
    }
    return {
      ...fallback,
      otMultiplier: holidayOverride
        ? holidayOverride.otMultiplier
        : matched.otMultiplier
          ? normalizeOtMultiplier(matched.otMultiplier, baseMultiplier)
          : fallback.otMultiplier,
      otTierEnabled: Boolean(
        fallback.otTierEnabled && !holidayOverride && !matched.otMultiplier
      ),
      empHasExplicitOtMultiplier: Boolean(!holidayOverride && matched.otMultiplier),
      isCustom: Boolean(matched.otMultiplier),
      ignored: isIgnored,
      requireSelfie: empRequireSelfie,
      bypassDeviceBinding: empBypassBinding,
    };
  }

  // 4. Custom override / legacy custom employee entry
  const resolvedStart = matched.shiftStartTime || fallback.shiftStartTime;
  const resolvedEnd = matched.shiftEndTime || fallback.shiftEndTime;
  const resolvedGrace =
    typeof matched.graceMinutes === 'number' && matched.graceMinutes >= 0
      ? matched.graceMinutes
      : fallback.graceMinutes;
  const resolvedStep =
    typeof matched.otStepMinutes === 'number' && matched.otStepMinutes >= 0
      ? matched.otStepMinutes
      : fallback.otStepMinutes;

  if (isExplicitEmployeeDayOff) {
    return buildDayOffShift('วันหยุดประจำตัวพนักงาน (ทำงานคิด OT)', defaultTemplate, {
      shiftStartTime: resolvedStart,
      shiftEndTime: resolvedEnd,
      graceMinutes: resolvedGrace,
      otStepMinutes: resolvedStep,
    });
  }

  const isDiffFromDefault =
    resolvedStart !== fallback.shiftStartTime ||
    resolvedEnd !== fallback.shiftEndTime ||
    resolvedGrace !== fallback.graceMinutes ||
    resolvedStep !== fallback.otStepMinutes ||
    Boolean(matched.otMultiplier);

  return {
    ...fallback,
    shiftStartTime: resolvedStart,
    shiftEndTime: resolvedEnd,
    graceMinutes: resolvedGrace,
    otStepMinutes: resolvedStep,
    otMultiplier: holidayOverride
      ? holidayOverride.otMultiplier
      : matched.otMultiplier
        ? normalizeOtMultiplier(matched.otMultiplier, fallback.otMultiplier)
        : fallback.otMultiplier,
    otTierEnabled: false,
    empHasExplicitOtMultiplier: Boolean(matched.otMultiplier),
    shiftName: isDiffFromDefault ? 'กะกำหนดเอง (Custom)' : fallback.shiftName,
    workMinutes: computeShiftWorkMinutes(resolvedStart, resolvedEnd, fallback.breakMinutes),
    isCustom: isDiffFromDefault,
    ignored: isIgnored,
    requireSelfie: empRequireSelfie,
    bypassDeviceBinding: empBypassBinding,
  };
};

/**
 * Legacy helper: Computes floored OT minutes based on otStepMinutes (e.g. every 30 mins).
 */
export const calculateOtMinutes = (
  now: Date,
  shiftEndTime: string,
  otStepMinutes: number
): number => {
  if (!otStepMinutes || otStepMinutes <= 0) return 0;
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const endMinutes = parseHHMMToMinutes(shiftEndTime);
  const extraMinutes = currentMinutes - endMinutes;
  if (extraMinutes < otStepMinutes) return 0;
  return Math.floor(extraMinutes / otStepMinutes) * otStepMinutes;
};

const applyOtRoundingRule = (
  rawExtraMinutes: number,
  thresholdMinutes: number,
  minOtMinutes: number,
  mode: 'step' | 'actual',
  otStepMinutes: number
): number => {
  const afterThreshold = rawExtraMinutes - Math.max(0, thresholdMinutes || 0);
  if (afterThreshold <= 0) return 0;

  if (mode === 'actual') {
    const minReq = Math.max(0, minOtMinutes || 0);
    return afterThreshold >= minReq ? afterThreshold : 0;
  }

  // 'step' mode
  if (!otStepMinutes || otStepMinutes <= 0) return 0;
  const effectiveMin = Math.max(minOtMinutes || 0, otStepMinutes);
  if (afterThreshold < effectiveMin) return 0;
  return Math.floor(afterThreshold / otStepMinutes) * otStepMinutes;
};

export interface OtCalculationResult {
  totalMinutes: number;
  primaryMultiplier: OtMultiplier;
  breakdown: OtBreakdownMap;
}

const finalizeTieredSegments = (
  rawSegments: Array<{ multiplier: OtMultiplier; rawMinutes: number }>,
  minOtMinutes: number,
  mode: 'step' | 'actual',
  otStepMinutes: number,
  fallbackMultiplier: OtMultiplier
): OtCalculationResult => {
  const totalRaw = rawSegments.reduce((acc, s) => acc + Math.max(0, s.rawMinutes), 0);
  if (totalRaw <= 0) {
    return { totalMinutes: 0, primaryMultiplier: fallbackMultiplier, breakdown: {} };
  }

  if (mode === 'step') {
    if (!otStepMinutes || otStepMinutes <= 0) {
      return { totalMinutes: 0, primaryMultiplier: fallbackMultiplier, breakdown: {} };
    }
    const effectiveMin = Math.max(minOtMinutes || 0, otStepMinutes);
    if (totalRaw < effectiveMin) {
      return { totalMinutes: 0, primaryMultiplier: fallbackMultiplier, breakdown: {} };
    }
  } else {
    const minReq = Math.max(0, minOtMinutes || 0);
    if (totalRaw < minReq) {
      return { totalMinutes: 0, primaryMultiplier: fallbackMultiplier, breakdown: {} };
    }
  }

  const breakdown: OtBreakdownMap = {};
  let totalRounded = 0;

  rawSegments.forEach((seg) => {
    const raw = Math.max(0, Math.floor(seg.rawMinutes));
    if (raw <= 0) return;
    const rounded =
      mode === 'step' ? Math.floor(raw / otStepMinutes) * otStepMinutes : raw;
    if (rounded > 0) {
      breakdown[seg.multiplier] = (breakdown[seg.multiplier] || 0) + rounded;
      totalRounded += rounded;
    }
  });

  if (totalRounded <= 0) {
    return { totalMinutes: 0, primaryMultiplier: fallbackMultiplier, breakdown: {} };
  }

  const activeMults = ALL_OT_MULTIPLIERS.filter((m) => (breakdown[m] || 0) > 0);
  const primaryMultiplier =
    activeMults.length > 0 ? activeMults[activeMults.length - 1] : fallbackMultiplier;

  return {
    totalMinutes: totalRounded,
    primaryMultiplier,
    breakdown,
  };
};

const calculateSingleRateOtMinutes = (params: {
  checkOutDate: Date;
  checkInDate?: Date | null;
  shift: ResolvedEmployeeShift;
}): number => {
  const { checkOutDate, checkInDate, shift } = params;

  if (shift.otCalculationMode === 'step' && (!shift.otStepMinutes || shift.otStepMinutes <= 0)) {
    return 0;
  }

  const hasValidCheckIn = Boolean(checkInDate && !Number.isNaN(checkInDate.getTime()));

  // Day-off work OT handling (uses dayOffOtRule: 'count_all' | 'excess_only' | 'ignore')
  if (shift.isDayOff) {
    if (shift.dayOffOtRule === 'ignore') return 0;
    if (!hasValidCheckIn) return 0;
    const grossWorked = Math.max(
      0,
      Math.floor((checkOutDate.getTime() - checkInDate!.getTime()) / 60000)
    );
    const shouldDeductBreak = shift.dayOffDeductBreak !== false && shift.breakMinutes > 0;
    const minOtReq = Number.isFinite(shift.dayOffOtMinMinutes)
      ? Math.max(0, shift.dayOffOtMinMinutes)
      : shift.lateOutMinOtMinutes;

    if (shift.dayOffOtRule === 'excess_only') {
      const deductibleBreak = shouldDeductBreak
        ? Math.min(shift.breakMinutes, grossWorked)
        : 0;
      const netWorked = Math.max(0, grossWorked - deductibleBreak);
      const normalTarget = shift.requireMinDailyWorkForOt
        ? Math.max(0, shift.minDailyWorkMinutesForOt ?? 480)
        : Math.max(0, shift.workMinutes || 480);
      const excessMins = Math.max(0, netWorked - normalTarget);
      return applyOtRoundingRule(
        excessMins,
        0,
        minOtReq,
        shift.otCalculationMode,
        shift.otStepMinutes
      );
    }

    // 'count_all': count worked minutes on day off (deducting break when worked > 5 hrs)
    const deductibleBreak =
      shouldDeductBreak && grossWorked > 300 ? Math.min(shift.breakMinutes, grossWorked) : 0;
    const netWorked = Math.max(0, grossWorked - deductibleBreak);
    return applyOtRoundingRule(
      netWorked,
      0,
      minOtReq,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  // Overtime-only schedule: count total worked minutes as OT
  if (shift.isOvertimeSchedule) {
    if (!hasValidCheckIn) return 0;
    const grossWorked = Math.max(
      0,
      Math.floor((checkOutDate.getTime() - checkInDate!.getTime()) / 60000)
    );
    const deductibleBreak =
      grossWorked > 300 && shift.breakMinutes > 0 ? Math.min(shift.breakMinutes, grossWorked) : 0;
    const netWorked = Math.max(0, grossWorked - deductibleBreak);
    return applyOtRoundingRule(
      netWorked,
      shift.lateOutThresholdMinutes,
      shift.lateOutMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  const requireDailyMin = Boolean(shift.requireMinDailyWorkForOt);
  const dailyMinMinutes = Math.max(0, shift.minDailyWorkMinutesForOt ?? 480);

  // Flexible schedule: OT is extra minutes beyond target workMinutes (and daily minimum if enabled)
  if (shift.scheduleType === 'flexible' && hasValidCheckIn) {
    const grossWorked = Math.max(
      0,
      Math.floor((checkOutDate.getTime() - checkInDate!.getTime()) / 60000)
    );
    const deductibleBreak = requireDailyMin
      ? Math.max(0, shift.breakMinutes || 0)
      : grossWorked > shift.workMinutes + shift.breakMinutes
        ? shift.breakMinutes
        : 0;
    const netWorked = Math.max(0, grossWorked - deductibleBreak);
    const targetMinutes = requireDailyMin
      ? Math.max(shift.workMinutes, dailyMinMinutes)
      : shift.workMinutes;
    const extraMinutes = netWorked - targetMinutes;
    if (shift.lateOutRule === 'ignore') return 0;
    return applyOtRoundingRule(
      extraMinutes,
      shift.lateOutThresholdMinutes,
      shift.lateOutMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  // Standard shift with minimum daily net work hours check
  if (requireDailyMin) {
    if (!hasValidCheckIn) return 0;
    const grossWorked = Math.max(
      0,
      Math.floor((checkOutDate.getTime() - checkInDate!.getTime()) / 60000)
    );
    const netWorked = Math.max(0, grossWorked - Math.max(0, shift.breakMinutes || 0));
    const excessOverDailyMin = netWorked - dailyMinMinutes;
    if (excessOverDailyMin <= 0) return 0;

    let remainingBudget = excessOverDailyMin;
    let totalOt = 0;

    if (shift.lateOutRule === 'count_ot') {
      const startMins = parseHHMMToMinutes(shift.shiftStartTime);
      let endMins = parseHHMMToMinutes(shift.shiftEndTime);
      let currentMins = checkOutDate.getHours() * 60 + checkOutDate.getMinutes();
      if (endMins <= startMins) {
        endMins += 24 * 60;
        if (currentMins < startMins) currentMins += 24 * 60;
      }
      const rawLateOut = Math.max(0, currentMins - endMins);
      const effectiveLateOut = Math.min(rawLateOut, remainingBudget);
      remainingBudget = Math.max(0, remainingBudget - effectiveLateOut);
      totalOt += applyOtRoundingRule(
        effectiveLateOut,
        shift.lateOutThresholdMinutes,
        shift.lateOutMinOtMinutes,
        shift.otCalculationMode,
        shift.otStepMinutes
      );
    }

    if (shift.earlyInRule === 'count_ot' && remainingBudget > 0) {
      const checkInMins = checkInDate!.getHours() * 60 + checkInDate!.getMinutes();
      const startMins = parseHHMMToMinutes(shift.shiftStartTime);
      const rawEarlyIn = Math.max(0, startMins - checkInMins);
      const effectiveEarlyIn = Math.min(rawEarlyIn, remainingBudget);
      totalOt += applyOtRoundingRule(
        effectiveEarlyIn,
        shift.earlyInThresholdMinutes,
        shift.earlyInMinOtMinutes,
        shift.otCalculationMode,
        shift.otStepMinutes
      );
    }

    return totalOt;
  }

  let totalOt = 0;

  if (shift.earlyInRule === 'count_ot' && hasValidCheckIn) {
    const checkInMins = checkInDate!.getHours() * 60 + checkInDate!.getMinutes();
    const startMins = parseHHMMToMinutes(shift.shiftStartTime);
    const earlyMins = startMins - checkInMins;
    totalOt += applyOtRoundingRule(
      earlyMins,
      shift.earlyInThresholdMinutes,
      shift.earlyInMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  if (shift.lateOutRule === 'count_ot') {
    const startMins = parseHHMMToMinutes(shift.shiftStartTime);
    let endMins = parseHHMMToMinutes(shift.shiftEndTime);
    let currentMins = checkOutDate.getHours() * 60 + checkOutDate.getMinutes();
    if (endMins <= startMins) {
      endMins += 24 * 60;
      if (currentMins < startMins) currentMins += 24 * 60;
    }
    const extraMins = currentMins - endMins;
    totalOt += applyOtRoundingRule(
      extraMins,
      shift.lateOutThresholdMinutes,
      shift.lateOutMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  return totalOt;
};

/**
 * Computes OT breakdown across multiple rate tiers (1x, 1.5x, 2x, 3x) when enabled on the shift template,
 * or falls back cleanly to single-rate OT calculation for day-off, holiday override, and legacy shifts.
 */
export const calculateShiftOtBreakdown = (params: {
  checkOutDate: Date;
  checkInDate?: Date | null;
  shift: ResolvedEmployeeShift;
}): OtCalculationResult => {
  const { checkOutDate, checkInDate, shift } = params;

  if (shift.otCalculationMode === 'step' && (!shift.otStepMinutes || shift.otStepMinutes <= 0)) {
    return { totalMinutes: 0, primaryMultiplier: shift.otMultiplier, breakdown: {} };
  }

  const enabledTiers = (shift.otRateTiers || []).filter((t) => t.enabled);
  const canUseTiered =
    Boolean(shift.otTierEnabled) &&
    enabledTiers.length > 0 &&
    !shift.isDayOff &&
    !shift.isHolidayOverride &&
    !shift.empHasExplicitOtMultiplier;

  if (!canUseTiered) {
    const totalMinutes = calculateSingleRateOtMinutes(params);
    return {
      totalMinutes,
      primaryMultiplier: shift.otMultiplier,
      breakdown: totalMinutes > 0 ? { [shift.otMultiplier]: totalMinutes } : {},
    };
  }

  const hasValidCheckIn = Boolean(checkInDate && !Number.isNaN(checkInDate.getTime()));
  const requireDailyMin = Boolean(shift.requireMinDailyWorkForOt);
  const dailyMinMinutes = Math.max(0, shift.minDailyWorkMinutesForOt ?? 480);

  // Mode 1: Worked-hours threshold tiers (e.g., after 5h -> 1x, after 8h -> 1.5x)
  if (shift.otTierMode === 'worked_hours') {
    if (!hasValidCheckIn) {
      return { totalMinutes: 0, primaryMultiplier: shift.otMultiplier, breakdown: {} };
    }
    if (!shift.isOvertimeSchedule && shift.lateOutRule === 'ignore' && shift.earlyInRule === 'ignore') {
      return { totalMinutes: 0, primaryMultiplier: shift.otMultiplier, breakdown: {} };
    }

    const grossWorked = Math.max(
      0,
      Math.floor((checkOutDate.getTime() - checkInDate!.getTime()) / 60000)
    );
    const deductibleBreak =
      shift.isOvertimeSchedule
        ? grossWorked > 300 && shift.breakMinutes > 0
          ? Math.min(shift.breakMinutes, grossWorked)
          : 0
        : Math.min(grossWorked, Math.max(0, shift.breakMinutes || 0));
    const netWorked = Math.max(0, grossWorked - deductibleBreak);

    const sorted = [...enabledTiers].sort((a, b) => {
      if (a.startAfterMinutes !== b.startAfterMinutes) {
        return a.startAfterMinutes - b.startAfterMinutes;
      }
      return a.multiplier - b.multiplier;
    });

    const minFloor = requireDailyMin ? dailyMinMinutes : 0;
    const rawSegments: Array<{ multiplier: OtMultiplier; rawMinutes: number }> = [];

    for (let i = 0; i < sorted.length; i++) {
      const segStart = Math.max(minFloor, sorted[i].startAfterMinutes);
      const segEnd =
        i + 1 < sorted.length
          ? Math.min(netWorked, sorted[i + 1].startAfterMinutes)
          : netWorked;
      if (segEnd > segStart) {
        rawSegments.push({
          multiplier: sorted[i].multiplier,
          rawMinutes: segEnd - segStart,
        });
      }
    }

    return finalizeTieredSegments(
      rawSegments,
      shift.lateOutMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes,
      shift.otMultiplier
    );
  }

  // Mode 2: Shift clock-time tiers (e.g., 13:00 -> 1x, 16:00 -> 1.5x, 22:00 -> 2x)
  const shiftStartOffset = parseHHMMToMinutes(shift.shiftStartTime);
  const shiftEndRaw = parseHHMMToMinutes(shift.shiftEndTime);
  const isOvernightShift = shiftEndRaw <= shiftStartOffset;
  const shiftEndAbs = isOvernightShift ? shiftEndRaw + 1440 : shiftEndRaw;

  let actualInAbs = shiftStartOffset;
  let actualOutAbs = 0;

  if (hasValidCheckIn) {
    const baseMidnight = new Date(checkInDate!);
    baseMidnight.setHours(0, 0, 0, 0);
    actualInAbs = Math.floor((checkInDate!.getTime() - baseMidnight.getTime()) / 60000);
    actualOutAbs = Math.floor((checkOutDate.getTime() - baseMidnight.getTime()) / 60000);
  } else {
    let cur = checkOutDate.getHours() * 60 + checkOutDate.getMinutes();
    if (isOvernightShift && cur < shiftStartOffset) cur += 1440;
    actualOutAbs = cur;
  }

  const resolveTierAbsStart = (tierHHMM: string): number => {
    const m = parseHHMMToMinutes(tierHHMM);
    if (m < shiftStartOffset && (shiftStartOffset >= 720 || m <= Math.max(0, shiftStartOffset - 240))) {
      return m + 1440;
    }
    return m;
  };

  const sortedTiers = enabledTiers
    .map((t) => ({
      multiplier: t.multiplier,
      startAbs: resolveTierAbsStart(t.startTime),
    }))
    .sort((a, b) => {
      if (a.startAbs !== b.startAbs) return a.startAbs - b.startAbs;
      return a.multiplier - b.multiplier;
    });

  const earliestTierAbs = sortedTiers[0].startAbs;

  // Determine late-out / main OT window [winStart, winEnd]
  let winStart = 0;
  let winEnd = actualOutAbs;
  let shouldEvaluateMainWindow = false;

  if (shift.isOvertimeSchedule) {
    if (!hasValidCheckIn) {
      return { totalMinutes: 0, primaryMultiplier: shift.otMultiplier, breakdown: {} };
    }
    const grossWorked = Math.max(0, actualOutAbs - actualInAbs);
    const deductibleBreak =
      grossWorked > 300 && shift.breakMinutes > 0 ? Math.min(shift.breakMinutes, grossWorked) : 0;
    winStart = Math.max(actualInAbs + Math.max(0, shift.lateOutThresholdMinutes || 0), earliestTierAbs);
    winEnd = Math.max(actualInAbs, actualOutAbs - deductibleBreak);
    shouldEvaluateMainWindow = winEnd > winStart;
  } else if (shift.scheduleType === 'flexible' && hasValidCheckIn) {
    if (shift.lateOutRule !== 'ignore') {
      const grossWorked = Math.max(0, actualOutAbs - actualInAbs);
      const deductibleBreak = requireDailyMin
        ? Math.max(0, shift.breakMinutes || 0)
        : grossWorked > shift.workMinutes + shift.breakMinutes
          ? shift.breakMinutes
          : 0;
      const netWorked = Math.max(0, grossWorked - deductibleBreak);
      const targetMinutes = requireDailyMin
        ? Math.max(shift.workMinutes, dailyMinMinutes)
        : shift.workMinutes;
      const extraMinutes = Math.max(0, netWorked - targetMinutes - (shift.lateOutThresholdMinutes || 0));
      if (extraMinutes > 0) {
        winStart = Math.max(actualOutAbs - extraMinutes, earliestTierAbs);
        winEnd = actualOutAbs;
        shouldEvaluateMainWindow = winEnd > winStart;
      }
    }
  } else if (shift.lateOutRule === 'count_ot') {
    const thresholdEnd = shiftEndAbs + Math.max(0, shift.lateOutThresholdMinutes || 0);
    winStart = Math.max(thresholdEnd, earliestTierAbs);
    winEnd = actualOutAbs;

    if (requireDailyMin) {
      if (!hasValidCheckIn) {
        return { totalMinutes: 0, primaryMultiplier: shift.otMultiplier, breakdown: {} };
      }
      const grossWorked = Math.max(0, actualOutAbs - actualInAbs);
      const netWorked = Math.max(0, grossWorked - Math.max(0, shift.breakMinutes || 0));
      const excessOverDailyMin = netWorked - dailyMinMinutes;
      if (excessOverDailyMin <= 0) {
        winEnd = winStart;
      } else {
        winEnd = Math.min(winEnd, winStart + excessOverDailyMin);
      }
    }
    shouldEvaluateMainWindow = winEnd > winStart;
  }

  const rawSegments: Array<{ multiplier: OtMultiplier; rawMinutes: number }> = [];

  if (shouldEvaluateMainWindow) {
    for (let i = 0; i < sortedTiers.length; i++) {
      const segStart = Math.max(winStart, sortedTiers[i].startAbs);
      const segEnd =
        i + 1 < sortedTiers.length
          ? Math.min(winEnd, sortedTiers[i + 1].startAbs)
          : winEnd;
      if (segEnd > segStart) {
        rawSegments.push({
          multiplier: sortedTiers[i].multiplier,
          rawMinutes: segEnd - segStart,
        });
      }
    }
  }

  const lateResult = finalizeTieredSegments(
    rawSegments,
    shift.lateOutMinOtMinutes,
    shift.otCalculationMode,
    shift.otStepMinutes,
    shift.otMultiplier
  );

  // Add early-in OT if configured on non-OT standard shifts
  let earlyOtMins = 0;
  if (
    !shift.isOvertimeSchedule &&
    shift.scheduleType === 'standard' &&
    shift.earlyInRule === 'count_ot' &&
    hasValidCheckIn
  ) {
    const rawEarlyIn = Math.max(0, shiftStartOffset - actualInAbs);
    let allowedEarly = rawEarlyIn;
    if (requireDailyMin) {
      const grossWorked = Math.max(0, actualOutAbs - actualInAbs);
      const netWorked = Math.max(0, grossWorked - Math.max(0, shift.breakMinutes || 0));
      const excess = Math.max(0, netWorked - dailyMinMinutes);
      allowedEarly = Math.min(rawEarlyIn, Math.max(0, excess - lateResult.totalMinutes));
    }
    earlyOtMins = applyOtRoundingRule(
      allowedEarly,
      shift.earlyInThresholdMinutes,
      shift.earlyInMinOtMinutes,
      shift.otCalculationMode,
      shift.otStepMinutes
    );
  }

  if (earlyOtMins > 0) {
    const earlyTier =
      sortedTiers.find((t) => t.startAbs < shiftStartOffset)?.multiplier ??
      shift.otMultiplier;
    const merged: OtBreakdownMap = { ...lateResult.breakdown };
    merged[earlyTier] = (merged[earlyTier] || 0) + earlyOtMins;
    const activeMults = ALL_OT_MULTIPLIERS.filter((m) => (merged[m] || 0) > 0);
    return {
      totalMinutes: lateResult.totalMinutes + earlyOtMins,
      primaryMultiplier:
        activeMults.length > 0 ? activeMults[activeMults.length - 1] : earlyTier,
      breakdown: merged,
    };
  }

  return lateResult;
};

/**
 * Full OT calculation supporting:
 * - Multi-tier OT rates (1x, 1.5x, 2x, 3x) with configurable start times/hours
 * - Overtime-only schedule / Day-off work
 * - Early check-in OT (with threshold & min duration)
 * - Late check-out OT (with threshold & min duration)
 * - Both 'actual' and 'step' rounding modes
 * - Flexible / overnight shift support
 */
export const calculateShiftOtMinutes = (params: {
  checkOutDate: Date;
  checkInDate?: Date | null;
  shift: ResolvedEmployeeShift;
}): number => {
  return calculateShiftOtBreakdown(params).totalMinutes;
};

export const formatOtDuration = (otMinutes?: number): string => {
  if (!otMinutes || otMinutes <= 0) return '—';
  if (otMinutes < 60) return `${otMinutes} นาที`;
  const hrs = Math.floor(otMinutes / 60);
  const mins = otMinutes % 60;
  return mins > 0 ? `${hrs} ชม. ${mins} นาที (${otMinutes} น.)` : `${hrs} ชม. (${otMinutes} น.)`;
};

export const formatOtHours = (otMinutes?: number): string => {
  if (!otMinutes || otMinutes <= 0) return '0.00 ชม.';
  return `${(otMinutes / 60).toFixed(2)} ชม.`;
};

export const getOrderedOtBreakdownEntries = (
  breakdown?: OtBreakdownMap | null
): Array<{ multiplier: OtMultiplier; label: string; minutes: number }> => {
  if (!breakdown) return [];
  return ALL_OT_MULTIPLIERS.map((m) => ({
    multiplier: m,
    label: getOtTypeLabel(m),
    minutes: Math.max(0, Number(breakdown[m]) || 0),
  })).filter((item) => item.minutes > 0);
};

export const formatOtBreakdownText = (
  breakdown?: OtBreakdownMap | null,
  fallbackMultiplier?: OtMultiplier,
  totalMinutes?: number
): string => {
  const entries = getOrderedOtBreakdownEntries(breakdown);
  if (entries.length > 0) {
    return entries.map((e) => `${e.label}: ${formatOtHours(e.minutes)}`).join(' · ');
  }
  if (totalMinutes && totalMinutes > 0) {
    return `${getOtTypeLabel(fallbackMultiplier)}: ${formatOtHours(totalMinutes)}`;
  }
  return '-';
};

export interface OtTypeBucket {
  multiplier: OtMultiplier;
  label: string;
  minutes: number;
  hours: number;
  count: number;
}

export const summarizeOtByMultiplier = (
  items: Array<{
    otMinutes: number;
    otMultiplier?: OtMultiplier;
    otBreakdown?: OtBreakdownMap;
  }>
): {
  byType: Record<OtMultiplier, OtTypeBucket>;
  orderedTypes: OtTypeBucket[];
  totalMinutes: number;
  totalHours: number;
} => {
  const byType: Record<OtMultiplier, OtTypeBucket> = {
    1: { multiplier: 1, label: 'OT 1 เท่า', minutes: 0, hours: 0, count: 0 },
    1.5: { multiplier: 1.5, label: 'OT 1.5 เท่า', minutes: 0, hours: 0, count: 0 },
    2: { multiplier: 2, label: 'OT 2 เท่า', minutes: 0, hours: 0, count: 0 },
    3: { multiplier: 3, label: 'OT 3 เท่า', minutes: 0, hours: 0, count: 0 },
  };

  let totalMinutes = 0;

  items.forEach((item) => {
    const entries = getOrderedOtBreakdownEntries(item.otBreakdown);
    if (entries.length > 0) {
      entries.forEach((entry) => {
        byType[entry.multiplier].minutes += entry.minutes;
        byType[entry.multiplier].count += 1;
        totalMinutes += entry.minutes;
      });
      return;
    }

    const mins = Number(item.otMinutes) || 0;
    if (mins <= 0) return;
    const mult = normalizeOtMultiplier(item.otMultiplier, 1.5);
    byType[mult].minutes += mins;
    byType[mult].count += 1;
    totalMinutes += mins;
  });

  ALL_OT_MULTIPLIERS.forEach((m) => {
    byType[m].hours = Number((byType[m].minutes / 60).toFixed(2));
  });

  return {
    byType,
    orderedTypes: [byType[1], byType[1.5], byType[2], byType[3]],
    totalMinutes,
    totalHours: Number((totalMinutes / 60).toFixed(2)),
  };
};

export const evaluateAttendanceStatus = (
  type: AttendanceType,
  now: Date,
  config: BranchGeofenceConfig,
  userName?: string,
  checkInDate?: Date | null
): {
  status: AttendanceStatus;
  diffMinutes: number;
  otMinutes: number;
  otMultiplier: OtMultiplier;
  otBreakdown?: OtBreakdownMap;
  shiftName: string;
} => {
  const shift = resolveEmployeeShift(config, userName, now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();

  if (type === 'check_in') {
    if (shift.isOvertimeSchedule || shift.isDayOff || shift.scheduleType === 'flexible') {
      return {
        status: 'on_time',
        diffMinutes: 0,
        otMinutes: 0,
        otMultiplier: shift.otMultiplier,
        shiftName: shift.shiftName,
      };
    }
    const startMinutes = parseHHMMToMinutes(shift.shiftStartTime) + (shift.graceMinutes || 0);
    if (currentMinutes > startMinutes) {
      return {
        status: 'late',
        diffMinutes: currentMinutes - parseHHMMToMinutes(shift.shiftStartTime),
        otMinutes: 0,
        otMultiplier: shift.otMultiplier,
        shiftName: shift.shiftName,
      };
    }
    return {
      status: 'on_time',
      diffMinutes: 0,
      otMinutes: 0,
      otMultiplier: shift.otMultiplier,
      shiftName: shift.shiftName,
    };
  }

  // Check-out
  if (!shift.isOvertimeSchedule && !shift.isDayOff && shift.scheduleType === 'standard') {
    const startMins = parseHHMMToMinutes(shift.shiftStartTime);
    let endMins = parseHHMMToMinutes(shift.shiftEndTime);
    let adjCurrent = currentMinutes;
    if (endMins <= startMins) {
      endMins += 24 * 60;
      if (adjCurrent < startMins) adjCurrent += 24 * 60;
    }
    if (adjCurrent < endMins) {
      // Early out, though early-in OT might still exist if configured
      const otRes = calculateShiftOtBreakdown({ checkOutDate: now, checkInDate, shift });
      return {
        status: 'early_out',
        diffMinutes: endMins - adjCurrent,
        otMinutes: otRes.totalMinutes,
        otMultiplier: otRes.primaryMultiplier,
        otBreakdown: otRes.totalMinutes > 0 ? otRes.breakdown : undefined,
        shiftName: shift.shiftName,
      };
    }
  }

  const otRes = calculateShiftOtBreakdown({ checkOutDate: now, checkInDate, shift });
  return {
    status: 'completed',
    diffMinutes: 0,
    otMinutes: otRes.totalMinutes,
    otMultiplier: otRes.primaryMultiplier,
    otBreakdown: otRes.totalMinutes > 0 ? otRes.breakdown : undefined,
    shiftName: shift.shiftName,
  };
};

export interface MissingCheckoutState {
  isMissingCheckout: boolean;
  isStaleMissingCheckout: boolean;
  cutoffHours: number;
  shiftEndMs: number;
  cutoffTimestampMs: number;
  minutesPastShiftEnd: number;
}

export const normalizeStaleCheckoutCutoffHours = (val: any, fallback = 2): number => {
  if (val === null || val === undefined || val === '') return fallback;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.min(24, Math.round(num * 2) / 2);
};

export const evaluateMissingCheckoutState = (params: {
  dateStr: string;
  checkInDate?: Date | null;
  shift: ResolvedEmployeeShift;
  now: Date;
  cutoffHours?: number;
}): MissingCheckoutState => {
  const cutoffHours = normalizeStaleCheckoutCutoffHours(
    params.cutoffHours ?? params.shift.staleCheckoutOtCutoffHours,
    2
  );
  const startMins = parseHHMMToMinutes(params.shift.shiftStartTime || '08:00');
  const endMins = parseHHMMToMinutes(params.shift.shiftEndTime || '17:00');
  const isOvernight = endMins <= startMins;

  const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(params.dateStr)
    ? new Date(`${params.dateStr}T00:00:00`)
    : params.checkInDate && !Number.isNaN(params.checkInDate.getTime())
      ? new Date(
          params.checkInDate.getFullYear(),
          params.checkInDate.getMonth(),
          params.checkInDate.getDate(),
          0,
          0,
          0,
          0
        )
      : new Date(
          params.now.getFullYear(),
          params.now.getMonth(),
          params.now.getDate(),
          0,
          0,
          0,
          0
        );

  let shiftEndMs = baseDate.getTime() + endMins * 60000 + (isOvernight ? 86400000 : 0);

  if (
    (params.shift.isDayOff ||
      params.shift.isOvertimeSchedule ||
      params.shift.scheduleType === 'flexible') &&
    params.checkInDate &&
    !Number.isNaN(params.checkInDate.getTime())
  ) {
    const spanMins = Math.max(
      240,
      (params.shift.workMinutes || 480) + (params.shift.breakMinutes || 0)
    );
    const dynamicEndMs = params.checkInDate.getTime() + spanMins * 60000;
    if (
      params.shift.scheduleType === 'flexible' ||
      params.checkInDate.getTime() >= shiftEndMs - 60 * 60000
    ) {
      shiftEndMs = Math.max(shiftEndMs, dynamicEndMs);
    }
  }

  const cutoffTimestampMs = shiftEndMs + Math.round(cutoffHours * 3600000);
  const nowMs = params.now.getTime();
  const minutesPastShiftEnd = Math.max(0, Math.floor((nowMs - shiftEndMs) / 60000));
  const isStaleMissingCheckout = nowMs >= cutoffTimestampMs;

  return {
    isMissingCheckout: true,
    isStaleMissingCheckout,
    cutoffHours,
    shiftEndMs,
    cutoffTimestampMs,
    minutesPastShiftEnd,
  };
};

export const formatMinutesDuration = (startIso?: string, endIso?: string): string => {
  if (!startIso || !endIso) return '—';
  const start = new Date(startIso).getTime();
  const end = new Date(endIso).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return '—';
  const totalMins = Math.floor((end - start) / 60000);
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours} ชม. ${String(mins).padStart(2, '0')} นาที`;
};

export const getStatusLabelTH = (status: AttendanceStatus): string => {
  switch (status) {
    case 'on_time':
      return 'ตรงเวลา';
    case 'late':
      return 'มาสาย';
    case 'early_out':
      return 'ออกก่อนเวลา';
    case 'completed':
      return 'ครบเวลาทำงาน';
    default:
      return status;
  }
};
