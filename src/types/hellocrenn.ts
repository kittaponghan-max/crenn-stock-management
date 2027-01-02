export type AttendanceType = 'check_in' | 'check_out';

export type AttendanceStatus = 'on_time' | 'late' | 'early_out' | 'completed';

export type AttendanceMode = 'auto' | 'manual';

export type OtMultiplier = 1 | 1.5 | 2 | 3;

export type OtTierStartMode = 'clock_time' | 'worked_hours';

export interface OtRateTierRule {
  multiplier: OtMultiplier;
  enabled: boolean;
  startTime: string;          // HH:mm (ใช้เมื่อ otTierMode = 'clock_time')
  startAfterMinutes: number;  // นาทีทำงานสะสมก่อนเริ่มนับเรทนี้ (ใช้เมื่อ otTierMode = 'worked_hours')
}

export type OtBreakdownMap = Partial<Record<OtMultiplier, number>>;

export type DayOfWeekKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export type ShiftScheduleType = 'standard' | 'flexible' | 'overtime';

export type OvertimeEdgeRule = 'ignore' | 'count_ot';

export type OvertimeCalculationMode = 'step' | 'actual';

export type DayOffOtRule = 'count_all' | 'excess_only' | 'ignore';

export type EmployeeShiftAssignmentMode = 'branch_default' | 'template' | 'weekly' | 'custom';

export interface ShiftTemplate {
  id: string;
  name: string;
  scheduleType: ShiftScheduleType;
  checkInTime: string;             // HH:mm
  checkOutTime: string;            // HH:mm
  breakMinutes: number;            // ช่วงเวลาพัก (นาที)
  workMinutes: number;             // เวลาทำงานสุทธิ (นาที)
  graceMinutes: number;            // อนุโลมสายได้ (นาที)
  // Check-in / Check-out scan windows (อ้างอิงจากตารางเวลา)
  checkInBeforeMinutes: number;    // ช่วงเวลาเช็คอินก่อนเริ่มงาน (นาที)
  checkInAfterMinutes: number;     // ช่วงเวลาเช็คอินหลังเริ่มงาน (นาที)
  checkOutBeforeMinutes: number;   // ช่วงเวลาเช็คเอาท์ก่อนเลิกงาน (นาที)
  checkOutAfterMinutes: number;    // ช่วงเวลาเช็คเอาท์หลังเลิกงาน (นาที)
  isOvertimeSchedule: boolean;     // ตั้งเป็นตารางเวลาล่วงเวลา (คิดเวลาทำงานเป็น OT)
  // Overtime calculation rules (การตั้งค่าล่วงเวลา)
  earlyInRule: OvertimeEdgeRule;         // เข้าเร็วกว่ากำหนด: 'ignore' | 'count_ot'
  earlyInThresholdMinutes: number;       // เกณฑ์เข้าเร็วกว่ากำหนด (นาที)
  earlyInMinOtMinutes: number;           // ระยะเวลาล่วงเวลาขั้นต่ำเมื่อเข้าเร็ว (นาที)
  lateOutRule: OvertimeEdgeRule;         // ออกช้ากว่ากำหนด: 'ignore' | 'count_ot'
  lateOutThresholdMinutes: number;       // เกณฑ์ออกช้ากว่ากำหนด (นาที)
  lateOutMinOtMinutes: number;           // ระยะเวลาล่วงเวลาขั้นต่ำเมื่อออกช้า (นาที)
  otCalculationMode: OvertimeCalculationMode; // 'actual' | 'step'
  otStepMinutes: number;                 // คิดโอทีทุกๆ กี่นาที (0 = ไม่คิดโอที, ใช้เมื่อ mode = 'step')
  otMultiplier: OtMultiplier;            // ชนิด OT: 1 | 1.5 | 2 | 3 เท่า
  otTierEnabled?: boolean;               // เปิดใช้การกำหนดเวลาเริ่มคำนวณ OT แยกตามชนิด (1x / 1.5x / 2x / 3x)
  otTierMode?: OtTierStartMode;          // 'clock_time' | 'worked_hours'
  otRateTiers?: OtRateTierRule[];        // เวลาเริ่มคำนวณของแต่ละอัตรา OT (1x, 1.5x, 2x, 3x)
  applicableDays?: DayOfWeekKey[];       // วันทำงานที่ใช้ตารางเวลานี้ (ค่าเริ่มต้น: จ.-อา.)
  requireMinDailyWorkForOt?: boolean;    // ตรวจสอบเวลาทำงานจริงต่อวัน (ไม่รวมพัก) เกินเกณฑ์ขั้นต่ำก่อนนับ OT
  minDailyWorkMinutesForOt?: number;     // เกณฑ์เวลาทำงานจริงขั้นต่ำก่อนนับ OT (นาที, ค่าเริ่มต้น 480 = 8 ชม.)
  // Day-off OT settings (เมื่อพนักงานมาทำงานในวันหยุดที่ผูกไว้)
  dayOffOtRule?: DayOffOtRule;           // 'count_all' | 'excess_only' | 'ignore'
  dayOffOtMultiplier?: OtMultiplier;     // อัตรา OT ในวันหยุด (ค่าเริ่มต้น 2 เท่า)
  dayOffOtMinMinutes?: number;           // ระยะเวลาล่วงเวลาขั้นต่ำในวันหยุด (นาที, ค่าเริ่มต้น 30)
  dayOffDeductBreak?: boolean;           // หักเวลาพักระหว่างวันในวันหยุด (ค่าเริ่มต้น true)
  staleCheckoutOtCutoffHours?: number;   // หยุดนับ OT สะสมเมื่อเลยเวลาเลิกกะเกินกี่ชม. (default: 2)
  color?: string;
}

export interface HolidayOtOverride {
  id: string;
  date: string;       // YYYY-MM-DD
  label: string;
  otMultiplier: OtMultiplier;
}

export interface EmployeeShiftConfig {
  userId?: string;
  userName: string;
  userRole?: string;
  shiftStartTime: string; // HH:mm
  shiftEndTime: string;   // HH:mm
  graceMinutes: number;
  otStepMinutes: number;  // คิดโอที ทุกๆ กี่นาที (0 = ไม่คิดโอที)
  ignored?: boolean;      // ไม่ต้อง monitor เวลาเข้า-ออกงาน
  // Flexible assignment & OT multiplier extensions (backward-compatible)
  assignmentMode?: EmployeeShiftAssignmentMode;
  shiftTemplateId?: string;
  shiftTemplateIds?: string[]; // ผูกได้หลายตารางกะงานต่อพนักงาน 1 คน
  weeklySchedule?: Partial<Record<DayOfWeekKey, string>>; // DayOfWeekKey -> templateId | 'OFF'
  dayOffDays?: DayOfWeekKey[];       // วันหยุดประจำสัปดาห์ของพนักงาน (ใช้ได้กับทุกรูปแบบกะงาน)
  otMultiplier?: OtMultiplier;       // Override OT type: 1 | 1.5 | 2 | 3 (optional)
  dayOffOtMultiplier?: OtMultiplier; // OT type when working on a weekly 'OFF' day / dayOffDays
  // Phase 2 per-employee security settings
  requireSelfie?: boolean;           // undefined = inherit branch default (requireSelfieDefault)
  bypassDeviceBinding?: boolean;     // true = allow scanning from shared kiosk/any device
}

export interface BranchGeofenceConfig {
  branch: string;
  branchLabel: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  shiftStartTime: string; // HH:mm (branch default)
  shiftEndTime: string;   // HH:mm (branch default)
  graceMinutes: number;   // branch default
  otStepMinutes: number;  // branch default (คิดโอที ทุกๆ กี่นาที)
  defaultOtMultiplier?: OtMultiplier; // branch default OT rate (1 | 1.5 | 2 | 3)
  defaultDayOffOtRule?: DayOffOtRule; // branch default Day-Off OT rule
  defaultDayOffOtMultiplier?: OtMultiplier; // branch default Day-Off OT rate (default 2)
  defaultDayOffOtMinMinutes?: number; // branch default Day-Off min OT minutes (default 30)
  defaultDayOffDeductBreak?: boolean; // branch default deduct break on Day Off (default true)
  shiftTemplates?: ShiftTemplate[];
  holidayOverrides?: HolidayOtOverride[];
  shiftOverrides?: ShiftDateOverride[];
  employeeShifts?: Record<string, EmployeeShiftConfig>;
  autoCheckinEnabled: boolean;
  autoCheckoutEnabled: boolean;
  // Phase 2 branch security defaults
  requireSelfieDefault?: boolean;    // default: true
  deviceBindingEnabled?: boolean;    // default: true
  // Stale missing check-out guardrail
  staleCheckoutOtCutoffHours?: number; // หยุดนับ OT สะสมเมื่อเลยเวลาเลิกกะเกินกี่ชม. (default: 2)
  isConfigured: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export interface AttendanceRecord {
  id: string;
  branch: string;
  date: string;         // YYYY-MM-DD (local date)
  userName: string;
  userRole: string;
  type: AttendanceType;
  recordedAt: string;   // ISO timestamp
  timeDisplay: string;  // HH:mm:ss
  latitude: number;
  longitude: number;
  distanceMeters: number;
  accuracyMeters: number;
  status: AttendanceStatus;
  mode: AttendanceMode;
  otMinutes?: number;   // จำนวนนาที OT ที่คำนวณได้ตอนออกงาน
  otMultiplier?: OtMultiplier; // ชนิด OT หลัก (1 | 1.5 | 2 | 3 เท่า)
  otBreakdown?: OtBreakdownMap; // แยกนาที OT ตามชนิดอัตราเมื่อมีหลายระดับในวันเดียว
  shiftName?: string;   // ชื่อกะงานที่ใช้ประเมินในวันนั้น
  note?: string;
  // Phase 1 anti-cheat & audit metadata (backward-compatible)
  deviceId?: string;
  deviceShortId?: string;
  deviceLabel?: string;
  timeSource?: 'server' | 'supabase' | 'client';
  clockOffsetSec?: number;
  suspiciousFlags?: string[];
  // Phase 2 selfie & correction audit metadata
  selfieUrl?: string;
  correctedBy?: string;
  correctedAt?: string;
  correctionReason?: string;
  adminBypassCheckout?: boolean;
}

export interface GpsPositionState {
  status: 'idle' | 'locating' | 'ready' | 'denied' | 'unavailable' | 'error';
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  distanceMeters: number | null;
  withinGeofence: boolean;
  accuracyAcceptable: boolean;
  lastUpdatedAt: string | null;
  errorMessage?: string;
}

export type RequestStatus = 'pending' | 'approved' | 'rejected';

export interface EmployeeDeviceBinding {
  id: string;
  branch: string;
  userName: string;
  userRole: string;
  deviceId: string;
  deviceShortId: string;
  deviceLabel: string;
  boundAt: string;      // ISO timestamp
  boundBy: string;      // 'self_first_scan' or admin name
  status: 'active' | 'revoked';
  revokedAt?: string;
  revokedBy?: string;
}

export interface DeviceChangeRequest {
  id: string;
  branch: string;
  userName: string;
  userRole: string;
  oldDeviceId?: string;
  oldDeviceShortId?: string;
  oldDeviceLabel?: string;
  newDeviceId: string;
  newDeviceShortId: string;
  newDeviceLabel: string;
  reason: string;
  status: RequestStatus;
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export interface AttendanceCorrectionRequest {
  id: string;
  branch: string;
  userName: string;
  userRole: string;
  targetDate: string;          // YYYY-MM-DD
  type: AttendanceType;        // 'check_in' | 'check_out'
  requestKind: 'add_missing' | 'edit_time';
  originalRecordId?: string;
  originalTimeDisplay?: string;
  requestedTimeHHMM: string;   // HH:mm
  reason: string;
  status: RequestStatus;
  requestedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}

export type AuditActionType =
  | 'device_bound'
  | 'device_change_requested'
  | 'device_change_approved'
  | 'device_change_rejected'
  | 'device_revoked'
  | 'correction_requested'
  | 'correction_approved'
  | 'correction_rejected'
  | 'admin_checkout'
  | 'shift_swap_requested'
  | 'shift_swap_peer_accepted'
  | 'shift_swap_peer_declined'
  | 'shift_swap_approved'
  | 'shift_swap_rejected'
  | 'shift_swap_cancelled'
  | 'ot_reevaluated';

export interface AttendanceAuditLog {
  id: string;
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
  createdAt: string;
}

export type ShiftSwapType = 'peer_swap' | 'self_reschedule';

export type ShiftSwapStatus =
  | 'pending_peer'
  | 'pending_manager'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface ShiftSwapRequest {
  id: string;
  branch: string;
  swapType: ShiftSwapType;
  requesterName: string;
  requesterRole: string;
  requesterOffDate: string;   // YYYY-MM-DD: วันทำงานเดิมที่ผู้ขอหยุด (เพื่อนมาทำแทน)
  requesterWorkDate: string;  // YYYY-MM-DD: วันหยุดเดิมที่ผู้ขอมาทำงานแทน/ชดเชย
  peerName?: string;
  peerRole?: string;
  requesterTargetShiftId?: string;
  peerTargetShiftId?: string;
  reason: string;
  status: ShiftSwapStatus;
  peerDecision?: 'accepted' | 'declined';
  peerRespondedBy?: string;
  peerRespondedAt?: string;
  peerNote?: string;
  bypassedPeer?: boolean;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
  requestedAt: string;
}

export type ShiftOverrideKind = 'work_day' | 'day_off' | 'shift_template';

export interface ShiftDateOverride {
  id: string;
  branch: string;
  userName: string;
  targetDate: string; // YYYY-MM-DD
  overrideKind: ShiftOverrideKind;
  shiftTemplateId?: string;
  shiftStartTime?: string;
  shiftEndTime?: string;
  label?: string;
  sourceSwapId?: string;
  createdBy?: string;
  createdAt: string;
}
