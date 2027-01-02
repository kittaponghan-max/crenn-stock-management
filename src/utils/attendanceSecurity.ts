import { supabase } from '../lib/supabase';
import { sendDiscordNotification, normalizeDiscordSettings } from '../lib/discordNotify';
import { getSavedTelegramSettings, isTelegramEventEnabled } from '../lib/telegramNotify';
import { generateUUID } from '../lib/utils';
import {
  AttendanceAuditLog,
  AttendanceCorrectionRequest,
  AttendanceMode,
  AttendanceRecord,
  AttendanceType,
  AuditActionType,
  BranchGeofenceConfig,
  DeviceChangeRequest,
  EmployeeDeviceBinding,
  EmployeeShiftConfig,
  OtMultiplier,
  ShiftDateOverride,
  ShiftSwapRequest,
  ShiftSwapType,
} from '../types/hellocrenn';
import {
  evaluateAttendanceStatus,
  formatDistanceMeters,
  formatOtBreakdownText,
  formatOtDuration,
  formatOtHours,
  getDefaultGeofenceConfig,
  getOrderedOtBreakdownEntries,
  getOtTypeLabel,
  getStatusLabelTH,
  normalizeGeofenceConfig,
  normalizeOtMultiplier,
  resolveEmployeeShift,
} from './gpsUtils';
import { toLocalDateStr, formatThaiNumericDate } from '../components/ui';

export const getGeofenceStorageKey = (branch: string) => `hellocrenn-geofence-${branch}`;
export const getAttendanceStorageKey = (branch: string) => `hellocrenn-attendance-${branch}`;
export const getDeviceBindingsStorageKey = (branch: string) => `hellocrenn-device-bindings-${branch}`;
export const getDeviceRequestsStorageKey = (branch: string) => `hellocrenn-device-requests-${branch}`;
export const getCorrectionRequestsStorageKey = (branch: string) => `hellocrenn-corrections-${branch}`;
export const getAuditLogsStorageKey = (branch: string) => `hellocrenn-audit-logs-${branch}`;
export const getShiftSwapRequestsStorageKey = (branch: string) => `hellocrenn-shift-swaps-${branch}`;
export const getShiftDateOverridesStorageKey = (branch: string) => `hellocrenn-shift-overrides-${branch}`;

const DEVICE_ID_STORAGE_KEY = 'crenn_device_id_v1';
const DEVICE_ID_COOKIE_KEY = 'crenn_did';
const CLOCK_DRIFT_WARN_SECONDS = 120; // >= 2 minutes discrepancy flagged

// =========================================================================
// 1. PERSISTENT DEVICE IDENTITY & LABEL
// =========================================================================

const readCookie = (name: string): string | null => {
  if (typeof document === 'undefined') return null;
  try {
    const match = document.cookie
      .split('; ')
      .find((row) => row.startsWith(`${name}=`));
    if (!match) return null;
    const val = decodeURIComponent(match.split('=').slice(1).join('='));
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
};

const writeCookie = (name: string, value: string): void => {
  if (typeof document === 'undefined') return;
  try {
    const maxAge = 60 * 60 * 24 * 365 * 2; // 2 years
    const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const secureAttr = isHttps ? '; Secure; SameSite=None' : '; SameSite=Lax';
    document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${maxAge}; Path=/${secureAttr}`;
  } catch {
    // Ignore cookie write failure in restricted contexts
  }
};

export const getDeviceShortId = (deviceId?: string): string => {
  if (!deviceId) return 'DEV-UNKNOWN';
  const clean = deviceId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return `DEV-${clean.slice(0, 6) || 'DEVICE'}`;
};

export const getDeviceLabel = (): string => {
  if (typeof navigator === 'undefined') return 'Unknown Device';
  const ua = navigator.userAgent || '';

  let os = 'Desktop';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Line\//i.test(ua)) browser = 'LINE In-App';
  else if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/CriOS/i.test(ua)) browser = 'Chrome';
  else if (/FxiOS|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) browser = 'Safari';

  return `${browser} · ${os}`;
};

export const getOrCreateDeviceIdentity = (): {
  deviceId: string;
  deviceShortId: string;
  deviceLabel: string;
} => {
  let id: string | null = null;

  if (typeof window !== 'undefined') {
    try {
      const fromLocal = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
      if (fromLocal && fromLocal.trim()) id = fromLocal.trim();
    } catch {}

    if (!id) {
      try {
        const fromSession = sessionStorage.getItem(DEVICE_ID_STORAGE_KEY);
        if (fromSession && fromSession.trim()) id = fromSession.trim();
      } catch {}
    }

    if (!id) {
      id = readCookie(DEVICE_ID_COOKIE_KEY);
    }

    if (!id) {
      id = generateUUID();
    }

    try {
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    } catch {}
    try {
      sessionStorage.setItem(DEVICE_ID_STORAGE_KEY, id);
    } catch {}
    writeCookie(DEVICE_ID_COOKIE_KEY, id);
  } else {
    id = generateUUID();
  }

  return {
    deviceId: id,
    deviceShortId: getDeviceShortId(id),
    deviceLabel: getDeviceLabel(),
  };
};

// =========================================================================
// 2. SERVER TIME SYNCHRONIZATION (ANTI-CLOCK-TAMPERING)
// =========================================================================

let cachedServerOffsetMs = 0;
let cachedTimeSource: 'server' | 'supabase' | 'client' = 'client';
let lastSyncEpochMs = 0;
let inflightSyncPromise: Promise<{
  timeSource: 'server' | 'supabase' | 'client';
  clockOffsetSec: number;
  hasClockDrift: boolean;
}> | null = null;

const fetchWithTimeout = async (
  url: string,
  options: RequestInit = {},
  timeoutMs = 3000
): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
};

export const syncServerTime = async (
  force = false
): Promise<{
  timeSource: 'server' | 'supabase' | 'client';
  clockOffsetSec: number;
  hasClockDrift: boolean;
}> => {
  const nowClient = Date.now();
  if (!force && cachedTimeSource !== 'client' && nowClient - lastSyncEpochMs < 30000) {
    const clockOffsetSec = Math.round(cachedServerOffsetMs / 1000);
    return {
      timeSource: cachedTimeSource,
      clockOffsetSec,
      hasClockDrift: Math.abs(clockOffsetSec) >= CLOCK_DRIFT_WARN_SECONDS,
    };
  }

  if (inflightSyncPromise && !force) {
    return inflightSyncPromise;
  }

  const runSync = async () => {
    // 1. Primary: Express /api/time endpoint
    try {
      const t0 = Date.now();
      const res = await fetchWithTimeout('/api/time', { method: 'GET', cache: 'no-store' }, 3000);
      const t1 = Date.now();
      if (res.ok) {
        const data = await res.json();
        const epochMs = Number(data?.epochMs);
        if (Number.isFinite(epochMs) && epochMs > 1700000000000) {
          const rttMid = (t0 + t1) / 2;
          cachedServerOffsetMs = epochMs - rttMid;
          cachedTimeSource = 'server';
          lastSyncEpochMs = t1;
          const clockOffsetSec = Math.round(cachedServerOffsetMs / 1000);
          return {
            timeSource: cachedTimeSource,
            clockOffsetSec,
            hasClockDrift: Math.abs(clockOffsetSec) >= CLOCK_DRIFT_WARN_SECONDS,
          };
        }
      }
    } catch {
      // Fallback to HTTP Date header check below
    }

    // 2. Fallback: same-origin HEAD Date header (works on reverse proxies / CDN if /api/time unavailable)
    try {
      const t0 = Date.now();
      const res = await fetchWithTimeout('/', { method: 'HEAD', cache: 'no-store' }, 2500);
      const t1 = Date.now();
      const dateHdr = res.headers.get('date');
      if (dateHdr) {
        const parsed = Date.parse(dateHdr);
        if (Number.isFinite(parsed) && parsed > 1700000000000) {
          const rttMid = (t0 + t1) / 2;
          cachedServerOffsetMs = parsed - rttMid;
          cachedTimeSource = 'server';
          lastSyncEpochMs = t1;
          const clockOffsetSec = Math.round(cachedServerOffsetMs / 1000);
          return {
            timeSource: cachedTimeSource,
            clockOffsetSec,
            hasClockDrift: Math.abs(clockOffsetSec) >= CLOCK_DRIFT_WARN_SECONDS,
          };
        }
      }
    } catch {
      // Offline or blocked
    }

    // 3. Final fallback: keep last known offset if we ever synced, or client clock
    const clockOffsetSec = Math.round(cachedServerOffsetMs / 1000);
    return {
      timeSource: cachedTimeSource,
      clockOffsetSec,
      hasClockDrift:
        cachedTimeSource !== 'client' && Math.abs(clockOffsetSec) >= CLOCK_DRIFT_WARN_SECONDS,
    };
  };

  inflightSyncPromise = runSync().finally(() => {
    inflightSyncPromise = null;
  });
  return inflightSyncPromise;
};

export const getSyncedNow = (): {
  date: Date;
  timeSource: 'server' | 'supabase' | 'client';
  clockOffsetSec: number;
  hasClockDrift: boolean;
} => {
  const epochMs = Date.now() + cachedServerOffsetMs;
  const clockOffsetSec = Math.round(cachedServerOffsetMs / 1000);
  const hasClockDrift =
    cachedTimeSource !== 'client' && Math.abs(clockOffsetSec) >= CLOCK_DRIFT_WARN_SECONDS;
  return {
    date: new Date(epochMs),
    timeSource: cachedTimeSource,
    clockOffsetSec,
    hasClockDrift,
  };
};

// =========================================================================
// 3. DUPLICATE DEVICE DETECTION (ANTI-BUDDY-PUNCHING)
// =========================================================================

export interface SharedDeviceRecordInfo {
  deviceShortId: string;
  deviceLabel?: string;
  otherUsers: string[];
  allUsers: string[];
}

export interface SharedDeviceDayAlert {
  branch: string;
  date: string;
  deviceId: string;
  deviceShortId: string;
  deviceLabel?: string;
  users: string[];
}

export const analyzeDeviceSharing = (
  records: AttendanceRecord[]
): {
  sharedByRecordId: Map<string, SharedDeviceRecordInfo>;
  alerts: SharedDeviceDayAlert[];
} => {
  const groupMap = new Map<
    string,
    {
      branch: string;
      date: string;
      deviceId: string;
      deviceLabel?: string;
      records: AttendanceRecord[];
      usersMap: Map<string, string>;
    }
  >();

  records.forEach((rec) => {
    if (!rec.deviceId) return;
    const key = `${rec.branch}|${rec.date}|${rec.deviceId}`;
    let group = groupMap.get(key);
    if (!group) {
      group = {
        branch: rec.branch,
        date: rec.date,
        deviceId: rec.deviceId,
        deviceLabel: rec.deviceLabel,
        records: [],
        usersMap: new Map<string, string>(),
      };
      groupMap.set(key, group);
    }
    group.records.push(rec);
    if (!group.deviceLabel && rec.deviceLabel) {
      group.deviceLabel = rec.deviceLabel;
    }
    const cleanName = (rec.userName || '').trim();
    if (cleanName) {
      const lower = cleanName.toLowerCase();
      if (!group.usersMap.has(lower)) {
        group.usersMap.set(lower, cleanName);
      }
    }
  });

  const sharedByRecordId = new Map<string, SharedDeviceRecordInfo>();
  const alerts: SharedDeviceDayAlert[] = [];

  groupMap.forEach((group) => {
    if (group.usersMap.size <= 1) return;
    const allUsers = Array.from(group.usersMap.values());
    const shortId = getDeviceShortId(group.deviceId);
    alerts.push({
      branch: group.branch,
      date: group.date,
      deviceId: group.deviceId,
      deviceShortId: shortId,
      deviceLabel: group.deviceLabel,
      users: allUsers,
    });

    group.records.forEach((rec) => {
      const ownLower = (rec.userName || '').trim().toLowerCase();
      const otherUsers = allUsers.filter((u) => u.toLowerCase() !== ownLower);
      sharedByRecordId.set(rec.id, {
        deviceShortId: rec.deviceShortId || shortId,
        deviceLabel: rec.deviceLabel || group.deviceLabel,
        otherUsers,
        allUsers,
      });
    });
  });

  alerts.sort((a, b) => b.date.localeCompare(a.date));
  return { sharedByRecordId, alerts };
};

// =========================================================================
// 4. SHARED BRANCH STATE LOADER & ATTENDANCE RECORDER
// =========================================================================

export const loadLocalGeofenceConfig = (branch: string): BranchGeofenceConfig => {
  try {
    const saved = localStorage.getItem(getGeofenceStorageKey(branch));
    const localOverrides = readLocalArray<ShiftDateOverride>(getShiftDateOverridesStorageKey(branch));
    if (saved) {
      const parsed = JSON.parse(saved);
      return normalizeGeofenceConfig(
        {
          ...parsed,
          shiftOverrides:
            localOverrides.length > 0 ? localOverrides : parsed?.shiftOverrides,
        },
        branch
      );
    }
    if (localOverrides.length > 0) {
      return normalizeGeofenceConfig(
        { ...getDefaultGeofenceConfig(branch), shiftOverrides: localOverrides },
        branch
      );
    }
  } catch {}
  return getDefaultGeofenceConfig(branch);
};

export const loadLocalAttendanceRecords = (branch: string): AttendanceRecord[] => {
  try {
    const saved = localStorage.getItem(getAttendanceStorageKey(branch));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {}
  return [];
};

const normalizeAttendanceDate = (rawDate: any, recordedAt?: string): string => {
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawDate.trim())) {
    return rawDate.trim().slice(0, 10);
  }
  if (recordedAt) {
    const dt = new Date(recordedAt);
    if (!Number.isNaN(dt.getTime())) {
      return toLocalDateStr(dt);
    }
  }
  return rawDate ? String(rawDate).slice(0, 10) : '';
};

const getAttendanceCompositeKey = (
  branch: string,
  date: string,
  userName: string,
  type: string
): string =>
  `${String(branch || '').trim().toLowerCase()}|${date}|${String(userName || '')
    .trim()
    .toLowerCase()}|${type}`;

const buildBackupLookup = (backupList: AttendanceRecord[]) => {
  const metaById = new Map<string, AttendanceRecord>();
  const metaByComposite = new Map<string, AttendanceRecord>();
  backupList.forEach((b) => {
    if (!b) return;
    const normDate = normalizeAttendanceDate(b.date, b.recordedAt);
    if (b.id) metaById.set(b.id, b);
    if (normDate) {
      metaByComposite.set(
        getAttendanceCompositeKey(b.branch || '', normDate, b.userName, b.type),
        b
      );
      metaByComposite.set(
        `${normDate}|${String(b.userName || '').trim().toLowerCase()}|${b.type}`,
        b
      );
    }
  });
  return { metaById, metaByComposite };
};

const mapAttendanceLogRow = (
  r: any,
  metaById: Map<string, AttendanceRecord>,
  metaByComposite: Map<string, AttendanceRecord>,
  fallbackBranch: string
): AttendanceRecord => {
  const dateStr = normalizeAttendanceDate(r.date, r.recorded_at);
  const branchVal = r.branch || fallbackBranch;
  const fullCompKey = getAttendanceCompositeKey(branchVal, dateStr, r.user_name, r.type);
  const shortCompKey = `${dateStr}|${String(r.user_name || '').trim().toLowerCase()}|${r.type}`;
  const meta =
    metaById.get(r.id) ||
    metaByComposite.get(fullCompKey) ||
    metaByComposite.get(shortCompKey);

  const deviceId = r.device_id || meta?.deviceId || undefined;
  return {
    id: r.id,
    branch: branchVal,
    date: dateStr,
    userName: r.user_name,
    userRole: r.user_role || '',
    type: r.type,
    recordedAt: r.recorded_at,
    timeDisplay: r.time_display,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    distanceMeters: Number(r.distance_meters || 0),
    accuracyMeters: Number(r.accuracy_meters || 0),
    status: r.status,
    mode: r.mode,
    otMinutes: Number(r.ot_minutes || 0),
    otMultiplier:
      r.ot_multiplier !== null && r.ot_multiplier !== undefined
        ? normalizeOtMultiplier(Number(r.ot_multiplier))
        : meta?.otMultiplier,
    otBreakdown: r.ot_breakdown ?? meta?.otBreakdown,
    shiftName: r.shift_name || meta?.shiftName || undefined,
    note: r.note || undefined,
    deviceId,
    deviceShortId:
      r.device_short_id ||
      meta?.deviceShortId ||
      (deviceId ? getDeviceShortId(deviceId) : undefined),
    deviceLabel: r.device_label || meta?.deviceLabel || undefined,
    timeSource: r.time_source || meta?.timeSource || undefined,
    clockOffsetSec:
      typeof r.clock_offset_sec === 'number'
        ? r.clock_offset_sec
        : typeof meta?.clockOffsetSec === 'number'
          ? meta.clockOffsetSec
          : undefined,
    suspiciousFlags: Array.isArray(r.suspicious_flags)
      ? r.suspicious_flags
      : Array.isArray(meta?.suspiciousFlags)
        ? meta.suspiciousFlags
        : undefined,
    selfieUrl: r.selfie_url || meta?.selfieUrl || undefined,
    correctedBy: r.corrected_by || meta?.correctedBy || undefined,
    correctedAt: r.corrected_at || meta?.correctedAt || undefined,
    correctionReason: r.correction_reason || meta?.correctionReason || undefined,
    adminBypassCheckout:
      typeof r.admin_bypass_checkout === 'boolean'
        ? r.admin_bypass_checkout
        : Boolean(meta?.adminBypassCheckout),
  };
};

const sortAttendanceRecordsDesc = (records: AttendanceRecord[]): AttendanceRecord[] =>
  [...records].sort((a, b) => {
    const tA = new Date(a.recordedAt).getTime();
    const tB = new Date(b.recordedAt).getTime();
    if (!Number.isNaN(tA) && !Number.isNaN(tB) && tA !== tB) return tB - tA;
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

const mergeAttendanceRecordLists = (
  primary: AttendanceRecord[],
  fallback: AttendanceRecord[]
): { records: AttendanceRecord[]; recoveredCount: number } => {
  const seenIds = new Set<string>();
  const seenComposites = new Set<string>();
  const merged: AttendanceRecord[] = [];

  for (const rec of primary) {
    if (!rec) continue;
    const normDate = normalizeAttendanceDate(rec.date, rec.recordedAt);
    const normalized = normDate && normDate !== rec.date ? { ...rec, date: normDate } : rec;
    if (normalized.id) seenIds.add(normalized.id);
    if (normDate) {
      seenComposites.add(
        getAttendanceCompositeKey(normalized.branch, normDate, normalized.userName, normalized.type)
      );
    }
    merged.push(normalized);
  }

  let recoveredCount = 0;
  for (const rec of fallback) {
    if (!rec) continue;
    const normDate = normalizeAttendanceDate(rec.date, rec.recordedAt);
    if (!normDate) continue;
    const compKey = getAttendanceCompositeKey(rec.branch, normDate, rec.userName, rec.type);
    if ((rec.id && seenIds.has(rec.id)) || seenComposites.has(compKey)) continue;
    if (rec.id) seenIds.add(rec.id);
    seenComposites.add(compKey);
    merged.push(normDate !== rec.date ? { ...rec, date: normDate } : rec);
    recoveredCount += 1;
  }

  return {
    records: sortAttendanceRecordsDesc(merged),
    recoveredCount,
  };
};

const fetchPaginatedAttendanceLogRows = async (
  branch: string,
  options?: { startDate?: string; endDate?: string; maxPages?: number; selectCols?: string }
): Promise<{ data: any[] | null; error: any | null }> => {
  if (!supabase) return { data: null, error: new Error('Supabase not configured') };
  const pageSize = 1000;
  const maxPages = options?.maxPages ?? Number.POSITIVE_INFINITY;
  const selectCols = options?.selectCols ?? '*';
  const allRows: any[] = [];

  for (let page = 0; page < maxPages; page += 1) {
    let query = supabase
      .from('attendance_logs')
      .select(selectCols)
      .eq('branch', branch);

    if (options?.startDate) {
      query = query.gte('date', options.startDate);
    }
    if (options?.endDate) {
      query = query.lte('date', options.endDate);
    }

    const from = page * pageSize;
    const to = from + pageSize - 1;
    const res = await query
      .order('date', { ascending: false })
      .order('recorded_at', { ascending: false })
      .range(from, to);

    if (res.error) {
      if (page === 0) return { data: null, error: res.error };
      console.warn('Supabase attendance_logs pagination stopped early:', res.error);
      break;
    }

    const rows = Array.isArray(res.data) ? res.data : [];
    allRows.push(...rows);
    if (rows.length < pageSize) break;
  }

  return { data: allRows, error: null };
};

const isMissingColumnError = (err: any): boolean => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('could not find') ||
    msg.includes('schema cache') ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
};

const isConflictSpecError = (err: any): boolean => {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === '42P10' ||
    msg.includes('no unique or exclusion constraint') ||
    msg.includes('on conflict')
  );
};

const upsertAttendanceLogRow = async (rec: AttendanceRecord): Promise<boolean> => {
  if (!supabase) return false;
  const corePayload = {
    id: rec.id,
    branch: rec.branch,
    date: normalizeAttendanceDate(rec.date, rec.recordedAt),
    user_name: rec.userName,
    user_role: rec.userRole,
    type: rec.type,
    recorded_at: rec.recordedAt,
    time_display: rec.timeDisplay,
    latitude: rec.latitude,
    longitude: rec.longitude,
    distance_meters: rec.distanceMeters,
    accuracy_meters: rec.accuracyMeters,
    status: rec.status,
    mode: rec.mode,
    ot_minutes: rec.otMinutes ?? 0,
    note: rec.note || null,
  };

  const fullPayload = {
    ...corePayload,
    ot_multiplier: rec.otMultiplier ?? null,
    ot_breakdown: rec.otBreakdown ?? null,
    shift_name: rec.shiftName || null,
    device_id: rec.deviceId || null,
    device_short_id: rec.deviceShortId || (rec.deviceId ? getDeviceShortId(rec.deviceId) : null),
    device_label: rec.deviceLabel || null,
    time_source: rec.timeSource || null,
    clock_offset_sec: typeof rec.clockOffsetSec === 'number' ? rec.clockOffsetSec : null,
    suspicious_flags: Array.isArray(rec.suspiciousFlags) ? rec.suspiciousFlags : null,
    selfie_url: rec.selfieUrl || null,
    corrected_by: rec.correctedBy || null,
    corrected_at: rec.correctedAt || null,
    correction_reason: rec.correctionReason || null,
    admin_bypass_checkout: Boolean(rec.adminBypassCheckout),
  };

  const tryUpsert = async (payload: Record<string, any>) => {
    const first = await supabase!
      .from('attendance_logs')
      .upsert(payload, { onConflict: 'branch,date,user_name,type' });
    if (!first.error) return { ok: true, error: null as any };
    if (isConflictSpecError(first.error)) {
      const retry = await supabase!
        .from('attendance_logs')
        .upsert(payload, { onConflict: 'id' });
      return { ok: !retry.error, error: retry.error };
    }
    return { ok: false, error: first.error };
  };

  try {
    const fullRes = await tryUpsert(fullPayload);
    if (fullRes.ok) return true;

    if (isMissingColumnError(fullRes.error)) {
      console.warn(
        'attendance_logs ยังไม่มีคอลัมน์ Metadata รุ่นใหม่ — บันทึกเฉพาะคอลัมน์หลักแทน (แนะนำรัน setup_hello_crenn_attendance.sql หรือ verify_and_fix_all_supabase.sql):',
        fullRes.error?.message || fullRes.error
      );
      const coreRes = await tryUpsert(corePayload);
      if (coreRes.ok) return true;
      console.warn('Supabase attendance_logs core upsert warning:', coreRes.error?.message || coreRes.error);
      return false;
    }

    console.warn('Supabase attendance_logs upsert warning:', fullRes.error?.message || fullRes.error);
    return false;
  } catch (err) {
    console.warn('Supabase attendance_logs table save note:', err);
    return false;
  }
};

export const backfillBackupToAttendanceLogs = async (
  branch: string
): Promise<{
  migratedCount: number;
  failedCount: number;
  totalBackupCount: number;
  error?: string;
}> => {
  if (!supabase) {
    return { migratedCount: 0, failedCount: 0, totalBackupCount: 0, error: 'Supabase not configured' };
  }
  try {
    const [settingsRes, existingRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_attendance_logs')
        .maybeSingle(),
      fetchPaginatedAttendanceLogRows(branch, {
        selectCols: 'id, branch, date, user_name, type',
      }),
    ]);

    if (settingsRes.error) {
      return {
        migratedCount: 0,
        failedCount: 0,
        totalBackupCount: 0,
        error: String(settingsRes.error.message || settingsRes.error),
      };
    }

    const backupList = Array.isArray(settingsRes.data?.setting_value)
      ? (settingsRes.data.setting_value as AttendanceRecord[])
      : [];
    const branchKey = branch.trim().toLowerCase();
    const backupForBranch = backupList.filter(
      (b) => b && (!b.branch || b.branch.trim().toLowerCase() === branchKey)
    );

    const existingIds = new Set<string>();
    const existingComposites = new Set<string>();
    (existingRes.data || []).forEach((r: any) => {
      if (r.id) existingIds.add(String(r.id));
      const d = normalizeAttendanceDate(r.date);
      if (d) {
        existingComposites.add(
          getAttendanceCompositeKey(r.branch || branch, d, r.user_name, r.type)
        );
      }
    });

    const missing = backupForBranch.filter((b) => {
      const d = normalizeAttendanceDate(b.date, b.recordedAt);
      if (!d) return false;
      const compKey = getAttendanceCompositeKey(b.branch || branch, d, b.userName, b.type);
      return !(b.id && existingIds.has(b.id)) && !existingComposites.has(compKey);
    });

    let migratedCount = 0;
    let failedCount = 0;
    const batchSize = 10;
    for (let i = 0; i < missing.length; i += batchSize) {
      const batch = missing.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((rec) =>
          upsertAttendanceLogRow({
            ...rec,
            branch: rec.branch || branch,
            date: normalizeAttendanceDate(rec.date, rec.recordedAt),
          })
        )
      );
      results.forEach((ok) => {
        if (ok) migratedCount += 1;
        else failedCount += 1;
      });
    }

    return {
      migratedCount,
      failedCount,
      totalBackupCount: backupForBranch.length,
    };
  } catch (err: any) {
    return {
      migratedCount: 0,
      failedCount: 0,
      totalBackupCount: 0,
      error: String(err?.message || err || 'Unknown error'),
    };
  }
};

export const fetchAttendanceRecordsByDateRange = async (
  branch: string,
  startDate: string,
  endDate: string
): Promise<{
  records: AttendanceRecord[];
  oldestDate: string | null;
  oldestTableDate: string | null;
  oldestBackupDate: string | null;
  recoveredFromBackupCount: number;
  dbConnected: boolean;
  error?: string;
}> => {
  const localRecords = loadLocalAttendanceRecords(branch).filter((r) => {
    const d = normalizeAttendanceDate(r.date, r.recordedAt);
    return d >= startDate && d <= endDate;
  });

  if (!supabase) {
    const allLocalDates = loadLocalAttendanceRecords(branch)
      .map((r) => normalizeAttendanceDate(r.date, r.recordedAt))
      .filter(Boolean)
      .sort();
    return {
      records: sortAttendanceRecordsDesc(localRecords),
      oldestDate: allLocalDates[0] || null,
      oldestTableDate: null,
      oldestBackupDate: allLocalDates[0] || null,
      recoveredFromBackupCount: 0,
      dbConnected: false,
    };
  }

  try {
    const [logsRes, settingsRes, oldestRes] = await Promise.all([
      fetchPaginatedAttendanceLogRows(branch, { startDate, endDate }),
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_attendance_logs')
        .maybeSingle(),
      supabase
        .from('attendance_logs')
        .select('date')
        .eq('branch', branch)
        .order('date', { ascending: true })
        .limit(1),
    ]);

    const backupList =
      !settingsRes.error && Array.isArray(settingsRes.data?.setting_value)
        ? (settingsRes.data.setting_value as AttendanceRecord[])
        : [];
    const branchKey = branch.trim().toLowerCase();
    const backupForBranch = backupList.filter(
      (b) => b && (!b.branch || b.branch.trim().toLowerCase() === branchKey)
    );
    const backupInRange = backupForBranch.filter((b) => {
      const d = normalizeAttendanceDate(b.date, b.recordedAt);
      return d >= startDate && d <= endDate;
    });

    const oldestTableDate =
      !oldestRes.error && Array.isArray(oldestRes.data) && oldestRes.data[0]?.date
        ? normalizeAttendanceDate(oldestRes.data[0].date)
        : null;
    const backupDates = backupForBranch
      .map((b) => normalizeAttendanceDate(b.date, b.recordedAt))
      .filter(Boolean)
      .sort();
    const oldestBackupDate = backupDates[0] || null;
    const oldestDate = [oldestTableDate, oldestBackupDate].filter(Boolean).sort()[0] || null;

    if (logsRes.error && settingsRes.error) {
      return {
        records: sortAttendanceRecordsDesc(localRecords),
        oldestDate,
        oldestTableDate,
        oldestBackupDate,
        recoveredFromBackupCount: 0,
        dbConnected: false,
        error: String(logsRes.error.message || settingsRes.error.message || 'Database error'),
      };
    }

    const { metaById, metaByComposite } = buildBackupLookup(backupForBranch);
    const tableRecords = Array.isArray(logsRes.data)
      ? logsRes.data.map((r: any) => mapAttendanceLogRow(r, metaById, metaByComposite, branch))
      : [];

    const { records, recoveredCount } = mergeAttendanceRecordLists(
      tableRecords,
      backupInRange
    );

    return {
      records,
      oldestDate,
      oldestTableDate,
      oldestBackupDate,
      recoveredFromBackupCount: recoveredCount,
      dbConnected: true,
    };
  } catch (err: any) {
    return {
      records: sortAttendanceRecordsDesc(localRecords),
      oldestDate: null,
      oldestTableDate: null,
      oldestBackupDate: null,
      recoveredFromBackupCount: 0,
      dbConnected: false,
      error: String(err?.message || err || 'Unknown error'),
    };
  }
};

export const fetchBranchAttendanceState = async (
  branch: string
): Promise<{
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  dbConnected: boolean;
}> => {
  const localConfig = loadLocalGeofenceConfig(branch);
  const localRecords = loadLocalAttendanceRecords(branch);

  if (!supabase) {
    return {
      geofenceConfig: localConfig,
      attendanceRecords: localRecords,
      dbConnected: false,
    };
  }

  try {
    const [geoTableRes, logsTableRes, settingsRes, overridesTableRes] = await Promise.all([
      supabase.from('branch_geofences').select('*').eq('branch', branch).maybeSingle(),
      fetchPaginatedAttendanceLogRows(branch, { maxPages: 3 }),
      supabase
        .from('app_settings')
        .select('setting_key, setting_value')
        .eq('branch', branch)
        .in('setting_key', [
          'hellocrenn_geofence_config',
          'hellocrenn_attendance_logs',
          'hellocrenn_shift_config',
          'hellocrenn_shift_date_overrides',
        ]),
      supabase
        .from('shift_date_overrides')
        .select('*')
        .eq('branch', branch)
        .order('target_date', { ascending: false })
        .limit(500),
    ]);

    const hasTableConnection = !geoTableRes.error || !logsTableRes.error;
    const hasSettingsConnection = !settingsRes.error;
    if (!hasTableConnection && !hasSettingsConnection) {
      return {
        geofenceConfig: localConfig,
        attendanceRecords: localRecords,
        dbConnected: false,
      };
    }

    const settingsList =
      !settingsRes.error && Array.isArray(settingsRes.data) ? settingsRes.data : [];
    const shiftSettingsRow = settingsList.find(
      (r: any) => r.setting_key === 'hellocrenn_shift_config'
    );
    const geoSettingsRow = settingsList.find(
      (r: any) => r.setting_key === 'hellocrenn_geofence_config'
    );
    const logsSettingsRow = settingsList.find(
      (r: any) => r.setting_key === 'hellocrenn_attendance_logs'
    );
    const overridesSettingsRow = settingsList.find(
      (r: any) => r.setting_key === 'hellocrenn_shift_date_overrides'
    );

    const resolvedShiftOverrides: ShiftDateOverride[] = (() => {
      const map = new Map<string, ShiftDateOverride>();
      const registerOverride = (o: ShiftDateOverride) => {
        if (!o || !o.userName || !o.targetDate) return;
        const key = `${o.userName.trim().toLowerCase()}|${o.targetDate}`;
        if (!map.has(key)) map.set(key, o);
      };
      if (!overridesTableRes.error && Array.isArray(overridesTableRes.data)) {
        overridesTableRes.data.forEach((r: any) =>
          registerOverride({
            id: r.id,
            branch: r.branch || branch,
            userName: r.user_name,
            targetDate: String(r.target_date).slice(0, 10),
            overrideKind: r.override_kind,
            shiftTemplateId: r.shift_template_id || undefined,
            shiftStartTime: r.shift_start_time || undefined,
            shiftEndTime: r.shift_end_time || undefined,
            label: r.label || undefined,
            sourceSwapId: r.source_swap_id || undefined,
            createdBy: r.created_by || undefined,
            createdAt: r.created_at || new Date().toISOString(),
          })
        );
      }
      if (!overridesSettingsRow?.setting_value && localConfig.shiftOverrides?.length) {
        localConfig.shiftOverrides.forEach(registerOverride);
      } else if (Array.isArray(overridesSettingsRow?.setting_value)) {
        (overridesSettingsRow.setting_value as ShiftDateOverride[]).forEach(registerOverride);
      }
      const list = Array.from(map.values());
      writeLocalArray(getShiftDateOverridesStorageKey(branch), list);
      return list;
    })();

    const shiftExtras = (shiftSettingsRow?.setting_value ||
      geoSettingsRow?.setting_value ||
      null) as Record<string, any> | null;

    let resolvedConfig = localConfig;
    if (!geoTableRes.error && geoTableRes.data) {
      const r = geoTableRes.data as any;
      const mergedEmployeeShifts = (() => {
        const baseShifts =
          r.employee_shifts && typeof r.employee_shifts === 'object' ? r.employee_shifts : {};
        const extraShifts =
          shiftExtras?.employeeShifts && typeof shiftExtras.employeeShifts === 'object'
            ? shiftExtras.employeeShifts
            : null;
        if (!extraShifts) return baseShifts;
        const shiftUpdatedAt = shiftExtras?.updatedAt
          ? new Date(shiftExtras.updatedAt).getTime()
          : 0;
        const tableUpdatedAt = r.updated_at ? new Date(r.updated_at).getTime() : 0;
        if (shiftUpdatedAt >= tableUpdatedAt) return extraShifts;

        const merged: Record<string, any> = { ...baseShifts };
        Object.entries(baseShifts).forEach(([k, v]: [string, any]) => {
          const ext = extraShifts[k];
          if (ext && typeof ext === 'object') {
            merged[k] = { ...ext, ...v };
          }
        });
        return merged;
      })();

      resolvedConfig = normalizeGeofenceConfig(
        {
          branch: r.branch,
          branchLabel: r.branch_label,
          latitude: r.latitude,
          longitude: r.longitude,
          radiusMeters: r.radius_meters,
          maxAccuracyMeters: r.max_accuracy_meters,
          shiftStartTime: shiftExtras?.shiftStartTime || r.shift_start_time,
          shiftEndTime: shiftExtras?.shiftEndTime || r.shift_end_time,
          graceMinutes: shiftExtras?.graceMinutes ?? r.grace_minutes,
          otStepMinutes: shiftExtras?.otStepMinutes ?? r.ot_step_minutes,
          defaultOtMultiplier: shiftExtras?.defaultOtMultiplier,
          shiftTemplates: shiftExtras?.shiftTemplates,
          holidayOverrides: shiftExtras?.holidayOverrides,
          shiftOverrides: resolvedShiftOverrides,
          employeeShifts: mergedEmployeeShifts,
          autoCheckinEnabled: r.auto_checkin_enabled,
          autoCheckoutEnabled: r.auto_checkout_enabled,
          requireSelfieDefault:
            geoSettingsRow?.setting_value?.requireSelfieDefault ??
            shiftExtras?.requireSelfieDefault,
          deviceBindingEnabled:
            geoSettingsRow?.setting_value?.deviceBindingEnabled ??
            shiftExtras?.deviceBindingEnabled,
          staleCheckoutOtCutoffHours:
            geoSettingsRow?.setting_value?.staleCheckoutOtCutoffHours ??
            shiftExtras?.staleCheckoutOtCutoffHours,
          isConfigured: r.is_configured,
          updatedBy: r.updated_by,
          updatedAt: r.updated_at,
        },
        branch
      );
      try {
        localStorage.setItem(getGeofenceStorageKey(branch), JSON.stringify(resolvedConfig));
      } catch {}
    } else if (geoSettingsRow?.setting_value || shiftSettingsRow?.setting_value) {
      const combined = {
        ...(geoSettingsRow?.setting_value || {}),
        ...(shiftSettingsRow?.setting_value || {}),
        shiftOverrides: resolvedShiftOverrides,
      };
      resolvedConfig = normalizeGeofenceConfig(combined, branch);
      try {
        localStorage.setItem(getGeofenceStorageKey(branch), JSON.stringify(resolvedConfig));
      } catch {}
    } else if (!settingsRes.error) {
      resolvedConfig = normalizeGeofenceConfig(
        { ...getDefaultGeofenceConfig(branch), shiftOverrides: resolvedShiftOverrides },
        branch
      );
    }

    let resolvedRecords = localRecords;
    const backupList = Array.isArray(logsSettingsRow?.setting_value)
      ? (logsSettingsRow.setting_value as AttendanceRecord[])
      : [];
    const branchKey = branch.trim().toLowerCase();
    const backupForBranch = backupList.filter(
      (b) => b && (!b.branch || b.branch.trim().toLowerCase() === branchKey)
    );

    if (!logsTableRes.error && Array.isArray(logsTableRes.data)) {
      const { metaById, metaByComposite } = buildBackupLookup(backupForBranch);
      const tableRecords = logsTableRes.data.map((r: any) =>
        mapAttendanceLogRow(r, metaById, metaByComposite, branch)
      );
      const { records: mergedRecords } = mergeAttendanceRecordLists(
        tableRecords,
        backupForBranch
      );
      resolvedRecords = mergedRecords;
      try {
        localStorage.setItem(getAttendanceStorageKey(branch), JSON.stringify(resolvedRecords));
      } catch {}
    } else if (backupForBranch.length > 0) {
      resolvedRecords = sortAttendanceRecordsDesc(
        backupForBranch.map((b) => ({
          ...b,
          date: normalizeAttendanceDate(b.date, b.recordedAt),
        }))
      );
      try {
        localStorage.setItem(getAttendanceStorageKey(branch), JSON.stringify(resolvedRecords));
      } catch {}
    }

    return {
      geofenceConfig: resolvedConfig,
      attendanceRecords: resolvedRecords,
      dbConnected: true,
    };
  } catch {
    return {
      geofenceConfig: localConfig,
      attendanceRecords: localRecords,
      dbConnected: false,
    };
  }
};

// =========================================================================
// 4B. PHASE 2 STORAGE HELPERS, DEVICE BINDING, CORRECTION REQUESTS & AUDIT LOG
// =========================================================================

const readLocalArray = <T,>(key: string): T[] => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
};

const writeLocalArray = <T,>(key: string, items: T[]): void => {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {}
};

const saveBranchSettingArray = async <T,>(
  branch: string,
  settingKey: string,
  localKey: string,
  items: T[]
): Promise<void> => {
  writeLocalArray(localKey, items);
  if (supabase) {
    try {
      await supabase.from('app_settings').upsert(
        {
          branch,
          setting_key: settingKey,
          setting_value: items,
        },
        { onConflict: 'branch,setting_key' }
      );
    } catch (err) {
      console.warn(`Supabase app_settings save (${settingKey}) note:`, err);
    }
  }
};

export const uploadSelfieBlob = async (params: {
  branch: string;
  dateStr: string;
  userName: string;
  type: AttendanceType;
  blob?: Blob;
  fallbackDataUrl?: string;
}): Promise<{ url?: string; uploadedToBucket: boolean }> => {
  const { branch, dateStr, userName, type, blob, fallbackDataUrl } = params;
  if (!blob) return { url: fallbackDataUrl, uploadedToBucket: false };

  if (supabase) {
    try {
      const safeName =
        userName
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '-')
          .replace(/^-+|-+$/g, '') || 'staff';
      const path = `${branch}/${dateStr}/${safeName}_${type}_${Date.now()}.jpg`;
      const { error } = await supabase.storage
        .from('attendance-selfies')
        .upload(path, blob, {
          contentType: 'image/jpeg',
          upsert: true,
        });
      if (!error) {
        const { data } = supabase.storage.from('attendance-selfies').getPublicUrl(path);
        if (data?.publicUrl) {
          return { url: data.publicUrl, uploadedToBucket: true };
        }
      }
    } catch (err) {
      console.warn('Supabase Storage selfie upload note (using compact fallback):', err);
    }
  }

  return { url: fallbackDataUrl, uploadedToBucket: false };
};

export const fetchAuditLogs = async (branch: string): Promise<AttendanceAuditLog[]> => {
  const localKey = getAuditLogsStorageKey(branch);
  const localItems = readLocalArray<AttendanceAuditLog>(localKey);
  if (!supabase) return localItems;

  try {
    const [settingRes, tableRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_audit_logs')
        .maybeSingle(),
      supabase
        .from('attendance_audit_logs')
        .select('*')
        .eq('branch', branch)
        .order('created_at', { ascending: false })
        .limit(400),
    ]);

    const merged = new Map<string, AttendanceAuditLog>();
    if (!tableRes.error && Array.isArray(tableRes.data)) {
      tableRes.data.forEach((r: any) => {
        merged.set(r.id, {
          id: r.id,
          branch: r.branch,
          actionType: r.action_type,
          actorName: r.actor_name,
          actorRole: r.actor_role || '',
          targetUserName: r.target_user_name,
          targetDate: r.target_date ? String(r.target_date).slice(0, 10) : undefined,
          summary: r.summary,
          beforeValue: r.before_value || undefined,
          afterValue: r.after_value || undefined,
          reason: r.reason || undefined,
          createdAt: r.created_at,
        });
      });
    }
    if (!settingRes.error && Array.isArray(settingRes.data?.setting_value)) {
      (settingRes.data.setting_value as AttendanceAuditLog[]).forEach((item) => {
        if (item?.id && !merged.has(item.id)) merged.set(item.id, item);
      });
    }
    if (merged.size === 0 && localItems.length > 0) return localItems;

    const sorted = Array.from(merged.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 400);
    writeLocalArray(localKey, sorted);
    return sorted;
  } catch {
    return localItems;
  }
};

export const appendAuditLog = async (params: {
  branch: string;
  actionType: AuditActionType;
  actorName: string;
  actorRole: string;
  targetUserName: string;
  targetDate?: string;
  summary: string;
  beforeValue?: string;
  afterValue?: string;
  reason?: string;
}): Promise<AttendanceAuditLog[]> => {
  const localKey = getAuditLogsStorageKey(params.branch);
  const current = await fetchAuditLogs(params.branch);
  const entry: AttendanceAuditLog = {
    id: generateUUID(),
    branch: params.branch,
    actionType: params.actionType,
    actorName: params.actorName,
    actorRole: params.actorRole,
    targetUserName: params.targetUserName,
    targetDate: params.targetDate,
    summary: params.summary,
    beforeValue: params.beforeValue,
    afterValue: params.afterValue,
    reason: params.reason,
    createdAt: new Date().toISOString(),
  };
  const next = [entry, ...current].slice(0, 400);
  await saveBranchSettingArray(params.branch, 'hellocrenn_audit_logs', localKey, next);

  if (supabase) {
    try {
      await supabase.from('attendance_audit_logs').insert({
        id: entry.id,
        branch: entry.branch,
        action_type: entry.actionType,
        actor_name: entry.actorName,
        actor_role: entry.actorRole,
        target_user_name: entry.targetUserName,
        target_date: entry.targetDate || null,
        summary: entry.summary,
        before_value: entry.beforeValue || null,
        after_value: entry.afterValue || null,
        reason: entry.reason || null,
        created_at: entry.createdAt,
      });
    } catch {}
  }

  return next;
};

export const fetchDeviceBindings = async (
  branch: string
): Promise<EmployeeDeviceBinding[]> => {
  const localKey = getDeviceBindingsStorageKey(branch);
  const localItems = readLocalArray<EmployeeDeviceBinding>(localKey);
  if (!supabase) return localItems;

  try {
    const [settingRes, tableRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_device_bindings')
        .maybeSingle(),
      supabase
        .from('employee_device_bindings')
        .select('*')
        .eq('branch', branch)
        .order('bound_at', { ascending: false }),
    ]);

    const merged = new Map<string, EmployeeDeviceBinding>();
    if (!settingRes.error && Array.isArray(settingRes.data?.setting_value)) {
      (settingRes.data.setting_value as EmployeeDeviceBinding[]).forEach((b) => {
        if (b?.id) merged.set(b.id, b);
      });
    }
    if (!tableRes.error && Array.isArray(tableRes.data)) {
      tableRes.data.forEach((r: any) => {
        if (!merged.has(r.id)) {
          merged.set(r.id, {
            id: r.id,
            branch: r.branch,
            userName: r.user_name,
            userRole: r.user_role || '',
            deviceId: r.device_id,
            deviceShortId: r.device_short_id,
            deviceLabel: r.device_label || '',
            boundAt: r.bound_at,
            boundBy: r.bound_by || 'self_first_scan',
            status: r.status === 'revoked' ? 'revoked' : 'active',
            revokedAt: r.revoked_at || undefined,
            revokedBy: r.revoked_by || undefined,
          });
        }
      });
    }
    if (merged.size === 0 && localItems.length > 0) return localItems;

    const sorted = Array.from(merged.values()).sort(
      (a, b) => new Date(b.boundAt).getTime() - new Date(a.boundAt).getTime()
    );
    writeLocalArray(localKey, sorted);
    return sorted;
  } catch {
    return localItems;
  }
};

export const fetchDeviceChangeRequests = async (
  branch: string
): Promise<DeviceChangeRequest[]> => {
  const localKey = getDeviceRequestsStorageKey(branch);
  const localItems = readLocalArray<DeviceChangeRequest>(localKey);
  if (!supabase) return localItems;

  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('setting_value')
      .eq('branch', branch)
      .eq('setting_key', 'hellocrenn_device_requests')
      .maybeSingle();

    if (!error && Array.isArray(data?.setting_value)) {
      const list = (data.setting_value as DeviceChangeRequest[]).sort(
        (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
      );
      writeLocalArray(localKey, list);
      return list;
    }
    return localItems;
  } catch {
    return localItems;
  }
};

export interface DeviceVerificationResult {
  allowed: boolean;
  isBindingEnforced: boolean;
  mismatch: boolean;
  conflictOtherUsers: string[];
  boundDevice: EmployeeDeviceBinding | null;
  currentDevice: {
    deviceId: string;
    deviceShortId: string;
    deviceLabel: string;
  };
  reason?: string;
}

export const verifyDeviceBindingForUser = async (params: {
  branch: string;
  userName: string;
  geofenceConfig: BranchGeofenceConfig;
  bindings?: EmployeeDeviceBinding[];
}): Promise<DeviceVerificationResult> => {
  const { branch, userName, geofenceConfig } = params;
  const currentDevice = getOrCreateDeviceIdentity();
  const shift = resolveEmployeeShift(geofenceConfig, userName);
  const isBindingEnforced =
    (geofenceConfig.deviceBindingEnabled ?? true) && !shift.bypassDeviceBinding;

  const bindings = params.bindings ?? (await fetchDeviceBindings(branch));
  const cleanUser = userName.trim().toLowerCase();

  const userActiveBinding =
    bindings.find(
      (b) =>
        b.branch === branch &&
        b.status === 'active' &&
        b.userName.trim().toLowerCase() === cleanUser
    ) || null;

  const conflictOtherUsers = Array.from(
    new Set(
      bindings
        .filter(
          (b) =>
            b.branch === branch &&
            b.status === 'active' &&
            b.deviceId === currentDevice.deviceId &&
            b.userName.trim().toLowerCase() !== cleanUser
        )
        .map((b) => b.userName)
    )
  );

  if (!isBindingEnforced) {
    return {
      allowed: true,
      isBindingEnforced: false,
      mismatch: false,
      conflictOtherUsers,
      boundDevice: userActiveBinding,
      currentDevice,
    };
  }

  if (userActiveBinding && userActiveBinding.deviceId !== currentDevice.deviceId) {
    return {
      allowed: false,
      isBindingEnforced: true,
      mismatch: true,
      conflictOtherUsers,
      boundDevice: userActiveBinding,
      currentDevice,
      reason: `บัญชี ${userName} ผูกไว้กับอุปกรณ์ ${userActiveBinding.deviceShortId} (${userActiveBinding.deviceLabel}) แล้ว — เครื่องนี้ (${currentDevice.deviceShortId}) ไม่ได้รับอนุญาตให้สแกนแทน กรุณาส่งคำขอเปลี่ยนอุปกรณ์ให้ Admin อนุมัติ`,
    };
  }

  if (!userActiveBinding && conflictOtherUsers.length > 0) {
    return {
      allowed: false,
      isBindingEnforced: true,
      mismatch: false,
      conflictOtherUsers,
      boundDevice: null,
      currentDevice,
      reason: `อุปกรณ์ ${currentDevice.deviceShortId} (${currentDevice.deviceLabel}) ผูกสิทธิ์ใช้งานกับ ${conflictOtherUsers.join(', ')} อยู่แล้ว — ไม่สามารถผูกซ้ำอัตโนมัติได้ กรุณาส่งคำขอเปลี่ยนอุปกรณ์ให้ Admin ตรวจสอบ`,
    };
  }

  return {
    allowed: true,
    isBindingEnforced: true,
    mismatch: false,
    conflictOtherUsers,
    boundDevice: userActiveBinding,
    currentDevice,
  };
};

const bindEmployeeDeviceInternal = async (params: {
  branch: string;
  userName: string;
  userRole: string;
  deviceId: string;
  deviceShortId: string;
  deviceLabel: string;
  boundBy: string;
  actorName: string;
  actorRole: string;
}): Promise<EmployeeDeviceBinding[]> => {
  const existing = await fetchDeviceBindings(params.branch);
  const nowIso = new Date().toISOString();
  const cleanUser = params.userName.trim().toLowerCase();

  const updated = existing.map((b) => {
    if (
      b.branch === params.branch &&
      b.status === 'active' &&
      b.userName.trim().toLowerCase() === cleanUser
    ) {
      return {
        ...b,
        status: 'revoked' as const,
        revokedAt: nowIso,
        revokedBy: params.actorName,
      };
    }
    return b;
  });

  const newBinding: EmployeeDeviceBinding = {
    id: generateUUID(),
    branch: params.branch,
    userName: params.userName,
    userRole: params.userRole,
    deviceId: params.deviceId,
    deviceShortId: params.deviceShortId,
    deviceLabel: params.deviceLabel,
    boundAt: nowIso,
    boundBy: params.boundBy,
    status: 'active',
  };

  const next = [newBinding, ...updated];
  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_device_bindings',
    getDeviceBindingsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase
        .from('employee_device_bindings')
        .update({ status: 'revoked', revoked_at: nowIso, revoked_by: params.actorName })
        .eq('branch', params.branch)
        .eq('user_name', params.userName)
        .eq('status', 'active');

      await supabase.from('employee_device_bindings').insert({
        id: newBinding.id,
        branch: newBinding.branch,
        user_name: newBinding.userName,
        user_role: newBinding.userRole,
        device_id: newBinding.deviceId,
        device_short_id: newBinding.deviceShortId,
        device_label: newBinding.deviceLabel,
        bound_at: newBinding.boundAt,
        bound_by: newBinding.boundBy,
        status: 'active',
      });
    } catch {}
  }

  return next;
};

export const submitDeviceChangeRequest = async (params: {
  branch: string;
  userName: string;
  userRole: string;
  reason: string;
}): Promise<{ requests: DeviceChangeRequest[]; created: DeviceChangeRequest }> => {
  const [bindings, existingRequests] = await Promise.all([
    fetchDeviceBindings(params.branch),
    fetchDeviceChangeRequests(params.branch),
  ]);
  const currentDevice = getOrCreateDeviceIdentity();
  const cleanUser = params.userName.trim().toLowerCase();
  const activeOld = bindings.find(
    (b) =>
      b.branch === params.branch &&
      b.status === 'active' &&
      b.userName.trim().toLowerCase() === cleanUser
  );

  const req: DeviceChangeRequest = {
    id: generateUUID(),
    branch: params.branch,
    userName: params.userName,
    userRole: params.userRole,
    oldDeviceId: activeOld?.deviceId,
    oldDeviceShortId: activeOld?.deviceShortId,
    oldDeviceLabel: activeOld?.deviceLabel,
    newDeviceId: currentDevice.deviceId,
    newDeviceShortId: currentDevice.deviceShortId,
    newDeviceLabel: currentDevice.deviceLabel,
    reason: params.reason.trim(),
    status: 'pending',
    requestedAt: new Date().toISOString(),
  };

  // Replace duplicate pending request from same employee & newDeviceId if exists
  const filtered = existingRequests.filter(
    (r) =>
      !(
        r.status === 'pending' &&
        r.userName.trim().toLowerCase() === cleanUser &&
        r.newDeviceId === currentDevice.deviceId
      )
  );
  const nextRequests = [req, ...filtered].slice(0, 300);

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_device_requests',
    getDeviceRequestsStorageKey(params.branch),
    nextRequests
  );

  await appendAuditLog({
    branch: params.branch,
    actionType: 'device_change_requested',
    actorName: params.userName,
    actorRole: params.userRole,
    targetUserName: params.userName,
    summary: `ส่งคำขอเปลี่ยนอุปกรณ์จาก ${activeOld?.deviceShortId || 'ยังไม่มีเครื่องเดิม'} เป็น ${currentDevice.deviceShortId}`,
    beforeValue: activeOld ? `${activeOld.deviceShortId} (${activeOld.deviceLabel})` : 'ยังไม่มี',
    afterValue: `${currentDevice.deviceShortId} (${currentDevice.deviceLabel})`,
    reason: req.reason,
  });

  sendDiscordNotification(
    `📱 **[Hello, Crenn — คำขอเปลี่ยนอุปกรณ์ · สาขา ${params.branch}]**\n` +
      `👤 พนักงาน: ${params.userName} (${params.userRole})\n` +
      `🔄 เครื่องเดิม: ${activeOld ? `${activeOld.deviceShortId} (${activeOld.deviceLabel})` : 'ยังไม่มี'}\n` +
      `📲 เครื่องใหม่: **${currentDevice.deviceShortId}** (${currentDevice.deviceLabel})\n` +
      `📝 เหตุผล: ${req.reason}\n` +
      `⏳ สถานะ: รอ Admin / ผู้จัดการสาขาตรวจสอบอนุมัติ`,
    'notifyOnHelloCrennCorrection'
  );

  return { requests: nextRequests, created: req };
};

export const reviewDeviceChangeRequest = async (params: {
  branch: string;
  requestId: string;
  decision: 'approved' | 'rejected';
  reviewerName: string;
  reviewerRole: string;
  reviewNote?: string;
}): Promise<{
  requests: DeviceChangeRequest[];
  bindings: EmployeeDeviceBinding[];
}> => {
  const existing = await fetchDeviceChangeRequests(params.branch);
  const target = existing.find((r) => r.id === params.requestId);
  if (!target) {
    return { requests: existing, bindings: await fetchDeviceBindings(params.branch) };
  }

  const nowIso = new Date().toISOString();
  const nextRequests = existing.map((r) =>
    r.id === params.requestId
      ? {
          ...r,
          status: params.decision,
          reviewedBy: params.reviewerName,
          reviewedAt: nowIso,
          reviewNote: params.reviewNote?.trim() || undefined,
        }
      : r
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_device_requests',
    getDeviceRequestsStorageKey(params.branch),
    nextRequests
  );

  let nextBindings: EmployeeDeviceBinding[];
  if (params.decision === 'approved') {
    nextBindings = await bindEmployeeDeviceInternal({
      branch: params.branch,
      userName: target.userName,
      userRole: target.userRole,
      deviceId: target.newDeviceId,
      deviceShortId: target.newDeviceShortId,
      deviceLabel: target.newDeviceLabel,
      boundBy: params.reviewerName,
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
    });

    await appendAuditLog({
      branch: params.branch,
      actionType: 'device_change_approved',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: target.userName,
      summary: `อนุมัติเปลี่ยนอุปกรณ์ให้ ${target.userName} เป็น ${target.newDeviceShortId}`,
      beforeValue: target.oldDeviceShortId || 'ไม่มี',
      afterValue: `${target.newDeviceShortId} (${target.newDeviceLabel})`,
      reason: params.reviewNote?.trim() || target.reason,
    });
  } else {
    nextBindings = await fetchDeviceBindings(params.branch);
    await appendAuditLog({
      branch: params.branch,
      actionType: 'device_change_rejected',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: target.userName,
      summary: `ปฏิเสธคำขอเปลี่ยนอุปกรณ์ของ ${target.userName} (${target.newDeviceShortId})`,
      beforeValue: target.oldDeviceShortId || 'ไม่มี',
      afterValue: target.newDeviceShortId,
      reason: params.reviewNote?.trim() || target.reason,
    });
  }

  sendDiscordNotification(
    `${params.decision === 'approved' ? '✅' : '❌'} **[Hello, Crenn — ${
      params.decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'
    }คำขอเปลี่ยนอุปกรณ์ · สาขา ${params.branch}]**\n` +
      `👤 พนักงาน: ${target.userName} | ผู้พิจารณา: ${params.reviewerName}\n` +
      `📲 อุปกรณ์ใหม่: ${target.newDeviceShortId} (${target.newDeviceLabel})\n` +
      (params.reviewNote ? `💬 หมายเหตุผู้ดูแล: ${params.reviewNote}` : `📝 เหตุผลที่ขอ: ${target.reason}`),
    'notifyOnHelloCrennCorrection'
  );

  return { requests: nextRequests, bindings: nextBindings };
};

export const revokeEmployeeDeviceBinding = async (params: {
  branch: string;
  bindingId: string;
  actorName: string;
  actorRole: string;
  reason?: string;
}): Promise<EmployeeDeviceBinding[]> => {
  const existing = await fetchDeviceBindings(params.branch);
  const target = existing.find((b) => b.id === params.bindingId);
  if (!target) return existing;

  const nowIso = new Date().toISOString();
  const next = existing.map((b) =>
    b.id === params.bindingId
      ? {
          ...b,
          status: 'revoked' as const,
          revokedAt: nowIso,
          revokedBy: params.actorName,
        }
      : b
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_device_bindings',
    getDeviceBindingsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase
        .from('employee_device_bindings')
        .update({ status: 'revoked', revoked_at: nowIso, revoked_by: params.actorName })
        .eq('id', params.bindingId);
    } catch {}
  }

  await appendAuditLog({
    branch: params.branch,
    actionType: 'device_revoked',
    actorName: params.actorName,
    actorRole: params.actorRole,
    targetUserName: target.userName,
    summary: `ปลดการผูกอุปกรณ์ ${target.deviceShortId} ของ ${target.userName} (พร้อมผูกเครื่องใหม่ในการสแกนครั้งถัดไป)`,
    beforeValue: `${target.deviceShortId} (${target.deviceLabel})`,
    afterValue: 'ปลดการผูกแล้ว (Unbound)',
    reason: params.reason || 'รีเซ็ตโดยผู้ดูแลระบบ',
  });

  return next;
};

export const fetchCorrectionRequests = async (
  branch: string
): Promise<AttendanceCorrectionRequest[]> => {
  const localKey = getCorrectionRequestsStorageKey(branch);
  const localItems = readLocalArray<AttendanceCorrectionRequest>(localKey);
  if (!supabase) return localItems;

  try {
    const [settingRes, tableRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_correction_requests')
        .maybeSingle(),
      supabase
        .from('attendance_corrections')
        .select('*')
        .eq('branch', branch)
        .order('requested_at', { ascending: false })
        .limit(300),
    ]);

    const merged = new Map<string, AttendanceCorrectionRequest>();
    if (!settingRes.error && Array.isArray(settingRes.data?.setting_value)) {
      (settingRes.data.setting_value as AttendanceCorrectionRequest[]).forEach((c) => {
        if (c?.id) merged.set(c.id, c);
      });
    }
    if (!tableRes.error && Array.isArray(tableRes.data)) {
      tableRes.data.forEach((r: any) => {
        if (!merged.has(r.id)) {
          merged.set(r.id, {
            id: r.id,
            branch: r.branch,
            userName: r.user_name,
            userRole: r.user_role || '',
            targetDate: String(r.target_date).slice(0, 10),
            type: r.type,
            requestKind: r.request_kind === 'edit_time' ? 'edit_time' : 'add_missing',
            originalRecordId: r.original_record_id || undefined,
            originalTimeDisplay: r.original_time_display || undefined,
            requestedTimeHHMM: r.requested_time_hhmm,
            reason: r.reason,
            status: r.status,
            requestedAt: r.requested_at,
            reviewedBy: r.reviewed_by || undefined,
            reviewedAt: r.reviewed_at || undefined,
            reviewNote: r.review_note || undefined,
          });
        }
      });
    }
    if (merged.size === 0 && localItems.length > 0) return localItems;

    const sorted = Array.from(merged.values()).sort(
      (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
    );
    writeLocalArray(localKey, sorted);
    return sorted;
  } catch {
    return localItems;
  }
};

export const submitCorrectionRequest = async (params: {
  branch: string;
  userName: string;
  userRole: string;
  targetDate: string;
  type: AttendanceType;
  requestKind: 'add_missing' | 'edit_time';
  originalRecordId?: string;
  originalTimeDisplay?: string;
  requestedTimeHHMM: string;
  reason: string;
}): Promise<{
  requests: AttendanceCorrectionRequest[];
  created: AttendanceCorrectionRequest;
}> => {
  const existing = await fetchCorrectionRequests(params.branch);
  const req: AttendanceCorrectionRequest = {
    id: generateUUID(),
    branch: params.branch,
    userName: params.userName,
    userRole: params.userRole,
    targetDate: params.targetDate,
    type: params.type,
    requestKind: params.requestKind,
    originalRecordId: params.originalRecordId,
    originalTimeDisplay: params.originalTimeDisplay,
    requestedTimeHHMM: params.requestedTimeHHMM,
    reason: params.reason.trim(),
    status: 'pending',
    requestedAt: new Date().toISOString(),
  };

  const next = [req, ...existing].slice(0, 300);
  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_correction_requests',
    getCorrectionRequestsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase.from('attendance_corrections').insert({
        id: req.id,
        branch: req.branch,
        user_name: req.userName,
        user_role: req.userRole,
        target_date: req.targetDate,
        type: req.type,
        request_kind: req.requestKind,
        original_record_id: req.originalRecordId || null,
        original_time_display: req.originalTimeDisplay || null,
        requested_time_hhmm: req.requestedTimeHHMM,
        reason: req.reason,
        status: 'pending',
        requested_at: req.requestedAt,
      });
    } catch {}
  }

  const typeLabel = req.type === 'check_in' ? 'เข้างาน (Check-in)' : 'ออกงาน (Check-out)';
  await appendAuditLog({
    branch: params.branch,
    actionType: 'correction_requested',
    actorName: params.userName,
    actorRole: params.userRole,
    targetUserName: params.userName,
    targetDate: params.targetDate,
    summary: `ยื่นคำขอ${req.requestKind === 'add_missing' ? 'ลงเวลาย้อนหลัง (ลืมสแกน)' : 'แก้ไขเวลา'} ${typeLabel} วันที่ ${formatThaiNumericDate(req.targetDate)} เป็น ${req.requestedTimeHHMM} น.`,
    beforeValue: req.originalTimeDisplay || 'ไม่มีเวลาสแกน',
    afterValue: `${req.requestedTimeHHMM}:00`,
    reason: req.reason,
  });

  sendDiscordNotification(
    `📝 **[Hello, Crenn — คำขอแก้เวลาย้อนหลัง · สาขา ${params.branch}]**\n` +
      `👤 พนักงาน: ${req.userName} (${req.userRole})\n` +
      `🗓️ วันที่: ${formatThaiNumericDate(req.targetDate)} | ประเภท: ${typeLabel}\n` +
      `⏱️ เวลาเดิม: ${req.originalTimeDisplay || 'ยังไม่ได้สแกน'} ➡️ ขอเป็น: **${req.requestedTimeHHMM} น.**\n` +
      `💬 เหตุผล: ${req.reason}\n` +
      `⏳ สถานะ: รอ Admin / ผู้จัดการสาขาอนุมัติ`,
    'notifyOnHelloCrennCorrection'
  );

  return { requests: next, created: req };
};

export const reviewCorrectionRequest = async (params: {
  branch: string;
  requestId: string;
  decision: 'approved' | 'rejected';
  reviewerName: string;
  reviewerRole: string;
  reviewNote?: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
}): Promise<{
  requests: AttendanceCorrectionRequest[];
  nextRecords: AttendanceRecord[];
}> => {
  const existing = await fetchCorrectionRequests(params.branch);
  const req = existing.find((c) => c.id === params.requestId);
  if (!req) {
    return { requests: existing, nextRecords: params.attendanceRecords };
  }

  const nowIso = new Date().toISOString();
  const nextRequests = existing.map((c) =>
    c.id === params.requestId
      ? {
          ...c,
          status: params.decision,
          reviewedBy: params.reviewerName,
          reviewedAt: nowIso,
          reviewNote: params.reviewNote?.trim() || undefined,
        }
      : c
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_correction_requests',
    getCorrectionRequestsStorageKey(params.branch),
    nextRequests
  );

  if (supabase) {
    try {
      await supabase
        .from('attendance_corrections')
        .update({
          status: params.decision,
          reviewed_by: params.reviewerName,
          reviewed_at: nowIso,
          review_note: params.reviewNote?.trim() || null,
        })
        .eq('id', params.requestId);
    } catch {}
  }

  let nextRecords = [...params.attendanceRecords];
  const typeLabel = req.type === 'check_in' ? 'เข้างาน (Check-in)' : 'ออกงาน (Check-out)';

  if (params.decision === 'approved') {
    const correctedDate = new Date(`${req.targetDate}T${req.requestedTimeHHMM}:00`);
    const validCorrectedDate = !Number.isNaN(correctedDate.getTime())
      ? correctedDate
      : new Date();
    const cleanTargetUser = req.userName.trim().toLowerCase();
    const timeDisplay = `${req.requestedTimeHHMM}:00`;

    const existingSameRec = nextRecords.find(
      (r) =>
        r.branch === params.branch &&
        r.date === req.targetDate &&
        r.userName.trim().toLowerCase() === cleanTargetUser &&
        r.type === req.type
    );

    const dayCheckInRec =
      req.type === 'check_out'
        ? nextRecords.find(
            (r) =>
              r.branch === params.branch &&
              r.date === req.targetDate &&
              r.userName.trim().toLowerCase() === cleanTargetUser &&
              r.type === 'check_in'
          )
        : null;
    const validCheckInDate =
      dayCheckInRec && !Number.isNaN(new Date(dayCheckInRec.recordedAt).getTime())
        ? new Date(dayCheckInRec.recordedAt)
        : null;

    const evalRes = evaluateAttendanceStatus(
      req.type,
      validCorrectedDate,
      params.geofenceConfig,
      req.userName,
      validCheckInDate
    );

    const correctedRecord: AttendanceRecord = existingSameRec
      ? {
          ...existingSameRec,
          recordedAt: validCorrectedDate.toISOString(),
          timeDisplay,
          status: evalRes.status,
          otMinutes: evalRes.otMinutes,
          otMultiplier: evalRes.otMultiplier,
          otBreakdown: evalRes.otBreakdown,
          shiftName: evalRes.shiftName,
          correctedBy: params.reviewerName,
          correctedAt: nowIso,
          correctionReason: req.reason,
          note: existingSameRec.note
            ? `${existingSameRec.note} (แก้เวลา: ${req.reason})`
            : `แก้เวลาโดย ${params.reviewerName}: ${req.reason}`,
        }
      : {
          id: generateUUID(),
          branch: params.branch,
          date: req.targetDate,
          userName: req.userName,
          userRole: req.userRole,
          type: req.type,
          recordedAt: validCorrectedDate.toISOString(),
          timeDisplay,
          latitude: params.geofenceConfig.latitude,
          longitude: params.geofenceConfig.longitude,
          distanceMeters: 0,
          accuracyMeters: 0,
          status: evalRes.status,
          mode: 'manual',
          otMinutes: evalRes.otMinutes,
          otMultiplier: evalRes.otMultiplier,
          otBreakdown: evalRes.otBreakdown,
          shiftName: evalRes.shiftName,
          note: `ลงเวลาย้อนหลัง (${params.reviewerName} อนุมัติ): ${req.reason}`,
          timeSource: 'server',
          correctedBy: params.reviewerName,
          correctedAt: nowIso,
          correctionReason: req.reason,
        };

    const upsertedRecords: AttendanceRecord[] = [correctedRecord];

    if (existingSameRec) {
      nextRecords = nextRecords.map((r) =>
        r.id === existingSameRec.id ? correctedRecord : r
      );
    } else {
      nextRecords = [correctedRecord, ...nextRecords].slice(0, 1500);
    }

    // If Check-in was added/updated and a Check-out record exists on that date, recalculate Check-out OT too!
    if (req.type === 'check_in') {
      const dayCheckOutRec = nextRecords.find(
        (r) =>
          r.branch === params.branch &&
          r.date === req.targetDate &&
          r.userName.trim().toLowerCase() === cleanTargetUser &&
          r.type === 'check_out'
      );
      if (dayCheckOutRec) {
        const coDate = new Date(dayCheckOutRec.recordedAt);
        if (!Number.isNaN(coDate.getTime())) {
          const coEval = evaluateAttendanceStatus(
            'check_out',
            coDate,
            params.geofenceConfig,
            req.userName,
            validCorrectedDate
          );
          const updatedCheckOut: AttendanceRecord = {
            ...dayCheckOutRec,
            status: coEval.status,
            otMinutes: coEval.otMinutes,
            otMultiplier: coEval.otMultiplier,
            otBreakdown: coEval.otBreakdown,
            shiftName: coEval.shiftName,
          };
          nextRecords = nextRecords.map((r) =>
            r.id === dayCheckOutRec.id ? updatedCheckOut : r
          );
          upsertedRecords.push(updatedCheckOut);
        }
      }
    }

    writeLocalArray(getAttendanceStorageKey(params.branch), nextRecords);

    if (supabase) {
      for (const rec of upsertedRecords) {
        await upsertAttendanceLogRow(rec);
      }

      try {
        await supabase.from('app_settings').upsert(
          {
            branch: params.branch,
            setting_key: 'hellocrenn_attendance_logs',
            setting_value: nextRecords,
          },
          { onConflict: 'branch,setting_key' }
        );
      } catch {}
    }

    await appendAuditLog({
      branch: params.branch,
      actionType: 'correction_approved',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: req.userName,
      targetDate: req.targetDate,
      summary: `อนุมัติแก้ไขเวลา${typeLabel} วันที่ ${formatThaiNumericDate(req.targetDate)} เป็น ${timeDisplay} (สถานะ: ${getStatusLabelTH(evalRes.status)}${evalRes.otMinutes > 0 ? `, OT ${formatOtHours(evalRes.otMinutes)}` : ''})`,
      beforeValue: req.originalTimeDisplay || 'ไม่มีเวลาสแกน',
      afterValue: timeDisplay,
      reason: params.reviewNote?.trim() || req.reason,
    });
  } else {
    await appendAuditLog({
      branch: params.branch,
      actionType: 'correction_rejected',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: req.userName,
      targetDate: req.targetDate,
      summary: `ปฏิเสธคำขอแก้เวลา${typeLabel} วันที่ ${formatThaiNumericDate(req.targetDate)} (${req.requestedTimeHHMM} น.)`,
      beforeValue: req.originalTimeDisplay || 'ไม่มีเวลาสแกน',
      afterValue: req.requestedTimeHHMM,
      reason: params.reviewNote?.trim() || req.reason,
    });
  }

  sendDiscordNotification(
    `${params.decision === 'approved' ? '✅' : '❌'} **[Hello, Crenn — ${
      params.decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'
    }คำขอแก้เวลา · สาขา ${params.branch}]**\n` +
      `👤 พนักงาน: ${req.userName} | ผู้พิจารณา: ${params.reviewerName}\n` +
      `🗓️ วันที่: ${formatThaiNumericDate(req.targetDate)} | ประเภท: ${typeLabel}\n` +
      `⏱️ เวลาที่ขอ: **${req.requestedTimeHHMM} น.** (เดิม: ${req.originalTimeDisplay || 'ไม่พบ'})\n` +
      (params.reviewNote ? `💬 หมายเหตุผู้ดูแล: ${params.reviewNote}` : `📝 เหตุผลที่ขอ: ${req.reason}`),
    'notifyOnHelloCrennCorrection'
  );

  return { requests: nextRequests, nextRecords };
};

export interface RecordAttendanceInput {
  currentUser: {
    name: string;
    role: string;
    branch: string;
  };
  geofenceConfig: BranchGeofenceConfig;
  existingRecords: AttendanceRecord[];
  type: AttendanceType;
  mode: AttendanceMode;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  accuracyMeters: number;
  note?: string;
  selfieBlob?: Blob;
  selfieFallbackDataUrl?: string;
}

export const recordBranchAttendance = async (
  input: RecordAttendanceInput
): Promise<{
  record: AttendanceRecord | null;
  nextRecords: AttendanceRecord[];
  duplicateDeviceUsers: string[];
  hasClockDrift: boolean;
  blockedReason?: string;
}> => {
  const { currentUser, geofenceConfig, existingRecords } = input;

  // Always force-sync server clock right before recording attendance
  await syncServerTime(true);
  const { date: now, timeSource, clockOffsetSec, hasClockDrift } = getSyncedNow();
  const dateStr = toLocalDateStr(now);
  const timeDisplay = now.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const alreadyRecorded = existingRecords.some(
    (r) =>
      r.date === dateStr &&
      r.branch === currentUser.branch &&
      r.userName.toLowerCase() === currentUser.name.toLowerCase() &&
      r.type === input.type
  );
  if (alreadyRecorded) {
    return {
      record: null,
      nextRecords: existingRecords,
      duplicateDeviceUsers: [],
      hasClockDrift,
    };
  }

  // Phase 2: Enforce Device Binding before writing attendance
  const deviceCheck = await verifyDeviceBindingForUser({
    branch: currentUser.branch,
    userName: currentUser.name,
    geofenceConfig,
  });
  if (!deviceCheck.allowed) {
    return {
      record: null,
      nextRecords: existingRecords,
      duplicateDeviceUsers: deviceCheck.conflictOtherUsers,
      hasClockDrift,
      blockedReason: deviceCheck.reason,
    };
  }

  // Auto-bind employee's device on their first scan if device binding is enforced and unbound
  if (deviceCheck.isBindingEnforced && !deviceCheck.boundDevice) {
    await bindEmployeeDeviceInternal({
      branch: currentUser.branch,
      userName: currentUser.name,
      userRole: currentUser.role,
      deviceId: deviceCheck.currentDevice.deviceId,
      deviceShortId: deviceCheck.currentDevice.deviceShortId,
      deviceLabel: deviceCheck.currentDevice.deviceLabel,
      boundBy: 'self_first_scan',
      actorName: currentUser.name,
      actorRole: currentUser.role,
    });
    await appendAuditLog({
      branch: currentUser.branch,
      actionType: 'device_bound',
      actorName: currentUser.name,
      actorRole: currentUser.role,
      targetUserName: currentUser.name,
      targetDate: dateStr,
      summary: `ผูกอุปกรณ์อัตโนมัติครั้งแรก: ${deviceCheck.currentDevice.deviceShortId} (${deviceCheck.currentDevice.deviceLabel})`,
      afterValue: `${deviceCheck.currentDevice.deviceShortId} (${deviceCheck.currentDevice.deviceLabel})`,
    });
  }

  const todayCheckInRec = existingRecords.find(
    (r) =>
      r.date === dateStr &&
      r.branch === currentUser.branch &&
      r.userName.toLowerCase() === currentUser.name.toLowerCase() &&
      r.type === 'check_in'
  );
  const checkInDateObj = todayCheckInRec ? new Date(todayCheckInRec.recordedAt) : null;
  const validCheckInDate =
    checkInDateObj && !Number.isNaN(checkInDateObj.getTime()) ? checkInDateObj : null;

  const evalResult = evaluateAttendanceStatus(
    input.type,
    now,
    geofenceConfig,
    currentUser.name,
    validCheckInDate
  );

  // Phase 2: Upload Live Selfie JPEG to Supabase Storage (with compact fallback)
  let selfieUrl: string | undefined;
  if (input.selfieBlob || input.selfieFallbackDataUrl) {
    const selfieRes = await uploadSelfieBlob({
      branch: currentUser.branch,
      dateStr,
      userName: currentUser.name,
      type: input.type,
      blob: input.selfieBlob,
      fallbackDataUrl: input.selfieFallbackDataUrl,
    });
    selfieUrl = selfieRes.url;
  }

  const device = deviceCheck.currentDevice;
  const otherDeviceUsers = Array.from(
    new Set(
      existingRecords
        .filter(
          (r) =>
            r.branch === currentUser.branch &&
            r.date === dateStr &&
            r.deviceId &&
            r.deviceId === device.deviceId &&
            r.userName.trim().toLowerCase() !== currentUser.name.trim().toLowerCase()
        )
        .map((r) => r.userName.trim())
    )
  );

  const suspiciousFlags: string[] = [];
  if (otherDeviceUsers.length > 0) suspiciousFlags.push('shared_device');
  if (hasClockDrift) suspiciousFlags.push('clock_drift');

  const newRecord: AttendanceRecord = {
    id: generateUUID(),
    branch: currentUser.branch,
    date: dateStr,
    userName: currentUser.name,
    userRole: currentUser.role,
    type: input.type,
    recordedAt: now.toISOString(),
    timeDisplay,
    latitude: input.latitude,
    longitude: input.longitude,
    distanceMeters: input.distanceMeters,
    accuracyMeters: input.accuracyMeters,
    status: evalResult.status,
    mode: input.mode,
    otMinutes: evalResult.otMinutes,
    otMultiplier: evalResult.otMultiplier,
    otBreakdown: evalResult.otBreakdown,
    shiftName: evalResult.shiftName,
    note: input.note,
    deviceId: device.deviceId,
    deviceShortId: device.deviceShortId,
    deviceLabel: device.deviceLabel,
    timeSource,
    clockOffsetSec,
    suspiciousFlags: suspiciousFlags.length > 0 ? suspiciousFlags : undefined,
    selfieUrl,
  };

  const nextRecords = [newRecord, ...existingRecords].slice(0, 1500);

  try {
    localStorage.setItem(
      getAttendanceStorageKey(currentUser.branch),
      JSON.stringify(nextRecords)
    );
  } catch {}

  if (supabase) {
    // Save to dedicated attendance_logs table (core columns guaranteed on all schema versions) + full metadata in app_settings
    await upsertAttendanceLogRow(newRecord);

    try {
      await supabase.from('app_settings').upsert(
        {
          branch: currentUser.branch,
          setting_key: 'hellocrenn_attendance_logs',
          setting_value: nextRecords,
        },
        { onConflict: 'branch,setting_key' }
      );
    } catch (err) {
      console.warn('Supabase attendance app_settings note:', err);
    }
  }

  // Non-blocking Discord Notification synced 1:1 with User Security Setting (+ Selfie Attachment)
  const typeLabel = input.type === 'check_in' ? 'เข้างาน (Check-in)' : 'ออกงาน (Check-out)';
  const modeLabel = input.mode === 'auto' ? 'Auto GPS' : input.selfieBlob ? 'Manual GPS + Live Selfie' : 'Manual GPS';
  const otBreakdownEntries = getOrderedOtBreakdownEntries(evalResult.otBreakdown);
  const otLine =
    input.type === 'check_out' && evalResult.otMinutes > 0
      ? otBreakdownEntries.length > 1
        ? `\n⏱️ OT รวม ${formatOtHours(evalResult.otMinutes)} (${formatOtDuration(evalResult.otMinutes)}) — ${formatOtBreakdownText(evalResult.otBreakdown)}`
        : `\n⏱️ ${getOtTypeLabel(evalResult.otMultiplier)}: ${formatOtHours(evalResult.otMinutes)} (${formatOtDuration(evalResult.otMinutes)})`
      : '';
  const timeSyncLabel =
    timeSource === 'server' ? 'เวลาเซิร์ฟเวอร์' : 'เวลาอุปกรณ์';
  const deviceLine = `\n📱 อุปกรณ์: ${device.deviceShortId} (${device.deviceLabel}) · ${timeSyncLabel}`;
  const selfieLine = input.selfieBlob
    ? `\n📸 ยืนยันตัวตน: แนบภาพ Live Selfie กล้องหน้าเรียบร้อย`
    : '';
  const sharedDeviceWarning =
    otherDeviceUsers.length > 0
      ? `\n🚨 **แจ้งเตือนความปลอดภัย (Shared Device):** อุปกรณ์ \`${device.deviceShortId}\` ถูกใช้สแกนให้พนักงานหลายคนในวันนี้ (ซ้ำกับ: ${otherDeviceUsers.join(', ')})`
      : '';
  const clockDriftWarning = hasClockDrift
    ? `\n⚠️ **พบเวลาเครื่องคลาดเคลื่อน:** นาฬิกาในเครื่องพนักงานต่างจากเซิร์ฟเวอร์ ${Math.round(Math.abs(clockOffsetSec) / 60)} นาที (ระบบยึดเวลาเซิร์ฟเวอร์จริงแล้ว)`
    : '';

  const safeFilename = `${dateStr}_${currentUser.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_${input.type}.jpg`;
  sendDiscordNotification(
    `📍 **[Hello, Crenn — ลงเวลา${typeLabel} · สาขา ${currentUser.branch}]**\n` +
      `👤 พนักงาน: ${currentUser.name} (${currentUser.role}) · กะ: ${evalResult.shiftName}\n` +
      `🗓️ วันที่: ${formatThaiNumericDate(dateStr)} เวลา ${timeDisplay}\n` +
      `📡 รูปแบบ: ${modeLabel} | ระยะห่างร้าน: ${formatDistanceMeters(input.distanceMeters)} (±${input.accuracyMeters} ม.)\n` +
      `✅ สถานะ: ${getStatusLabelTH(evalResult.status)}` +
      otLine +
      deviceLine +
      selfieLine +
      (input.note ? `\n📝 หมายเหตุ: ${input.note}` : '') +
      sharedDeviceWarning +
      clockDriftWarning,
    'notifyOnHelloCrennCheckin',
    input.selfieBlob ? { blob: input.selfieBlob, filename: safeFilename } : undefined
  );

  // If duplicate device detected & missing/security alert flag enabled separately while check-in alert is off, notify security channel too
  if (otherDeviceUsers.length > 0) {
    try {
      let shouldSendSecurityFallback = false;
      const savedDiscord = localStorage.getItem('discordNotifySettings');
      if (savedDiscord) {
        const ds = normalizeDiscordSettings(JSON.parse(savedDiscord));
        if (ds.enabled && ds.webhookUrl.trim() && !ds.notifyOnHelloCrennCheckin && ds.notifyOnHelloCrennMissingAlert) {
          shouldSendSecurityFallback = true;
        }
      }
      const ts = getSavedTelegramSettings();
      if (
        ts &&
        !isTelegramEventEnabled(ts, 'notifyOnHelloCrennCheckin') &&
        isTelegramEventEnabled(ts, 'notifyOnHelloCrennMissingAlert')
      ) {
        shouldSendSecurityFallback = true;
      }

      if (shouldSendSecurityFallback) {
        sendDiscordNotification(
          `🚨 **[Hello, Crenn — แจ้งเตือนความปลอดภัยอุปกรณ์ · สาขา ${currentUser.branch}]**\n` +
            `📱 อุปกรณ์ \`${device.deviceShortId}\` (${device.deviceLabel}) ถูกใช้ลงเวลาซ้ำในวันเดียวกัน (${formatThaiNumericDate(dateStr)})\n` +
            `👥 พนักงานที่ใช้เครื่องนี้: ${[...otherDeviceUsers, currentUser.name].join(', ')}`,
          'notifyOnHelloCrennMissingAlert'
        );
      }
    } catch {}
  }

  return {
    record: newRecord,
    nextRecords,
    duplicateDeviceUsers: otherDeviceUsers,
    hasClockDrift,
  };
};

export interface AdminBypassCheckoutInput {
  branch: string;
  targetUserName: string;
  targetUserRole: string;
  targetDate: string; // YYYY-MM-DD
  checkoutTimeHHMM: string; // HH:mm
  reason: string;
  actorName: string;
  actorRole: string;
  geofenceConfig: BranchGeofenceConfig;
  existingRecords: AttendanceRecord[];
}

export const adminBypassCheckout = async (
  input: AdminBypassCheckoutInput
): Promise<{
  record: AttendanceRecord;
  nextRecords: AttendanceRecord[];
}> => {
  await syncServerTime(false);
  const nowIso = getSyncedNow().date.toISOString();
  const cleanTargetUser = input.targetUserName.trim().toLowerCase();
  const cleanHHMM = /^\d{2}:\d{2}$/.test(input.checkoutTimeHHMM.trim())
    ? input.checkoutTimeHHMM.trim()
    : '17:00';
  const timeDisplay = `${cleanHHMM}:00`;

  const dayCheckInRec = input.existingRecords.find(
    (r) =>
      r.branch === input.branch &&
      r.date === input.targetDate &&
      r.userName.trim().toLowerCase() === cleanTargetUser &&
      r.type === 'check_in'
  );
  const validCheckInDate =
    dayCheckInRec && !Number.isNaN(new Date(dayCheckInRec.recordedAt).getTime())
      ? new Date(dayCheckInRec.recordedAt)
      : null;

  let checkoutDate = new Date(`${input.targetDate}T${cleanHHMM}:00`);
  if (Number.isNaN(checkoutDate.getTime())) {
    checkoutDate = new Date();
  }
  if (validCheckInDate && checkoutDate.getTime() < validCheckInDate.getTime()) {
    const shiftOnDate = resolveEmployeeShift(
      input.geofenceConfig,
      input.targetUserName,
      new Date(`${input.targetDate}T12:00:00`)
    );
    const [sH, sM] = shiftOnDate.shiftStartTime.split(':').map(Number);
    const [eH, eM] = shiftOnDate.shiftEndTime.split(':').map(Number);
    if ((eH || 0) * 60 + (eM || 0) <= (sH || 0) * 60 + (sM || 0)) {
      checkoutDate = new Date(checkoutDate.getTime() + 86400000);
    }
  }

  const evalRes = evaluateAttendanceStatus(
    'check_out',
    checkoutDate,
    input.geofenceConfig,
    input.targetUserName,
    validCheckInDate
  );

  const existingCheckOutRec = input.existingRecords.find(
    (r) =>
      r.branch === input.branch &&
      r.date === input.targetDate &&
      r.userName.trim().toLowerCase() === cleanTargetUser &&
      r.type === 'check_out'
  );

  const cleanReason = input.reason.trim() || 'Admin ลงเวลาออกแทน (พนักงานลืมสแกนออก)';
  const checkoutRecord: AttendanceRecord = existingCheckOutRec
    ? {
        ...existingCheckOutRec,
        recordedAt: checkoutDate.toISOString(),
        timeDisplay,
        status: evalRes.status,
        mode: 'manual',
        otMinutes: evalRes.otMinutes,
        otMultiplier: evalRes.otMultiplier,
        otBreakdown: evalRes.otBreakdown,
        shiftName: evalRes.shiftName,
        correctedBy: input.actorName,
        correctedAt: nowIso,
        correctionReason: cleanReason,
        adminBypassCheckout: true,
        note: `Admin Check-out แทนโดย ${input.actorName}: ${cleanReason}`,
      }
    : {
        id: generateUUID(),
        branch: input.branch,
        date: input.targetDate,
        userName: input.targetUserName,
        userRole: input.targetUserRole || 'Staff',
        type: 'check_out',
        recordedAt: checkoutDate.toISOString(),
        timeDisplay,
        latitude: input.geofenceConfig.latitude,
        longitude: input.geofenceConfig.longitude,
        distanceMeters: 0,
        accuracyMeters: 0,
        status: evalRes.status,
        mode: 'manual',
        otMinutes: evalRes.otMinutes,
        otMultiplier: evalRes.otMultiplier,
        otBreakdown: evalRes.otBreakdown,
        shiftName: evalRes.shiftName,
        note: `Admin Check-out แทนโดย ${input.actorName}: ${cleanReason}`,
        timeSource: 'server',
        correctedBy: input.actorName,
        correctedAt: nowIso,
        correctionReason: cleanReason,
        adminBypassCheckout: true,
      };

  const nextRecords = existingCheckOutRec
    ? input.existingRecords.map((r) =>
        r.id === existingCheckOutRec.id ? checkoutRecord : r
      )
    : [checkoutRecord, ...input.existingRecords].slice(0, 1500);

  try {
    localStorage.setItem(getAttendanceStorageKey(input.branch), JSON.stringify(nextRecords));
  } catch {}

  if (supabase) {
    await upsertAttendanceLogRow(checkoutRecord);

    try {
      await supabase.from('app_settings').upsert(
        {
          branch: input.branch,
          setting_key: 'hellocrenn_attendance_logs',
          setting_value: nextRecords,
        },
        { onConflict: 'branch,setting_key' }
      );
    } catch {}
  }

  await appendAuditLog({
    branch: input.branch,
    actionType: 'admin_checkout',
    actorName: input.actorName,
    actorRole: input.actorRole,
    targetUserName: input.targetUserName,
    targetDate: input.targetDate,
    summary: `Admin ลงเวลาออกแทน (Bypass) วันที่ ${formatThaiNumericDate(input.targetDate)} เวลา ${timeDisplay} (สถานะ: ${getStatusLabelTH(evalRes.status)}${evalRes.otMinutes > 0 ? `, OT ${formatOtHours(evalRes.otMinutes)}` : ''})`,
    beforeValue: existingCheckOutRec?.timeDisplay || 'ยังไม่สแกนออก',
    afterValue: timeDisplay,
    reason: cleanReason,
  });

  const otEntries = getOrderedOtBreakdownEntries(evalRes.otBreakdown);
  const otLine =
    evalRes.otMinutes > 0
      ? otEntries.length > 1
        ? `\n⏱️ OT รวม ${formatOtHours(evalRes.otMinutes)} (${formatOtDuration(evalRes.otMinutes)}) — ${formatOtBreakdownText(evalRes.otBreakdown)}`
        : `\n⏱️ ${getOtTypeLabel(evalRes.otMultiplier)}: ${formatOtHours(evalRes.otMinutes)} (${formatOtDuration(evalRes.otMinutes)})`
      : '\n⏱️ OT: ไม่มีโอที';

  sendDiscordNotification(
    `🛡️ **[Hello, Crenn — Admin Check-out แทน (Bypass) · สาขา ${input.branch}]**\n` +
      `👤 พนักงาน: ${input.targetUserName} (${input.targetUserRole || 'Staff'}) · กะ: ${evalRes.shiftName}\n` +
      `🔑 ดำเนินการโดย: ${input.actorName} (${input.actorRole})\n` +
      `🗓️ วันที่: ${formatThaiNumericDate(input.targetDate)} · เวลาออกงาน: **${timeDisplay}**\n` +
      `✅ สถานะ: ${getStatusLabelTH(evalRes.status)}` +
      otLine +
      `\n📝 เหตุผล: ${cleanReason}`,
    'notifyOnHelloCrennCorrection'
  );

  return { record: checkoutRecord, nextRecords };
};

// =========================================================================
// 5. APPROVED LEAVE LOOKUP & AUTOMATED MISSING CHECK-IN/OUT DISCORD ALERTS
// =========================================================================

const isBranchEqual = (a?: string, b?: string): boolean => {
  if (!a || !b) return true;
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  if (bl === 'rayong' || bl.includes('ระยอง')) return al.includes('rayong') || al.includes('ระยอง');
  if (bl === 'bangkok' || bl.includes('กรุงเทพ')) return al.includes('bangkok') || al.includes('กรุงเทพ');
  return al === bl;
};

export const fetchApprovedLeaveUsersOnDate = async (
  branch: string,
  dateStr: string
): Promise<Set<string>> => {
  const result = new Set<string>();

  const considerRecord = (raw: {
    userName?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
    branch?: string;
  }) => {
    const status = String(raw.status || '').trim().toLowerCase();
    if (status !== 'approved') return;
    if (!raw.userName || !raw.fromDate) return;
    if (!isBranchEqual(raw.branch, branch)) return;
    const fromD = String(raw.fromDate).slice(0, 10);
    const toD = String(raw.toDate || raw.fromDate).slice(0, 10);
    if (fromD <= dateStr && dateStr <= toD) {
      result.add(raw.userName.trim().toLowerCase());
    }
  };

  try {
    const saved = localStorage.getItem('crenn_leave_requests');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: any) =>
          considerRecord({
            userName: item.userName || item.user_name,
            status: item.status,
            fromDate: item.fromDate || item.from_date,
            toDate: item.toDate || item.to_date,
            branch: item.userBranch || item.branch,
          })
        );
      }
    }
  } catch {}

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('user_name, status, from_date, to_date, branch')
        .lte('from_date', dateStr)
        .gte('to_date', dateStr);
      if (!error && Array.isArray(data)) {
        data.forEach((item: any) =>
          considerRecord({
            userName: item.user_name,
            status: item.status,
            fromDate: item.from_date,
            toDate: item.to_date,
            branch: item.branch,
          })
        );
      }
    } catch {}
  }

  return result;
};

const parseHHMM = (hhmm: string): number => {
  const [h, m] = (hhmm || '08:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const getMissingAlertStorageKey = (branch: string) =>
  `hellocrenn_missing_alerts_v1_${branch}`;

const loadBranchStaffForAlerts = async (
  branch: string
): Promise<Array<{ name: string; role: string }>> => {
  const map = new Map<string, { name: string; role: string }>();
  const register = (u: any) => {
    if (!u || !u.name) return;
    const name = String(u.name).trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (!map.has(key)) {
      map.set(key, { name, role: u.role ? String(u.role) : 'Staff' });
    }
  };

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('app_users')
        .select('name, role, branch')
        .eq('branch', branch);
      if (!error && Array.isArray(data)) data.forEach(register);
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
            .forEach(register);
        }
      } catch {}
    });
  }

  return Array.from(map.values());
};

export const runMissingAttendanceAlertCheck = async (params: {
  branch: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
}): Promise<void> => {
  const { branch, geofenceConfig, attendanceRecords } = params;
  if (typeof window === 'undefined') return;

  // Check if Discord or Telegram Notify + missing attendance alerts are enabled
  try {
    let discordMissingEnabled = false;
    const savedDiscord = localStorage.getItem('discordNotifySettings');
    if (savedDiscord) {
      const settings = normalizeDiscordSettings(JSON.parse(savedDiscord));
      discordMissingEnabled = Boolean(
        settings.enabled && settings.webhookUrl.trim() && settings.notifyOnHelloCrennMissingAlert
      );
    }
    const ts = getSavedTelegramSettings();
    const telegramMissingEnabled = Boolean(
      ts && isTelegramEventEnabled(ts, 'notifyOnHelloCrennMissingAlert')
    );

    if (!discordMissingEnabled && !telegramMissingEnabled) {
      return;
    }
  } catch {
    return;
  }

  await syncServerTime(false);
  const { date: now } = getSyncedNow();
  const todayStr = toLocalDateStr(now);
  const currentMins = now.getHours() * 60 + now.getMinutes();

  const [staffList, leaveUsers] = await Promise.all([
    loadBranchStaffForAlerts(branch),
    fetchApprovedLeaveUsersOnDate(branch, todayStr),
  ]);

  // Also include employees configured explicitly in employeeShifts
  const staffMap = new Map<string, { name: string; role: string }>();
  staffList.forEach((s) => staffMap.set(s.name.toLowerCase(), s));
  (Object.values(geofenceConfig.employeeShifts ?? {}) as EmployeeShiftConfig[]).forEach((s) => {
    if (!s?.userName) return;
    const k = s.userName.trim().toLowerCase();
    if (!staffMap.has(k)) {
      staffMap.set(k, { name: s.userName.trim(), role: s.userRole || 'Staff' });
    }
  });

  if (staffMap.size === 0) return;

  // Read existing sent alert keys from localStorage & Supabase app_settings to prevent duplicate Discord pings across devices
  let sentByDate: Record<string, string[]> = {};
  try {
    const rawLocal = localStorage.getItem(getMissingAlertStorageKey(branch));
    if (rawLocal) {
      const parsed = JSON.parse(rawLocal);
      if (parsed && typeof parsed === 'object') sentByDate = parsed;
    }
  } catch {}

  if (supabase) {
    try {
      const { data } = await supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_missing_alerts_sent')
        .maybeSingle();
      if (data?.setting_value && typeof data.setting_value === 'object') {
        const cloudObj = data.setting_value as Record<string, string[]>;
        Object.entries(cloudObj).forEach(([dt, arr]) => {
          if (!Array.isArray(arr)) return;
          const merged = new Set([...(sentByDate[dt] || []), ...arr]);
          sentByDate[dt] = Array.from(merged);
        });
      }
    } catch {}
  }

  const alreadySentSet = new Set<string>(sentByDate[todayStr] || []);
  const todayRecords = attendanceRecords.filter(
    (r) => r.branch === branch && r.date === todayStr
  );

  const missingCheckIns: Array<{ name: string; role: string; shiftStart: string; alertKey: string }> = [];
  const missingCheckOuts: Array<{ name: string; role: string; shiftEnd: string; checkInTime: string; alertKey: string }> = [];

  staffMap.forEach((emp) => {
    const lower = emp.name.toLowerCase();
    if (leaveUsers.has(lower)) return;

    const shift = resolveEmployeeShift(geofenceConfig, emp.name, now);
    if (shift.ignored || shift.isDayOff || shift.isOvertimeSchedule) return;

    const empRecs = todayRecords.filter((r) => r.userName.trim().toLowerCase() === lower);
    const checkIn = empRecs.find((r) => r.type === 'check_in');
    const checkOut = empRecs.find((r) => r.type === 'check_out');

    const startMins = parseHHMM(shift.shiftStartTime);
    let endMins = parseHHMM(shift.shiftEndTime);
    let adjCurrent = currentMins;
    if (endMins <= startMins) {
      endMins += 24 * 60;
      if (adjCurrent < startMins) adjCurrent += 24 * 60;
    }

    // 1. Missing Check-in: grace + 15 minutes past shift start (min 15 mins after start)
    const checkInAlertThreshold = startMins + Math.max(15, (shift.graceMinutes || 0) + 15);
    if (!checkIn && currentMins >= checkInAlertThreshold) {
      const alertKey = `missing_in:${lower}`;
      if (!alreadySentSet.has(alertKey)) {
        missingCheckIns.push({
          name: emp.name,
          role: emp.role,
          shiftStart: shift.shiftStartTime,
          alertKey,
        });
      }
    }

    // 2. Missing Check-out: 30 minutes past shift end (and employee checked in today)
    const checkOutAlertThreshold = endMins + 30;
    if (checkIn && !checkOut && adjCurrent >= checkOutAlertThreshold) {
      const alertKey = `missing_out:${lower}`;
      if (!alreadySentSet.has(alertKey)) {
        missingCheckOuts.push({
          name: emp.name,
          role: emp.role,
          shiftEnd: shift.shiftEndTime,
          checkInTime: checkIn.timeDisplay,
          alertKey,
        });
      }
    }
  });

  if (missingCheckIns.length === 0 && missingCheckOuts.length === 0) return;

  // Record sent keys (keep last 7 days only) before firing Discord to avoid duplicate sends across open tabs
  const newKeys = [
    ...missingCheckIns.map((x) => x.alertKey),
    ...missingCheckOuts.map((x) => x.alertKey),
  ];
  const updatedTodayKeys = Array.from(new Set([...alreadySentSet, ...newKeys]));
  const prunedSentByDate: Record<string, string[]> = { [todayStr]: updatedTodayKeys };
  Object.keys(sentByDate)
    .sort()
    .slice(-6)
    .forEach((k) => {
      if (k !== todayStr) prunedSentByDate[k] = sentByDate[k];
    });

  try {
    localStorage.setItem(getMissingAlertStorageKey(branch), JSON.stringify(prunedSentByDate));
  } catch {}

  if (supabase) {
    try {
      await supabase.from('app_settings').upsert(
        {
          branch,
          setting_key: 'hellocrenn_missing_alerts_sent',
          setting_value: prunedSentByDate,
        },
        { onConflict: 'branch,setting_key' }
      );
    } catch {}
  }

  const timeNowStr = now.toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const sections: string[] = [];
  if (missingCheckIns.length > 0) {
    const lines = missingCheckIns
      .map((m) => `• **${m.name}** (${m.role}) — กะเริ่ม ${m.shiftStart} น.`)
      .join('\n');
    sections.push(`🔸 **ยังไม่สแกนเข้างาน (Check-in):**\n${lines}`);
  }
  if (missingCheckOuts.length > 0) {
    const lines = missingCheckOuts
      .map(
        (m) =>
          `• **${m.name}** (${m.role}) — เข้างาน ${m.checkInTime} · เลิกกะ ${m.shiftEnd} น.`
      )
      .join('\n');
    sections.push(`🔹 **ยังไม่สแกนออกงานหลังเลิกกะ (Check-out):**\n${lines}`);
  }

  await sendDiscordNotification(
    `⏰ **[Hello, Crenn — แจ้งเตือนลืมลงเวลา · สาขา ${branch}]**\n` +
      `🗓️ วันที่: ${formatThaiNumericDate(todayStr)} · ตรวจสอบเมื่อ ${timeNowStr} น.\n\n` +
      sections.join('\n\n') +
      `\n\n💡 ระบบคัดกรองพนักงานที่ได้รับอนุมัติการลา/วันหยุด/Ignore ออกแล้ว`,
    'notifyOnHelloCrennMissingAlert'
  );
};

// =========================================================================
// 6. APPROVED LEAVE RANGE LOOKUP & 2-STEP SHIFT / DAY-OFF SWAP WORKFLOW
// =========================================================================

export interface ApprovedLeaveSpan {
  userName: string;
  fromDate: string;
  toDate: string;
  leaveType?: string;
}

export const fetchApprovedLeaveRangesForBranch = async (
  branch: string,
  startDate: string,
  endDate: string
): Promise<ApprovedLeaveSpan[]> => {
  const seen = new Set<string>();
  const spans: ApprovedLeaveSpan[] = [];

  const consider = (raw: {
    userName?: string;
    status?: string;
    fromDate?: string;
    toDate?: string;
    branch?: string;
    leaveType?: string;
  }) => {
    const status = String(raw.status || '').trim().toLowerCase();
    if (status !== 'approved') return;
    if (!raw.userName || !raw.fromDate) return;
    if (!isBranchEqual(raw.branch, branch)) return;
    const fromDate = String(raw.fromDate).slice(0, 10);
    const toDate = String(raw.toDate || raw.fromDate).slice(0, 10);
    if (toDate < startDate || fromDate > endDate) return;
    const key = `${raw.userName.trim().toLowerCase()}|${fromDate}|${toDate}`;
    if (seen.has(key)) return;
    seen.add(key);
    spans.push({
      userName: raw.userName.trim(),
      fromDate,
      toDate,
      leaveType: raw.leaveType ? String(raw.leaveType) : undefined,
    });
  };

  try {
    const saved = localStorage.getItem('crenn_leave_requests');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        parsed.forEach((item: any) =>
          consider({
            userName: item.userName || item.user_name,
            status: item.status,
            fromDate: item.fromDate || item.from_date,
            toDate: item.toDate || item.to_date,
            branch: item.userBranch || item.branch,
            leaveType: item.leaveType || item.leave_type,
          })
        );
      }
    }
  } catch {}

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('leave_requests')
        .select('user_name, status, from_date, to_date, branch, leave_type')
        .lte('from_date', endDate)
        .gte('to_date', startDate);
      if (!error && Array.isArray(data)) {
        data.forEach((item: any) =>
          consider({
            userName: item.user_name,
            status: item.status,
            fromDate: item.from_date,
            toDate: item.to_date,
            branch: item.branch,
            leaveType: item.leave_type,
          })
        );
      }
    } catch {}
  }

  return spans;
};

export const fetchShiftDateOverrides = async (
  branch: string
): Promise<ShiftDateOverride[]> => {
  const localKey = getShiftDateOverridesStorageKey(branch);
  const localItems = readLocalArray<ShiftDateOverride>(localKey);
  if (!supabase) return localItems;

  try {
    const [settingRes, tableRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_shift_date_overrides')
        .maybeSingle(),
      supabase
        .from('shift_date_overrides')
        .select('*')
        .eq('branch', branch)
        .order('target_date', { ascending: false })
        .limit(500),
    ]);

    const merged = new Map<string, ShiftDateOverride>();
    const put = (o: ShiftDateOverride) => {
      if (!o?.userName || !o?.targetDate) return;
      const key = `${o.userName.trim().toLowerCase()}|${o.targetDate}`;
      if (!merged.has(key)) merged.set(key, o);
    };

    if (!tableRes.error && Array.isArray(tableRes.data)) {
      tableRes.data.forEach((r: any) =>
        put({
          id: r.id,
          branch: r.branch || branch,
          userName: r.user_name,
          targetDate: String(r.target_date).slice(0, 10),
          overrideKind: r.override_kind,
          shiftTemplateId: r.shift_template_id || undefined,
          shiftStartTime: r.shift_start_time || undefined,
          shiftEndTime: r.shift_end_time || undefined,
          label: r.label || undefined,
          sourceSwapId: r.source_swap_id || undefined,
          createdBy: r.created_by || undefined,
          createdAt: r.created_at || new Date().toISOString(),
        })
      );
    }

    if (!settingRes.error && Array.isArray(settingRes.data?.setting_value)) {
      (settingRes.data.setting_value as ShiftDateOverride[]).forEach(put);
    }

    if (merged.size === 0 && localItems.length > 0) return localItems;
    const list = Array.from(merged.values());
    writeLocalArray(localKey, list);
    return list;
  } catch {
    return localItems;
  }
};

export const fetchShiftSwapRequests = async (
  branch: string
): Promise<ShiftSwapRequest[]> => {
  const localKey = getShiftSwapRequestsStorageKey(branch);
  const localItems = readLocalArray<ShiftSwapRequest>(localKey);
  if (!supabase) return localItems;

  try {
    const [settingRes, tableRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('setting_value')
        .eq('branch', branch)
        .eq('setting_key', 'hellocrenn_shift_swap_requests')
        .maybeSingle(),
      supabase
        .from('shift_swap_requests')
        .select('*')
        .eq('branch', branch)
        .order('requested_at', { ascending: false })
        .limit(300),
    ]);

    const merged = new Map<string, ShiftSwapRequest>();
    if (!tableRes.error && Array.isArray(tableRes.data)) {
      tableRes.data.forEach((r: any) => {
        merged.set(r.id, {
          id: r.id,
          branch: r.branch || branch,
          swapType: r.swap_type === 'self_reschedule' ? 'self_reschedule' : 'peer_swap',
          requesterName: r.requester_name,
          requesterRole: r.requester_role || '',
          requesterOffDate: String(r.requester_off_date).slice(0, 10),
          requesterWorkDate: String(r.requester_work_date).slice(0, 10),
          peerName: r.peer_name || undefined,
          peerRole: r.peer_role || undefined,
          requesterTargetShiftId: r.requester_target_shift_id || undefined,
          peerTargetShiftId: r.peer_target_shift_id || undefined,
          reason: r.reason || '',
          status: r.status,
          peerDecision: r.peer_decision || undefined,
          peerRespondedBy: r.peer_responded_by || undefined,
          peerRespondedAt: r.peer_responded_at || undefined,
          peerNote: r.peer_note || undefined,
          bypassedPeer: Boolean(r.bypassed_peer),
          reviewedBy: r.reviewed_by || undefined,
          reviewedAt: r.reviewed_at || undefined,
          reviewNote: r.review_note || undefined,
          requestedAt: r.requested_at || new Date().toISOString(),
        });
      });
    }

    if (!settingRes.error && Array.isArray(settingRes.data?.setting_value)) {
      (settingRes.data.setting_value as ShiftSwapRequest[]).forEach((item) => {
        if (item?.id && !merged.has(item.id)) {
          merged.set(item.id, item);
        }
      });
    }

    if (merged.size === 0 && localItems.length > 0) return localItems;
    const sorted = Array.from(merged.values()).sort(
      (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
    );
    writeLocalArray(localKey, sorted);
    return sorted;
  } catch {
    return localItems;
  }
};

export const submitShiftSwapRequest = async (params: {
  branch: string;
  swapType: ShiftSwapType;
  requesterName: string;
  requesterRole: string;
  requesterOffDate: string;
  requesterWorkDate: string;
  peerName?: string;
  peerRole?: string;
  requesterTargetShiftId?: string;
  peerTargetShiftId?: string;
  reason: string;
}): Promise<{ requests: ShiftSwapRequest[]; created: ShiftSwapRequest }> => {
  const existing = await fetchShiftSwapRequests(params.branch);
  const nowIso = new Date().toISOString();
  const initialStatus =
    params.swapType === 'peer_swap' ? 'pending_peer' : 'pending_manager';

  const req: ShiftSwapRequest = {
    id: generateUUID(),
    branch: params.branch,
    swapType: params.swapType,
    requesterName: params.requesterName.trim(),
    requesterRole: params.requesterRole.trim(),
    requesterOffDate: params.requesterOffDate,
    requesterWorkDate: params.requesterWorkDate,
    peerName: params.swapType === 'peer_swap' ? params.peerName?.trim() : undefined,
    peerRole: params.swapType === 'peer_swap' ? params.peerRole?.trim() : undefined,
    requesterTargetShiftId: params.requesterTargetShiftId || undefined,
    peerTargetShiftId: params.peerTargetShiftId || undefined,
    reason: params.reason.trim(),
    status: initialStatus,
    requestedAt: nowIso,
  };

  const next = [req, ...existing].slice(0, 300);
  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_shift_swap_requests',
    getShiftSwapRequestsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase.from('shift_swap_requests').insert({
        id: req.id,
        branch: req.branch,
        swap_type: req.swapType,
        requester_name: req.requesterName,
        requester_role: req.requesterRole,
        requester_off_date: req.requesterOffDate,
        requester_work_date: req.requesterWorkDate,
        peer_name: req.peerName || null,
        peer_role: req.peerRole || null,
        requester_target_shift_id: req.requesterTargetShiftId || null,
        peer_target_shift_id: req.peerTargetShiftId || null,
        reason: req.reason,
        status: req.status,
        requested_at: req.requestedAt,
      });
    } catch {}
  }

  const swapSummary =
    req.swapType === 'peer_swap'
      ? `ขอแลกเวรกับ ${req.peerName}: หยุด ${formatThaiNumericDate(req.requesterOffDate)} ↔ มาทำแทน ${formatThaiNumericDate(req.requesterWorkDate)}`
      : `ขอเลื่อนวันหยุด: หยุด ${formatThaiNumericDate(req.requesterOffDate)} ↔ มาทำงานชดเชย ${formatThaiNumericDate(req.requesterWorkDate)}`;

  await appendAuditLog({
    branch: params.branch,
    actionType: 'shift_swap_requested',
    actorName: req.requesterName,
    actorRole: req.requesterRole,
    targetUserName: req.peerName || req.requesterName,
    targetDate: req.requesterOffDate,
    summary: swapSummary,
    beforeValue: `หยุดเดิม: ${formatThaiNumericDate(req.requesterWorkDate)}`,
    afterValue: `หยุดใหม่: ${formatThaiNumericDate(req.requesterOffDate)}`,
    reason: req.reason,
  });

  sendDiscordNotification(
    `🔄 **[Hello, Crenn — คำขอ${req.swapType === 'peer_swap' ? 'แลกเวรวันหยุด' : 'เลื่อนวันหยุด'} · สาขา ${params.branch}]**\n` +
      `👤 ผู้ขอ: **${req.requesterName}** (${req.requesterRole})` +
      (req.peerName ? ` ↔ คู่แลก: **${req.peerName}** (${req.peerRole || 'Staff'})` : '') +
      `\n📅 ขอหยุด: **${formatThaiNumericDate(req.requesterOffDate)}** | มาทำแทน: **${formatThaiNumericDate(req.requesterWorkDate)}**\n` +
      `💬 เหตุผล: ${req.reason}\n` +
      `⏳ สถานะ: ${
        req.status === 'pending_peer'
          ? `ขั้นที่ 1/2 — รอ ${req.peerName} กดยืนยันรับแลกเวร`
          : 'รอผู้จัดการสาขา / Admin อนุมัติ'
      }`,
    'notifyOnHelloCrennCorrection'
  );

  return { requests: next, created: req };
};

export const respondPeerShiftSwap = async (params: {
  branch: string;
  requestId: string;
  decision: 'accepted' | 'declined';
  actorName: string;
  actorRole: string;
  note?: string;
}): Promise<ShiftSwapRequest[]> => {
  const existing = await fetchShiftSwapRequests(params.branch);
  const target = existing.find((r) => r.id === params.requestId);
  if (!target || target.status !== 'pending_peer') return existing;

  const nowIso = new Date().toISOString();
  const nextStatus = params.decision === 'accepted' ? 'pending_manager' : 'rejected';

  const next = existing.map((r) =>
    r.id === params.requestId
      ? {
          ...r,
          status: nextStatus as ShiftSwapRequest['status'],
          peerDecision: params.decision,
          peerRespondedBy: params.actorName,
          peerRespondedAt: nowIso,
          peerNote: params.note?.trim() || undefined,
        }
      : r
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_shift_swap_requests',
    getShiftSwapRequestsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase
        .from('shift_swap_requests')
        .update({
          status: nextStatus,
          peer_decision: params.decision,
          peer_responded_by: params.actorName,
          peer_responded_at: nowIso,
          peer_note: params.note?.trim() || null,
        })
        .eq('id', params.requestId);
    } catch {}
  }

  await appendAuditLog({
    branch: params.branch,
    actionType:
      params.decision === 'accepted' ? 'shift_swap_peer_accepted' : 'shift_swap_peer_declined',
    actorName: params.actorName,
    actorRole: params.actorRole,
    targetUserName: target.requesterName,
    targetDate: target.requesterOffDate,
    summary:
      params.decision === 'accepted'
        ? `${params.actorName} ยืนยันรับแลกเวรกับ ${target.requesterName} (${formatThaiNumericDate(target.requesterOffDate)} ↔ ${formatThaiNumericDate(target.requesterWorkDate)})`
        : `${params.actorName} ปฏิเสธคำขอแลกเวรของ ${target.requesterName}`,
    reason: params.note?.trim() || target.reason,
  });

  sendDiscordNotification(
    `${params.decision === 'accepted' ? '🤝' : '❌'} **[Hello, Crenn — คู่แลก${
      params.decision === 'accepted' ? 'ยืนยันรับแลกเวรแล้ว' : 'ปฏิเสธคำขอแลกเวร'
    } · สาขา ${params.branch}]**\n` +
      `👥 ${target.requesterName} ↔ **${params.actorName}**\n` +
      `📅 ${formatThaiNumericDate(target.requesterOffDate)} ↔ ${formatThaiNumericDate(target.requesterWorkDate)}\n` +
      (params.note ? `💬 หมายเหตุ: ${params.note}\n` : '') +
      (params.decision === 'accepted'
        ? `⏳ ขั้นที่ 2/2 — รอผู้จัดการสาขา / Admin อนุมัติขั้นสุดท้าย`
        : `🛑 คำขอถูกปิดเนื่องจากคู่แลกไม่สะดวก`),
    'notifyOnHelloCrennCorrection'
  );

  return next;
};

export const cancelShiftSwapRequest = async (params: {
  branch: string;
  requestId: string;
  actorName: string;
  actorRole: string;
}): Promise<ShiftSwapRequest[]> => {
  const existing = await fetchShiftSwapRequests(params.branch);
  const target = existing.find((r) => r.id === params.requestId);
  if (!target || (target.status !== 'pending_peer' && target.status !== 'pending_manager')) {
    return existing;
  }

  const nowIso = new Date().toISOString();
  const next = existing.map((r) =>
    r.id === params.requestId
      ? {
          ...r,
          status: 'cancelled' as const,
          reviewedBy: params.actorName,
          reviewedAt: nowIso,
          reviewNote: 'ผู้ขอยกเลิกคำขอ',
        }
      : r
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_shift_swap_requests',
    getShiftSwapRequestsStorageKey(params.branch),
    next
  );

  if (supabase) {
    try {
      await supabase
        .from('shift_swap_requests')
        .update({
          status: 'cancelled',
          reviewed_by: params.actorName,
          reviewed_at: nowIso,
          review_note: 'ผู้ขอยกเลิกคำขอ',
        })
        .eq('id', params.requestId);
    } catch {}
  }

  await appendAuditLog({
    branch: params.branch,
    actionType: 'shift_swap_cancelled',
    actorName: params.actorName,
    actorRole: params.actorRole,
    targetUserName: target.peerName || target.requesterName,
    targetDate: target.requesterOffDate,
    summary: `ยกเลิกคำขอแลกเวรวันที่ ${formatThaiNumericDate(target.requesterOffDate)} ↔ ${formatThaiNumericDate(target.requesterWorkDate)}`,
    reason: target.reason,
  });

  return next;
};

export const reviewManagerShiftSwap = async (params: {
  branch: string;
  requestId: string;
  decision: 'approved' | 'rejected';
  reviewerName: string;
  reviewerRole: string;
  reviewNote?: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
}): Promise<{
  requests: ShiftSwapRequest[];
  nextConfig: BranchGeofenceConfig;
  nextRecords: AttendanceRecord[];
}> => {
  const existing = await fetchShiftSwapRequests(params.branch);
  const req = existing.find((r) => r.id === params.requestId);
  if (!req) {
    return {
      requests: existing,
      nextConfig: params.geofenceConfig,
      nextRecords: params.attendanceRecords,
    };
  }

  const nowIso = new Date().toISOString();
  const bypassedPeer =
    params.decision === 'approved' &&
    req.swapType === 'peer_swap' &&
    req.status === 'pending_peer';

  const nextRequests = existing.map((r) =>
    r.id === params.requestId
      ? {
          ...r,
          status: params.decision,
          bypassedPeer: r.bypassedPeer || bypassedPeer,
          reviewedBy: params.reviewerName,
          reviewedAt: nowIso,
          reviewNote: params.reviewNote?.trim() || undefined,
        }
      : r
  );

  await saveBranchSettingArray(
    params.branch,
    'hellocrenn_shift_swap_requests',
    getShiftSwapRequestsStorageKey(params.branch),
    nextRequests
  );

  if (supabase) {
    try {
      await supabase
        .from('shift_swap_requests')
        .update({
          status: params.decision,
          bypassed_peer: req.bypassedPeer || bypassedPeer,
          reviewed_by: params.reviewerName,
          reviewed_at: nowIso,
          review_note: params.reviewNote?.trim() || null,
        })
        .eq('id', params.requestId);
    } catch {}
  }

  let nextConfig = params.geofenceConfig;
  let nextRecords = [...params.attendanceRecords];

  if (params.decision === 'approved') {
    const currentOverrides = await fetchShiftDateOverrides(params.branch);
    const createdOverrides: ShiftDateOverride[] = [];

    const makeOverride = (
      userName: string,
      targetDate: string,
      overrideKind: ShiftDateOverride['overrideKind'],
      label: string,
      shiftTemplateId?: string
    ): ShiftDateOverride => ({
      id: generateUUID(),
      branch: params.branch,
      userName,
      targetDate,
      overrideKind,
      shiftTemplateId,
      label,
      sourceSwapId: req.id,
      createdBy: params.reviewerName,
      createdAt: nowIso,
    });

    if (req.swapType === 'peer_swap' && req.peerName) {
      if (req.requesterOffDate === req.requesterWorkDate) {
        createdOverrides.push(
          makeOverride(
            req.requesterName,
            req.requesterOffDate,
            'shift_template',
            `สลับกะกับ ${req.peerName}`,
            req.requesterTargetShiftId
          ),
          makeOverride(
            req.peerName,
            req.requesterOffDate,
            'shift_template',
            `สลับกะกับ ${req.requesterName}`,
            req.peerTargetShiftId
          )
        );
      } else {
        createdOverrides.push(
          makeOverride(
            req.requesterName,
            req.requesterOffDate,
            'day_off',
            `หยุดสลับเวร (กับ ${req.peerName})`
          ),
          makeOverride(
            req.requesterName,
            req.requesterWorkDate,
            'work_day',
            `มาทำแทน ${req.peerName}`,
            req.requesterTargetShiftId
          ),
          makeOverride(
            req.peerName,
            req.requesterOffDate,
            'work_day',
            `มาทำแทน ${req.requesterName}`,
            req.peerTargetShiftId
          ),
          makeOverride(
            req.peerName,
            req.requesterWorkDate,
            'day_off',
            `หยุดสลับเวร (กับ ${req.requesterName})`
          )
        );
      }
    } else {
      createdOverrides.push(
        makeOverride(
          req.requesterName,
          req.requesterOffDate,
          'day_off',
          'ย้ายวันหยุด (อนุมัติแล้ว)'
        ),
        makeOverride(
          req.requesterName,
          req.requesterWorkDate,
          'work_day',
          'ทำงานชดเชยวันหยุด',
          req.requesterTargetShiftId
        )
      );
    }

    const overrideMap = new Map<string, ShiftDateOverride>();
    currentOverrides.forEach((o) => {
      overrideMap.set(`${o.userName.trim().toLowerCase()}|${o.targetDate}`, o);
    });
    createdOverrides.forEach((o) => {
      overrideMap.set(`${o.userName.trim().toLowerCase()}|${o.targetDate}`, o);
    });

    const nextOverrides = Array.from(overrideMap.values());
    await saveBranchSettingArray(
      params.branch,
      'hellocrenn_shift_date_overrides',
      getShiftDateOverridesStorageKey(params.branch),
      nextOverrides
    );

    if (supabase) {
      for (const ovr of createdOverrides) {
        try {
          await supabase.from('shift_date_overrides').upsert(
            {
              id: ovr.id,
              branch: ovr.branch,
              user_name: ovr.userName,
              target_date: ovr.targetDate,
              override_kind: ovr.overrideKind,
              shift_template_id: ovr.shiftTemplateId || null,
              shift_start_time: ovr.shiftStartTime || null,
              shift_end_time: ovr.shiftEndTime || null,
              label: ovr.label || null,
              source_swap_id: ovr.sourceSwapId || null,
              created_by: ovr.createdBy || null,
              created_at: ovr.createdAt,
            },
            { onConflict: 'branch,user_name,target_date' }
          );
        } catch {}
      }
    }

    nextConfig = normalizeGeofenceConfig(
      {
        ...params.geofenceConfig,
        shiftOverrides: nextOverrides,
      },
      params.branch
    );
    try {
      localStorage.setItem(getGeofenceStorageKey(params.branch), JSON.stringify(nextConfig));
    } catch {}

    // Retroactively re-evaluate any attendance records on affected dates so OT & late status stay 100% accurate
    const affectedPairs = createdOverrides.map((o) => ({
      userLower: o.userName.trim().toLowerCase(),
      date: o.targetDate,
    }));
    const updatedAttRecords: AttendanceRecord[] = [];

    nextRecords = nextRecords.map((rec) => {
      if (rec.branch !== params.branch) return rec;
      const recUserLower = rec.userName.trim().toLowerCase();
      const isAffected = affectedPairs.some(
        (p) => p.userLower === recUserLower && p.date === rec.date
      );
      if (!isAffected) return rec;

      const recDate = new Date(rec.recordedAt);
      if (Number.isNaN(recDate.getTime())) return rec;

      const checkInRec =
        rec.type === 'check_out'
          ? nextRecords.find(
              (c) =>
                c.branch === params.branch &&
                c.date === rec.date &&
                c.userName.trim().toLowerCase() === recUserLower &&
                c.type === 'check_in'
            )
          : null;
      const validCheckInDate =
        checkInRec && !Number.isNaN(new Date(checkInRec.recordedAt).getTime())
          ? new Date(checkInRec.recordedAt)
          : null;

      const reEval = evaluateAttendanceStatus(
        rec.type,
        recDate,
        nextConfig,
        rec.userName,
        validCheckInDate
      );
      const updatedRec: AttendanceRecord = {
        ...rec,
        status: reEval.status,
        otMinutes: reEval.otMinutes,
        otMultiplier: reEval.otMultiplier,
        otBreakdown: reEval.otBreakdown,
        shiftName: reEval.shiftName,
      };
      updatedAttRecords.push(updatedRec);
      return updatedRec;
    });

    if (updatedAttRecords.length > 0) {
      writeLocalArray(getAttendanceStorageKey(params.branch), nextRecords);
      if (supabase) {
        for (const uRec of updatedAttRecords) {
          await upsertAttendanceLogRow(uRec);
        }
        try {
          await supabase.from('app_settings').upsert(
            {
              branch: params.branch,
              setting_key: 'hellocrenn_attendance_logs',
              setting_value: nextRecords,
            },
            { onConflict: 'branch,setting_key' }
          );
        } catch {}
      }
    }

    await appendAuditLog({
      branch: params.branch,
      actionType: 'shift_swap_approved',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: req.peerName ? `${req.requesterName} ↔ ${req.peerName}` : req.requesterName,
      targetDate: req.requesterOffDate,
      summary: `อนุมัติ${req.swapType === 'peer_swap' ? 'แลกเวรวันหยุด' : 'เลื่อนวันหยุด'}: ${req.requesterName} (${formatThaiNumericDate(req.requesterOffDate)} ↔ ${formatThaiNumericDate(req.requesterWorkDate)})${bypassedPeer ? ' [อนุมัติข้ามขั้นเพื่อน]' : ''}`,
      reason: params.reviewNote?.trim() || req.reason,
    });
  } else {
    await appendAuditLog({
      branch: params.branch,
      actionType: 'shift_swap_rejected',
      actorName: params.reviewerName,
      actorRole: params.reviewerRole,
      targetUserName: req.peerName ? `${req.requesterName} ↔ ${req.peerName}` : req.requesterName,
      targetDate: req.requesterOffDate,
      summary: `ปฏิเสธคำขอ${req.swapType === 'peer_swap' ? 'แลกเวรวันหยุด' : 'เลื่อนวันหยุด'}ของ ${req.requesterName}`,
      reason: params.reviewNote?.trim() || req.reason,
    });
  }

  sendDiscordNotification(
    `${params.decision === 'approved' ? '✅' : '❌'} **[Hello, Crenn — ${
      params.decision === 'approved' ? 'อนุมัติ' : 'ปฏิเสธ'
    }คำขอ${req.swapType === 'peer_swap' ? 'แลกเวรวันหยุด' : 'เลื่อนวันหยุด'} · สาขา ${params.branch}]**\n` +
      `👥 ${req.requesterName}${req.peerName ? ` ↔ ${req.peerName}` : ''} | ผู้อนุมัติ: ${params.reviewerName}\n` +
      `📅 วันหยุดใหม่: **${formatThaiNumericDate(req.requesterOffDate)}** | วันมาทำแทน: **${formatThaiNumericDate(req.requesterWorkDate)}**\n` +
      (params.decision === 'approved'
        ? `⚙️ อัปเดตตารางกะรายวันและการคำนวณ OT เรียบร้อยแล้ว`
        : '') +
      (params.reviewNote ? `\n💬 หมายเหตุ: ${params.reviewNote}` : `\n📝 เหตุผล: ${req.reason}`),
    'notifyOnHelloCrennCorrection'
  );

  return {
    requests: nextRequests,
    nextConfig,
    nextRecords,
  };
};

export interface OtReevaluationItem {
  recordId: string;
  date: string;
  timeDisplay: string;
  userName: string;
  shiftName: string;
  oldOtMinutes: number;
  newOtMinutes: number;
  oldOtMultiplier?: OtMultiplier;
  newOtMultiplier: OtMultiplier;
  newOtBreakdown?: Record<number, number>;
  updatedRecord: AttendanceRecord;
}

const isOtBreakdownEqual = (
  a?: Record<number, number>,
  b?: Record<number, number>
): boolean => {
  const keysA = Object.keys(a || {}).filter((k) => Number((a || {})[Number(k)] || 0) > 0).sort();
  const keysB = Object.keys(b || {}).filter((k) => Number((b || {})[Number(k)] || 0) > 0).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k, idx) => k === keysB[idx] && Number((a || {})[Number(k)]) === Number((b || {})[Number(k)]));
};

/**
 * Pure preview of historical check-out OT recalculation using current shift & rounding config.
 * Only touches OT fields (otMinutes, otMultiplier, otBreakdown, shiftName); preserves check-in/late status.
 */
export const previewAttendanceOtReevaluation = (params: {
  branch: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  startDate?: string;
  endDate?: string;
}): OtReevaluationItem[] => {
  const { branch, geofenceConfig, attendanceRecords, startDate, endDate } = params;
  const changes: OtReevaluationItem[] = [];

  for (const rec of attendanceRecords) {
    if (rec.branch !== branch || rec.type !== 'check_out') continue;
    if (startDate && rec.date < startDate) continue;
    if (endDate && rec.date > endDate) continue;

    const recDate = new Date(rec.recordedAt);
    if (Number.isNaN(recDate.getTime())) continue;

    const userLower = rec.userName.trim().toLowerCase();
    const checkInRec = attendanceRecords.find(
      (c) =>
        c.branch === branch &&
        c.date === rec.date &&
        c.userName.trim().toLowerCase() === userLower &&
        c.type === 'check_in'
    );
    const validCheckInDate =
      checkInRec && !Number.isNaN(new Date(checkInRec.recordedAt).getTime())
        ? new Date(checkInRec.recordedAt)
        : null;

    const reEval = evaluateAttendanceStatus(
      'check_out',
      recDate,
      geofenceConfig,
      rec.userName,
      validCheckInDate
    );

    const oldMins = Number(rec.otMinutes || 0);
    const newMins = Number(reEval.otMinutes || 0);
    const sameMinutes = oldMins === newMins;
    const sameMult = (rec.otMultiplier ?? undefined) === (reEval.otMultiplier ?? undefined);
    const sameBreakdown = isOtBreakdownEqual(rec.otBreakdown, reEval.otBreakdown);

    if (sameMinutes && sameMult && sameBreakdown) continue;

    changes.push({
      recordId: rec.id,
      date: rec.date,
      timeDisplay: rec.timeDisplay,
      userName: rec.userName,
      shiftName: reEval.shiftName,
      oldOtMinutes: oldMins,
      newOtMinutes: newMins,
      oldOtMultiplier: rec.otMultiplier,
      newOtMultiplier: reEval.otMultiplier,
      newOtBreakdown: reEval.otBreakdown,
      updatedRecord: {
        ...rec,
        otMinutes: newMins,
        otMultiplier: reEval.otMultiplier,
        otBreakdown: reEval.otBreakdown,
        shiftName: reEval.shiftName,
      },
    });
  }

  return changes.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.timeDisplay.localeCompare(a.timeDisplay);
  });
};

export const reevaluateBranchAttendanceOt = async (params: {
  branch: string;
  geofenceConfig: BranchGeofenceConfig;
  attendanceRecords: AttendanceRecord[];
  startDate?: string;
  endDate?: string;
  actorName: string;
  actorRole: string;
}): Promise<{ nextRecords: AttendanceRecord[]; changedItems: OtReevaluationItem[] }> => {
  const changedItems = previewAttendanceOtReevaluation(params);
  if (changedItems.length === 0) {
    return { nextRecords: params.attendanceRecords, changedItems: [] };
  }

  const byId = new Map<string, AttendanceRecord>();
  changedItems.forEach((c) => byId.set(c.recordId, c.updatedRecord));

  const nextRecords = params.attendanceRecords.map((rec) => byId.get(rec.id) || rec);

  writeLocalArray(getAttendanceStorageKey(params.branch), nextRecords);

  if (supabase) {
    for (const item of changedItems) {
      await upsertAttendanceLogRow(item.updatedRecord);
    }
    try {
      await supabase.from('app_settings').upsert(
        {
          branch: params.branch,
          setting_key: 'hellocrenn_attendance_logs',
          setting_value: nextRecords,
        },
        { onConflict: 'branch,setting_key' }
      );
    } catch {}
  }

  const rangeLabel =
    params.startDate && params.endDate
      ? `${formatThaiNumericDate(params.startDate)} – ${formatThaiNumericDate(params.endDate)}`
      : 'ทุกวันที่ที่มีรายการ';

  await appendAuditLog({
    branch: params.branch,
    actionType: 'ot_reevaluated',
    actorName: params.actorName,
    actorRole: params.actorRole,
    targetUserName: `ทั้งหมด (${changedItems.length} รายการ)`,
    targetDate: params.startDate || changedItems[0]?.date,
    summary: `ปัดรอบคำนวณ OT ซ้ำตามเกณฑ์กะงานปัจจุบัน จำนวน ${changedItems.length} รายการ (${rangeLabel})`,
    reason: 'Admin สั่งปัดรอบ/คำนวณ OT ซ้ำจากหน้า กะงาน & โอที',
  });

  return { nextRecords, changedItems };
};
