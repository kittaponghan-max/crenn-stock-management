export type CanonicalLeaveType =
  | 'vacation'
  | 'sick'
  | 'personal'
  | 'birthday'
  | 'maternity'
  | 'other';

export interface LeaveTypeStyleSpec {
  id: CanonicalLeaveType;
  emoji: string;
  shortLabelTh: string;
  fullLabelTh: string;
  swatchClass: string;
  badgeClass: string;
  calendarChipClass: string;
  calendarChipSelectedClass: string;
  calendarCellSurfaceClass: string;
  dayNumberTextClass: string;
  cardAccentBorderClass: string;
  detailCardSurfaceClass: string;
  quotaBoxClass: string;
  quotaTrackClass: string;
  quotaBarClass: string;
  quotaPillClass: string;
  quotaTextClass: string;
}

export const LEAVE_TYPE_ORDER: CanonicalLeaveType[] = [
  'vacation',
  'sick',
  'personal',
  'birthday',
  'maternity',
  'other',
];

export const LEAVE_TYPE_STYLES: Record<CanonicalLeaveType, LeaveTypeStyleSpec> = {
  vacation: {
    id: 'vacation',
    emoji: '🏖️',
    shortLabelTh: 'ลาพักร้อน',
    fullLabelTh: 'ลาพักร้อน (Annual Leave)',
    swatchClass: 'bg-sky-100 border border-sky-300',
    badgeClass: 'bg-sky-100 text-sky-800 border border-sky-300',
    calendarChipClass: 'bg-sky-100 text-sky-900 border border-sky-300/90',
    calendarChipSelectedClass: 'bg-sky-400/30 text-sky-100 border border-sky-300/40',
    calendarCellSurfaceClass: 'bg-sky-50/85 border-sky-300 text-sky-950 hover:bg-sky-100/75',
    dayNumberTextClass: 'text-sky-800',
    cardAccentBorderClass: 'border-l-4 border-l-sky-500',
    detailCardSurfaceClass: 'bg-sky-50/60 border-sky-200 border-l-4 border-l-sky-500',
    quotaBoxClass: 'bg-sky-50/85 border-sky-200',
    quotaTrackClass: 'bg-sky-200/70',
    quotaBarClass: 'bg-sky-500',
    quotaPillClass: 'bg-sky-600 text-white',
    quotaTextClass: 'text-sky-700',
  },
  sick: {
    id: 'sick',
    emoji: '🤒',
    shortLabelTh: 'ลาป่วย',
    fullLabelTh: 'ลาป่วย (Sick Leave)',
    swatchClass: 'bg-rose-100 border border-rose-300',
    badgeClass: 'bg-rose-100 text-rose-800 border border-rose-300',
    calendarChipClass: 'bg-rose-100 text-rose-900 border border-rose-300/90',
    calendarChipSelectedClass: 'bg-rose-400/30 text-rose-100 border border-rose-300/40',
    calendarCellSurfaceClass: 'bg-rose-50/85 border-rose-300 text-rose-950 hover:bg-rose-100/75',
    dayNumberTextClass: 'text-rose-800',
    cardAccentBorderClass: 'border-l-4 border-l-rose-500',
    detailCardSurfaceClass: 'bg-rose-50/60 border-rose-200 border-l-4 border-l-rose-500',
    quotaBoxClass: 'bg-rose-50/85 border-rose-200',
    quotaTrackClass: 'bg-rose-200/70',
    quotaBarClass: 'bg-rose-500',
    quotaPillClass: 'bg-rose-600 text-white',
    quotaTextClass: 'text-rose-700',
  },
  personal: {
    id: 'personal',
    emoji: '💼',
    shortLabelTh: 'ลากิจ',
    fullLabelTh: 'ลากิจ (Personal Leave)',
    swatchClass: 'bg-purple-100 border border-purple-300',
    badgeClass: 'bg-purple-100 text-purple-800 border border-purple-300',
    calendarChipClass: 'bg-purple-100 text-purple-900 border border-purple-300/90',
    calendarChipSelectedClass: 'bg-purple-400/30 text-purple-100 border border-purple-300/40',
    calendarCellSurfaceClass: 'bg-purple-50/85 border-purple-300 text-purple-950 hover:bg-purple-100/75',
    dayNumberTextClass: 'text-purple-800',
    cardAccentBorderClass: 'border-l-4 border-l-purple-500',
    detailCardSurfaceClass: 'bg-purple-50/60 border-purple-200 border-l-4 border-l-purple-500',
    quotaBoxClass: 'bg-purple-50/85 border-purple-200',
    quotaTrackClass: 'bg-purple-200/70',
    quotaBarClass: 'bg-purple-600',
    quotaPillClass: 'bg-purple-600 text-white',
    quotaTextClass: 'text-purple-700',
  },
  birthday: {
    id: 'birthday',
    emoji: '🎂',
    shortLabelTh: 'ลาวันเกิด',
    fullLabelTh: 'ลาพักประจำวันเกิด (Birthday Leave)',
    swatchClass: 'bg-pink-100 border border-pink-300',
    badgeClass: 'bg-pink-100 text-pink-800 border border-pink-300',
    calendarChipClass: 'bg-pink-100 text-pink-900 border border-pink-300/90',
    calendarChipSelectedClass: 'bg-pink-400/30 text-pink-100 border border-pink-300/40',
    calendarCellSurfaceClass: 'bg-pink-50/85 border-pink-300 text-pink-950 hover:bg-pink-100/75',
    dayNumberTextClass: 'text-pink-800',
    cardAccentBorderClass: 'border-l-4 border-l-pink-500',
    detailCardSurfaceClass: 'bg-pink-50/60 border-pink-200 border-l-4 border-l-pink-500',
    quotaBoxClass: 'bg-pink-50/85 border-pink-200',
    quotaTrackClass: 'bg-pink-200/70',
    quotaBarClass: 'bg-pink-500',
    quotaPillClass: 'bg-pink-600 text-white',
    quotaTextClass: 'text-pink-700',
  },
  maternity: {
    id: 'maternity',
    emoji: '🤱',
    shortLabelTh: 'ลาคลอด',
    fullLabelTh: 'ลาคลอด / ทำหมัน (Maternity Leave)',
    swatchClass: 'bg-indigo-100 border border-indigo-300',
    badgeClass: 'bg-indigo-100 text-indigo-800 border border-indigo-300',
    calendarChipClass: 'bg-indigo-100 text-indigo-900 border border-indigo-300/90',
    calendarChipSelectedClass: 'bg-indigo-400/30 text-indigo-100 border border-indigo-300/40',
    calendarCellSurfaceClass: 'bg-indigo-50/85 border-indigo-300 text-indigo-950 hover:bg-indigo-100/75',
    dayNumberTextClass: 'text-indigo-800',
    cardAccentBorderClass: 'border-l-4 border-l-indigo-500',
    detailCardSurfaceClass: 'bg-indigo-50/60 border-indigo-200 border-l-4 border-l-indigo-500',
    quotaBoxClass: 'bg-indigo-50/85 border-indigo-200',
    quotaTrackClass: 'bg-indigo-200/70',
    quotaBarClass: 'bg-indigo-500',
    quotaPillClass: 'bg-indigo-600 text-white',
    quotaTextClass: 'text-indigo-700',
  },
  other: {
    id: 'other',
    emoji: '📝',
    shortLabelTh: 'ลาอื่นๆ',
    fullLabelTh: 'ลาอื่นๆ (Other Leave)',
    swatchClass: 'bg-slate-100 border border-slate-300',
    badgeClass: 'bg-slate-100 text-slate-700 border border-slate-300',
    calendarChipClass: 'bg-slate-100 text-slate-800 border border-slate-300/90',
    calendarChipSelectedClass: 'bg-slate-400/30 text-slate-100 border border-slate-300/40',
    calendarCellSurfaceClass: 'bg-slate-50/90 border-slate-300 text-slate-800 hover:bg-slate-100/80',
    dayNumberTextClass: 'text-slate-700',
    cardAccentBorderClass: 'border-l-4 border-l-slate-400',
    detailCardSurfaceClass: 'bg-slate-50/85 border-slate-200 border-l-4 border-l-slate-400',
    quotaBoxClass: 'bg-slate-50 border-slate-200',
    quotaTrackClass: 'bg-slate-200',
    quotaBarClass: 'bg-slate-500',
    quotaPillClass: 'bg-slate-600 text-white',
    quotaTextClass: 'text-slate-700',
  },
};

export function resolveCanonicalLeaveType(
  leaveType?: string,
  leaveTypeName?: string
): CanonicalLeaveType {
  const combined = `${leaveType || ''} ${leaveTypeName || ''}`.trim().toLowerCase();
  if (combined.includes('birthday') || combined.includes('วันเกิด')) return 'birthday';
  if (combined.includes('sick') || combined.includes('ป่วย')) return 'sick';
  if (combined.includes('personal') || combined.includes('กิจ')) return 'personal';
  if (combined.includes('vacation') || combined.includes('annual') || combined.includes('พักร้อน')) return 'vacation';
  if (combined.includes('maternity') || combined.includes('คลอด') || combined.includes('ทำหมัน')) return 'maternity';
  return 'other';
}

export function getLeaveTypeStyle(
  leaveType?: string,
  leaveTypeName?: string
): LeaveTypeStyleSpec {
  return LEAVE_TYPE_STYLES[resolveCanonicalLeaveType(leaveType, leaveTypeName)];
}
